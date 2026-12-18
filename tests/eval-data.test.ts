// Guards the evaluation sets themselves: shape, licenses, no overlap between splits.
import { describe, expect, it } from 'vitest';
import { loadPhraseItems, loadSplit, TAGS } from '../eval/data';
import { checkLanguage } from '../eval/checks';
import { guessLanguage } from '../src/lib/extract/language';
import { findParts, tokenize } from '../src/lib/phrases/locate';

const dev = loadSplit('dev');
const test = loadSplit('test');
const all = [...dev, ...test];

describe('evaluation data', () => {
  it('has the agreed size', () => {
    expect(dev).toHaveLength(23);
    expect(test).toHaveLength(8);
  });

  it('has unique ids and no paragraph in both splits', () => {
    expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
    expect(new Set(all.map((item) => item.text)).size).toBe(all.length);
  });

  it('records source and license for every paragraph', () => {
    for (const item of all) {
      expect(item.source_url).toMatch(/^https:\/\//);
      expect(['CC0-1.0', 'CC-BY-SA-4.0']).toContain(item.license);
      if (item.license === 'CC-BY-SA-4.0') expect(item.source_url).toMatch(/oldid=\d+$/);
      expect(item.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('uses only known tags', () => {
    for (const item of all) {
      expect(item.tags.length).toBeGreaterThan(0);
      for (const tag of item.tags) expect(TAGS).toContain(tag);
    }
  });

  it('is recognised as Dutch by the language check', () => {
    for (const item of all) expect(checkLanguage(item.text).looksDutch, item.id).toBe(true);
  });
});

describe('English evaluation data', () => {
  const enDev = loadSplit('dev', 'en');
  const enTest = loadSplit('test', 'en');
  const enAll = [...enDev, ...enTest];
  const sentences = loadPhraseItems('en');

  it('has the agreed size', () => {
    expect(enDev).toHaveLength(23);
    expect(enTest).toHaveLength(8);
    expect(sentences).toHaveLength(15);
    expect(sentences.flatMap((item) => item.expected)).toHaveLength(18);
  });

  it('has unique en- ids and no paragraph in both splits', () => {
    for (const item of enAll) expect(item.id).toMatch(/^en-\d{3}$/);
    expect(new Set(enAll.map((item) => item.id)).size).toBe(enAll.length);
    expect(new Set(enAll.map((item) => item.text)).size).toBe(enAll.length);
  });

  // The Dutch test split shares articles with dev; the English one must not.
  it('takes test paragraphs from other pages than dev', () => {
    const devPages = new Set(enDev.map((item) => item.source_url));
    for (const item of enTest) expect(devPages.has(item.source_url), item.id).toBe(false);
  });

  it('records source and license for every paragraph', () => {
    const sources: Record<string, string> = {
      'GOV.UK': 'OGL-UK-3.0',
      'English Wikinews': 'CC-BY-4.0',
      'English Wikipedia': 'CC-BY-SA-4.0',
    };
    for (const item of enAll) {
      expect(sources[item.source], item.id).toBe(item.license);
      if (item.source === 'GOV.UK') expect(item.source_url).toMatch(/^https:\/\/www\.gov\.uk\//);
      else expect(item.source_url).toMatch(/^https:\/\/en\.wiki(news|pedia)\.org\/w\/index\.php\?oldid=\d+$/);
      expect(item.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('uses only known tags, and no Dutch separable verbs', () => {
    for (const item of enAll) {
      expect(item.tags.length).toBeGreaterThan(0);
      for (const tag of item.tags) expect(TAGS).toContain(tag);
      expect(item.tags).not.toContain('separable-verb');
    }
  });

  it('is recognised as English by the language guess', () => {
    for (const item of enAll) expect(guessLanguage(item.text)?.language, item.id).toBe('en');
  });

  it('quotes every phrase sentence word for word from a dev paragraph', () => {
    const byId = new Map(enDev.map((item) => [item.id, item]));
    for (const sentence of sentences) {
      expect(sentence.id).toMatch(/^en-p-\d{2}$/);
      const paragraph = byId.get(sentence.source_id);
      expect(paragraph, sentence.id).toBeDefined();
      expect(paragraph?.text).toContain(sentence.text);
      expect(sentence.source_url).toBe(paragraph?.source_url);
      expect(sentence.license).toBe(paragraph?.license);
    }
  });

  it('finds every expected phrase in its sentence', () => {
    for (const sentence of sentences) {
      const tokens = tokenize(sentence.text);
      for (const expected of sentence.expected) {
        expect(findParts(tokens, expected.parts), `${sentence.id} ${expected.lemma}`).not.toBeNull();
        expect(expected.meaning_tr.trim()).not.toBe('');
      }
    }
  });
});
