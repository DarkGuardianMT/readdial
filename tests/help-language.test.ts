import { describe, expect, it } from 'vitest';
import { inOtherLanguage } from '@/lib/phrases/help-language';

describe('inOtherLanguage', () => {
  // All of these were real answers to a Turkish reader (reports/2026-12-26-chatgpt-plani-olcumu.md).
  it.each([
    'De korting is afhankelijk van uw inkomen.',
    'Microsoft Teams is het platform waarin de collega’s online vergaderen.',
    'Rijbewijs AM wordt automatisch aan uw rijbewijs toegevoegd.',
    'यहाँ इसका मतलब घर से बाहर जाकर काम करना है।',
    'Ở đây có nghĩa là từng bước hướng tới các mục tiêu này và những mục tiêu khác.',
  ])('finds %s', (text) => {
    expect(inOtherLanguage(text, 'tr')).toBe(true);
  });

  it.each([
    'Nederland’ın bu yolla Ukrayna’ya yardım edilmesine katkı sağladığını anlatıyor.',
    'Burada bakanlar ve devlet sekreterleri kastediliyor.',
    'AM ehliyeti, mevcut ehliyetinize otomatik olarak eklenir.',
    'Burada "de klok loopt voor op de zonnetijd" saatin ileri olması demek.',
    'Van',
  ])('leaves %s', (text) => {
    expect(inOtherLanguage(text, 'tr')).toBe(false);
  });

  it('finds Dutch for an English reader, but not English', () => {
    expect(inOtherLanguage('De korting is afhankelijk van uw inkomen, niet van het huis.', 'en')).toBe(true);
    expect(inOtherLanguage('The discount depends on how much you earn, for example in a month.', 'en')).toBe(false);
  });
});
