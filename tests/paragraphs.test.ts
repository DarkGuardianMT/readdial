import { describe, expect, it } from 'vitest';
import {
  cleanBlocks,
  countParagraphs,
  countWords,
  normalizeWhitespace,
  splitPastedText,
  type Block,
} from '@/lib/extract/paragraphs';

const p = (text: string): Block => ({ kind: 'paragraph', text });
const h = (text: string): Block => ({ kind: 'heading', text });

describe('normalizeWhitespace', () => {
  it('collapses spaces, tabs, newlines and non-breaking spaces', () => {
    expect(normalizeWhitespace('  Het kabinet \n\t wil  meer ')).toBe('Het kabinet wil meer');
  });
});

describe('countWords', () => {
  it('counts words and handles empty text', () => {
    expect(countWords('Ik bel je morgen op.')).toBe(5);
    expect(countWords('   ')).toBe(0);
  });
});

describe('cleanBlocks', () => {
  it('drops empty and very short paragraphs such as photo credits', () => {
    const blocks = cleanBlocks([
      p('Foto: ANP'),
      p('   '),
      p('De nieuwe wet treedt op 1 januari 2027 in werking.'),
    ]);
    expect(blocks).toEqual([p('De nieuwe wet treedt op 1 januari 2027 in werking.')]);
  });

  it('keeps a short sentence of its own, such as a short answer', () => {
    const blocks = cleanBlocks([
      p('Moet ik mij opnieuw aanmelden?'),
      p('U hoeft niet.'),
      p('Nee.'),
      p('Foto: ANP'),
      p('Door Jan Vries'),
      p('Literatuur (o.a.)'),
    ]);
    expect(blocks).toEqual([p('Moet ik mij opnieuw aanmelden?'), p('U hoeft niet.')]);
  });

  it('removes exact repeats', () => {
    const lead = 'Het kabinet wil dat huurders minder gaan betalen.';
    expect(cleanBlocks([p(lead), p(lead)])).toEqual([p(lead)]);
  });

  it('keeps short headings but drops headings without a paragraph after them', () => {
    const blocks = cleanBlocks([
      h('Achtergrond'),
      h('Reacties'),
      p('De oppositie is niet blij met het plan van de minister.'),
      h('Lees ook'),
    ]);
    expect(blocks).toEqual([h('Reacties'), p('De oppositie is niet blij met het plan van de minister.')]);
  });
});

describe('splitPastedText', () => {
  it('splits on blank lines and joins wrapped lines', () => {
    const text = 'Eerste alinea,\nnog steeds de eerste.\n\n  \nTweede alinea.';
    expect(splitPastedText(text)).toEqual([p('Eerste alinea, nog steeds de eerste.'), p('Tweede alinea.')]);
  });

  it('uses single line breaks when there are no blank lines', () => {
    expect(splitPastedText('Regel een.\r\nRegel twee.')).toEqual([p('Regel een.'), p('Regel twee.')]);
  });

  it('keeps short pasted paragraphs and returns nothing for empty input', () => {
    expect(splitPastedText('Ja.')).toEqual([p('Ja.')]);
    expect(splitPastedText(' \n \n ')).toEqual([]);
  });
});

describe('countParagraphs', () => {
  it('counts only paragraphs', () => {
    expect(countParagraphs([h('Kop'), p('Een alinea met tekst erin.'), p('Nog een alinea hier.')])).toBe(2);
  });
});

describe('short list items', () => {
  const li = (text: string) => ({ kind: 'paragraph' as const, text, listItem: true });
  const ARTICLE_TEXT = 'Flu symptoms come on very quickly and can include the following things, says the health service.';

  it('keeps short list items of two words or more, but not other short lines', () => {
    const blocks = cleanBlocks([p(ARTICLE_TEXT), li('a sudden high temperature'), li('a dry cough'), li('a headache'), li('Twitter'), p('Grace Eliza Goodwin')]);
    expect(blocks).toEqual([p(ARTICLE_TEXT), p('a sudden high temperature'), p('a dry cough'), p('a headache')]);
  });

  it('still skips the items of a list of other articles', () => {
    const blocks = cleanBlocks([p(ARTICLE_TEXT), h('Zie ook'), li('Eerste Friese Schaatsmuseum'), li('Elfstedentocht (roeien)')]);
    expect(blocks).toEqual([p(ARTICLE_TEXT)]);
  });
});
