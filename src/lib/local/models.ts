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
  /** The graphics memory a card should have for it, in GB: the model and room for the browser. Only for models readers choose. */
  cardGb?: number;
  /** Weights on Hugging Face, pinned to one revision so they never change under us. */
  weightsUrl: string;
  /**
   * The compiled library (WebAssembly) that runs the model. It is code, and the
   * Chrome Web Store does not allow code from the network, so it ships inside
   * the extension (see scripts/fetch-model-libs.ts). WebLLM caches it by its
   * address, so a changed library needs a new file name.
   */
  lib: { file: string; sha256: string };
  /** Qwen "thinks" before it answers unless an empty thinking block is added. */
  skipThinking: boolean;
}

/**
 * The first one is the default; the second is for weaker computers (see
 * device.ts and speed.ts). Measured on the dev data (2026-12-10): Qwen 4B
 * writes the most natural Dutch and Qwen 2B is far behind it, but much faster
 * and smaller. Both change the meaning of a paragraph now and then, which
 * cloud models rarely do.
 */
export const LOCAL_MODELS = [
  {
    id: 'Qwen3.5-4B-q4f16_1-MLC',
    label: 'Qwen3.5 4B',
    hint: 'The most natural text. Needs a graphics card with 6 GB.',
    downloadBytes: 2_390_000_000,
    vramMb: 3868,
    cardGb: 6,
    weightsUrl:
      'https://huggingface.co/mlc-ai/Qwen3.5-4B-q4f16_1-MLC/resolve/44b42469f9e192814bfd90440e3b377d89ba7a13/',
    lib: {
      file: 'Qwen3.5-4B-q4f16_1_cs1k-webgpu-readdial1.wasm',
      sha256: '5df9166731efab9ae9e26da69a30744febb1fb089fbcb3962aa3d7d91a66e105',
    },
    skipThinking: true,
  },
  {
    id: 'Qwen3.5-2B-q4f16_1-MLC',
    label: 'Qwen3.5 2B',
    hint: 'For weaker graphics cards. Its word help is often wrong.',
    downloadBytes: 1_080_000_000,
    vramMb: 2245,
    cardGb: 4,
    weightsUrl:
      'https://huggingface.co/mlc-ai/Qwen3.5-2B-q4f16_1-MLC/resolve/dd74e9c8a20c4546df85c844103bff87b6dcacad/',
    lib: {
      file: 'Qwen3.5-2B-q4f16_1_cs1k-webgpu-readdial1.wasm',
      sha256: '05cd8cfe5a601553afb9dc0b3133c355f7025260244c9c494165707d31f94867',
    },
    skipThinking: true,
  },
] as const satisfies readonly LocalModel[];

/**
 * Models that are only measured, not offered to readers: their libraries are
 * only in the eval build (scripts/build-eval.ts). A good one moves up.
 *
 * Gemma 4 E2B was offered until 2026-12-12: it explains phrases as well as
 * Qwen3.5 4B but writes odder Dutch, is slower, downloads more (2.8 GB) and
 * saves only about 0.5 GB of graphics memory, so it suited no computer better.
 *
 * Measured on 2026-12-10 and not good enough: Qwen3 4B simplifies little and
 * gets digits wrong ("1979" became "979").
 * Ministral: garbled with WebLLM 0.2.89 (digits go missing). Worth another try
 * with a newer version, since Dutch is one of its official languages.
 */
export const CANDIDATE_MODELS = [
  {
    id: 'gemma-4-E2B-it-q4f16_1-MLC',
    label: 'Gemma 4 E2B',
    hint: 'Needs a little less memory, but writes odd sentences now and then.',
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
    id: 'Qwen3-4B-q4f16_1-MLC',
    label: 'Qwen3 4B',
    hint: '',
    downloadBytes: 2_280_000_000,
    vramMb: 3432,
    weightsUrl:
      'https://huggingface.co/mlc-ai/Qwen3-4B-q4f16_1-MLC/resolve/a5c9fab855e3ccbdfed2e7e69683d75f30332161/',
    lib: {
      file: 'Qwen3-4B-q4f16_1_cs1k-webgpu.wasm',
      sha256: '2afc399ed01d8ae641beac0528567c8ce22e8c9c7203ba0827c44e13c62be99c',
    },
    skipThinking: true,
  },
  {
    id: 'Ministral-3-3B-Instruct-2512-BF16-q4f16_1-MLC',
    label: 'Ministral 3 3B',
    hint: '',
    downloadBytes: 1_950_000_000,
    vramMb: 2864,
    weightsUrl:
      'https://huggingface.co/mlc-ai/Ministral-3-3B-Instruct-2512-BF16-q4f16_1-MLC/resolve/eebad8da4ac64947d8dc9507007fc0279bf52454/',
    lib: {
      file: 'Ministral-3-3B-Instruct-2512-BF16-q4f16_1_cs1k-webgpu.wasm',
      sha256: 'ed55eaecbda031353b73b67497546aaf3a395a58efd41aea2398634c4501b975',
    },
    skipThinking: false,
  },
] as const satisfies readonly LocalModel[];

export const ALL_LOCAL_MODELS = [...LOCAL_MODELS, ...CANDIDATE_MODELS];

export type LocalModelId = (typeof ALL_LOCAL_MODELS)[number]['id'];

/** Whether readers can choose this model. */
export function isLocalModelId(value: unknown): value is LocalModelId {
  return LOCAL_MODELS.some((model) => model.id === value);
}

export function getLocalModel(id: LocalModelId): LocalModel {
  const model = ALL_LOCAL_MODELS.find((candidate) => candidate.id === id);
  if (!model) throw new Error(`Unknown local model: ${id}`);
  return model;
}

/** "1.1 GB" */
export function formatGigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/**
 * A rough download time in whole minutes: on a fast home connection
 * (100 Mbit/s) and on a slow one (20 Mbit/s).
 */
export function downloadMinutes(bytes: number): { fast: number; slow: number } {
  const minutesAt = (megabits: number) => (bytes * 8) / (megabits * 1e6) / 60;
  return { fast: Math.max(1, Math.round(minutesAt(100))), slow: Math.max(1, Math.ceil(minutesAt(20))) };
}
