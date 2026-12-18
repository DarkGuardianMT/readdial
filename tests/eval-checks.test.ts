import { describe, expect, it } from 'vitest';
import {
  checkLanguage,
  checkNegationsAndConditions,
  checkNumbers,
  countConditions,
  extractNumbers,
  formatProblems,
  sentences,
  textStats,
} from '../eval/checks';
import { loadSplit } from '../eval/data';

describe('extractNumbers', () => {
  it('normalises times, decimals and written-out numbers', () => {
    expect(extractNumbers('vanaf 03.00 uur en om 13:00 uur')).toEqual(['13.00', '3.00']);
    expect(extractNumbers('vanaf 16,5 jaar, tot 7,4 meter')).toEqual(['16,5', '7,4']);
    expect(extractNumbers('vijftien maal, zes uur')).toEqual(['15', '6']);
  });

  it('does not count the article "een" as a number', () => {
    expect(extractNumbers('Een reis van een uur')).toEqual([]);
  });
});

describe('checkNumbers', () => {
  const original = 'Dan mag u vanaf 19 jaar rijles nemen. In 2023 ging het om 619 zaken.';

  it('scores 2 when every number is kept', () => {
    const check = checkNumbers(original, 'In 2023 waren er 619 zaken. U mag vanaf 19 jaar lessen.');
    expect(check.score).toBe(2);
    expect(check.missing).toEqual([]);
    expect(check.added).toEqual([]);
  });

  it('scores 1 when a number is only left out', () => {
    const check = checkNumbers(original, 'U mag vanaf 19 jaar rijles nemen. Er waren veel zaken.');
    expect(check.score).toBe(1);
    expect(check.missing).toEqual(['2023', '619']);
  });

  it('scores 0 when a number changed', () => {
    const check = checkNumbers(original, 'U mag vanaf 18 jaar rijles nemen. In 2023 ging het om 619 zaken.');
    expect(check.score).toBe(0);
    expect(check.missing).toEqual(['19']);
    expect(check.added).toEqual(['18']);
  });

  it('counts repeated numbers separately', () => {
    const text = 'De minister geeft € 3 miljoen en nog eens € 3 miljoen.';
    expect(checkNumbers(text, 'De minister geeft € 3 miljoen.').missing).toEqual(['3']);
  });

  it('accepts a written-out number turned into digits', () => {
    expect(checkNumbers('Dat is vijftien keer gebeurd.', 'Dat is 15 keer gebeurd.').score).toBe(2);
  });
});

describe('negations and conditions', () => {
  it('finds the "Heeft u …? Dan …" condition', () => {
    expect(countConditions('Heeft u al een rijbewijs? Dan hoeft u geen examen te doen.')).toBe(1);
    expect(countConditions('U kunt korting krijgen als u werkt, tenzij u stopt.')).toBe(2);
  });

  it('flags a lost negation', () => {
    const check = checkNegationsAndConditions(
      'U hoeft niet opnieuw theorie-examen te doen.',
      'U moet opnieuw theorie-examen doen.',
    );
    expect(check.negations.original).toBe(1);
    expect(check.negations.output).toBe(0);
    expect(check.changed).toBe(true);
  });

  it('flags a dropped condition', () => {
    const check = checkNegationsAndConditions(
      'Heeft u al rijbewijs A1? Dan mag u vanaf 19 jaar rijles nemen.',
      'U mag vanaf 19 jaar rijles nemen.',
    );
    expect(check.conditions).toEqual({ original: 1, output: 0 });
    expect(check.changed).toBe(true);
  });

  it('does not flag a faithful rewrite', () => {
    const check = checkNegationsAndConditions(
      'Als we niets doen, is het niet vanzelfsprekend.',
      'Als we niets doen, is het niet zeker.',
    );
    expect(check.changed).toBe(false);
  });
});

describe('text statistics', () => {
  it('splits sentences on punctuation and capitals', () => {
    expect(sentences('Dit is een zin. Dit ook! En nu? Ja: Klaar.')).toHaveLength(5);
    expect(sentences('Om 9.23 uur ging hij weg.')).toHaveLength(1);
  });

  it('measures sentence and word length', () => {
    const stats = textStats('Dit is kort. Deze zin heeft vijf woorden.');
    expect(stats.sentences).toBe(2);
    expect(stats.words).toBe(8);
    expect(stats.wordsPerSentence).toBe(4);
  });
});

describe('checkLanguage and formatProblems', () => {
  it('tells Dutch from English', () => {
    expect(checkLanguage('U mag vanaf 19 jaar rijles nemen op een zwaardere motor.').looksDutch).toBe(true);
    expect(checkLanguage('You may take riding lessons on a heavier motorcycle from the age of 19.').looksDutch).toBe(false);
  });

  it('notices introductions and Markdown', () => {
    expect(formatProblems('Hier is de eenvoudige tekst: U mag rijden.')).toContain('starts with an introduction');
    expect(formatProblems('**U mag rijden.**')).toContain('contains Markdown');
    expect(formatProblems('U mag rijden.')).toEqual([]);
  });
});

describe('English checks', () => {
  it('reads English numbers, with a comma as thousands separator', () => {
    expect(extractNumbers('About 10,930 people, fifteen of them children, at 3:00.', 'en')).toEqual(['10930', '15', '3.00']);
    expect(extractNumbers('One of them came.', 'en')).toEqual([]);
    expect(checkNumbers('It rose by 10.5%.', 'It rose by 105%.', 'en').score).toBe(0);
  });

  it('counts English negations and conditions', () => {
    expect(countConditions('You can claim if you work, unless you stop, as long as you live here.', 'en')).toBe(3);
    expect(countConditions('Are you ill? Then stay home.', 'en')).toBe(1);
    const check = checkNegationsAndConditions('You do not need it if you cannot go.', "You don't need it. You can't go.", 'en');
    expect(check.negations.original).toBe(2);
    expect(check.negations.output).toBe(2);
    expect(check.conditions).toEqual({ original: 1, output: 0 });
    expect(check.lost.map((loss) => loss.kind)).toEqual(['condition']);
  });

  it('tells English from Dutch on every eval paragraph', () => {
    for (const split of ['dev', 'test'] as const) {
      for (const item of loadSplit(split, 'en')) {
        expect(checkLanguage(item.text, 'en').looksExpected, item.id).toBe(true);
        expect(checkLanguage(item.text, 'en').looksDutch, item.id).toBe(false);
      }
      for (const item of loadSplit(split, 'nl')) expect(checkLanguage(item.text, 'en').looksEnglish, item.id).toBe(false);
    }
  });
});
