// Guards the evaluation set itself: shape, licenses, no overlap between splits.
import { describe, expect, it } from 'vitest';
import { loadSplit, TAGS } from '../eval/data';
import { checkLanguage } from '../eval/checks';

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
