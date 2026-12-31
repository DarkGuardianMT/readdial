import { describe, expect, it } from 'vitest';
import { adviseSetup, describeGpu, gpuKind, modelToOffer, readDeviceSignals, smallerModelAfter, type DeviceSignals } from '@/lib/local/device';
import { ProviderError } from '@/lib/providers/types';
import { paragraphSeconds, speedAdvice, SpeedLog, type SpeedSample } from '@/lib/local/speed';

const LARGE = 'Qwen3.5-4B-q4f16_1-MLC' as const;
const SMALL = 'Qwen3.5-2B-q4f16_1-MLC' as const;
const device = (overrides: Partial<DeviceSignals>): DeviceSignals => ({
  canRunLocal: true,
  gpuVendor: 'nvidia',
  gpuArchitecture: 'lovelace',
  memoryGb: 8,
  freeBytes: 100e9,
  ...overrides,
});

describe('gpuKind', () => {
  it('tells separate cards from built-in graphics where the maker says enough', () => {
    expect(gpuKind('nvidia', 'lovelace')).toBe('separate');
    expect(gpuKind('intel', 'gen-12lp')).toBe('built-in');
    expect(gpuKind('intel', 'xe-hpg')).toBe('separate');
    expect(gpuKind('apple', 'metal-3')).toBe('apple');
    expect(gpuKind('qualcomm', 'adreno-7xx')).toBe('built-in');
    expect(gpuKind('amd', 'rdna-3')).toBe('unknown');
  });

  it('names the card for the reader', () => {
    expect(describeGpu({ gpuVendor: 'nvidia', gpuArchitecture: 'lovelace' })).toBe('NVIDIA graphics (lovelace)');
    expect(describeGpu({ gpuVendor: '', gpuArchitecture: '' })).toBe('an unknown graphics card');
  });
});

describe('adviseSetup', () => {
  it('suggests the large model for a separate card, but is unsure about its memory', () => {
    expect(adviseSetup(device({}))).toMatchObject({ choice: 'local', model: LARGE, confidence: 'unsure' });
  });

  it('suggests the small model for built-in graphics or little memory', () => {
    expect(adviseSetup(device({ gpuVendor: 'intel', gpuArchitecture: 'gen-12lp' }))).toMatchObject({ model: SMALL, confidence: 'likely' });
    expect(adviseSetup(device({ memoryGb: 4 }))).toMatchObject({ choice: 'local', model: SMALL });
  });

  it('suggests the cloud when a local model cannot run or will not fit', () => {
    expect(adviseSetup(device({ canRunLocal: false, reason: 'No WebGPU.' }))).toMatchObject({ choice: 'cloud', reasons: ['No WebGPU.'] });
    expect(adviseSetup(device({ memoryGb: 2 })).choice).toBe('cloud');
    expect(adviseSetup(device({ freeBytes: 1e9 })).choice).toBe('cloud');
  });

  it('falls back to the small model when only it fits on disk', () => {
    expect(adviseSetup(device({ freeBytes: 2e9 }))).toMatchObject({ choice: 'local', model: SMALL });
  });
});

describe('modelToOffer', () => {
  it('lets the reader take the smaller model when the larger is suggested, and go back', () => {
    const advice = adviseSetup(device({}));
    expect(modelToOffer(advice, LARGE)).toBe(SMALL);
    expect(modelToOffer(advice, SMALL)).toBe(LARGE);
  });

  it('offers the suggested smaller model, but nothing larger once it is chosen', () => {
    const advice = adviseSetup(device({ memoryGb: 4 }));
    expect(modelToOffer(advice, LARGE)).toBe(SMALL);
    expect(modelToOffer(advice, SMALL)).toBeNull();
  });

  it('offers no local model where the cloud is suggested', () => {
    expect(modelToOffer(adviseSetup(device({ memoryGb: 2 })), LARGE)).toBeNull();
  });
});

describe('readDeviceSignals', () => {
  const adapter = (features: string[], info = { vendor: 'nvidia', architecture: 'lovelace', isFallbackAdapter: false }) => ({
    features: new Set(features),
    info,
  });

  it('reads the card, memory and free disk space', async () => {
    const signals = await readDeviceSignals({
      gpu: { requestAdapter: async () => adapter(['shader-f16']) },
      deviceMemory: 8,
      storage: { estimate: async () => ({ quota: 50e9, usage: 10e9 }) },
    });
    expect(signals).toEqual({ canRunLocal: true, gpuVendor: 'nvidia', gpuArchitecture: 'lovelace', memoryGb: 8, freeBytes: 40e9 });
  });

  it('says why a local model cannot run', async () => {
    expect((await readDeviceSignals({})).canRunLocal).toBe(false);
    const software = await readDeviceSignals({
      gpu: { requestAdapter: async () => adapter(['shader-f16'], { vendor: 'google', architecture: 'swiftshader', isFallbackAdapter: true }) },
    });
    expect(software).toMatchObject({ canRunLocal: false, memoryGb: null, freeBytes: null });
    expect((await readDeviceSignals({ gpu: { requestAdapter: async () => adapter([]) } })).reason).toContain('lacks a feature');
  });
});

describe('speed advice', () => {
  const sample = (tokensPerSecond: number, model: SpeedSample['model'] = LARGE, outputTokens = 120): SpeedSample => ({
    model,
    tokensPerSecond,
    firstTokenSeconds: 1,
    outputTokens,
  });

  it('waits for a few real answers', () => {
    expect(paragraphSeconds([sample(5), sample(5)], LARGE)).toBeNull();
    // Short answers (a single phrase) say little about speed.
    expect(paragraphSeconds([sample(5, LARGE, 10), sample(5, LARGE, 10), sample(5, LARGE, 10)], LARGE)).toBeNull();
    expect(paragraphSeconds([sample(24), sample(24), sample(24)], LARGE)).toBe(6);
  });

  it('says nothing when reading is fast enough', () => {
    expect(speedAdvice([sample(24), sample(20), sample(30)], LARGE)).toBeNull();
  });

  it('suggests the smaller model when slow, and the cloud when far too slow or already small', () => {
    expect(speedAdvice([sample(5), sample(5), sample(5)], LARGE)).toEqual({ seconds: 25, suggestion: 'smaller' });
    expect(speedAdvice([sample(2), sample(2), sample(2)], LARGE)?.suggestion).toBe('cloud');
    expect(speedAdvice([sample(5, SMALL), sample(5, SMALL), sample(5, SMALL)], SMALL)?.suggestion).toBe('cloud');
    // Answers of another model do not count.
    expect(speedAdvice([sample(5, SMALL), sample(5, SMALL), sample(5, SMALL)], LARGE)).toBeNull();
  });

  it('keeps the last answers and tells listeners', () => {
    const log = new SpeedLog();
    let calls = 0;
    log.subscribe(() => calls++);
    for (let i = 0; i < 12; i++) log.add(sample(i + 1));
    expect(log.getSamples()).toHaveLength(10);
    expect(log.getSamples()[0]?.tokensPerSecond).toBe(3);
    expect(calls).toBe(12);
  });
});

describe('smallerModelAfter', () => {
  it('offers the smaller model when the large one failed on the card', () => {
    expect(smallerModelAfter(new ProviderError('device', 'Device was lost. This can happen due to insufficient memory.'), LARGE)).toEqual({
      model: SMALL,
      memory: true,
    });
    expect(smallerModelAfter(new ProviderError('device', 'Shader compilation failed'), LARGE)).toEqual({ model: SMALL, memory: false });
  });

  it('offers nothing for other failures or when the small model failed', () => {
    expect(smallerModelAfter(new ProviderError('network', 'The download was interrupted.'), LARGE)).toBeNull();
    expect(smallerModelAfter(new ProviderError('device', 'out of memory'), SMALL)).toBeNull();
  });
});
