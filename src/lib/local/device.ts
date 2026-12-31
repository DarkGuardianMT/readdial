// What this computer can run, guessed before anything is downloaded.
// The browser tells us the graphics card's maker and family, roughly how much
// memory the computer has, and how much disk space is free; it does not tell
// how much graphics memory there is (on purpose, for privacy). So the advice
// is a starting point. The real test is how fast the model answers once it
// runs (see speed.ts).
// The pure part (adviseSetup) is unit-tested; readDeviceSignals reads the browser.

import type { ProviderError } from '../providers/types';
import { getLocalModel, LOCAL_MODELS, type LocalModelId } from './models';
import { uiText } from '../i18n';

export interface DeviceSignals {
  /** WebGPU with 16-bit shaders on a real graphics card: the local models can run at all. */
  canRunLocal: boolean;
  /** Why not, when canRunLocal is false. */
  reason?: string;
  /** "nvidia", "amd", "intel", "apple", "qualcomm", "arm"…, lower case; "" when unknown. */
  gpuVendor: string;
  /** e.g. "lovelace", "gen-12lp", "rdna-3"; "" when unknown. */
  gpuArchitecture: string;
  /** The computer's memory in GB as the browser rounds it (at most 8), or null. */
  memoryGb: number | null;
  /** Free disk space the extension may use, in bytes, or null. */
  freeBytes: number | null;
}

export type GpuKind = 'separate' | 'built-in' | 'apple' | 'unknown';

export interface SetupAdvice {
  /** "local": run this model on the device; "cloud": this computer is unlikely to run one well. */
  choice: 'local' | 'cloud';
  model: LocalModelId;
  /** "likely" when the signals agree; "unsure" when graphics memory decides and is not known. */
  confidence: 'likely' | 'unsure';
  /** Short sentences for the reader: what was seen and why this choice. */
  reasons: string[];
}

const LARGE = LOCAL_MODELS[0].id;
export const SMALL: LocalModelId = 'Qwen3.5-2B-q4f16_1-MLC';
// Room left on disk next to the model, for the browser's own cache.
const DISK_MARGIN_BYTES = 500_000_000;

/** Separate graphics cards have their own memory; built-in ones share the computer's. */
export function gpuKind(vendor: string, architecture: string): GpuKind {
  const v = vendor.toLowerCase();
  const a = architecture.toLowerCase();
  if (v.includes('nvidia')) return 'separate';
  if (v.includes('apple')) return 'apple';
  // Intel Arc cards are separate; other Intel graphics are built in.
  if (v.includes('intel')) return a.startsWith('xe-hpg') || a.includes('alchemist') || a.includes('battlemage') ? 'separate' : 'built-in';
  if (v.includes('qualcomm') || v.includes('arm') || v.includes('imagination') || v.includes('mali')) return 'built-in';
  // AMD makes both, and the family name does not tell them apart.
  return 'unknown';
}

const GPU_NAMES: Record<string, string> = {
  nvidia: 'NVIDIA',
  amd: 'AMD',
  intel: 'Intel',
  apple: 'Apple',
  qualcomm: 'Qualcomm',
  arm: 'Arm',
};

/** "NVIDIA graphics (lovelace)", for the reader. */
export function describeGpu(signals: Pick<DeviceSignals, 'gpuVendor' | 'gpuArchitecture'>): string {
  const vendor = signals.gpuVendor.toLowerCase();
  const name = Object.entries(GPU_NAMES).find(([key]) => vendor.includes(key))?.[1] ?? signals.gpuVendor;
  if (!name) return uiText().device.unknownGpu;
  return uiText().device.gpu(name, signals.gpuArchitecture || null);
}

/** The first suggestion for this computer. Pure. */
export function adviseSetup(signals: DeviceSignals): SetupAdvice {
  if (!signals.canRunLocal) {
    return { choice: 'cloud', model: SMALL, confidence: 'likely', reasons: [signals.reason ?? uiText().device.cannotRun] };
  }
  const kind = gpuKind(signals.gpuVendor, signals.gpuArchitecture);
  const gpu = describeGpu(signals);
  const memory = signals.memoryGb;
  const reasons: string[] = [];
  let model: LocalModelId;
  let confidence: SetupAdvice['confidence'];

  if (memory !== null && memory < 4) {
    return {
      choice: 'cloud',
      model: SMALL,
      confidence: 'likely',
      reasons: [uiText().device.tooLittleMemory(memory)],
    };
  }
  if (memory !== null && memory < 8) {
    model = SMALL;
    confidence = 'unsure';
    reasons.push(uiText().device.smallerSafer(memory));
  } else if (kind === 'separate') {
    model = LARGE;
    confidence = 'unsure';
    reasons.push(uiText().device.separate(capitalize(gpu)));
  } else if (kind === 'apple') {
    model = LARGE;
    confidence = 'unsure';
    reasons.push(uiText().device.apple(capitalize(gpu)));
  } else if (kind === 'built-in') {
    model = SMALL;
    confidence = 'likely';
    reasons.push(uiText().device.builtIn(capitalize(gpu)));
  } else {
    model = LARGE;
    confidence = 'unsure';
    reasons.push(uiText().device.unclear(capitalize(gpu)));
  }

  const needed = (id: LocalModelId) => getLocalModel(id).downloadBytes + DISK_MARGIN_BYTES;
  if (signals.freeBytes !== null && signals.freeBytes < needed(model)) {
    if (model === LARGE && signals.freeBytes >= needed(SMALL)) {
      model = SMALL;
      reasons.push(uiText().device.diskSmaller);
    } else {
      return { choice: 'cloud', model, confidence: 'likely', reasons: [...reasons, uiText().device.diskNone] };
    }
  }
  return { choice: 'local', model, confidence, reasons };
}

/**
 * The other model to offer next to the advice, or null: the suggested one when
 * the reader picked another, and the smaller one next to the larger, because
 * only the reader can know that the card has too little memory for it. Pure.
 */
export function modelToOffer(advice: SetupAdvice, current: LocalModelId): LocalModelId | null {
  if (advice.choice !== 'local') return null;
  if (advice.model !== current) return advice.model;
  return current === LARGE ? SMALL : null;
}

/**
 * After the model failed on the graphics card: the smaller model to offer, or
 * null. A card with too little memory is the usual cause (the browser cannot
 * tell its size beforehand), and the smaller model needs about half as much.
 */
export function smallerModelAfter(error: ProviderError, model: LocalModelId): { model: LocalModelId; memory: boolean } | null {
  if (error.kind !== 'device' || model === SMALL) return null;
  // Out of memory, or the card was lost while loading: on Windows that is how running out of memory usually looks.
  const memory = /memory|allocat|device.*lost|lost.*device|removed/i.test(error.message);
  return { model: SMALL, memory };
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// --- Reading the browser ------------------------------------------------------

interface GpuAdapterLike {
  features: { has(name: string): boolean };
  info?: { vendor?: string; architecture?: string; isFallbackAdapter?: boolean };
}

interface DeviceNavigator {
  gpu?: { requestAdapter(options: { powerPreference: 'high-performance' }): Promise<GpuAdapterLike | null> };
  deviceMemory?: number;
  storage?: { estimate(): Promise<{ quota?: number; usage?: number }> };
}

export async function readDeviceSignals(nav: DeviceNavigator = navigator as unknown as DeviceNavigator): Promise<DeviceSignals> {
  const memoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  let freeBytes: number | null = null;
  try {
    const estimate = await nav.storage?.estimate();
    if (estimate?.quota !== undefined) freeBytes = Math.max(0, estimate.quota - (estimate.usage ?? 0));
  } catch {
    // Unknown: the advice does without it.
  }
  const base = { gpuVendor: '', gpuArchitecture: '', memoryGb, freeBytes };
  if (!nav.gpu) return { ...base, canRunLocal: false, reason: uiText().device.noWebGpu };
  try {
    const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { ...base, canRunLocal: false, reason: uiText().device.noAdapter };
    const info = { gpuVendor: adapter.info?.vendor ?? '', gpuArchitecture: adapter.info?.architecture ?? '' };
    if (adapter.info?.isFallbackAdapter) {
      return { ...base, ...info, canRunLocal: false, reason: uiText().device.software };
    }
    if (!adapter.features.has('shader-f16')) {
      return {
        ...base,
        ...info,
        canRunLocal: false,
        reason: uiText().device.noF16,
      };
    }
    return { ...base, ...info, canRunLocal: true };
  } catch {
    return { ...base, canRunLocal: false, reason: uiText().device.notChecked };
  }
}
