import { describe, expect, it } from 'vitest';
import { choosePageLanguage, labelLanguage, pickedTextLanguage } from '@/lib/extract/page-language';
import { textLanguage } from '@/lib/page-cards/background-cards';

const DUTCH =
  'De gemeente wil dat meer mensen met de fiets naar het werk gaan. Daarom komen er nieuwe fietspaden en worden de wegen in het centrum veiliger gemaakt voor iedereen die er woont.';
const ENGLISH =
  'The council wants more people to cycle to work. That is why there will be new cycle paths, and the roads in the centre will be made safer for everyone who lives there.';
const GERMAN =
  'Die Stadt will, dass mehr Menschen mit dem Fahrrad zur Arbeit fahren. Deshalb gibt es neue Radwege, und die Straßen in der Mitte werden für alle sicherer, die dort wohnen.';

describe('the language a page is simplified in', () => {
  it('follows the words when the reader reads that language', () => {
    expect(choosePageLanguage(ENGLISH, '', ['nl', 'en'])).toEqual({ language: 'en', other: null, sure: true });
    expect(choosePageLanguage(DUTCH, 'en', ['nl', 'en'])).toEqual({ language: 'nl', other: null, sure: true });
  });

  it('holds back a page the reader does not read, and knows English if asked anyway', () => {
    // Dutch only, as before English: an English page is held back, then simplified as English.
    expect(choosePageLanguage(ENGLISH, 'en', ['nl'])).toEqual({ language: 'en', other: 'en', sure: true });
    expect(choosePageLanguage(DUTCH, 'nl', ['en'])).toEqual({ language: 'nl', other: 'nl', sure: true });
    // A language the prompts do not know is simplified with the reader's first one.
    expect(choosePageLanguage(GERMAN, 'de', ['nl', 'en'])).toEqual({ language: 'nl', other: 'de', sure: true });
  });

  it('asks the page label when the words do not tell, then takes the first reading language', () => {
    const short = 'Breaking news';
    expect(choosePageLanguage(short, 'en-GB', ['nl', 'en'])).toEqual({ language: 'en', other: null, sure: false });
    expect(choosePageLanguage(short, 'nl-NL', ['nl', 'en'])).toEqual({ language: 'nl', other: null, sure: false });
    expect(choosePageLanguage(short, 'de', ['nl', 'en'])).toEqual({ language: 'nl', other: null, sure: false });
    expect(choosePageLanguage(short, '', ['en', 'nl'])).toEqual({ language: 'en', other: null, sure: false });
    expect(choosePageLanguage(short, 'en', ['nl'])).toEqual({ language: 'nl', other: null, sure: false });
  });

  it('reads the language part of a label', () => {
    expect(labelLanguage(' en-GB ')).toBe('en');
    expect(labelLanguage('NL_be')).toBe('nl');
    expect(labelLanguage('')).toBe('');
  });

  it('puts a short picked text in the language of its page', () => {
    expect(pickedTextLanguage('Breaking news', 'en', ['nl', 'en']).language).toBe('en');
    expect(pickedTextLanguage(DUTCH, 'en', ['nl', 'en']).language).toBe('nl');
  });

  it('gives the article paragraphs the page language and picked texts their own', () => {
    const state = { blocks: [DUTCH], language: 'nl' as const };
    expect(textLanguage(state, 0, DUTCH, ['nl', 'en'])).toBe('nl');
    expect(textLanguage(state, 1, ENGLISH, ['nl', 'en'])).toBe('en');
    expect(textLanguage(state, 1, 'Kort nieuws', ['nl', 'en'])).toBe('nl');
    // Language not known yet (cloud help, no article read): the first reading language.
    expect(textLanguage({}, 0, 'Breaking news', ['en', 'nl'])).toBe('en');
  });
});
