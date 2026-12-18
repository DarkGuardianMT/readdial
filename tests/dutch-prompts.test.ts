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
  PHRASE_PROMPT_VERSIONS,
  PHRASE_PROMPTS,
  PICK_MEANING_PROMPT_V1,
  SPLIT_VERB_CHECK_PROMPT_V1,
} from '@/lib/phrases/prompts';

const section = (title: string, prompt: string) => `===== ${title} =====\n${prompt}\n`;

describe('Dutch prompts', () => {
  it('simplification prompts are unchanged', async () => {
    const all = PROMPT_VERSIONS.flatMap((version) =>
      LEVELS.map((level) => section(`simplify ${version} ${level}`, SIMPLIFY_PROMPTS[version](level, 'nl'))),
    );
    await expect(all.join('\n')).toMatchFileSnapshot('./__snapshots__/dutch-simplify-prompts.txt');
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
