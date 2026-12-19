// An English page with help in English: explained in plain English, nothing translated.

import { describe, expect, it } from 'vitest';
import { buildPhraseMessages } from '@/lib/phrases/analyze';
import { PHRASE_PROMPTS, sameLanguageRule } from '@/lib/phrases/prompts';
import { translatesTo } from '@/lib/translate/google-link';

const text = 'The council turned the plan down because it was too expensive.';

describe('help in the language of the page', () => {
  it('asks for plain English instead of a translation', () => {
    const [system] = buildPhraseMessages(text, { level: 'B1', language: 'en', helpLanguage: 'en' });
    expect(system?.content).toContain('so do not translate');
    expect(system?.content).toContain('a few plain English words that a B1 reader knows');
    // Before the answer format, after the rules of the measured prompt.
    expect(system?.content.indexOf('so do not translate')).toBeLessThan(system?.content.indexOf('Answer with JSON only') ?? 0);
    expect(system?.content.startsWith(PHRASE_PROMPTS.v3({ level: 'B1', language: 'en', helpLanguage: 'en' }).split('\n\nAnswer')[0] ?? '')).toBe(true);
  });

  it('adds it to the clicked-word prompt too', () => {
    const [system] = buildPhraseMessages(text, { level: 'A2', language: 'en', helpLanguage: 'en', focus: text.indexOf('turned'), scope: 'clicked' });
    expect(system?.content).toContain('so do not translate');
  });

  it('leaves every other pair as measured', () => {
    for (const [language, helpLanguage] of [['en', 'tr'], ['nl', 'tr'], ['nl', 'en']] as const) {
      expect(sameLanguageRule({ level: 'B1', language, helpLanguage })).toBeNull();
      const [system] = buildPhraseMessages(text, { level: 'B1', language, helpLanguage });
      expect(system?.content).toBe(PHRASE_PROMPTS.v3({ level: 'B1', language, helpLanguage }));
    }
  });

  it('shows no Google Translate link into the same language', () => {
    expect(translatesTo('en', 'en')).toBe(false);
    expect(translatesTo('en-GB', 'en')).toBe(false);
    expect(translatesTo('en', 'tr')).toBe(true);
    expect(translatesTo('nl', 'en')).toBe(true);
    expect(translatesTo('', 'en')).toBe(true);
  });
});
