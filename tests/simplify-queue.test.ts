import { describe, expect, it } from 'vitest';
import { BudgetError } from '@/lib/budget/guard';
import { ProviderError } from '@/lib/providers/types';
import {
  describeSimplifyError,
  readingOrder,
  simplifiableIndices,
  startSimplifyQueue,
  type ParagraphState,
} from '@/lib/simplify/queue';

/** A run function whose calls the test resolves or rejects by hand. */
function controllableRun() {
  const calls: { text: string; resolve: (v: string) => void; reject: (e: unknown) => void; signal: AbortSignal }[] = [];
  const run = (text: string, signal: AbortSignal) =>
    new Promise<string>((resolve, reject) => calls.push({ text, resolve, reject, signal }));
  return { run, calls };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function recorder() {
  const states = new Map<number, ParagraphState>();
  return { states, onChange: (index: number, state: ParagraphState) => states.set(index, state) };
}

const texts = ['Kop', 'Een.', 'Twee.', 'Drie.', 'Vier.'];

describe('startSimplifyQueue', () => {
  it('runs at most two at a time, in reading order', async () => {
    const { run, calls } = controllableRun();
    const { states, onChange } = recorder();
    startSimplifyQueue({ texts, indices: [1, 2, 3, 4], run, onChange });

    expect(calls.map((c) => c.text)).toEqual(['Een.', 'Twee.']);
    expect(states.get(1)).toEqual({ status: 'working' });
    expect(states.get(3)).toEqual({ status: 'waiting' });
    expect(states.has(0)).toBe(false);

    calls[0]?.resolve('Een!');
    await flush();
    expect(states.get(1)).toEqual({ status: 'done', text: 'Een!' });
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'Twee.', 'Drie.']);
  });

  it('marks one failed paragraph and keeps going', async () => {
    const { run, calls } = controllableRun();
    const { states, onChange } = recorder();
    startSimplifyQueue({ texts, indices: [1, 2, 3], run, onChange });

    calls[0]?.reject(new ProviderError('timeout', 'slow'));
    await flush();
    expect(states.get(1)).toMatchObject({ status: 'error' });
    expect(calls).toHaveLength(3);
  });

  it('stops the rest when the budget is used up, and can try them again', async () => {
    const { run, calls } = controllableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({ texts, indices: [1, 2, 3, 4], run, onChange });

    calls[0]?.reject(new BudgetError('budget', 'Budget used up.'));
    await flush();
    expect(states.get(1)).toEqual({ status: 'error', message: 'Budget used up.' });
    expect(states.get(3)).toEqual({ status: 'error', message: 'Budget used up.' });
    expect(states.get(4)).toEqual({ status: 'error', message: 'Budget used up.' });
    expect(calls).toHaveLength(2); // nothing new was sent

    calls[1]?.resolve('Twee!');
    await flush();
    queue.retryFailed();
    expect(calls.slice(2).map((c) => c.text)).toEqual(['Een.', 'Drie.']);
    expect(states.get(4)).toEqual({ status: 'waiting' });
  });

  it('retries a single paragraph only when it failed', async () => {
    const { run, calls } = controllableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({ texts, indices: [1], run, onChange });

    queue.retry(1); // still working: ignored
    expect(calls).toHaveLength(1);

    calls[0]?.reject(new ProviderError('rate-limit', 'busy'));
    await flush();
    queue.retry(1);
    expect(calls).toHaveLength(2);
    calls[1]?.resolve('Een!');
    await flush();
    expect(states.get(1)).toEqual({ status: 'done', text: 'Een!' });
  });

  it('ignores everything after cancel and aborts the requests', async () => {
    const { run, calls } = controllableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({ texts, indices: [1, 2, 3], run, onChange });

    queue.cancel();
    expect(calls[0]?.signal.aborted).toBe(true);
    calls[0]?.resolve('Een!');
    calls[1]?.reject(new ProviderError('aborted', 'cancelled'));
    await flush();
    expect(states.get(1)).toEqual({ status: 'working' });
    expect(calls).toHaveLength(2);
  });
});

describe('reading order', () => {
  it('puts the paragraphs on screen first, then the ones below, then the ones above', () => {
    expect(readingOrder([1, 2, 3, 4, 5, 6, 7], [5, 4])).toEqual([4, 5, 6, 7, 1, 2, 3]);
  });

  it('keeps the order when nothing waiting is on screen', () => {
    expect(readingOrder([3, 4, 5], [])).toEqual([3, 4, 5]);
    expect(readingOrder([3, 4, 5], [1, 2])).toEqual([3, 4, 5]);
  });

  it('sends the paragraphs on screen next, leaving those already on their way', async () => {
    const { run, calls } = controllableRun();
    const { onChange } = recorder();
    const many = ['Kop', 'Een.', 'Twee.', 'Drie.', 'Vier.', 'Vijf.', 'Zes.'];
    const queue = startSimplifyQueue({ texts: many, indices: [1, 2, 3, 4, 5, 6], run, onChange });
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'Twee.']);

    // The reader scrolled to paragraphs 5 and 6 (and 1, already on its way).
    queue.prioritize([1, 5, 6]);
    calls[0]?.resolve('Een!');
    calls[1]?.resolve('Twee!');
    await flush();
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'Twee.', 'Vijf.', 'Zes.']);

    calls[2]?.resolve('Vijf!');
    calls[3]?.resolve('Zes!');
    await flush();
    expect(calls.map((c) => c.text).slice(4)).toEqual(['Drie.', 'Vier.']);
  });
});

describe('simplifiableIndices', () => {
  const paragraph = { kind: 'paragraph', text: 'De gemeente sluit de weg af.' };
  const heading = { kind: 'heading', text: 'Werk aan de weg' };

  it('takes paragraphs only, up to the per-page limit', () => {
    const blocks = [heading, paragraph, paragraph, heading, paragraph];
    expect(simplifiableIndices(blocks, 10)).toEqual([1, 2, 4]);
    expect(simplifiableIndices(blocks, 2)).toEqual([1, 2]);
  });

  it('leaves out sentences too short to need it, without counting them', () => {
    const blocks = [paragraph, { kind: 'paragraph', text: 'U hoeft niet.' }, paragraph];
    expect(simplifiableIndices(blocks, 2)).toEqual([0, 2]);
  });
});

describe('describeSimplifyError', () => {
  it('stops everything for budget, key and model problems', () => {
    expect(describeSimplifyError(new BudgetError('budget', 'x'))?.stopAll).toBe(true);
    expect(describeSimplifyError(new ProviderError('auth', 'x'))?.stopAll).toBe(true);
    expect(describeSimplifyError(new ProviderError('bad-request', 'x'))?.stopAll).toBe(true);
  });

  it('stops the rest on a rate limit instead of sending more', () => {
    expect(describeSimplifyError(new ProviderError('rate-limit', 'x'))?.stopAll).toBe(true);
  });

  it('keeps going for problems of one paragraph', () => {
    expect(describeSimplifyError(new ProviderError('unavailable', 'x'))?.stopAll).toBe(false);
    const tooLong = describeSimplifyError(new BudgetError('too-long', 'This text is 2400 characters.'));
    expect(tooLong?.stopAll).toBe(false);
    expect(tooLong?.message).toContain('Max characters per request');
  });

  it('ignores cancelled requests', () => {
    expect(describeSimplifyError(new ProviderError('aborted', 'x'))).toBeNull();
  });
});

describe('streaming', () => {
  it('reports the text so far while a paragraph is being written', async () => {
    const seen: ParagraphState[] = [];
    startSimplifyQueue({
      texts: ['a'],
      indices: [0],
      run: async (_text, _signal, onText) => {
        onText('Hal');
        return 'Hallo';
      },
      onChange: (_index, state) => seen.push(state),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([
      { status: 'waiting' },
      { status: 'working' },
      { status: 'working', text: 'Hal' },
      { status: 'done', text: 'Hallo' },
    ]);
  });
});

describe('paragraphs the reader asks for', () => {
  const eight = ['Een.', 'Twee.', 'Drie.', 'Vier.', 'Vijf.', 'Zes.', 'Zeven.', 'Acht.'];

  it('take one request more than usual at most, however fast the clicks come', async () => {
    const { run, calls } = controllableRun();
    const queue = startSimplifyQueue({ texts: eight, indices: [0, 1, 2, 3, 4, 5, 6, 7], run, onChange: () => {} });
    for (const index of [4, 5, 6, 7]) queue.startNow(index);
    queue.add(8, 'De titel.');
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'Twee.', 'Vijf.']);

    // The next to start are the ones asked for, in the order of the clicks.
    for (const [finished, expected] of ['Zes.', 'Zeven.', 'Acht.', 'De titel.'].entries()) {
      calls[finished]?.resolve('klaar');
      await flush();
      expect(calls.at(-1)?.text).toBe(expected);
      expect(calls.length - (finished + 1)).toBe(3);
    }
    // The rest of the page goes on at the usual two at a time.
    calls[4]?.resolve('klaar');
    await flush();
    expect(calls).toHaveLength(7);
    calls[5]?.resolve('klaar');
    await flush();
    expect(calls.at(-1)?.text).toBe('Drie.');
  });

  it('go first also when the paragraphs on screen change', async () => {
    const { run, calls } = controllableRun();
    const queue = startSimplifyQueue({ texts: eight, indices: [0, 1, 2, 3, 4, 5, 6, 7], run, onChange: () => {} });
    queue.startNow(6);
    queue.startNow(7);
    queue.prioritize([2, 3]);
    calls[0]?.resolve('klaar');
    await flush();
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'Twee.', 'Zeven.', 'Acht.']);
  });
});

describe('add', () => {
  it('starts a picked text at once and lets it be tried again', async () => {
    const { run, calls } = controllableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({ texts: ['Een.', 'Twee.'], indices: [0, 1], concurrency: 1, run, onChange });
    queue.add(2, 'De titel.');
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'De titel.']);
    // Already on its way: a second click sends nothing.
    queue.add(2, 'De titel.');
    expect(calls).toHaveLength(2);

    calls[1]?.reject(new ProviderError('timeout', 'slow'));
    await flush();
    expect(states.get(2)).toMatchObject({ status: 'error' });
    // Nothing else waits for it: "Twee." still waits for "Een.".
    expect(calls).toHaveLength(2);

    calls[0]?.resolve('Een!');
    await flush();
    queue.retry(2);
    calls[1 + 1]?.resolve('Twee!');
    await flush();
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'De titel.', 'Twee.', 'De titel.']);
    calls[3]?.resolve('De titel!');
    await flush();
    expect(states.get(2)).toEqual({ status: 'done', text: 'De titel!' });
  });

  it('does nothing after the queue was cancelled', () => {
    const { run, calls } = controllableRun();
    const queue = startSimplifyQueue({ texts: [], indices: [], run, onChange: () => {} });
    queue.cancel();
    queue.add(0, 'De titel.');
    expect(calls).toHaveLength(0);
  });
});

describe('pause and resume', () => {
  /** Like controllableRun, but a stopped request fails at once, as the real providers do. */
  function stoppableRun() {
    const calls: { text: string; priority: string; resolve: (v: string) => void; signal: AbortSignal }[] = [];
    const run = (text: string, signal: AbortSignal, _onText: (text: string) => void, priority: string) =>
      new Promise<string>((resolve, reject) => {
        calls.push({ text, priority, resolve, signal });
        signal.addEventListener('abort', () => reject(new ProviderError('aborted', 'stopped')), { once: true });
      });
    return { run, calls };
  }

  it('stops the paragraphs being simplified, starts no others, and goes on in the same order', async () => {
    const { run, calls } = stoppableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({ texts, indices: [1, 2, 3, 4], run, onChange });
    calls[0]?.resolve('Een!');
    await flush();
    expect(calls.map((c) => c.text)).toEqual(['Een.', 'Twee.', 'Drie.']);

    queue.pause();
    await flush();
    expect(calls[1]?.signal.aborted).toBe(true);
    expect(calls[2]?.signal.aborted).toBe(true);
    expect(calls).toHaveLength(3);
    expect(states.get(1)).toEqual({ status: 'done', text: 'Een!' });
    expect(states.get(2)).toEqual({ status: 'waiting' });
    expect(states.get(3)).toEqual({ status: 'waiting' });
    expect(states.get(4)).toEqual({ status: 'waiting' });

    queue.resume();
    await flush();
    expect(calls.slice(3).map((c) => c.text)).toEqual(['Twee.', 'Drie.']);
  });

  it('still simplifies a paragraph the reader asks for, and only that one', async () => {
    const { run, calls } = stoppableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({ texts, indices: [1, 2, 3, 4], run, onChange });
    queue.pause();
    await flush();

    queue.startNow(4);
    await flush();
    expect(calls.at(-1)).toMatchObject({ text: 'Vier.', priority: 'user' });
    calls.at(-1)?.resolve('Vier!');
    await flush();
    expect(states.get(4)).toEqual({ status: 'done', text: 'Vier!' });
    expect(calls.filter((c) => !c.signal.aborted && c.text !== 'Vier.')).toHaveLength(0);
  });

  it('leaves running what the reader asked for', async () => {
    const { run, calls } = stoppableRun();
    const { onChange } = recorder();
    const queue = startSimplifyQueue({ texts, indices: [1, 2, 3], run, onChange, concurrency: 1 });
    queue.startNow(3);
    await flush();
    const asked = calls.find((c) => c.text === 'Drie.');
    queue.pause();
    expect(asked?.signal.aborted).toBe(false);
    expect(calls.find((c) => c.text === 'Een.')?.signal.aborted).toBe(true);
  });

  it('does not show half an answer that arrives after the pause', async () => {
    const { run, calls } = controllableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({ texts, indices: [1], run, onChange });
    queue.pause();
    calls[0]?.resolve('Ee');
    await flush();
    expect(states.get(1)).toEqual({ status: 'waiting' });
  });

  it('can start paused', () => {
    const { run, calls } = stoppableRun();
    const { states, onChange } = recorder();
    startSimplifyQueue({ texts, indices: [1, 2], run, onChange, paused: true });
    expect(calls).toHaveLength(0);
    expect(states.get(1)).toEqual({ status: 'waiting' });
  });

  it('runs a paragraph the reader tries again while paused', async () => {
    let fail = true;
    const { run, calls } = stoppableRun();
    const { states, onChange } = recorder();
    const queue = startSimplifyQueue({
      texts,
      indices: [2],
      onChange,
      paused: true,
      run: (text, signal, onText, priority) => {
        if (!fail) return run(text, signal, onText, priority);
        fail = false;
        return Promise.reject(new ProviderError('timeout', 'slow'));
      },
    });
    queue.startNow(2);
    await flush();
    expect(states.get(2)).toMatchObject({ status: 'error' });

    queue.retry(2);
    await flush();
    expect(calls.at(-1)).toMatchObject({ text: 'Twee.', priority: 'user' });
  });
});
