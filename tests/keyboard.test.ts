import { describe, expect, it } from 'vitest';
import { nextTab } from '@/entrypoints/sidepanel/tabs';
import { segmentText, stepWord, wordAt } from '@/lib/phrases/locate';

describe('nextTab', () => {
  it('moves with the arrow keys, wraps around, and jumps with Home and End', () => {
    expect(nextTab('reader', 'ArrowRight')).toBe('settings');
    expect(nextTab('settings', 'ArrowRight')).toBe('reader');
    expect(nextTab('reader', 'ArrowLeft')).toBe('settings');
    expect(nextTab('settings', 'Home')).toBe('reader');
    expect(nextTab('reader', 'End')).toBe('settings');
    expect(nextTab('reader', 'a')).toBeNull();
  });
});

describe('stepWord', () => {
  const text = 'Verder hangt de korting af.';
  it('steps word by word and stops at the ends', () => {
    expect(stepWord(text, null, 'ArrowRight')).toBe(0);
    expect(stepWord(text, 0, 'ArrowRight')).toBe(text.indexOf('hangt'));
    expect(stepWord(text, text.indexOf('hangt'), 'ArrowLeft')).toBe(0);
    expect(stepWord(text, 0, 'ArrowLeft')).toBe(0);
    expect(stepWord(text, text.indexOf('af'), 'ArrowRight')).toBe(text.indexOf('af'));
    expect(stepWord(text, 0, 'End')).toBe(text.indexOf('af'));
    expect(stepWord(text, text.indexOf('af'), 'Home')).toBe(0);
    expect(stepWord(text, 0, 'Enter')).toBeNull();
  });
});

describe('segmentText with a cursor', () => {
  it('marks the cursor word, inside plain text and on a phrase', () => {
    const text = 'Verder hangt de korting af.';
    const phrases = [{ spans: [{ start: 7, end: 12 }] }];
    const onPlain = segmentText(text, phrases, null, wordAt(text, text.indexOf('korting')));
    expect(onPlain.map((s) => s.text).join('')).toBe(text);
    expect(onPlain.filter((s) => s.cursor).map((s) => s.text)).toEqual(['korting']);
    const onPhrase = segmentText(text, phrases, null, wordAt(text, 7));
    expect(onPhrase.find((s) => s.phrase === 0)?.cursor).toBe(true);
  });
});
