import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProviderError, type ChatProvider } from '@/lib/providers/types';
import { loadPhraseItems, loadSplit } from '../eval/data';
import { writeLocalReports } from '../eval/local-report';
import { LOCAL_RUN_FORMAT, parseLocalRunFile, runLocalEval, type LocalRunFile } from '../eval/local-run';
import { median } from '../eval/median';
import { translatePhrases } from '../eval/translation';

const paragraphs = loadSplit('dev').slice(0, 2);
const sentences = loadPhraseItems().slice(0, 1);
const options = { level: 'B1', helpLanguage: 'tr' } as const;

/** Echoes paragraphs and answers sentences with the expected phrases. */
function fakeProvider(chat?: ChatProvider['chat']): ChatProvider {
  return {
    id: 'webllm',
    label: 'Fake',
    sendsTextOffDevice: false,
    chat:
      chat ??
      (async (messages, chatOptions) => {
        const text = messages.at(-1)?.content ?? '';
        const phrases = sentences[0]?.expected.map((e) => ({ ...e, meaning: e.meaning_tr, explanation: '' }));
        return {
          text: chatOptions?.jsonSchema ? JSON.stringify({ phrases }) : text,
          model: 'fake',
          finishReason: 'stop',
          usage: { inputTokens: 10, outputTokens: 5, costUsd: 0 },
          speed: { firstTokenSeconds: 0.5, tokensPerSecond: 40 },
        };
      }),
  };
}

describe('runLocalEval', () => {
  it('records every answer with its speed', async () => {
    const onProgress = vi.fn();
    const result = await runLocalEval(fakeProvider(), { paragraphs, sentences }, { ...options, onProgress });
    expect(result.simplify.map((answer) => answer.output)).toEqual(paragraphs.map((item) => item.text));
    expect(result.simplify[0]).toMatchObject({ id: paragraphs[0]?.id, speed: { tokensPerSecond: 40 } });
    expect(result.phrases[0]?.phrases).toHaveLength(sentences[0]?.expected.length ?? -1);
    expect(onProgress).toHaveBeenLastCalledWith(3, 3);
  });

  it('goes on after a failed answer and keeps its speed', async () => {
    const good = fakeProvider();
    let call = 0;
    const provider = fakeProvider(async (messages, chatOptions) => {
      if (++call === 1) throw new ProviderError('device', 'lost');
      const result = await good.chat(messages, chatOptions);
      // Cut off twice: the paragraph is asked once more before it counts as failed.
      return call === 2 || call === 3 ? { ...result, finishReason: 'length' } : result;
    });
    const { simplify, phrases } = await runLocalEval(provider, { paragraphs, sentences }, options);
    expect(simplify[0]).toMatchObject({ error: expect.stringContaining('lost') });
    expect(simplify[0]?.speed).toBeUndefined();
    expect(simplify[1]).toMatchObject({ error: expect.any(String), speed: { tokensPerSecond: 40 } });
    expect(simplify[1]?.output).toBeUndefined();
    expect(phrases[0]?.error).toBeUndefined();
  });

  it('stops when asked to', async () => {
    const controller = new AbortController();
    const run = runLocalEval(fakeProvider(), { paragraphs, sentences }, {
      ...options,
      signal: controller.signal,
      onProgress: () => controller.abort(),
    });
    await expect(run).rejects.toThrow();
  });
});

describe('writeLocalReports', () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'readdial-'))));
  afterEach(() => rmSync(dir, { recursive: true }));

  async function saved(change: (file: LocalRunFile) => void = () => {}): Promise<string> {
    const answers = await runLocalEval(fakeProvider(), { paragraphs, sentences }, options);
    const file: LocalRunFile = {
      format: LOCAL_RUN_FORMAT,
      gpu: 'nvidia lovelace',
      userAgent: 'Mozilla/5.0 Chrome/156.0.0.0 Safari/537.36',
      ...options,
      promptVersion: 'v1',
      phrasePromptVersion: 'v1',
      runs: [
        {
          model: 'Qwen3.5-2B-q4f16_1-MLC',
          label: 'Qwen3.5 2B',
          startedAt: '2026-12-10T12:00:00.000Z',
          load: { loadMs: 4000, prepareMs: 1500 },
          ...answers,
        },
      ],
    };
    change(file);
    const path = join(dir, 'saved.json');
    writeFileSync(path, JSON.stringify(file));
    return path;
  }

  it('writes the same two reports as a cloud run, plus the speed', async () => {
    const reports = writeLocalReports(await saved(), dir);
    expect(reports.map((path) => basename(path))).toEqual([
      '2026-12-10-prompt-v1-dev-B1-local-qwen3.5-2b-q4f16-1-mlc.md',
      '2026-12-10-phrases-v1-B1-tr-local-qwen3.5-2b-q4f16-1-mlc.md',
    ]);
    const [simplify, phrases] = reports.map((path) => readFileSync(path, 'utf8'));
    expect(simplify).toContain('| Graphics card | nvidia lovelace |');
    expect(simplify).toContain('| Download | already on disk |');
    expect(simplify).toContain('| Tokens per second (median) | 40 |');
    expect(simplify).toContain('## Manual scoring');
    const expected = sentences[0]?.expected.length;
    expect(phrases).toContain(`Expected phrases marked with all their words: **${expected} of ${expected}**`);
  });

  it('puts the translations of expected and found phrases next to each other', async () => {
    const raw = JSON.parse(readFileSync(await saved(), 'utf8')) as LocalRunFile;
    const translation = await translatePhrases(async (text) => `<${text}>`, loadPhraseItems(), raw.runs);
    const reports = writeLocalReports(await saved((file) => (file.translation = translation)), dir);
    expect(reports).toHaveLength(3);
    const report = readFileSync(reports[2] ?? '', 'utf8');
    const lemma = sentences[0]?.expected[0]?.lemma;
    expect(report.split(`<${lemma}>`)).toHaveLength(3); // best case and real case
    expect(report).toContain('**not marked**');
  });

  it('says why there are no translations', async () => {
    const path = await saved((file) => (file.translation = { error: 'not available', ms: [], expected: [], found: [] }));
    expect(readFileSync(writeLocalReports(path, dir)[2] ?? '', 'utf8')).toContain('**No translations:** not available');
  });

  it('refuses answers to a text that has changed since', async () => {
    const path = await saved((file) => {
      const answer = file.runs[0]?.simplify[0];
      if (answer) answer.input = 'Andere tekst.';
    });
    expect(() => writeLocalReports(path, dir)).toThrow(/data has changed/);
  });

  it('refuses other files', () => {
    expect(() => parseLocalRunFile('{"runs":[]}')).toThrow(/not saved by/);
    expect(() => parseLocalRunFile('nope')).toThrow(/not JSON/);
  });
});

describe('median', () => {
  it('takes the middle, or the mean of the two middle values', () => {
    expect(median([])).toBeUndefined();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe('local runs in English and with another prompt', () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'readdial-'))));
  afterEach(() => rmSync(dir, { recursive: true }));

  it('asks in the language and with the prompt of the run, and names the reports after them', async () => {
    const english = { paragraphs: loadSplit('dev', 'en').slice(0, 2), sentences: loadPhraseItems('en').slice(0, 1) };
    const systems: string[] = [];
    const provider = fakeProvider(async (messages) => {
      systems.push(messages[0]?.content ?? '');
      return { text: messages.at(-1)?.content ?? '', model: 'fake', finishReason: 'stop' };
    });
    const answers = await runLocalEval(provider, english, { ...options, level: 'A2', language: 'en', promptVersion: 'v6', phrases: false });
    expect(answers.phrases).toEqual([]);
    expect(systems[0]).toContain('English');
    expect(systems[0]).toContain('Simplifying is not shortening');

    const file: LocalRunFile = {
      format: LOCAL_RUN_FORMAT,
      gpu: 'nvidia lovelace',
      userAgent: 'Chrome/156',
      ...options,
      promptVersion: 'v2',
      phrasePromptVersion: 'v2',
      runs: [{ model: 'Qwen3.5-4B-q4f16_1-MLC', label: 'Qwen3.5 4B', startedAt: '2026-12-18T12:00:00.000Z', language: 'en', level: 'A2', promptVersion: 'v6', load: { loadMs: 1, prepareMs: 1 }, ...answers }],
    };
    const path = join(dir, 'saved.json');
    writeFileSync(path, JSON.stringify(file));
    expect(writeLocalReports(path, dir).map((written) => basename(written))).toEqual([
      '2026-12-18-en-prompt-v6-dev-A2-local-qwen3.5-4b-q4f16-1-mlc.md',
    ]);
  });
});
