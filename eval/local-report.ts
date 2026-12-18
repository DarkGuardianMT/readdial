// Turns a file saved by the eval page into the same reports as a cloud run:
// for every local model one for simplifying and one for phrase help (Node only).

import { readFileSync } from 'node:fs';

import { runChecks } from './checks';
import { renderClickedReport } from './clicked-report';
import { isClickedRunFile } from './clicked-run';
import { localDate, modelFileName, writeReport } from './common';
import { loadPhraseItems, loadSplit } from './data';
import { renderKeepReport } from './keep-report';
import { isKeepRunFile } from './keep-run';
import { matchAnswers, parseLocalRunFile, type LocalModelRun, type LocalRunFile } from './local-run';
import { median } from './median';
import { checkExpected, renderPhraseReport, type PhraseRun } from './phrase-report';
import { renderReport, type ItemResult } from './report';
import { renderTranslationReport } from './translation-report';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const totalMs = (answers: { ms: number }[]) => answers.reduce((sum, answer) => sum + answer.ms, 0);

function facts(file: LocalRunFile, run: LocalModelRun, answers: LocalModelRun['simplify'] | LocalModelRun['phrases']): [string, string][] {
  const speeds = answers.flatMap((answer) => answer.speed ?? []);
  const first = median(speeds.map((speed) => speed.firstTokenSeconds));
  const rate = median(speeds.map((speed) => speed.tokensPerSecond));
  const each = median(answers.map((answer) => answer.ms));
  return [
    ['Graphics card', file.gpu],
    ['Browser', /Chrome\/\d+/.exec(file.userAgent)?.[0] ?? file.userAgent],
    ['Download', run.load.downloadMs === undefined ? 'already on disk' : seconds(run.load.downloadMs)],
    ['Load from disk', seconds(run.load.loadMs)],
    ['Prepare (compile, first request)', seconds(run.load.prepareMs)],
    ['First word (median)', first === undefined ? '–' : `${first.toFixed(2)} s`],
    ['Tokens per second (median)', rate === undefined ? '–' : rate.toFixed(0)],
    ['Whole answer (median)', each === undefined ? '–' : seconds(each)],
  ];
}

export function writeLocalReports(path: string, outDir: string): string[] {
  const raw = readFileSync(path, 'utf8');
  const json: unknown = (() => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  })();
  if (isClickedRunFile(json)) {
    const date = localDate(new Date(json.runs[0]?.startedAt ?? Date.now()));
    const base = `${date}-clicked-word-${json.level}-${json.helpLanguage}`;
    return [writeReport(outDir, base, renderClickedReport(json, loadPhraseItems()), json)];
  }
  if (isKeepRunFile(json)) {
    const date = localDate(new Date(json.runs[0]?.startedAt ?? Date.now()));
    return [writeReport(outDir, `${date}-keep-rules-${json.promptVersion}-dev`, renderKeepReport(json, loadSplit('dev')), json)];
  }
  const file = parseLocalRunFile(raw);
  const { helpLanguage, phrasePromptVersion } = file;
  const written: string[] = [];
  for (const run of file.runs) {
    // Older files say these once for the whole file.
    const language = run.language ?? 'nl';
    const level = run.level ?? file.level;
    const promptVersion = run.promptVersion ?? file.promptVersion;
    const prefix = language === 'nl' ? '' : `${language}-`;
    const startedAt = new Date(run.startedAt);
    const providerLabel = `${run.label} on this device (WebLLM)`;
    const slug = `local-${modelFileName(run.model)}`;
    const source = { gpu: file.gpu, userAgent: file.userAgent, load: run.load };

    const results = matchAnswers(loadSplit('dev', language), run.simplify).map(([item, answer]): ItemResult => {
      const { output, error, usage, ms } = answer;
      if (output === undefined) return { item, error: error ?? 'no answer', usage, ms };
      return { item, output, checks: runChecks(item.text, output, language), model: run.model, usage, ms };
    });
    if (results.length > 0) {
      const report = renderReport({
        startedAt,
        durationMs: totalMs(run.simplify),
        split: 'dev',
        level,
        promptVersion,
        requestedModel: run.model,
        providerLabel,
        language,
        facts: facts(file, run, run.simplify),
        results,
      });
      const base = `${localDate(startedAt)}-${prefix}prompt-${promptVersion}-dev-${level}-${slug}`;
      written.push(
        writeReport(outDir, base, report, { startedAt, language, split: 'dev', level, promptVersion, model: run.model, ...source, results }),
      );
    }

    const runs = matchAnswers(loadPhraseItems(language), run.phrases).map(([item, answer]): PhraseRun => {
      const { phrases, dropped, error, usage, ms } = answer;
      if (phrases === undefined) return { item, error: error ?? 'no answer', usage, ms };
      return { item, phrases, dropped, expected: checkExpected(item, phrases), model: run.model, usage, ms };
    });
    if (runs.length > 0) {
      const report = renderPhraseReport({
        startedAt,
        durationMs: totalMs(run.phrases),
        level,
        helpLanguage,
        promptVersion: phrasePromptVersion,
        language,
        requestedModel: run.model,
        providerLabel,
        facts: facts(file, run, run.phrases),
        runs,
      });
      const base = `${localDate(startedAt)}-${prefix}phrases-${phrasePromptVersion}-${level}-${helpLanguage}-${slug}`;
      written.push(
        writeReport(outDir, base, report, {
          startedAt,
          language,
          level,
          helpLanguage,
          promptVersion: phrasePromptVersion,
          model: run.model,
          ...source,
          runs,
        }),
      );
    }
  }
  if (file.translation) {
    const { translation } = file;
    const language = translation.language ?? 'nl';
    const prefix = language === 'nl' ? '' : `${language}-`;
    const base = `${localDate(new Date(file.runs[0]?.startedAt ?? Date.now()))}-${prefix}phrases-${helpLanguage}-chrome-translator`;
    // The runs of other languages have no answers to these sentences.
    const sameLanguage = { ...file, runs: file.runs.filter((run) => (run.language ?? 'nl') === language) };
    written.push(writeReport(outDir, base, renderTranslationReport(sameLanguage, translation, loadPhraseItems(language)), translation));
  }
  return written;
}
