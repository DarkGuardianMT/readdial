// English prompts (2026-12-18): the rule-4 words and the phrasal-verb rule
// come from the per-language tables. The stored copies guard the versions
// measured on the English eval set: if a test fails because a measured
// English prompt changed, make a new prompt version instead of updating the copy.

import { describe, expect, it } from 'vitest';
import { loadPhraseItems } from '../eval/data';
import { HELP_LANGUAGES, LEVELS, TARGET_LANGUAGES } from '@/lib/settings/schema';
import { PROMPT_VERSIONS, SIMPLIFY_PROMPTS } from '@/lib/simplify/prompts';
import { PHRASE_PROMPTS, PHRASE_PROMPT_VERSIONS } from '@/lib/phrases/prompts';
import { splitVerbParticle, SPLIT_VERB_RULES } from '@/lib/phrases/split-verbs';
import { numberProblem } from '@/lib/simplify/numbers';

const section = (title: string, prompt: string) => `===== ${title} =====\n${prompt}\n`;
const DUTCH_WORDS = /\b(niet|geen|tenzij|als|Dan|hangt|afhangen|vermoedelijk)\b/;

describe('English simplification prompts', () => {
  it('use English words and examples, with no Dutch left', () => {
    // Version 7 keeps its Dutch examples on purpose: it was measured with them (see GPT_RULES).
    for (const version of PROMPT_VERSIONS.filter((name) => name !== 'v7')) {
      for (const level of LEVELS) {
        const prompt = SIMPLIFY_PROMPTS[version](level, 'en');
        expect(prompt).toContain('people who are learning English');
        expect(prompt, `${version} ${level}`).not.toMatch(DUTCH_WORDS);
      }
    }
    const v4 = SIMPLIFY_PROMPTS.v4('B1', 'en');
    expect(v4).toContain('a condition: if, unless, only if, as long as, provided that;');
    expect(v4).toContain('"Unless it rains, the children play outside." → "If it does not rain, the children play outside."');
    expect(SIMPLIFY_PROMPTS.v1('B1', 'en')).toContain('(for example "not", "no", "never", "nobody", "nothing")');
  });

  it('cloud (v4) and local (v2) versions are unchanged', async () => {
    const all = (['v2', 'v4'] as const).flatMap((version) =>
      LEVELS.map((level) => section(`simplify ${version} ${level}`, SIMPLIFY_PROMPTS[version](level, 'en'))),
    );
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/english-simplify-prompts.txt');
  });

  it('version 5 drops "expected to" from uncertainty and has the new A2 text, and is unchanged', async () => {
    for (const level of LEVELS) {
      const v5 = SIMPLIFY_PROMPTS.v5(level, 'en');
      expect(v5).toContain('uncertainty: may, might, could, probably, possibly, likely, allegedly.');
      expect(v5).not.toContain('expected to');
    }
    for (const level of ['B1', 'B2'] as const) {
      const withExpected = SIMPLIFY_PROMPTS.v5(level, 'en').replace(', allegedly.', ', allegedly, expected to.');
      expect(withExpected).toBe(SIMPLIFY_PROMPTS.v4(level, 'en'));
    }
    expect(SIMPLIFY_PROMPTS.v5('A2', 'en')).toContain('Simplifying is not shortening');
    const all = LEVELS.map((level) => section(`simplify v5 ${level}`, SIMPLIFY_PROMPTS.v5(level, 'en')));
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/english-simplify-prompt-v5.txt');
  });
});

describe('English phrase prompts', () => {
  it('ask for phrasal verbs, with examples that are not in the eval set', () => {
    const prompt = PHRASE_PROMPTS.v2({ level: 'B1', language: 'en', helpLanguage: 'tr' });
    expect(prompt).toContain('Always include every phrasal verb');
    expect(prompt).toContain('Give each piece of a split verb separately: ["looked", "up"]');
    expect(prompt).toContain('the dictionary form in English, for example "look forward to"');
    expect(prompt).not.toMatch(DUTCH_WORDS);

    const examples = ['give up', 'look up', 'run out of', 'take into account', 'make up your mind', 'look forward to'];
    const expected = loadPhraseItems('en').flatMap((item) => item.expected.map((phrase) => phrase.lemma.toLowerCase()));
    for (const example of examples) expect(expected).not.toContain(example);
  });

  it('are unchanged', async () => {
    const all = HELP_LANGUAGES.flatMap(({ code: helpLanguage }) =>
      PHRASE_PROMPT_VERSIONS.map((version) =>
        section(`phrases ${version} B1 ${helpLanguage}`, PHRASE_PROMPTS[version]({ level: 'B1', language: 'en', helpLanguage })),
      ),
    );
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/english-phrase-prompts.txt');
  });

  it('give no split-verb hints yet', () => {
    expect(SPLIT_VERB_RULES.en).toBeNull();
    const text = 'She turned the offer down.';
    expect(splitVerbParticle(text, text.indexOf('turned'), 'en')).toBeNull();
  });
});

describe('English in the product', () => {
  it('is a reading language in Settings', () => {
    expect(TARGET_LANGUAGES.map((language) => language.code)).toEqual(['nl', 'en']);
  });
});

describe('English numbers (more in numbers.test.ts)', () => {
  it('reads a comma as the thousands separator', () => {
    expect(numberProblem('About 10,930 people came.', 'About 10930 people came.', 'en')).toBeNull();
    expect(numberProblem('It costs £1,250.', 'It costs £1,250.', 'en')).toBeNull();
  });

  it('flags a changed number', () => {
    expect(numberProblem('The rate rose by 10.5%.', 'The rate rose by 105%.', 'en')).toBe('105 is not in the paragraph');
    expect(numberProblem('The storm came in 1937.', 'The storm came in 1934.', 'en')).toBe('1934 is not in the paragraph');
  });

  it('checks number words too', () => {
    expect(numberProblem('Two people came.', 'Fifteen people came.', 'en')).toBe('Fifteen is not in the paragraph');
    expect(numberProblem('Fifteen people came.', '15 people came.', 'en')).toBeNull();
  });
});
