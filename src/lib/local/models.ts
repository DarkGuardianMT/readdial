// The models ReadDial can run on the user's own device, with WebLLM.
// Pure module: used by the panel, the worker and the script that fetches the
// model libraries before a build.

export interface LocalModel {
  id: string;
  /** Shown to the user. */
  label: string;
  hint: string;
  /** Size of the one-time download, in bytes. */
  downloadBytes: number;
  /** Graphics memory needed while it runs, in megabytes. */
  vramMb: number;
  /** Weights on Hugging Face, pinned to one revision so they never change under us. */
  weightsUrl: string;
  /**
   * The compiled library (WebAssembly) that runs the model. It is code, and the
   * Chrome Web Store does not allow code from the network, so it ships inside
   * the extension (see scripts/fetch-model-libs.ts).
   */
  lib: { file: string; sha256: string };
  /** Qwen "thinks" before it answers unless an empty thinking block is added. */
  skipThinking: boolean;
}

/**
 * The first one is the default. Measured on the dev data (2026-12-10): Gemma
 * writes clearly simpler text and explains phrases far better than Qwen. Both
 * change the meaning of a paragraph now and then, which cloud models rarely do.
 */
export const LOCAL_MODELS = [
  {
    id: 'gemma-4-E2B-it-q4f16_1-MLC',
    label: 'Gemma 4 E2B',
    hint: 'Simpler text and better word help.',
    downloadBytes: 2_830_000_000,
    vramMb: 3387,
    weightsUrl:
      'https://huggingface.co/mlc-ai/gemma-4-E2B-it-q4f16_1-MLC/resolve/633df598b7a473759367855273c63912c9e2bc9a/',
    lib: {
      file: 'gemma-4-E2B-it-q4f16_1_cs512-webgpu.wasm',
      sha256: '6e9cdce823ca2872184146c9b650f0dcfcd3fb114d79c2e34afa4c20f73ce4d2',
    },
    skipThinking: false,
  },
  {
    id: 'Qwen3.5-2B-q4f16_1-MLC',
    label: 'Qwen3.5 2B',
    hint: 'For weaker graphics cards. Its word help is often wrong.',
    downloadBytes: 1_080_000_000,
    vramMb: 2245,
    weightsUrl:
      'https://huggingface.co/mlc-ai/Qwen3.5-2B-q4f16_1-MLC/resolve/dd74e9c8a20c4546df85c844103bff87b6dcacad/',
    lib: {
      file: 'Qwen3.5-2B-q4f16_1_cs1k-webgpu.wasm',
      sha256: 'f3b3c89c5040e600982320307bf15431d6db3f2b719f1d42240df808a1803fd3',
    },
    skipThinking: true,
  },
] as const satisfies readonly LocalModel[];

export type LocalModelId = (typeof LOCAL_MODELS)[number]['id'];

export function isLocalModelId(value: unknown): value is LocalModelId {
  return LOCAL_MODELS.some((model) => model.id === value);
}

export function getLocalModel(id: LocalModelId): LocalModel {
  const model = LOCAL_MODELS.find((candidate) => candidate.id === id);
  if (!model) throw new Error(`Unknown local model: ${id}`);
  return model;
}

/** "1.1 GB" */
export function formatGigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}
