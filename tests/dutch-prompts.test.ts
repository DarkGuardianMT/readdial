// The Dutch prompts were measured (docs/evaluation.md, reports/): moving their
// Dutch words and examples into per-language tables must not change a single
// character. This test compares every Dutch prompt with a stored copy made
// before that refactor (2026-12-18). If it fails, the change altered a
// measured prompt: make a new prompt version instead of updating the copy.

import { describe, expect, it } from 'vitest';
import { HELP_LANGUAGES, LEVELS } from '@/lib/settings/schema';
import { PROMPT_VERSIONS, SIMPLIFY_PROMPTS } from '@/lib/simplify/prompts';
import {
  CLICKED_PHRASE_PROMPT_V1,
  CLICKED_PHRASE_PROMPT_V2,
  PHRASE_PROMPT_VERSIONS,
  PHRASE_PROMPTS,
  phrasePromptVersionFor,
  PICK_MEANING_PROMPT_V1,
  SPLIT_VERB_CHECK_PROMPT_V1,
} from '@/lib/phrases/prompts';

const section = (title: string, prompt: string) => `===== ${title} =====\n${prompt}\n`;

describe('Dutch prompts', () => {
  it('simplification prompts are unchanged', async () => {
    // The versions in the stored copy; a newer version gets a copy of its own.
    const all = (['v1', 'v2', 'v3', 'v4'] as const).flatMap((version) =>
      LEVELS.map((level) => section(`simplify ${version} ${level}`, SIMPLIFY_PROMPTS[version](level, 'nl'))),
    );
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/dutch-simplify-prompts.txt');
  });

  it('version 5 changes only A2, and is unchanged', async () => {
    expect(PROMPT_VERSIONS).toEqual(['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7']);
    for (const level of ['B1', 'B2'] as const) expect(SIMPLIFY_PROMPTS.v5(level, 'nl')).toBe(SIMPLIFY_PROMPTS.v4(level, 'nl'));
    await expect(section('simplify v5 A2', SIMPLIFY_PROMPTS.v5('A2', 'nl'))).toMatchFileSnapshot('./__snapshots__/dutch-simplify-prompt-v5.txt');
  });

  it('version 6 is version 2 with the A2 text of version 5', () => {
    for (const level of ['B1', 'B2'] as const) expect(SIMPLIFY_PROMPTS.v6(level, 'nl')).toBe(SIMPLIFY_PROMPTS.v2(level, 'nl'));
    const v6 = SIMPLIFY_PROMPTS.v6('A2', 'nl');
    expect(v6).toContain('Simplifying is not shortening');
    expect(v6).toContain('4. Keep every negation');
  });

  it('version 7, for ChatGPT, is version 5 with rules after it, and is unchanged', async () => {
    for (const level of LEVELS) expect(SIMPLIFY_PROMPTS.v7(level, 'nl').startsWith(SIMPLIFY_PROMPTS.v5(level, 'nl'))).toBe(true);
    const all = LEVELS.map((level) => section(`simplify v7 ${level}`, SIMPLIFY_PROMPTS.v7(level, 'nl')));
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/dutch-simplify-prompts-v7.txt');
  });

  it('the clicked-word prompt for ChatGPT is unchanged', async () => {
    const all = HELP_LANGUAGES.map(({ code: helpLanguage }) =>
      section(`clicked v2 B1 ${helpLanguage}`, CLICKED_PHRASE_PROMPT_V2({ level: 'B1', language: 'nl', helpLanguage })),
    );
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/dutch-clicked-prompt-v2.txt');
  });

  it('phrase prompt v3 is v2 with the rule on names, for the cloud only', () => {
    const input = { level: 'B1' as const, language: 'nl' as const, helpLanguage: 'tr' as const };
    const v2 = PHRASE_PROMPTS.v2(input);
    const v3 = PHRASE_PROMPTS.v3(input);
    expect(v3.startsWith(v2.slice(0, v2.indexOf('\n\nAnswer with JSON only')))).toBe(true);
    expect(v3).toContain('11. Names of people, organisations, companies, products and places are not translated.');
    expect(phrasePromptVersionFor('openrouter')).toBe('v3');
    expect(phrasePromptVersionFor('webllm')).toBe('v2');
  });

  it('phrase prompts are unchanged', async () => {
    const all: string[] = [];
    for (const { code: helpLanguage } of HELP_LANGUAGES) {
      for (const level of LEVELS) {
        for (const version of PHRASE_PROMPT_VERSIONS) {
          all.push(section(`phrases ${version} ${level} ${helpLanguage}`, PHRASE_PROMPTS[version]({ level, language: 'nl', helpLanguage })));
        }
        for (const withTranslation of [false, true]) {
          for (const withParticle of [false, true]) {
            const input = { level, language: 'nl' as const, helpLanguage, withTranslation, withParticle };
            all.push(section(`clicked ${level} ${helpLanguage} translation=${withTranslation} particle=${withParticle}`, CLICKED_PHRASE_PROMPT_V1(input)));
          }
        }
      }
      all.push(section(`pick meaning ${helpLanguage}`, PICK_MEANING_PROMPT_V1({ helpLanguage })));
      all.push(section(`split verb check ${helpLanguage}`, SPLIT_VERB_CHECK_PROMPT_V1({ language: 'nl', helpLanguage })));
    }
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/dutch-phrase-prompts.txt');
  });
});
