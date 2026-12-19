import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import { cleanBlocks } from '@/lib/extract/paragraphs';
import { htmlToBlocks } from '@/lib/extract/read-page';

beforeAll(() => {
  // htmlToBlocks parses Readability's HTML with the browser's DOMParser.
  class DOMParserLike {
    parseFromString(html: string) {
      return parseHTML(`<!DOCTYPE html><html><head></head><body>${html}</body></html>`).document;
    }
  }
  (globalThis as { DOMParser?: unknown }).DOMParser = DOMParserLike;
});

describe('htmlToBlocks and short list items', () => {
  it('keeps the short items of a list of text, also with a <p> inside each item (GOV.UK)', () => {
    const html = `<p>Flu symptoms come on very quickly and can include the following things, says the health service:</p>
      <ul><li>a dry cough</li><li><p>the armed services</p></li><li>a headache</li></ul>`;
    const texts = cleanBlocks(htmlToBlocks(html)).map((block) => block.text);
    expect(texts).toEqual([
      'Flu symptoms come on very quickly and can include the following things, says the health service:',
      'a dry cough',
      'the armed services',
      'a headache',
    ]);
  });

  it('drops an author box with one item and a photo (NOS)', () => {
    const html = `<ul><li><img src="a.webp" alt=""><span>Wessel de Jong</span><span>verslaggever</span></li></ul>
      <p>Nederland wil een deel van het onderhoud van de Oekraïense F-16's overnemen vanwege een achterstand in België.</p>`;
    expect(cleanBlocks(htmlToBlocks(html)).map((block) => block.text)).toEqual([
      "Nederland wil een deel van het onderhoud van de Oekraïense F-16's overnemen vanwege een achterstand in België.",
    ]);
  });
});
