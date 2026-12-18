import { uiText } from '../i18n';

/** Whether this browser and graphics card can run the local models. */
export type LocalSupport = { ok: true } | { ok: false; reason: string };

// TypeScript's DOM types do not cover WebGPU everywhere; this is all we need.
interface GpuNavigator {
  gpu?: {
    requestAdapter(options: { powerPreference: 'high-performance' }): Promise<{ features: { has(name: string): boolean } } | null>;
  };
}

export async function checkLocalSupport(nav: GpuNavigator = navigator as unknown as GpuNavigator): Promise<LocalSupport> {
  if (!nav.gpu) return { ok: false, reason: uiText().device.noWebGpu };
  try {
    const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { ok: false, reason: uiText().device.noAdapter };
    if (!adapter.features.has('shader-f16')) {
      return { ok: false, reason: uiText().device.noF16 };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: uiText().device.notChecked };
  }
}
