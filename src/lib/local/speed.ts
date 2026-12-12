// How fast the local model really is on this computer, from its answers. This
// is the reliable test (device.ts can only guess): when a paragraph takes too
// long, the reader is told what would be faster.
// The advice is pure and unit-tested; SpeedLog keeps the last answers.

import type { Speed } from '../providers/types';
import type { LocalModelId } from './models';

export interface SpeedSample extends Speed {
  model: LocalModelId;
  outputTokens: number;
}

/** A simplified B1 paragraph is about this many tokens. */
export const TYPICAL_PARAGRAPH_TOKENS = 120;
/** Slower than this per paragraph, reading turns into waiting. */
export const SLOW_PARAGRAPH_SECONDS = 20;
/** With this much waiting even the smaller model will be too slow. */
const HOPELESS_PARAGRAPH_SECONDS = 40;
/** Short answers say little about speed; a few answers are needed before saying anything. */
const MIN_OUTPUT_TOKENS = 20;
const MIN_SAMPLES = 3;
const KEEP = 10;

const SMALLEST: LocalModelId = 'Qwen3.5-2B-q4f16_1-MLC';

/** Seconds a typical paragraph takes with this model here, or null while there are too few answers. */
export function paragraphSeconds(samples: SpeedSample[], model: LocalModelId): number | null {
  const usable = samples.filter((sample) => sample.model === model && sample.outputTokens >= MIN_OUTPUT_TOKENS && sample.tokensPerSecond > 0);
  if (usable.length < MIN_SAMPLES) return null;
  const rate = median(usable.map((sample) => sample.tokensPerSecond));
  const first = median(usable.map((sample) => sample.firstTokenSeconds));
  return first + TYPICAL_PARAGRAPH_TOKENS / rate;
}

export interface SpeedAdvice {
  /** Seconds per typical paragraph. */
  seconds: number;
  /** "smaller": a smaller local model; "cloud": no local model will be fast enough. */
  suggestion: 'smaller' | 'cloud';
}

/** Null when reading is fast enough. */
export function speedAdvice(samples: SpeedSample[], model: LocalModelId): SpeedAdvice | null {
  const seconds = paragraphSeconds(samples, model);
  if (seconds === null || seconds < SLOW_PARAGRAPH_SECONDS) return null;
  const smaller = model !== SMALLEST && seconds < HOPELESS_PARAGRAPH_SECONDS;
  return { seconds, suggestion: smaller ? 'smaller' : 'cloud' };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/** The last answers of this panel's local model. */
export class SpeedLog {
  private samples: SpeedSample[] = [];
  private listeners = new Set<() => void>();

  add(sample: SpeedSample): void {
    this.samples = [...this.samples, sample].slice(-KEEP);
    for (const listener of this.listeners) listener();
  }

  /** The same array until something is added, for useSyncExternalStore. */
  getSamples = (): SpeedSample[] => this.samples;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}
