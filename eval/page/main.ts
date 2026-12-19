// Measures the local models in the browser and saves the answers as JSON:
//   npm run build:eval, reload the extension, open chrome-extension://<id>/eval.html
//   npm run eval -- --from-json <the saved file>

import { ALL_LOCAL_MODELS, CANDIDATE_MODELS, LOCAL_MODELS, formatGigabytes, getLocalModel, type LocalModelId } from '../../src/lib/local/models';
import { localEngine, removeLocalModel } from '../../src/lib/local/local-engine';
import { checkLocalSupport } from '../../src/lib/local/support';
import { LATEST_PHRASE_PROMPT_VERSION } from '../../src/lib/phrases/prompts';
import { createWebLLMProvider } from '../../src/lib/providers/webllm';
import { loadLocalModels } from '../../src/lib/settings/storage';
import { LATEST_PROMPT_VERSION, LOCAL_PROMPT_VERSION, type PromptVersion } from '../../src/lib/simplify/prompts';
import type { Level } from '../../src/lib/settings/schema';
import { CLICKED_WAYS, type TranslateText } from '../../src/lib/phrases/clicked';
import { chromeTranslatorApi, openTranslator, type Translator } from '../../src/lib/translate/chrome-translator';
import { CLICKED_RUN_FORMAT, clicksFor, runClickedEval, type ClickedRunFile } from '../clicked-run';
// Only the dev data: the test split stays out of reach here.
import paragraphsRaw from '../data/dev.jsonl?raw';
import sentencesRaw from '../data/phrases-dev.jsonl?raw';
import enParagraphsRaw from '../data/en-dev.jsonl?raw';
import enSentencesRaw from '../data/en-phrases-dev.jsonl?raw';
import { parseJsonl, type EvalItem, type EvalLanguage, type PhraseItem } from '../items';
import { KEEP_PROMPT_VERSION, KEEP_ROUNDS, KEEP_RUN_FORMAT, runKeepEval, type KeepModelRun, type KeepRunFile } from '../keep-run';
import { LOCAL_RUN_FORMAT, runLocalEval, type LoadTimes, type LocalRunFile } from '../local-run';
import { translatePhrases, type TranslationRun } from '../translation';

// The same as the cloud runs these results are compared with.
const LEVEL = 'B1';
const HELP_LANGUAGE = 'tr';

const DATA: Record<EvalLanguage, { paragraphs: EvalItem[]; sentences: PhraseItem[] }> = {
  nl: {
    paragraphs: parseJsonl<EvalItem>(paragraphsRaw, 'dev.jsonl'),
    sentences: parseJsonl<PhraseItem>(sentencesRaw, 'phrases-dev.jsonl'),
  },
  en: {
    paragraphs: parseJsonl<EvalItem>(enParagraphsRaw, 'en-dev.jsonl'),
    sentences: parseJsonl<PhraseItem>(enSentencesRaw, 'en-phrases-dev.jsonl'),
  },
};
/** The clicked-word and rule-sentence comparisons use the Dutch data only. */
const data = DATA.nl;

/** The prompts the top section can use. */
const PROMPT_CHOICES: { version: PromptVersion; label: string }[] = [
  { version: LOCAL_PROMPT_VERSION, label: `${LOCAL_PROMPT_VERSION}: what local models use in the extension` },
  { version: 'v2', label: 'v2: what local models used before 2026-12-19 (v6 without the new A2 text)' },
  { version: LATEST_PROMPT_VERSION, label: `${LATEST_PROMPT_VERSION}: what cloud models use` },
];

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found as T;
}
const runButton = element<HTMLButtonElement>('run');
const stopButton = element<HTMLButtonElement>('stop');
const saveButton = element<HTMLButtonElement>('save');
const runClickedButton = element<HTMLButtonElement>('run-clicked');
const saveClickedButton = element<HTMLButtonElement>('save-clicked');
const runKeepButton = element<HTMLButtonElement>('run-keep');
const saveKeepButton = element<HTMLButtonElement>('save-keep');
const languageSelect = element<HTMLSelectElement>('language');
const levelSelect = element<HTMLSelectElement>('level');
const promptSelect = element<HTMLSelectElement>('prompt');
const phrasesBox = element<HTMLInputElement>('phrases');
const status = element('status');
const bar = element<HTMLProgressElement>('progress');

let gpu = 'unknown';
const runs: LocalRunFile['runs'] = [];
let translation: TranslationRun | undefined;
let controller: AbortController | null = null;
const clickedRuns: ClickedRunFile['runs'] = [];
const keepRuns: KeepRunFile['runs'] = [];

function show(text: string, progress?: number): void {
  status.textContent = text;
  bar.hidden = progress === undefined;
  bar.value = progress ?? 0;
}

/** One run at a time: two loaded models may not fit on the graphics card. */
function setRunning(running: boolean): void {
  for (const button of [runButton, runClickedButton, runKeepButton]) button.disabled = running;
  for (const input of [languageSelect, levelSelect, promptSelect, phrasesBox]) input.disabled = running;
  stopButton.disabled = !running;
}

function log(text: string): void {
  const line = document.createElement('li');
  line.textContent = text;
  element('log').append(line);
}

async function showModels(): Promise<void> {
  const boxes = [...document.querySelectorAll<HTMLInputElement>('#models input')];
  const downloaded = await loadLocalModels();
  const box = element('models');
  for (const row of box.querySelectorAll('div')) row.remove();
  for (const model of ALL_LOCAL_MODELS) {
    const row = document.createElement('div');
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = model.id;
    // At first the default and the newest candidate, to compare them.
    const suggested = model.id === LOCAL_MODELS[0].id || model.id === CANDIDATE_MODELS[0].id;
    input.checked = boxes.find((old) => old.value === model.id)?.checked ?? suggested;
    const state = downloaded.includes(model.id)
      ? 'on this device'
      : `not on this device: Run downloads ${formatGigabytes(model.downloadBytes)} first`;
    label.append(input, ` ${model.label} (${state})`);
    row.append(label);
    if (downloaded.includes(model.id)) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = `Remove ${model.label}`;
      remove.disabled = controller !== null;
      remove.addEventListener('click', () => void removeLocalModel(model.id).then(showModels));
      row.append(remove);
    }
    box.append(row);
  }
}

/** Loads the model from a cold start and times each phase. */
async function load(model: LocalModelId): Promise<LoadTimes> {
  const { label } = getLocalModel(model);
  localEngine.stop();
  const start = performance.now();
  let downloadEnd: number | undefined;
  let prepareStart: number | undefined;
  let downloading = false;
  const unsubscribe = localEngine.subscribe(() => {
    const state = localEngine.getStatus();
    if (state.kind === 'downloading') downloading = true;
    if (state.kind === 'loading' && downloading) downloadEnd ??= performance.now();
    if (state.kind === 'preparing') prepareStart ??= performance.now();
    if (state.kind === 'downloading' || state.kind === 'loading' || state.kind === 'preparing') {
      show(`${label}: ${state.kind}…`, state.progress);
    }
  });
  try {
    await localEngine.download(model);
  } finally {
    unsubscribe();
  }
  const end = performance.now();
  const prepared = prepareStart ?? end;
  return {
    ...(downloadEnd === undefined ? {} : { downloadMs: Math.round(downloadEnd - start) }),
    loadMs: Math.round(prepared - (downloadEnd ?? start)),
    prepareMs: Math.round(end - prepared),
  };
}

/** The choices of the top section. */
function setup(): { language: EvalLanguage; level: Level; promptVersion: PromptVersion; phrases: boolean } {
  return {
    language: languageSelect.value as EvalLanguage,
    level: levelSelect.value as Level,
    promptVersion: promptSelect.value as PromptVersion,
    phrases: phrasesBox.checked,
  };
}

function describeSetup(): void {
  const { language, level, promptVersion, phrases } = setup();
  const chosen = DATA[language];
  element('data').textContent =
    `${chosen.paragraphs.length} ${language === 'en' ? 'English' : 'Dutch'} paragraphs to simplify to ${level} with prompt ${promptVersion}` +
    `${phrases ? ` and ${chosen.sentences.length} sentences for phrase help` : ''}, per model. Nothing is sent anywhere.`;
}

/** Chrome only opens the translator right after a click, so call this first. */
async function startTranslator(signal: AbortSignal, language: EvalLanguage) {
  const api = chromeTranslatorApi();
  if (!api) throw new Error('This browser has no built-in Translator.');
  const start = performance.now();
  const translator = await openTranslator(
    api,
    { from: language, to: HELP_LANGUAGE },
    { signal, onProgress: (progress) => show('Chrome Translator: downloading the languages…', progress) },
  );
  return { translator, createMs: Math.round(performance.now() - start) };
}

async function translateAll(opening: ReturnType<typeof startTranslator>, language: EvalLanguage, signal: AbortSignal): Promise<void> {
  try {
    show('Chrome Translator: translating the phrases…');
    const { translator, createMs } = await opening;
    const sameLanguage = runs.filter((run) => (run.language ?? 'nl') === language);
    const translated = await translatePhrases((text) => translator.translate(text), DATA[language].sentences, sameLanguage, signal);
    translation = { language, createMs, ...translated };
    translator.destroy();
    log(`Chrome Translator: done, ${translation.ms.length} translations.`);
  } catch (error) {
    signal.throwIfAborted();
    translation = { language, error: String(error), ms: [], expected: [], found: [] };
    log(`Chrome Translator: ${String(error)}`);
  }
  saveButton.disabled = false;
}

async function run(): Promise<void> {
  const chosen = [...document.querySelectorAll<HTMLInputElement>('#models input:checked')].map((input) => input.value);
  const { signal } = (controller = new AbortController());
  const { language, level, promptVersion, phrases } = setup();
  const opening = element<HTMLInputElement>('translate').checked && phrases ? startTranslator(signal, language) : undefined;
  opening?.catch(() => {}); // Reported by translateAll.
  setRunning(true);
  await showModels();
  try {
    for (const { id, label } of ALL_LOCAL_MODELS.filter((model) => chosen.includes(model.id))) {
      signal.throwIfAborted();
      const startedAt = new Date().toISOString();
      try {
        const times = await load(id);
        const answers = await runLocalEval(createWebLLMProvider({ model: id, engine: localEngine }), DATA[language], {
          level,
          helpLanguage: HELP_LANGUAGE,
          language,
          promptVersion,
          phrases,
          signal,
          onProgress: (done, total) => show(`${label}: ${done} of ${total} answers`, done / total),
        });
        runs.push({ model: id, label, startedAt, language, level, promptVersion, load: times, ...answers });
        const failed = [...answers.simplify, ...answers.phrases].filter((answer) => answer.error).length;
        log(`${label}: done, ${failed} failed.`);
        saveButton.disabled = false;
      } catch (error) {
        signal.throwIfAborted();
        log(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (opening) await translateAll(opening, language, signal);
    show(runs.length > 0 || translation ? 'Done. Click "Save results".' : 'No results.');
  } catch {
    show('Stopped.');
  } finally {
    localEngine.stop();
    controller = null;
    setRunning(false);
    await showModels();
  }
}

/**
 * Opens a translator for every language pair the four ways use. Chrome only
 * opens one right after a click, so this runs first, before any await.
 */
function openTranslators(signal: AbortSignal): TranslateText {
  const api = chromeTranslatorApi();
  const open = new Map<string, Promise<Translator>>();
  const translatorFor = (from: string, to: string) => {
    if (!api) return Promise.reject(new Error('This browser has no built-in Translator.'));
    const key = `${from}>${to}`;
    let opening = open.get(key);
    if (!opening) {
      opening = api.create({ sourceLanguage: from, targetLanguage: to, signal });
      open.set(key, opening);
    }
    return opening;
  };
  for (const [from, to] of [['nl', HELP_LANGUAGE], ['en', HELP_LANGUAGE]] as const) translatorFor(from, to).catch(() => {});
  return async (text, from, to) => (await (await translatorFor(from, to)).translate(text)).trim();
}

async function runClicked(): Promise<void> {
  const chosen = [...document.querySelectorAll<HTMLInputElement>('#models input:checked')].map((input) => input.value);
  const { signal } = (controller = new AbortController());
  const translate = openTranslators(signal);
  setRunning(true);
  await showModels();
  try {
    for (const { id, label } of ALL_LOCAL_MODELS.filter((model) => chosen.includes(model.id))) {
      signal.throwIfAborted();
      const startedAt = new Date().toISOString();
      try {
        await load(id);
        const answers = await runClickedEval(createWebLLMProvider({ model: id, engine: localEngine }), translate, data.sentences, {
          level: LEVEL,
          helpLanguage: HELP_LANGUAGE,
          signal,
          onProgress: (done, total) => show(`${label}: ${done} of ${total} clicks`, done / total),
        });
        clickedRuns.push({ model: id, label, startedAt, answers });
        log(`${label}: comparison done, ${answers.filter((answer) => answer.error).length} failed.`);
        saveClickedButton.disabled = false;
      } catch (error) {
        signal.throwIfAborted();
        log(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    show(clickedRuns.length > 0 ? 'Done. Click "Save comparison".' : 'No results.');
  } catch {
    show('Stopped.');
  } finally {
    localEngine.stop();
    controller = null;
    setRunning(false);
    await showModels();
  }
}

/**
 * Only the default model: it is the one with the meaning errors, and nobody
 * has to untick a model that would be downloaded first.
 */
async function runKeep(): Promise<void> {
  const { id, label } = LOCAL_MODELS[0];
  const { signal } = (controller = new AbortController());
  setRunning(true);
  await showModels();
  // Saved as it grows, so a run that stops halfway is not lost.
  const run: KeepModelRun = { model: id, label, startedAt: new Date().toISOString(), pairs: [] };
  try {
    await load(id);
    await runKeepEval(createWebLLMProvider({ model: id, engine: localEngine }), data.paragraphs, {
      signal,
      onPair: (pair, done, total) => {
        if (run.pairs.length === 0) keepRuns.push(run);
        run.pairs.push(pair);
        saveKeepButton.disabled = false;
        show(`${label}: ${done} of ${total} paragraphs (${pair.level}, round ${pair.round})`, done / total);
      },
    });
    const failed = run.pairs.filter((pair) => pair.plain.error || pair.keep?.error).length;
    log(`${label}: rule comparison done, ${failed} failed.`);
    show('Done. Click "Save rule comparison".');
  } catch (error) {
    if (!signal.aborted) log(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    show(run.pairs.length > 0 ? 'Stopped. "Save rule comparison" saves the answers so far.' : 'Stopped.');
  } finally {
    localEngine.stop();
    controller = null;
    setRunning(false);
    await showModels();
  }
}

function saveKeep(): void {
  const file: KeepRunFile = {
    format: KEEP_RUN_FORMAT,
    gpu,
    userAgent: navigator.userAgent,
    promptVersion: KEEP_PROMPT_VERSION,
    runs: keepRuns,
  };
  download(file, 'readdial-keep-eval.json');
}

function download(json: unknown, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function saveClicked(): void {
  const file: ClickedRunFile = {
    format: CLICKED_RUN_FORMAT,
    gpu,
    userAgent: navigator.userAgent,
    level: LEVEL,
    helpLanguage: HELP_LANGUAGE,
    runs: clickedRuns,
  };
  download(file, 'readdial-clicked-eval.json');
}

function save(): void {
  const file: LocalRunFile = {
    format: LOCAL_RUN_FORMAT,
    gpu,
    userAgent: navigator.userAgent,
    level: LEVEL,
    helpLanguage: HELP_LANGUAGE,
    promptVersion: LOCAL_PROMPT_VERSION,
    phrasePromptVersion: LATEST_PHRASE_PROMPT_VERSION,
    runs,
    ...(translation ? { translation } : {}),
  };
  download(file, 'readdial-local-eval.json');
}

async function start(): Promise<void> {
  for (const { version, label } of PROMPT_CHOICES) promptSelect.add(new Option(label, version));
  for (const input of [languageSelect, levelSelect, promptSelect, phrasesBox]) input.addEventListener('change', describeSetup);
  describeSetup();
  const clicks = data.sentences.reduce((sum, item) => sum + clicksFor(item).length, 0);
  element('clicked-data').textContent =
    `Clicks the first word of each of the ${clicks} expected phrases and explains it in ${CLICKED_WAYS.length} ways (${clicks * CLICKED_WAYS.length} answers per model), with Chrome's built-in Translator. Nothing is sent anywhere.`;
  element('keep-data').textContent =
    `Simplifies the ${data.paragraphs.length} paragraphs with ${LOCAL_MODELS[0].label}, once as usual and once with the rule sentences kept (${KEEP_ROUNDS.map(({ level, round }) => `${level} round ${round}`).join(', ')}). It ignores the choice of models above. Nothing is sent anywhere.`;
  await showModels();
  const support = await checkLocalSupport();
  if (!support.ok) {
    element('gpu').textContent = support.reason;
    return;
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  gpu = [adapter?.info.vendor, adapter?.info.architecture].filter(Boolean).join(' ') || 'unknown';
  element('gpu').textContent = gpu;
  setRunning(false);
}

runKeepButton.addEventListener('click', () => void runKeep());
saveKeepButton.addEventListener('click', saveKeep);
runClickedButton.addEventListener('click', () => void runClicked());
saveClickedButton.addEventListener('click', saveClicked);
runButton.addEventListener('click', () => void run());
stopButton.addEventListener('click', () => {
  controller?.abort();
  localEngine.stop();
});
saveButton.addEventListener('click', save);
void start();
