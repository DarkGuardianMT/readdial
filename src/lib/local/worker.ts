// Runs the local model in its own thread, so the panel stays responsive while
// the model writes. Only this file imports WebLLM. The panel stops a download
// or frees the graphics memory by ending the worker.

import { MLCEngine, hasModelInCache, type AppConfig } from '@mlc-ai/web-llm';
import { describeLocalError } from './errors';
import { ALL_LOCAL_MODELS, getLocalModel, type LocalModel } from './models';
import type { WorkerRequest, WorkerResponse } from './protocol';
import { stripThinking } from './text';

/** Text and answer together, in tokens. A long paragraph needs about 2 000. */
const CONTEXT_TOKENS = 4096;
/** The panel redraws at most this often while text arrives. */
const TEXT_INTERVAL_MS = 80;

const scope = self as unknown as {
  postMessage(message: WorkerResponse): void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

const appConfig: AppConfig = {
  model_list: ALL_LOCAL_MODELS.map((model) => ({
    model_id: model.id,
    model: model.weightsUrl,
    // A path, not a web address: the file inside the extension.
    model_lib: `/model-libs/${model.lib.file}`,
    required_features: ['shader-f16'],
    overrides: {
      context_window_size: CONTEXT_TOKENS,
      ...(model.id.startsWith('Qwen3.5')
        ? { max_history_size: 1, conv_config: { stop_token_ids: [248046, 248044] } }
        : {}),
    },
    ...(model.id.startsWith('gemma-4') ? { model_manifest: 'mlc-model-manifest.json' } : {}),
  })),
};

let engine: MLCEngine | null = null;
let loaded: LocalModel | null = null;

async function load({ model, allowDownload }: Extract<WorkerRequest, { type: 'load' }>): Promise<void> {
  try {
    const cached = await hasModelInCache(model, appConfig);
    if (!cached && !allowDownload) {
      scope.postMessage({ type: 'load-error', kind: 'model-missing', message: '' });
      return;
    }
    engine = new MLCEngine({
      appConfig,
      logLevel: 'WARN',
      initProgressCallback: ({ progress, text }) => {
        // WebLLM counts to 100% twice: first the download, then loading it
        // from disk into graphics memory.
        const downloading = !cached && !/^(Loading|Finish)/.test(text);
        scope.postMessage({ type: 'progress', phase: downloading ? 'downloading' : 'loading', progress });
      },
    });
    await engine.reload(model);
    loaded = getLocalModel(model);
    scope.postMessage({ type: 'progress', phase: 'preparing', progress: 1 });
    await warmUp(engine);
    scope.postMessage({ type: 'loaded', gpu: await engine.getGPUVendor() });
  } catch (error) {
    const described = describeLocalError(error);
    // While reading nothing is downloaded on purpose, so a network error means
    // some of the model's smaller files are missing and could not be fetched.
    if (!allowDownload && described.kind === 'network') {
      scope.postMessage({
        type: 'load-error',
        kind: 'model-missing',
        message: 'Some of its files are missing and could not be downloaded without internet.',
      });
    } else {
      scope.postMessage({ type: 'load-error', ...described });
    }
  }
}

/**
 * WebLLM has most of the model's GPU programs compiled only when they are first
 * used, one after another. That took about 30 seconds on an RTX 4050 whenever
 * the browser had no compiled copy on disk. Doing it here, with a tiny request,
 * gives the wait its own message instead of a first paragraph that looks stuck.
 */
async function warmUp(target: MLCEngine): Promise<void> {
  await target.chat.completions.create({ messages: [{ role: 'user', content: 'Hallo' }], max_tokens: 2 });
}

async function chat(request: Extract<WorkerRequest, { type: 'chat' }>): Promise<void> {
  const { id } = request;
  try {
    if (!engine || !loaded) throw new Error('The model is not loaded.');
    const chunks = await engine.chat.completions.create({
      messages: request.messages,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: request.maxTokens,
      temperature: request.temperature,
      // WebLLM fails on `json_object` without a schema.
      ...(request.jsonSchema
        ? { response_format: { type: 'json_object' as const, schema: request.jsonSchema } }
        : {}),
      ...(loaded.skipThinking ? { extra_body: { enable_thinking: false } } : {}),
    });

    let text = '';
    let finishReason = 'stop';
    let sentAt = 0;
    let done: Pick<Extract<WorkerResponse, { type: 'done' }>, 'usage' | 'speed'> = {};
    for await (const chunk of chunks) {
      const choice = chunk.choices[0];
      text += choice?.delta.content ?? '';
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      if (chunk.usage) {
        done = {
          usage: { inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens, costUsd: 0 },
          speed: {
            firstTokenSeconds: chunk.usage.extra.time_to_first_token_s,
            tokensPerSecond: chunk.usage.extra.decode_tokens_per_s,
          },
        };
      }
      const now = performance.now();
      if (now - sentAt >= TEXT_INTERVAL_MS) {
        sentAt = now;
        const shown = stripThinking(text);
        scope.postMessage(shown ? { type: 'text', id, text: shown } : { type: 'alive', id });
      }
    }
    scope.postMessage({ type: 'done', id, text: stripThinking(text).trim(), finishReason, ...done });
  } catch (error) {
    scope.postMessage({ type: 'chat-error', id, ...describeLocalError(error) });
  }
}

scope.onmessage = ({ data }) => {
  switch (data.type) {
    case 'load':
      void load(data);
      break;
    case 'chat':
      void chat(data);
      break;
    case 'interrupt':
      void engine?.interruptGenerate();
      break;
  }
};
