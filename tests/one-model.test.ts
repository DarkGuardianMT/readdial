// Two models on a 6 GB card froze the computer: the one in Chrome and the one
// in Ollama must never be loaded together. With Node's real Web Locks.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { claimGpu } from '@/lib/local/gpu-lock';
import { emptyOllama, unloadUsedOllamaModels, whileBuiltInModelIsOff } from '@/lib/local/one-model';
import type { GpuClaim } from '@/lib/local/engine';
import { updateSettings } from '@/lib/settings/storage';

const signal = () => new AbortController().signal;
let sendMessage: ReturnType<typeof vi.fn>;
let log: string[];
/** Ollama: how often its list of loaded models still shows the model. */
let stillThere: number;

beforeEach(() => {
  fakeBrowser.reset();
  log = [];
  stillThere = 0;
  sendMessage = vi.fn(async () => undefined);
  Object.assign(fakeBrowser.runtime as object, { sendMessage });
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const path = new URL(input).pathname;
    log.push(init?.body ? `${path} ${init.body as string}` : path);
    return new Response(JSON.stringify({ models: path === '/api/ps' && stillThere-- > 0 ? [{ name: 'qwen3.5:4b' }] : [] }));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('one model in graphics memory', () => {
  it('asks Ollama right away when the model in Chrome is not loaded', async () => {
    expect(await whileBuiltInModelIsOff('qwen3.5:4b', signal(), async () => 'Ja.')).toBe('Ja.');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('stops the model in Chrome first, and waits until the card is free', async () => {
    const claim = (await claimGpu(false, signal())) as GpuClaim;
    sendMessage.mockImplementation(async (message: { type: string }) => {
      log.push(message.type);
      void claim.release().then(() => log.push('card free'));
    });
    await whileBuiltInModelIsOff('qwen3.5:4b', signal(), async () => void log.push('asked Ollama'));
    expect(log.filter((entry) => entry !== 'card free')).toEqual(['stop', 'asked Ollama']);
  });

  it('keeps the model in Chrome from loading while Ollama answers', async () => {
    await whileBuiltInModelIsOff('qwen3.5:4b', signal(), async () => {
      expect(await claimGpu(false, signal())).toBeNull();
    });
  });

  it('gives up waiting when the request is cancelled', async () => {
    const claim = (await claimGpu(false, signal())) as GpuClaim;
    const controller = new AbortController();
    const asked = vi.fn();
    const answer = whileBuiltInModelIsOff('qwen3.5:4b', controller.signal, asked);
    setTimeout(() => controller.abort(), 20);
    await expect(answer).rejects.toMatchObject({ kind: 'aborted' });
    expect(asked).not.toHaveBeenCalled();
    await claim.release();
  });

  it('passes on what went wrong in the request itself', async () => {
    await expect(whileBuiltInModelIsOff('m', signal(), () => Promise.reject(new Error('stuk')))).rejects.toThrow('stuk');
  });

  it('unloads the model used in Ollama, once, and waits until it is gone', async () => {
    await unloadUsedOllamaModels();
    expect(log).toEqual([]); // Never used: Ollama is left alone.
    await whileBuiltInModelIsOff('qwen3.5:4b', signal(), async () => {});
    stillThere = 1;
    await unloadUsedOllamaModels();
    await unloadUsedOllamaModels();
    expect(log).toEqual(['/api/generate {"model":"qwen3.5:4b","keep_alive":0}', '/api/ps', '/api/ps']);
  });

  it('ends a request to Ollama when another provider is chosen', async () => {
    let until: AbortSignal | undefined;
    const answer = whileBuiltInModelIsOff('qwen3.5:4b', signal(), (given) => {
      until = given;
      return new Promise<void>((_, reject) => given.addEventListener('abort', () => reject(new Error('ended'))));
    });
    answer.catch(() => {});
    await vi.waitFor(() => expect(until).toBeDefined());
    await updateSettings({ provider: 'ollama', ollamaModel: 'qwen3.5:4b' });
    expect(until?.aborted).toBe(false);
    await updateSettings({ provider: 'webllm' });
    await expect(answer).rejects.toThrow('ended');
  });

  it('says so when Ollama does not tell whether the model is gone', async () => {
    await whileBuiltInModelIsOff('qwen3.5:4b', signal(), async () => {});
    vi.stubGlobal('fetch', async () => new Response('', { status: 403 }));
    await expect(emptyOllama()).rejects.toMatchObject({ kind: 'device' });
    vi.stubGlobal('fetch', async () => {
      throw new DOMException('slow', 'TimeoutError');
    });
    await expect(emptyOllama()).rejects.toMatchObject({ kind: 'device' });
  });

  it('does not unload it while an answer is on its way', async () => {
    let finish = () => {};
    const answer = whileBuiltInModelIsOff('qwen3.5:4b', signal(), () => new Promise<void>((resolve) => (finish = resolve)));
    await vi.waitFor(async () => expect((await navigator.locks.query()).held).toHaveLength(1));
    const unloading = unloadUsedOllamaModels();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(log).toEqual([]);
    finish();
    await Promise.all([answer, unloading]);
    expect(log[0]).toContain('keep_alive');
  });
});
