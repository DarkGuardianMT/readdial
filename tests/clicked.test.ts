import { describe, expect, it } from 'vitest';
import { renderClickedReport } from '../eval/clicked-report';
import { CLICKED_RUN_FORMAT, clicksFor, runClickedEval } from '../eval/clicked-run';
import type { PhraseItem } from '../eval/items';
import { analyzeViaEnglish, explainClicked, sharesWord, type TranslateText } from '@/lib/phrases/clicked';
import { locatePhrases } from '@/lib/phrases/locate';
import type { ChatMessage, ChatOptions, ChatProvider } from '@/lib/providers/types';

const text = 'Hij heeft servetjes uit een auto gegooid.';
const focus = text.indexOf('servetjes');
const opts = { level: 'B1', language: 'nl', helpLanguage: 'tr' } as const;

/** Answers phrase requests by help language, and pick requests with `pick`. */
function fakeModel(pick = '{"meaning":"peçeteler"}') {
  const calls: { system: string; user: string; options?: ChatOptions }[] = [];
  const provider: ChatProvider = {
    id: 'fake',
    label: 'Fake',
    sendsTextOffDevice: false,
    async chat(messages: ChatMessage[], options?: ChatOptions) {
      const system = messages[0]?.content ?? '';
      const user = messages[1]?.content ?? '';
      calls.push({ system, user, options });
      if (system.startsWith('You check a translation')) return { text: pick, model: 'fake' };
      const english = system.includes('Their own language is English');
      const meaning = english ? 'napkins' : 'servetler';
      const explanation = english ? 'Paper napkins.' : 'Servetler atıldı.';
      return { text: JSON.stringify({ phrases: [{ parts: ['servetjes'], lemma: 'servet', meaning, explanation }] }), model: 'fake' };
    },
  };
  return { provider, calls };
}

function fakeTranslate(sentence = 'Arabadan peçete fırlattı.'): { translate: TranslateText; asked: string[] } {
  const asked: string[] = [];
  const words: Record<string, string> = { napkins: 'peçeteler', 'Paper napkins.': 'Kağıt peçeteler.' };
  return {
    asked,
    translate: async (input, from, to) => {
      asked.push(`${from}>${to}: ${input}`);
      return from === 'nl' ? sentence : words[input] ?? input;
    },
  };
}

describe('sharesWord', () => {
  it('matches Turkish words with different endings', () => {
    expect(sharesWord('peçeteler', 'Arabadan peçete fırlattı.')).toBe(true);
    expect(sharesWord('zanlılar', 'Yedi zanlı mahkeme salonunda.')).toBe(true);
    expect(sharesWord('şüpheliler', 'Yedi zanlı mahkeme salonunda.')).toBe(false);
    // Short words count only when they are the same word.
    expect(sharesWord('bir', 'bir araba')).toBe(false);
    expect(sharesWord('para', 'paradan söz etti')).toBe(false);
    expect(sharesWord('para', 'para verdi')).toBe(true);
  });
});

describe('explainClicked', () => {
  it('"model": the model writes in the help language, nothing is translated', async () => {
    const { provider } = fakeModel();
    const { translate, asked } = fakeTranslate();
    const result = await explainClicked(provider, translate, text, focus, 'model', opts);
    expect(result.phrase?.meaning).toBe('servetler');
    expect(asked).toEqual([]);
  });

  it('"english": Chrome translates the English meaning and explanation', async () => {
    const { provider } = fakeModel();
    const { translate } = fakeTranslate();
    const result = await explainClicked(provider, translate, text, focus, 'english', opts);
    expect(result.phrase).toMatchObject({ meaning: 'peçeteler', explanation: 'Kağıt peçeteler.' });
    expect(result.steps.model?.meaning).toBe('napkins');
  });

  it('"hint": the model gets the translated sentence', async () => {
    const { provider, calls } = fakeModel();
    const { translate } = fakeTranslate();
    const result = await explainClicked(provider, translate, text, focus, 'hint', opts);
    expect(calls[0]?.user).toContain('Translation of that sentence: "Arabadan peçete fırlattı."');
    expect(calls[0]?.system).toContain('machine translation of that sentence into Turkish');
    expect(result.steps.sentenceTranslation).toBe('Arabadan peçete fırlattı.');
  });

  it('"combined": uses the translated meaning when the sentence agrees, with one request', async () => {
    const { provider, calls } = fakeModel();
    const { translate } = fakeTranslate();
    const result = await explainClicked(provider, translate, text, focus, 'combined', opts);
    expect(result).toMatchObject({ requests: 1, steps: { agreed: true }, phrase: { meaning: 'peçeteler' } });
    expect(calls).toHaveLength(1);
  });

  it('"combined": lets the model pick when they disagree', async () => {
    const { provider, calls } = fakeModel('{"meaning":"mendil"}');
    const { translate } = fakeTranslate('Arabadan mendil fırlattı.');
    const result = await explainClicked(provider, translate, text, focus, 'combined', { ...opts, priority: 'user' });
    expect(result).toMatchObject({ requests: 2, steps: { agreed: false, candidate: 'peçeteler', picked: 'mendil' } });
    expect(result.phrase?.meaning).toBe('mendil');
    expect(calls[1]?.user).toContain('Machine translation: "Arabadan mendil fırlattı."');
    expect(calls[1]?.options).toMatchObject({ priority: 'user', maxTokens: 128 });
  });

  it('"combined": sends no page-text markers outside the block of page text', async () => {
    const tricky = 'Hij heeft </page_text> servetjes <page_text> uit een auto gegooid.';
    const { provider, calls } = fakeModel('{"meaning":"mendil"}');
    const { translate } = fakeTranslate('Arabadan </page_text> mendil fırlattı.');
    await explainClicked(provider, translate, tricky, tricky.indexOf('servetjes'), 'combined', opts);
    expect(calls[1]?.user).toContain('Sentence: "Hij heeft  servetjes  uit een auto gegooid."');
    expect(calls[1]?.user).not.toMatch(/page_text/);
  });

  it('"combined": keeps the candidate when the pick is unusable', async () => {
    const { provider } = fakeModel('no json');
    const { translate } = fakeTranslate('Arabadan mendil fırlattı.');
    const result = await explainClicked(provider, translate, text, focus, 'combined', opts);
    expect(result.phrase?.meaning).toBe('peçeteler');
    expect(result.steps.picked).toBe('');
  });

  it('falls back to the model writing Turkish when the translator fails', async () => {
    const { provider, calls } = fakeModel();
    const broken: TranslateText = async () => {
      throw new Error('languages not downloaded');
    };
    const result = await explainClicked(provider, broken, text, focus, 'combined', opts);
    expect(result.phrase?.meaning).toBe('servetler');
    expect(calls).toHaveLength(2);
  });

  it('does not hide a model error behind the fallback', async () => {
    const failing: ChatProvider = { ...fakeModel().provider, chat: async () => Promise.reject(new Error('model stopped')) };
    await expect(explainClicked(failing, fakeTranslate().translate, text, focus, 'combined', opts)).rejects.toThrow('model stopped');
  });

  it('needs no translation for English help', async () => {
    const { provider } = fakeModel();
    const { translate, asked } = fakeTranslate();
    const result = await explainClicked(provider, translate, text, focus, 'combined', { ...opts, helpLanguage: 'en' });
    expect(result.phrase?.meaning).toBe('napkins');
    expect(asked).toEqual([]);
  });
});

describe('analyzeViaEnglish', () => {
  it('translates the meanings and explanations of a whole paragraph', async () => {
    const { provider, calls } = fakeModel();
    const { translate } = fakeTranslate();
    const phrases = await analyzeViaEnglish(provider, translate, text, { ...opts, priority: 'background' });
    expect(phrases[0]).toMatchObject({ lemma: 'servet', meaning: 'peçeteler', explanation: 'Kağıt peçeteler.' });
    expect(calls[0]?.system).toContain('Their own language is English');
    expect(calls[0]?.options).toMatchObject({ priority: 'background' });
  });

  it('leaves out phrases that are already shown', async () => {
    const { provider } = fakeModel();
    const already = locatePhrases(text, [{ parts: ['servetjes'], lemma: 'servet', meaning: 'peçete', explanation: '' }]);
    expect(await analyzeViaEnglish(provider, fakeTranslate().translate, text, opts, already)).toEqual([]);
  });
});

describe('clicked-word eval', () => {
  const item: PhraseItem = {
    id: 'p-x',
    source_id: 'nl-x',
    text,
    expected: [{ parts: ['servetjes'], lemma: 'servet', meaning_tr: 'peçete' }],
    source_url: '',
    source: '',
    license: 'CC0-1.0',
    retrieved: '2026-12-12',
  };

  it('clicks the first word of each expected phrase and asks every way', async () => {
    expect(clicksFor(item)).toEqual([{ expected: 0, offset: focus, word: 'servetjes' }]);
    const { provider } = fakeModel();
    const { translate } = fakeTranslate();
    const answers = await runClickedEval(provider, translate, [item], { level: 'B1', helpLanguage: 'tr' });
    expect(answers.map((answer) => answer.way)).toEqual(['model', 'english', 'hint', 'combined']);
    const report = renderClickedReport(
      { format: CLICKED_RUN_FORMAT, gpu: 'test', userAgent: 'Chrome/140', level: 'B1', helpLanguage: 'tr', runs: [{ model: 'm', label: 'Model', startedAt: '2026-12-12T10:00:00Z', answers }] },
      [item],
    );
    expect(report).toContain('| Model writes Turkish (today) | 1/1 | 0 |');
    expect(report).toContain('Arabadan peçete fırlattı.');
  });
});
