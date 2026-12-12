import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guessLanguage, otherLanguage } from '@/lib/extract/language';

const DUTCH =
  'De cijfers van het expertisecentrum laten de afgelopen jaren een stijging zien van het aantal zaken. In 2023 ging het om 619 zaken en in 2025 is dat aantal verder opgelopen. Dat komt niet alleen door meer meldingen, maar ook door betere samenwerking.';
const ENGLISH =
  'The government said on Wednesday that taxes for families with children will go down next year. This is good news for many people who can no longer pay the rising prices, the minister said in an interview with the paper.';
const GERMAN =
  'Die Bundesregierung hat am Mittwoch beschlossen, dass die Steuer für Familien mit Kindern im nächsten Jahr sinken wird. Das ist eine gute Nachricht für viele Menschen, die sich die steigenden Preise nicht mehr leisten können.';
const FRENCH =
  "Le gouvernement a annoncé mercredi que les impôts des familles avec enfants vont baisser l'année prochaine. C'est une bonne nouvelle pour les gens qui ne peuvent plus payer les prix qui augmentent, a dit le ministre.";

describe('guessLanguage', () => {
  it('tells Dutch from English, German and French', () => {
    expect(guessLanguage(DUTCH)?.language).toBe('nl');
    expect(guessLanguage(ENGLISH)?.language).toBe('en');
    expect(guessLanguage(GERMAN)?.language).toBe('de');
    expect(guessLanguage(FRENCH)?.language).toBe('fr');
  });

  it('finds every Dutch paragraph of the eval set Dutch', () => {
    const texts = ['eval/data/dev.jsonl', 'eval/data/test.jsonl'].flatMap((file) =>
      readFileSync(file, 'utf8')
        .trim()
        .split('\n')
        .map((line) => (JSON.parse(line) as { text: string }).text),
    );
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) expect(guessLanguage(text)?.language).toBe('nl');
  });

  it('gives no answer for short or mixed text', () => {
    expect(guessLanguage('Verder hangt de korting af van uw inkomen.')).toBeNull();
    expect(guessLanguage('1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22')).toBeNull();
  });
});

describe('otherLanguage', () => {
  it('names the language only when it is clearly not the one being learned', () => {
    expect(otherLanguage(ENGLISH, 'nl')).toBe('en');
    expect(otherLanguage(DUTCH, 'nl')).toBeNull();
    expect(otherLanguage('Kort.', 'nl')).toBeNull();
  });
});
