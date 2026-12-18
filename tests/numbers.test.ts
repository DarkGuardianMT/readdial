import { describe, expect, it } from 'vitest';
import { changedNumbers, dutchNumberWord, englishNumberWord, englishWordNumbers, numberProblem } from '@/lib/simplify/numbers';

describe('changedNumbers', () => {
  it('finds a number the original does not have', () => {
    expect(changedNumbers('In 1953 brak de dijk door.', 'In 1935 brak de dijk door.', 'nl')).toEqual(['1935']);
    expect(changedNumbers('Het kost 619 euro.', 'Het kost 691 euro. Dat is 691 euro.', 'nl')).toEqual(['691']);
  });

  it('accepts the same numbers, also written in another way', () => {
    expect(changedNumbers('Om 03:00 uur, met 10.930 mensen.', 'Om 3.00 uur kwamen 10930 mensen.', 'nl')).toEqual([]);
    expect(changedNumbers('Er waren vijftien huizen.', 'Er waren 15 huizen.', 'nl')).toEqual([]);
    expect(changedNumbers('Op 6 december, 5 december en 6 december.', 'Op 5 december en 6 december.', 'nl')).toEqual([]);
  });

  it('does not flag numbers that were left out or written as words', () => {
    expect(changedNumbers('In 2023 en 2024 waren er 619 zaken.', 'In 2023 waren er veel zaken.', 'nl')).toEqual([]);
    expect(changedNumbers('Het kabinet wil meer kennis.', 'Het kabinet doet twee dingen.', 'nl')).toEqual([]);
  });

  it('finds a wrong number that the answer writes as a word', () => {
    // Seen with Qwen3.5 4B at A2 (2026-12-16).
    // The year ends in 29 too, which must not hide it.
    expect(
      changedNumbers('Het ministerie stelt tot 2029 € 93 miljoen beschikbaar.', 'Tot 2029. Nog negenentwintig miljoen euro.', 'nl'),
    ).toEqual(['negenentwintig']);
    expect(changedNumbers('Er kwamen 93 mensen.', 'Er kwamen drieënnegentig mensen.', 'nl')).toEqual([]);
  });

  it('accepts number words that say the same in another way', () => {
    expect(changedNumbers('Er kwamen 2500 mensen.', 'Er kwamen tweeduizend vijfhonderd mensen.', 'nl')).toEqual([]);
    expect(changedNumbers('Er kwamen tweeduizend vijfhonderd mensen.', 'Er kwamen 2500 mensen.', 'nl')).toEqual([]);
    expect(changedNumbers('Dat was rond 1980.', 'Dat was in de jaren tachtig.', 'nl')).toEqual([]);
    expect(changedNumbers('De trein gaat om 15.20 uur.', 'De trein gaat om twintig over drie.', 'nl')).toEqual([]);
  });

  it('accepts "1" for "een" before the same word only', () => {
    expect(changedNumbers('Dit wordt nog een uur meer.', 'Dit is 1 uur meer.', 'nl')).toEqual([]);
    expect(changedNumbers('Dit wordt nog een uur meer.', 'Dit begint op 1 juli.', 'nl')).toEqual(['1']);
  });

  it('treats digits inside codes as part of a word', () => {
    expect(changedNumbers('Rijbewijs A, A1 of A2.', 'Rijbewijs A of B.', 'nl')).toEqual([]);
    expect(changedNumbers('Rijbewijs B.', 'Rijbewijs B1.', 'nl')).toEqual([]);
  });

  it('keeps a decimal comma apart from a thousands point', () => {
    expect(changedNumbers('De dijk werd 7,4 meter hoog.', 'De dijk werd 7,4 meter hoog.', 'nl')).toEqual([]);
    expect(changedNumbers('De dijk werd 7,4 meter hoog.', 'De dijk werd 74 meter hoog.', 'nl')).toEqual(['74']);
  });
});

describe('dutchNumberWord', () => {
  it('reads simple and compound number words', () => {
    expect(dutchNumberWord('zes')).toBe(6);
    expect(dutchNumberWord('zesenzestig')).toBe(66);
    expect(dutchNumberWord('drieëntwintig')).toBe(23);
    expect(dutchNumberWord('zevenentwintig')).toBe(27);
    expect(dutchNumberWord('negenennegentig')).toBe(99);
    expect(dutchNumberWord('zeshonderd')).toBe(600);
    expect(dutchNumberWord('honderdvijftig')).toBe(150);
    expect(dutchNumberWord('tweeduizend')).toBe(2000);
    expect(dutchNumberWord('tweeduizendvijfhonderd')).toBe(2500);
    expect(dutchNumberWord('achttienduizend')).toBe(18000);
  });

  it('does not read ordinary words or the article "een" as numbers', () => {
    for (const word of ['een', 'tienen', 'zesde', 'achter', 'duizenden', 'eenheid', 'honderden']) {
      expect(dutchNumberWord(word)).toBeNull();
    }
  });

  it('accepts digits for a compound number word in the original', () => {
    expect(changedNumbers('meer dan zeshonderd euro', 'meer dan 600 euro', 'nl')).toEqual([]);
  });
});

describe('numberProblem', () => {
  it('names the numbers that the original does not have', () => {
    expect(numberProblem('In 1953 en 1960.', 'In 1935 en 1960.', 'nl')).toBe('1935 is not in the paragraph');
    expect(numberProblem('In 1953 en 1960.', 'In 1935 en 1906.', 'nl')).toBe('1935, 1906 are not in the paragraph');
  });

  it('notices a year that was replaced by another year of the paragraph', () => {
    // Seen with Qwen3.5 4B (nl-019): both years are in the original.
    const original = 'In 1934 werd dit duidelijk. Een storm uit 1937 was te sterk.';
    expect(numberProblem(original, 'In 1934 bleek dit. Een storm uit 1934 was te sterk.', 'nl')).toBe(
      '1937 is missing and 1934 is there more often than in the paragraph',
    );
    expect(numberProblem(original, 'In 1934 bleek dit. Een storm uit 1937 was te sterk.', 'nl')).toBeNull();
  });

  it('accepts a year that is only left out, or only repeated', () => {
    expect(numberProblem('In 1950 en 1952.', 'In 1950.', 'nl')).toBeNull();
    expect(numberProblem('In 1950 en 1952.', 'In 1950 en 1952. Dat was na 1950.', 'nl')).toBeNull();
  });

  it('does not look at shorter numbers, which are often repeated', () => {
    expect(numberProblem('Winkels van 200 m² vanaf 1 juli.', 'Winkels van 200 m². Minder dan 200 m² telt niet.', 'nl')).toBeNull();
  });
});

describe('English number words', () => {
  const values = (text: string) => englishWordNumbers(text).map(({ raw, value }) => [raw, value]);

  it('reads one word, or several that make one number', () => {
    expect(englishNumberWord('sixteen')).toBe(16);
    expect(englishNumberWord('sixty')).toBe(60);
    expect(englishNumberWord('sixth')).toBeNull();
    expect(values('Twenty-five people, two hundred and fifty cars and three thousand five hundred bikes.')).toEqual([
      ['Twenty-five', 25],
      ['two hundred and fifty', 250],
      ['three thousand five hundred', 3500],
    ]);
    expect(values('a hundred days, a thousand years')).toEqual([
      ['hundred', 100],
      ['thousand', 1000],
    ]);
  });

  it('keeps numbers apart that do not make one number', () => {
    expect(values('two and three')).toEqual([
      ['two', 2],
      ['three', 3],
    ]);
    expect(values('nineteen eighty-four')).toEqual([
      ['nineteen', 19],
      ['eighty-four', 84],
    ]);
    expect(values('eight, eleven')).toEqual([
      ['eight', 8],
      ['eleven', 11],
    ]);
  });

  it('accepts digits for number words in the original, and the other way round', () => {
    // en-016 at A2 (2026-12-18): "eight" and "eleven" became 8 and 11, and the answer was refused.
    const original = 'the property of eight homeless people … the legal case was brought by eleven applicants';
    expect(numberProblem(original, 'Eight people lost their things. 11 people brought the case.', 'en')).toBeNull();
    expect(changedNumbers('About 2,500 people came.', 'About two thousand five hundred people came.', 'en')).toEqual([]);
    expect(changedNumbers('There were fifteen houses.', 'There were 15 houses.', 'en')).toEqual([]);
  });

  it('finds a wrong number written as a word, but not small counting words', () => {
    expect(changedNumbers('It cost £93 million.', 'It cost twenty-nine million pounds.', 'en')).toEqual(['twenty-nine']);
    expect(changedNumbers('The Council wants more knowledge.', 'The Council does two things.', 'en')).toEqual([]);
  });

  it('accepts "1" for "a", "an" or "one" before the same word only', () => {
    expect(changedNumbers('The sun comes up an hour later.', 'The sun comes up 1 hour later.', 'en')).toEqual([]);
    expect(changedNumbers('It took a week.', 'It took 1 week.', 'en')).toEqual([]);
    expect(changedNumbers('The sun comes up an hour later.', 'It starts on 1 July.', 'en')).toEqual(['1']);
  });

  it('reads a comma as thousands separator and a point as decimal point', () => {
    expect(changedNumbers('More than 580,000 people.', 'More than 580000 people.', 'en')).toEqual([]);
    expect(changedNumbers('A deposit of ₪0.30.', 'A deposit of ₪0.30.', 'en')).toEqual([]);
    expect(changedNumbers('A deposit of ₪0.30.', 'A deposit of ₪30.', 'en')).toEqual(['30']);
  });
});
