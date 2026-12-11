import { describe, expect, it } from 'vitest';
import { changedNumbers } from '@/lib/simplify/numbers';

describe('changedNumbers', () => {
  it('finds a number the original does not have', () => {
    expect(changedNumbers('In 1953 brak de dijk door.', 'In 1935 brak de dijk door.')).toEqual(['1935']);
    expect(changedNumbers('Het kost 619 euro.', 'Het kost 691 euro. Dat is 691 euro.')).toEqual(['691']);
  });

  it('accepts the same numbers, also written in another way', () => {
    expect(changedNumbers('Om 03:00 uur, met 10.930 mensen.', 'Om 3.00 uur kwamen 10930 mensen.')).toEqual([]);
    expect(changedNumbers('Er waren vijftien huizen.', 'Er waren 15 huizen.')).toEqual([]);
    expect(changedNumbers('Op 6 december, 5 december en 6 december.', 'Op 5 december en 6 december.')).toEqual([]);
  });

  it('does not flag numbers that were left out or written as words', () => {
    expect(changedNumbers('In 2023 en 2024 waren er 619 zaken.', 'In 2023 waren er veel zaken.')).toEqual([]);
    expect(changedNumbers('Het kabinet wil meer kennis.', 'Het kabinet doet twee dingen.')).toEqual([]);
  });

  it('treats digits inside codes as part of a word', () => {
    expect(changedNumbers('Rijbewijs A, A1 of A2.', 'Rijbewijs A of B.')).toEqual([]);
    expect(changedNumbers('Rijbewijs B.', 'Rijbewijs B1.')).toEqual([]);
  });

  it('keeps a decimal comma apart from a thousands point', () => {
    expect(changedNumbers('De dijk werd 7,4 meter hoog.', 'De dijk werd 7,4 meter hoog.')).toEqual([]);
    expect(changedNumbers('De dijk werd 7,4 meter hoog.', 'De dijk werd 74 meter hoog.')).toEqual(['74']);
  });
});
