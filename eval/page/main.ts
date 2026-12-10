// Measures the local models in the browser and saves the answers as JSON:
//   npm run build:eval, reload the extension, open chrome-extension://<id>/eval.html
//   npm run eval -- --from-json <the saved file>

import { ALL_LOCAL_MODELS, CANDIDATE_MODELS, LOCAL_MODELS, formatGigabytes, getLocalModel, type LocalModelId } from '../../src/lib/local/models';
import { localEngine, removeLocalModel } from '../../src/lib/local/local-engine';
import { checkLocalSupport } from '../../src/lib/local/support';
import { LATEST_PHRASE_PROMPT_VERSION } from '../../src/lib/phrases/prompts';
import { createWebLLMProvider } from '../../src/lib/providers/webllm';
import { loadLocalModels } from '../../src/lib/settings/storage';
import { LATEST_PROMPT_VERSION } from '../../src/lib/simplify/prompts';
// Only the dev data: the test split stays out of reach here.
import paragraphsRaw from '../data/dev.jsonl?raw';
import sentencesRaw from '../data/phrases-dev.jsonl?raw';
import { parseJsonl, type EvalItem, type PhraseItem } from '../items';
import { LOCAL_RUN_FORMAT, runLocalEval, type LoadTimes, type LocalRunFile } from '../local-run';
import { translatePhrases, type TranslationRun } from '../translation';

// The same as the cloud runs these results are compared with.
const LEVEL = 'B1';
const HELP_LANGUAGE = 'tr';

const data = {
  paragraphs: parseJsonl<EvalItem>(paragraphsRaw, 'dev.jsonl'),
  sentences: parseJsonl<PhraseItem>(sentencesRaw, 'phrases-dev.jsonl'),
};

/** Chrome's Translator; TypeScript does not know it yet. */
interface TranslatorApi {
  create(options: {
    sourceLanguage: string;
    targetLanguage: string;
    signal?: AbortSignal;
    monitor?: (monitor: EventTarget) => void;
  }): Promise<{ translate(text: string): Promise<string>; destroy(): void }>;
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing`);
  return found as T;
}
const runButton = element<HTMLButtonElement>('run');
const stopButton = element<HTMLButtonElement>('stop');
const saveButton = element<HTMLButtonElement>('save');
const status = element('status');
const bar = element<HTMLProgressElement>('progress');

let gpu = 'unknown';
const runs: LocalRunFile['runs'] = [];
let translation: TranslationRun | undefined;
let controller: AbortController | null = null;

function show(text: string, progress?: number): void {
  status.textContent = text;
  bar.hidden = progress === undefined;
  bar.value = progress ?? 0;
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

/** Chrome only opens the translator right after a click, so call this first. */
async function openTranslator(signal: AbortSignal) {
  const api = (globalThis as { Translator?: TranslatorApi }).Translator;
  if (!api) throw new Error('This browser has no built-in Translator.');
  const start = performance.now();
  const translator = await api.create({
    sourceLanguage: 'nl',
    targetLanguage: HELP_LANGUAGE,
    signal,
    monitor: (monitor) =>
      monitor.addEventListener('downloadprogress', (event) =>
        show('Chrome Translator: downloading the languages…', (event as ProgressEvent).loaded),
      ),
  });
  return { translator, createMs: Math.round(performance.now() - start) };
}

async function translateAll(opening: ReturnType<typeof openTranslator>, signal: AbortSignal): Promise<void> {
  try {
    show('Chrome Translator: translating the phrases…');
    const { translator, createMs } = await opening;
    translation = { createMs, ...(await translatePhrases((text) => translator.translate(text), data.sentences, runs, signal)) };
    translator.destroy();
    log(`Chrome Translator: done, ${translation.ms.length} translations.`);
  } catch (error) {
    signal.throwIfAborted();
    translation = { error: String(error), ms: [], expected: [], found: [] };
    log(`Chrome Translator: ${String(error)}`);
  }
  saveButton.disabled = false;
}

async function run(): Promise<void> {
  const chosen = [...document.querySelectorAll<HTMLInputElement>('#models input:checked')].map((input) => input.value);
  const { signal } = (controller = new AbortController());
  const opening = element<HTMLInputElement>('translate').checked ? openTranslator(signal) : undefined;
  opening?.catch(() => {}); // Reported by translateAll.
  runButton.disabled = true;
  stopButton.disabled = false;
  await showModels();
  try {
    for (const { id, label } of ALL_LOCAL_MODELS.filter((model) => chosen.includes(model.id))) {
      signal.throwIfAborted();
      const startedAt = new Date().toISOString();
      try {
        const times = await load(id);
        const answers = await runLocalEval(createWebLLMProvider({ model: id, engine: localEngine }), data, {
          level: LEVEL,
          helpLanguage: HELP_LANGUAGE,
          signal,
          onProgress: (done, total) => show(`${label}: ${done} of ${total} answers`, done / total),
        });
        runs.push({ model: id, label, startedAt, load: times, ...answers });
        const failed = [...answers.simplify, ...answers.phrases].filter((answer) => answer.error).length;
        log(`${label}: done, ${failed} failed.`);
        saveButton.disabled = false;
      } catch (error) {
        signal.throwIfAborted();
        log(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (opening) await translateAll(opening, signal);
    show(runs.length > 0 || translation ? 'Done. Click "Save results".' : 'No results.');
  } catch {
    show('Stopped.');
  } finally {
    localEngine.stop();
    controller = null;
    stopButton.disabled = true;
    runButton.disabled = false;
    await showModels();
  }
}

function save(): void {
  const file: LocalRunFile = {
    format: LOCAL_RUN_FORMAT,
    gpu,
    userAgent: navigator.userAgent,
    level: LEVEL,
    helpLanguage: HELP_LANGUAGE,
    promptVersion: LATEST_PROMPT_VERSION,
    phrasePromptVersion: LATEST_PHRASE_PROMPT_VERSION,
    runs,
    ...(translation ? { translation } : {}),
  };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  link.download = 'readdial-local-eval.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

async function start(): Promise<void> {
  element('data').textContent =
    `${data.paragraphs.length} paragraphs to simplify to ${LEVEL} and ${data.sentences.length} sentences for phrase help, per model. Nothing is sent anywhere.`;
  await showModels();
  const support = await checkLocalSupport();
  if (!support.ok) {
    element('gpu').textContent = support.reason;
    return;
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  gpu = [adapter?.info.vendor, adapter?.info.architecture].filter(Boolean).join(' ') || 'unknown';
  element('gpu').textContent = gpu;
  runButton.disabled = false;
}

runButton.addEventListener('click', () => void run());
stopButton.addEventListener('click', () => {
  controller?.abort();
  localEngine.stop();
});
saveButton.addEventListener('click', save);
void start();
