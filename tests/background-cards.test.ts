import { LOCAL_PROMPT_VERSION } from '@/lib/simplify/prompts';
import { LOCAL_AHEAD_PARAGRAPHS } from '@/lib/simplify/queue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import type { Browser } from 'wxt/browser';
import {
  AUTO_FIRST_PARAGRAPHS,
  aheadParagraphs,
  afterNavigation,
  answerKey,
  nextAhead,
  onCloudSitesChanged,
  textAt,
  answersOfSites,
  explainLocalWord,
  hostPageCards,
  isKeyOf,
  keepAfterPanel,
  phrasesKey,
  providerOf,
  readArticle,
  rememberAnswer,
  siteOf,
  startPageCards,
  type HostOptions,
  type TabCards,
} from '@/lib/page-cards/background-cards';
import { keepAnswer } from '@/lib/page-cards/kept-answers';
import { loadNotebook } from '@/lib/notebook/store';
import { PAGE_CARDS_BACKGROUND_PORT, isBackgroundCardsCommand, isPageToPanel, type PanelToPage } from '@/lib/page-cards/protocol';
import { locatePhrases } from '@/lib/phrases/locate';
import { keepSignIn } from '@/lib/providers/chatgpt-session';
import { ProviderError } from '@/lib/providers/types';
import { allowCloudSite } from '@/lib/settings/cloud-sites';
import { DEFAULT_SETTINGS, readingSettings, toolbarOpensWindow, withDefaults } from '@/lib/settings/schema';
import { saveApiKey, updateSettings } from '@/lib/settings/storage';

// These tests read as a Turkish reader's: a new install in a Turkish browser
// gets its help in Turkish (see helpLanguageFor).
beforeEach(() => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('tr-TR');
});

const DUTCH =
  'De gemeente wil dat meer mensen met de fiets naar het werk gaan, omdat dat goed is voor de gezondheid en het milieu.';
const cloud = readingSettings({ ...DEFAULT_SETTINGS, provider: 'openrouter', model: 'google/gemma-4-31b-it' }, 'nl');

describe('toolbarOpensWindow', () => {
  it('opens the small window once a model is set up, cloud or local', () => {
    expect(toolbarOpensWindow(cloud, true)).toBe(true);
    expect(toolbarOpensWindow(cloud, false)).toBe(false);
    expect(toolbarOpensWindow({ ...cloud, provider: 'webllm' }, true)).toBe(true);
    expect(toolbarOpensWindow({ ...cloud, toolbarOpens: 'panel' }, true)).toBe(false);
  });

  it('defaults to the small window, also for settings saved before it existed', () => {
    expect(withDefaults({ level: 'A2' }).toolbarOpens).toBe('window');
    expect(withDefaults({ toolbarOpens: 'panel' }).toolbarOpens).toBe('panel');
    expect(withDefaults({ toolbarOpens: 'popup' as never }).toolbarOpens).toBe('window');
  });
});

describe('cloud or this computer, in what is kept', () => {
  const local = { ...cloud, provider: 'webllm' as const };

  it('tells a cloud answer from a local one, whatever the page says', () => {
    const site = 'https://www.nos.nl';
    for (const key of [answerKey, phrasesKey]) {
      expect(isKeyOf('openrouter', key(cloud, site, 'Een tekst met |webllm: erin.'))).toBe(true);
      expect(isKeyOf('openrouter', key(local, site, 'Een tekst met |openrouter: erin.'))).toBe(false);
    }
  });

  it('never takes an answer from Ollama for a cloud one, nor the other way round', () => {
    const ollama = { ...cloud, provider: 'ollama' as const, ollamaModel: 'qwen3.5:4b' };
    const site = 'https://www.nos.nl';
    for (const key of [answerKey, phrasesKey]) {
      for (const provider of ['openrouter', 'chatgpt'] as const) expect(isKeyOf(provider, key(ollama, site, 'x'))).toBe(false);
      expect(isKeyOf('ollama', key(cloud, site, 'x'))).toBe(false);
      expect(key(ollama, site, 'x')).not.toBe(key({ ...ollama, ollamaModel: 'qwen3.5:9b' }, site, 'x'));
    }
  });

  it('takes a tab without a provider for the cloud', () => {
    expect(providerOf({})).toBe('openrouter');
    expect(providerOf({ provider: 'webllm' })).toBe('webllm');
  });
});

describe('background card helpers', () => {
  it('names a page by the site the cloud consent uses', () => {
    expect(siteOf('https://www.nos.nl/artikel/1?x=2#top')).toBe('https://www.nos.nl');
    expect(siteOf('chrome://extensions')).toBeNull();
    expect(siteOf(undefined)).toBeNull();
  });

  it('keeps the help on within one site and turns it off elsewhere or without an address', () => {
    const state = { url: 'https://www.nos.nl/artikel/1', site: 'https://www.nos.nl', picks: [] };
    expect(afterNavigation(undefined, 'https://www.nos.nl/artikel/2')).toBe('nothing');
    expect(afterNavigation(state, 'https://www.nos.nl/artikel/2')).toBe('restart');
    expect(afterNavigation(state, 'https://nos.nl/artikel/2')).toBe('stop');
    expect(afterNavigation(state, undefined)).toBe('stop');
  });

  it('keys answers by language, level, model, site and text', () => {
    const key = answerKey(cloud, 'https://www.nos.nl', ' Een  tekst ');
    expect(key).toBe(answerKey(cloud, 'https://www.nos.nl', 'Een tekst'));
    expect(key).not.toBe(answerKey({ ...cloud, level: 'A2' }, 'https://www.nos.nl', 'Een tekst'));
    expect(key).not.toBe(answerKey({ ...cloud, language: 'en' }, 'https://www.nos.nl', 'Een tekst'));
    expect(key).not.toBe(answerKey(cloud, 'https://nos.nl', 'Een tekst'));
  });

  it('keeps the newest answers only, and drops those of forgotten sites', () => {
    let answers: [string, string][] = [];
    answers = rememberAnswer(answers, 'a\nhttps://a.nl\nx', '1', 2);
    answers = rememberAnswer(answers, 'b\nhttps://b.nl\nx', '2', 2);
    answers = rememberAnswer(answers, 'a\nhttps://a.nl\nx', '3', 2);
    answers = rememberAnswer(answers, 'c\nhttps://a.nl\nx', '4', 2);
    expect(answers).toEqual([
      ['a\nhttps://a.nl\nx', '3'],
      ['c\nhttps://a.nl\nx', '4'],
    ]);
    expect(answersOfSites(answers, ['https://b.nl'])).toEqual([]);
  });

  it('only takes the stop command as a command', () => {
    expect(isBackgroundCardsCommand({ type: 'readdial/cards-stop' })).toBe(true);
    expect(isBackgroundCardsCommand({ type: 'readdial/cards-start', url: 'x' })).toBe(false);
  });
});

/** A connection as the page opens it, with what the background script sends back. */
function fakePort(url: string, tabId = 7) {
  const sent: PanelToPage[] = [];
  let onMessage: (message: unknown) => void = () => {};
  const port = {
    name: PAGE_CARDS_BACKGROUND_PORT,
    sender: { tab: { id: tabId }, url, frameId: 0 },
    postMessage: (message: PanelToPage) => sent.push(message),
    onMessage: { addListener: (listener: typeof onMessage) => (onMessage = listener) },
    onDisconnect: { addListener: () => {} },
    disconnect: vi.fn(),
  };
  return { port: port as unknown as Browser.runtime.Port, sent, send: (message: unknown) => onMessage(message) };
}

async function turnOn(tabId: number, url: string) {
  // What startPageCards stores; the page script itself is not in these tests.
  await fakeBrowser.storage.session.set({
    pageCards: { [tabId]: { url, site: new URL(url).origin, picks: [] } },
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('hostPageCards', () => {
  const page = 'https://www.nos.nl/artikel/1';
  let simplify: ReturnType<typeof vi.fn>;
  let options: HostOptions;

  beforeEach(async () => {
    fakeBrowser.reset();
    simplify = vi.fn(async () => ({ text: 'Sade tekst.', model: 'm', promptVersion: 'v4' }));
    options = { simplify: simplify as never, createProvider: (() => ({})) as never };
    await updateSettings({ provider: 'openrouter', model: 'google/gemma-4-31b-it' });
    await saveApiKey('sk-test');
    await allowCloudSite('openrouter', 'https://www.nos.nl');
  });

  it('simplifies a clicked text once and remembers the answer', async () => {
    await turnOn(7, page);
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, options);
    send({ type: 'pick', text: DUTCH });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ type: 'card', content: { kind: 'done' } }));
    expect(sent.map((message) => message.type)).toEqual(['picked', 'card', 'card']);
    expect(sent[0]).toEqual({ type: 'picked', text: DUTCH, index: 0 });
    // The reader gets help in Turkish (the default), so the card speaks Turkish too.
    expect(sent[1]).toMatchObject({ index: 0, content: { kind: 'waiting' }, label: 'ReadDial · B1 · bulutta' });

    send({ type: 'pick', text: DUTCH });
    await vi.waitFor(() => expect(sent).toHaveLength(5));
    expect(sent[4]).toMatchObject({ content: { kind: 'done', text: 'Sade tekst.' } });
    expect(simplify).toHaveBeenCalledTimes(1);
  });

  it('sends nothing for a site that is not allowed', async () => {
    const other = 'https://www.ad.nl/nieuws/1';
    await turnOn(7, other);
    const { port, sent, send } = fakePort(other);
    hostPageCards(port, options);
    send({ type: 'pick', text: DUTCH });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'not-simplified' } }));
    expect(simplify).not.toHaveBeenCalled();
  });

  it('turns the page off when the help is not on for this tab or this site', async () => {
    await turnOn(7, 'https://www.ad.nl/nieuws/1');
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, options);
    send({ type: 'pick', text: DUTCH });
    await vi.waitFor(() => expect(sent).toEqual([{ type: 'off' }]));
    expect(simplify).not.toHaveBeenCalled();
  });

  it('turns the page off when another model was chosen since the help was turned on', async () => {
    await updateSettings({ provider: 'webllm' });
    await turnOn(7, page);
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, options);
    send({ type: 'pick', text: DUTCH });
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ type: 'off' }));
    expect(simplify).not.toHaveBeenCalled();
  });

  describe('with ChatGPT', () => {
    beforeEach(async () => {
      await updateSettings({ provider: 'chatgpt' });
      await keepSignIn('client-1', { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600_000 });
      await fakeBrowser.storage.session.set({
        pageCards: { 7: { url: page, site: 'https://www.nos.nl', picks: [], provider: 'chatgpt' } },
      });
    });

    it('needs a yes of its own for the site, and a connection', async () => {
      const { port, sent, send } = fakePort(page);
      hostPageCards(port, options);
      send({ type: 'pick', text: DUTCH });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'not-simplified' } }));
      expect(simplify).not.toHaveBeenCalled();

      await allowCloudSite('chatgpt', 'https://www.nos.nl');
      send({ type: 'pick', text: DUTCH });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done' } }));
      expect(simplify.mock.calls[0]?.[2]).toMatchObject({ promptVersion: 'v7' });
    });

    it('asks only about the clicked word, and links to the usage page at the limit', async () => {
      await allowCloudSite('chatgpt', 'https://www.nos.nl');
      const analyze = vi.fn(async () => ({ phrases: [] }));
      const { port, sent, send } = fakePort(page);
      hostPageCards(port, { ...options, analyze: analyze as never });
      send({ type: 'pick', text: DUTCH });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done' } }));
      send({ type: 'word', index: 0, offset: 1 });
      await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
      expect((analyze.mock.calls[0] as unknown[])[2]).toMatchObject({ focus: 0, scope: 'clicked', clickedVersion: 'v3' });

      simplify.mockRejectedValue(new ProviderError('plan-limit', 'x'));
      send({ type: 'pick', text: `${DUTCH} Nog een zin.` });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'error', link: 'usage' } }));
    });
  });

  const ENGLISH =
    'The council wants more people to cycle to work, because it is good for their health and for the environment, and it also wants to build safer roads with more space for bikes.';

  it('does not send text in a language the reader does not read', async () => {
    await updateSettings({ readingLanguages: ['nl'] });
    await turnOn(7, page);
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, options);
    send({ type: 'pick', text: ENGLISH });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'not-simplified' } }));
    expect(simplify).not.toHaveBeenCalled();
  });

  it('simplifies a text in English as English, at the English level, for a reader of both', async () => {
    await updateSettings({ levels: { nl: 'A2', en: 'B2' } });
    await turnOn(7, page);
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, options);
    send({ type: 'pick', text: ENGLISH });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done', lang: 'en' } }));
    expect(simplify).toHaveBeenCalledWith(expect.anything(), ENGLISH, expect.objectContaining({ language: 'en', level: 'B2' }));
    expect(sent.at(-1)).toMatchObject({ label: 'ReadDial · B2 · bulutta' });
    // A Dutch text on the same page keeps the Dutch level.
    send({ type: 'pick', text: DUTCH });
    await vi.waitFor(() => expect(simplify).toHaveBeenCalledTimes(2));
    expect(simplify).toHaveBeenLastCalledWith(expect.anything(), DUTCH, expect.objectContaining({ language: 'nl', level: 'A2' }));
  });

  it('refuses connections that are not from a page tab', async () => {
    const { port, send, sent } = fakePort(page);
    (port.sender as { frameId: number }).frameId = 3;
    hostPageCards(port, options);
    send({ type: 'pick', text: DUTCH });
    await settle();
    expect(port.disconnect).toHaveBeenCalled();
    expect(sent).toEqual([]);
  });

  describe('a word clicked in the card', () => {
    const simple = 'Mensen gaan met de fiets naar het werk.';
    const at = (word: string) => simple.indexOf(word);
    let analyze: ReturnType<typeof vi.fn>;

    beforeEach(() => {
      simplify.mockImplementation(async () => ({ text: simple, model: 'm', promptVersion: 'v4' }));
      analyze = vi.fn(async (_provider: unknown, text: string) => ({
        phrases: locatePhrases(text, [{ parts: ['fiets'], lemma: 'de fiets', meaning: 'bisiklet', explanation: 'Bir taşıt.' }]),
        dropped: 0,
        model: 'm',
        promptVersion: 'v2',
        requests: 1,
      }));
      options.analyze = analyze as never;
    });

    async function simplified() {
      await turnOn(7, page);
      const connection = fakePort(page);
      hostPageCards(connection.port, options);
      connection.send({ type: 'pick', text: DUTCH });
      await vi.waitFor(() => expect(connection.sent.at(-1)).toMatchObject({ content: { kind: 'done' } }));
      return connection;
    }

    it('makes the words of a simplified text clickable', async () => {
      const { sent } = await simplified();
      expect(sent.at(-1)).toMatchObject({ content: { kind: 'done', text: simple, help: { phrases: [], active: null } } });
    });

    it('asks the model once, naming the clicked word, and opens known phrases without a request', async () => {
      const { sent, send } = await simplified();
      send({ type: 'word', index: 0, offset: at('fiets') + 2 });
      await vi.waitFor(() =>
        expect(sent.at(-1)).toMatchObject({ content: { help: { looking: false, details: { meaning: 'bisiklet' } } } }),
      );
      expect(sent.at(-2)).toMatchObject({ content: { help: { looking: true } } });
      expect(analyze).toHaveBeenCalledTimes(1);
      expect(analyze.mock.calls[0]?.[2]).toMatchObject({ focus: at('fiets'), helpLanguage: 'tr', priority: 'user', promptVersion: 'v3' });

      const before = sent.length;
      send({ type: 'word', index: 0, offset: at('fiets') });
      await vi.waitFor(() => expect(sent).toHaveLength(before + 1));
      expect(sent.at(-1)).toMatchObject({ content: { help: { details: { meaning: 'bisiklet' } } } });
      expect(analyze).toHaveBeenCalledTimes(1);

      // Phrases already found are underlined when the card opens again.
      send({ type: 'pick', text: DUTCH });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { help: { active: null } } }));
      expect((sent.at(-1) as { content: { help: { phrases: unknown[] } } }).content.help.phrases).toHaveLength(1);
    });

    it('puts each opened phrase in the word notebook once per click, with the site', async () => {
      const { sent, send } = await simplified();
      send({ type: 'word', index: 0, offset: at('fiets') });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { help: { details: { meaning: 'bisiklet' } } } }));
      await vi.waitFor(async () => expect(await loadNotebook()).toHaveLength(1));
      const [entry] = await loadNotebook();
      expect(entry).toMatchObject({ lemma: 'de fiets', helpLanguage: 'tr', lookups: 1 });
      expect(entry?.examples[0]).toMatchObject({
        sentence: simple,
        meaning: 'bisiklet',
        site: 'nos.nl',
      });

      send({ type: 'word', index: 0, offset: at('fiets') + 1 });
      await vi.waitFor(async () => expect((await loadNotebook())[0]?.lookups).toBe(2));

      // A word without an explanation is not saved.
      send({ type: 'word', index: 0, offset: at('werk') });
      await settle();
      await settle();
      expect(await loadNotebook()).toHaveLength(1);
    });

    it('explains a word clicked in the original paragraph as a text of its own, and keeps the card text', async () => {
      const { sent, send } = await simplified();
      const fiets = DUTCH.indexOf('fiets');
      send({ type: 'word', index: 0, offset: fiets + 1, original: true });
      await vi.waitFor(() =>
        expect(sent.at(-1)).toMatchObject({ content: { help: { looking: false, details: { meaning: 'bisiklet' } } } }),
      );
      const last = sent.at(-1) as unknown as { content: { text: string; help: Record<string, unknown> } };
      expect(last.content.text).toBe(simple);
      expect(last.content.help).toMatchObject({
        active: null,
        original: { spans: [{ start: fiets, end: fiets + 5 }], sentenceRange: { start: 0, end: DUTCH.length } },
      });
      expect(last.content.help.sentenceRange).toBeUndefined();
      expect(analyze).toHaveBeenCalledTimes(1);
      expect(analyze.mock.calls[0]?.[1]).toBe(DUTCH);
      expect(analyze.mock.calls[0]?.[2]).toMatchObject({ focus: fiets, priority: 'user' });
      await vi.waitFor(async () => expect((await loadNotebook())[0]?.examples[0]?.sentence).toBe(DUTCH));

      // The simplified text has phrases of its own: a click there asks about that text.
      send({ type: 'word', index: 0, offset: at('fiets') });
      await vi.waitFor(() => expect(analyze).toHaveBeenCalledTimes(2));
      expect(analyze.mock.calls[1]?.[1]).toBe(simple);
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { help: { active: 0, details: { meaning: 'bisiklet' } } } }));
      expect((sent.at(-1) as { content: { help: { original?: unknown } } }).content.help.original).toBeUndefined();

      // The original's phrase opens again without a request, and the card keeps its underlines.
      send({ type: 'word', index: 0, offset: fiets, original: true });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { help: { original: { spans: [{ start: fiets }] } } } }));
      expect(analyze).toHaveBeenCalledTimes(2);
      expect((sent.at(-1) as { content: { help: { phrases: unknown[] } } }).content.help.phrases).toHaveLength(1);
    });

    it('says so when the model explains another word than the one clicked', async () => {
      const { sent, send } = await simplified();
      const before = sent.length;
      send({ type: 'word', index: 0, offset: at('werk') });
      await vi.waitFor(() => expect(sent).toHaveLength(before + 2));
      expect(sent.at(-1)).toMatchObject({ content: { help: { message: '“werk” için açıklama bulunamadı.' } } });
    });

    it('shows the error and lets the reader click again', async () => {
      analyze.mockRejectedValueOnce(new Error('boom'));
      const { sent, send } = await simplified();
      const before = sent.length;
      send({ type: 'word', index: 0, offset: at('fiets') });
      await vi.waitFor(() => expect(sent).toHaveLength(before + 2));
      expect((sent.at(-1) as { content: { help: { message?: string } } }).content.help.message).toBeTruthy();
      send({ type: 'word', index: 0, offset: at('fiets') });
      await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { help: { details: { meaning: 'bisiklet' } } } }));
      expect(analyze).toHaveBeenCalledTimes(2);
    });

    it('sends nothing once the site is forgotten', async () => {
      const { sent, send } = await simplified();
      await fakeBrowser.storage.local.set({ cloudOrigins: [] });
      const before = sent.length;
      send({ type: 'word', index: 0, offset: at('fiets') });
      await settle();
      await settle();
      expect(analyze).not.toHaveBeenCalled();
      expect(sent).toHaveLength(before);
    });
  });

  it('keys phrases by help language and simplified text', () => {
    const key = phrasesKey(cloud, 'https://www.nos.nl', 'Een tekst.');
    expect(key).not.toBe(phrasesKey({ ...cloud, helpLanguage: 'en' }, 'https://www.nos.nl', 'Een tekst.'));
    expect(answersOfSites([[key, []]], ['https://www.nos.nl'])).toHaveLength(1);
    expect(answersOfSites([[key, []]], [])).toHaveLength(0);
  });
});

describe('the local model ahead of the reader', () => {
  const paragraph = (n: number) =>
    `De gemeente wil dat meer mensen met de fiets naar het werk gaan, en dat is stap ${n} van het plan voor de stad.`;
  it('takes all the article paragraphs worth simplifying: the local model has no page limit', () => {
    const blocks = [
      { kind: 'heading' as const, text: 'Meer fietsen' },
      ...[1, 2, 3, 4, 5].map((n) => ({ kind: 'paragraph' as const, text: paragraph(n) })),
      { kind: 'paragraph' as const, text: 'Kort.' },
    ];
    expect(aheadParagraphs(blocks, false, { readingLanguages: ['nl'] })).toEqual([1, 2, 3, 4, 5].map(paragraph));
    expect(aheadParagraphs(blocks, true, { readingLanguages: ['nl'] })).toEqual([]);
    const english = [{ kind: 'paragraph' as const, text: 'The council wants more people to cycle to work, because it is good for their health and for the environment.' }];
    expect(aheadParagraphs(english, false, { readingLanguages: ['nl'] })).toEqual([]);
    // A reader of English gets the English article ahead.
    expect(aheadParagraphs(english, false, { readingLanguages: ['nl', 'en'] })).toEqual([english[0]!.text]);
  });

  it('numbers picked texts after the article paragraphs', () => {
    const state = { url: 'u', site: 's', blocks: ['a', 'b'], picks: ['c'] };
    expect([0, 1, 2, 3].map((index) => textAt(state, index))).toEqual(['a', 'b', 'c', undefined]);
    expect(textAt({ url: 'u', site: 's', picks: ['c'] }, 0)).toBe('c');
  });

  it('does the first paragraphs only until the reader starts, then the rest in order', () => {
    const blocks = ['a', 'b', 'c', 'd', 'e'];
    const done = new Set<string>();
    const first = { url: 'u', site: 's', picks: [], blocks, auto: 'first' as const };
    const order: number[] = [];
    for (let next = nextAhead(first, (text) => done.has(text), new Set()); next >= 0; next = nextAhead(first, (text) => done.has(text), new Set())) {
      order.push(next);
      done.add(blocks[next] as string);
    }
    expect(order).toEqual([0, 1, 2].slice(0, AUTO_FIRST_PARAGRAPHS));
    expect(nextAhead({ ...first, auto: 'all' }, (text) => done.has(text), new Set())).toBe(3);
    expect(nextAhead({ ...first, auto: 'all' }, (text) => done.has(text), new Set([3]))).toBe(4);
    expect(nextAhead({ ...first, auto: undefined }, () => false, new Set())).toBe(-1);
  });

  it('works only a few paragraphs ahead of the furthest one the reader reached', () => {
    const blocks = Array.from({ length: 30 }, (_, n) => `p${n}`);
    const state = { url: 'u', site: 's', picks: [], blocks, auto: 'all' as const };
    const doneUpTo = (last: number) => (text: string) => Number(text.slice(1)) <= last;
    // Before the reader saw anything: the first LOCAL_AHEAD_PARAGRAPHS.
    expect(nextAhead(state, doneUpTo(LOCAL_AHEAD_PARAGRAPHS - 2), new Set())).toBe(LOCAL_AHEAD_PARAGRAPHS - 1);
    expect(nextAhead(state, doneUpTo(LOCAL_AHEAD_PARAGRAPHS - 1), new Set())).toBe(-1);
    // The reader reached paragraph 5: up to 5 + LOCAL_AHEAD_PARAGRAPHS.
    expect(nextAhead({ ...state, reached: 5 }, doneUpTo(5 + LOCAL_AHEAD_PARAGRAPHS - 1), new Set())).toBe(5 + LOCAL_AHEAD_PARAGRAPHS);
    expect(nextAhead({ ...state, reached: 5 }, doneUpTo(5 + LOCAL_AHEAD_PARAGRAPHS), new Set())).toBe(-1);
    // Never past the end of the article.
    expect(nextAhead({ ...state, reached: 28 }, doneUpTo(29), new Set())).toBe(-1);
  });

  it('goes on when the reader scrolls further down the page, and not before', async () => {
    fakeBrowser.reset();
    const page = 'https://www.ad.nl/nieuws/1';
    await updateSettings({ provider: 'webllm' });
    const blocks = Array.from({ length: 20 }, (_, n) => `${DUTCH} (${n})`);
    await fakeBrowser.storage.session.set({
      pageCards: { 7: { url: page, site: 'https://www.ad.nl', picks: [], blocks, provider: 'webllm', auto: 'all' } },
    });
    const simplified: string[] = [];
    const simplify = vi.fn(async (_provider: unknown, text: string) => {
      simplified.push(text);
      return { text: `Sade: ${text}`, model: 'm', promptVersion: 'v2' };
    });
    const options = { simplify: simplify as never, createLocalProvider: vi.fn(() => ({})) as never };
    const { port, send } = fakePort(page);
    hostPageCards(port, options);
    // The page tells what is on screen once it is marked; the reader has not scrolled yet.
    send({ type: 'reached', index: 1 });
    await vi.waitFor(() => expect(simplified).toHaveLength(2 + LOCAL_AHEAD_PARAGRAPHS));
    await settle();
    await settle();
    expect(simplified).toEqual(blocks.slice(0, 2 + LOCAL_AHEAD_PARAGRAPHS));
    // An older position changes nothing; a further one goes on to the end.
    send({ type: 'reached', index: 0 });
    send({ type: 'reached', index: 15 });
    await vi.waitFor(() => expect(simplified).toHaveLength(20));
    const { pageCards } = await fakeBrowser.storage.session.get('pageCards');
    expect((pageCards as Record<number, { reached?: number }>)[7]?.reached).toBe(15);
    expect((simplify.mock.calls[0] as unknown[])[2]).toMatchObject({ priority: 'background' });
  });

  it('goes on after a paragraph the reader clicked on the page, also without scrolling', async () => {
    fakeBrowser.reset();
    const page = 'https://www.ad.nl/nieuws/1';
    await updateSettings({ provider: 'webllm' });
    const blocks = Array.from({ length: 30 }, (_, n) => `${DUTCH} (${n})`);
    await fakeBrowser.storage.session.set({
      pageCards: { 7: { url: page, site: 'https://www.ad.nl', picks: [], blocks, provider: 'webllm', auto: 'all' } },
    });
    const simplified: string[] = [];
    const simplify = vi.fn(async (_provider: unknown, text: string) => {
      simplified.push(text);
      return { text: `Sade: ${text}`, model: 'm', promptVersion: 'v2' };
    });
    const { port, send } = fakePort(page);
    hostPageCards(port, { simplify: simplify as never, createLocalProvider: vi.fn(() => ({})) as never });
    send({ type: 'open', index: 12 });
    await vi.waitFor(() => expect(simplified).toHaveLength(13 + LOCAL_AHEAD_PARAGRAPHS));
    // Up to LOCAL_AHEAD_PARAGRAPHS after the clicked one, each once.
    expect([...simplified].sort()).toEqual(blocks.slice(0, 13 + LOCAL_AHEAD_PARAGRAPHS).sort());
  });

  it('keeps what the local model simplified when the cloud consent of a site is forgotten', async () => {
    fakeBrowser.reset();
    const localKey = answerKey({ ...cloud, provider: 'webllm' }, 'https://www.nos.nl', 'Een tekst.');
    const cloudKey = answerKey(cloud, 'https://www.nos.nl', 'Een tekst.');
    await fakeBrowser.storage.session.set({ pageCardAnswers: [[localKey, 'lokaal'], [cloudKey, 'bulut']] });
    // Another cloud's list says nothing about this one.
    await onCloudSitesChanged('chatgpt', []);
    expect((await fakeBrowser.storage.session.get('pageCardAnswers')).pageCardAnswers).toHaveLength(2);
    await onCloudSitesChanged('openrouter', []);
    const { pageCardAnswers } = await fakeBrowser.storage.session.get('pageCardAnswers');
    expect(pageCardAnswers).toEqual([[localKey, 'lokaal']]);
  });

  it('simplifies a marked paragraph with the local model, without consent or budget', async () => {
    fakeBrowser.reset();
    const page = 'https://www.ad.nl/nieuws/1';
    await updateSettings({ provider: 'webllm' });
    await fakeBrowser.storage.local.set({ downloadedModels: [DEFAULT_SETTINGS.localModel] });
    await fakeBrowser.storage.session.set({
      pageCards: { 7: { url: page, site: 'https://www.ad.nl', picks: [], blocks: [DUTCH], provider: 'webllm', auto: 'all' } },
    });
    const simplify = vi.fn(async () => ({ text: 'Sade tekst.', model: 'm', promptVersion: 'v2' }));
    const createLocalProvider = vi.fn(() => ({}));
    const createProvider = vi.fn(() => ({}));
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, { simplify: simplify as never, createLocalProvider: createLocalProvider as never, createProvider: createProvider as never });
    send({ type: 'open', index: 0 });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done', text: 'Sade tekst.', help: { phrases: [] } } }));
    expect(sent.at(-1)).toMatchObject({ label: 'ReadDial · B1 · bu bilgisayarda' });
    expect(createLocalProvider).toHaveBeenCalledWith(DEFAULT_SETTINGS.localModel, 'tr');
    expect(createProvider).not.toHaveBeenCalled();
    expect((simplify.mock.calls[0] as unknown[])[2]).toMatchObject({ priority: 'user', promptVersion: LOCAL_PROMPT_VERSION });
  });

  it('asks Ollama for a clicked paragraph itself: no download, consent or hidden page needed', async () => {
    fakeBrowser.reset();
    const page = 'https://www.ad.nl/nieuws/1';
    await updateSettings({ provider: 'ollama', ollamaModel: 'qwen3.5:4b' });
    await fakeBrowser.storage.session.set({
      pageCards: { 7: { url: page, site: 'https://www.ad.nl', picks: [], blocks: [DUTCH], provider: 'ollama', auto: 'first' } },
    });
    const simplify = vi.fn(async () => ({ text: 'Sade tekst.', model: 'm', promptVersion: 'v6' }));
    const createLocalProvider = vi.fn(() => ({}));
    const createProvider = vi.fn(() => ({}));
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, { simplify: simplify as never, createLocalProvider: createLocalProvider as never, createProvider: createProvider as never });
    send({ type: 'open', index: 0 });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done', text: 'Sade tekst.' } }));
    expect(sent.at(-1)).toMatchObject({ label: 'ReadDial · B1 · bu bilgisayarda' });
    expect(createLocalProvider).not.toHaveBeenCalled();
    expect(createProvider).toHaveBeenCalled();
    expect((simplify.mock.calls[0] as unknown[])[2]).toMatchObject({ promptVersion: LOCAL_PROMPT_VERSION });
  });

  it('explains a word clicked in the card with the local model, and shows the sentence Chrome translated', async () => {
    fakeBrowser.reset();
    const page = 'https://www.ad.nl/nieuws/1';
    const simple = 'Mensen gaan met de fiets naar het werk. Dat is gezond.';
    await updateSettings({ provider: 'webllm' });
    await fakeBrowser.storage.local.set({ downloadedModels: [DEFAULT_SETTINGS.localModel] });
    await fakeBrowser.storage.session.set({
      pageCards: { 7: { url: page, site: 'https://www.ad.nl', picks: [], blocks: [DUTCH], provider: 'webllm', auto: 'all' } },
    });
    const simplify = vi.fn(async () => ({ text: simple, model: 'm', promptVersion: 'v2' }));
    const explainLocal = vi.fn(async (_provider: unknown, _translate: unknown, text: string, _focus: number, _options: unknown) =>
      locatePhrases(text, [{ parts: ['fiets'], lemma: 'de fiets', meaning: 'bisiklet', explanation: 'Bir taşıt.' }]),
    );
    const translate = vi.fn(async () => 'İnsanlar işe bisikletle gider.');
    const createLocalProvider = vi.fn(() => ({}));
    const createProvider = vi.fn(() => ({}));
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, {
      simplify: simplify as never,
      explainLocal: explainLocal as never,
      translate,
      createLocalProvider: createLocalProvider as never,
      createProvider: createProvider as never,
    });
    send({ type: 'open', index: 0 });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done' } }));
    send({ type: 'word', index: 0, offset: simple.indexOf('fiets') });
    await vi.waitFor(() =>
      expect(sent.at(-1)).toMatchObject({
        label: 'ReadDial · B1 · bu bilgisayarda',
        content: {
          help: { looking: false, details: { meaning: 'bisiklet' }, sentence: { text: 'İnsanlar işe bisikletle gider.' } },
        },
      }),
    );
    expect(explainLocal.mock.calls[0]?.[3]).toBe(simple.indexOf('fiets'));
    expect(explainLocal.mock.calls[0]?.[4]).toMatchObject({ helpLanguage: 'tr', priority: 'user', showPlace: undefined });
    // Only the clicked sentence goes to Chrome's Translator.
    expect(translate).toHaveBeenCalledWith('Mensen gaan met de fiets naar het werk.', 'nl', 'tr');
    expect(createProvider).not.toHaveBeenCalled();

    // In the original paragraph: the original sentence and text.
    send({ type: 'word', index: 0, offset: DUTCH.indexOf('werk'), original: true });
    await vi.waitFor(() => expect(explainLocal).toHaveBeenCalledTimes(2));
    expect(explainLocal.mock.calls[1]?.[2]).toBe(DUTCH);
    expect(explainLocal.mock.calls[1]?.[3]).toBe(DUTCH.indexOf('werk'));
    expect(translate).toHaveBeenLastCalledWith(DUTCH, 'nl', 'tr');
    await vi.waitFor(() =>
      expect(sent.at(-1)).toMatchObject({ content: { text: simple, help: { original: { spans: null } } } }),
    );
  });

  it('asks the local model about the clicked word only, and writes English help itself', async () => {
    const provider = { id: 'webllm', label: 'l', sendsTextOffDevice: false, chat: vi.fn() };
    const translate = vi.fn();
    const text = 'Mensen gaan met de fiets naar het werk.';
    provider.chat.mockResolvedValue({
      text: JSON.stringify({ phrases: [{ parts: ['fiets'], lemma: 'de fiets', meaning: 'bicycle', explanation: 'A vehicle.' }] }),
      model: 'm',
    });
    const phrases = await explainLocalWord(provider as never, translate, text, text.indexOf('fiets'), {
      level: 'B1',
      language: 'nl',
      helpLanguage: 'en',
    }, []);
    expect(phrases.map((phrase) => phrase.meaning)).toEqual(['bicycle']);
    expect(translate).not.toHaveBeenCalled();
    expect(provider.chat).toHaveBeenCalledTimes(1);

    // A word that is there twice is pointed out when asked for, also when Chrome translates the answer.
    const twice = 'Hij gaat met de fiets en zij gaat met de trein.';
    for (const [helpLanguage, showPlace] of [['en', undefined], ['en', true], ['tr', true]] as const) {
      provider.chat.mockClear();
      translate.mockResolvedValue('tren');
      await explainLocalWord(provider as never, translate, twice, twice.lastIndexOf('met'), { level: 'B1', language: 'nl', helpLanguage, showPlace }, []);
      const content: string = provider.chat.mock.calls[0]?.[0][1].content;
      expect(content).toContain('Clicked word: "met"');
      expect(content.includes('zij gaat [met] de trein')).toBe(showPlace === true);
    }
  });
});

describe('the cards after the side panel closed', () => {
  const page = 'https://www.nos.nl/artikel/1';
  const site = 'https://www.nos.nl';
  let executeScript: ReturnType<typeof vi.fn>;
  const blocks = Array.from({ length: 6 }, (_, n) => `${DUTCH} (${n})`);

  beforeEach(async () => {
    fakeBrowser.reset();
    // The page script answers startBackground; the article script returns the page.
    executeScript = vi.fn(async (injection: { func?: unknown; files?: string[] }) => {
      if (injection.func) return [{ result: true }];
      if (injection.files?.includes('/extract-article.js')) {
        return [{ result: { ok: true, title: 't', html: '<p></p>', lang: 'nl', siteName: null, url: page } }];
      }
      return [{}];
    });
    (fakeBrowser as unknown as { scripting: unknown }).scripting = { executeScript };
    await updateSettings({ provider: 'openrouter', model: 'google/gemma-4-31b-it' });
    await saveApiKey('sk-test');
    await allowCloudSite('openrouter', site);
  });

  const tabState = async () =>
    ((await fakeBrowser.storage.session.get('pageCards')).pageCards as Record<number, TabCards> | undefined)?.[7];

  it('only takes a page language it knows', () => {
    expect(isPageToPanel({ type: 'keep' })).toBe(true);
    expect(isPageToPanel({ type: 'keep', language: 'en' })).toBe(true);
    expect(isPageToPanel({ type: 'keep', language: 'xx' })).toBe(false);
  });

  it('turns the small window’s help on in the tab, in the page’s language, when the page says the panel closed', async () => {
    const { port, send } = fakePort(page);
    hostPageCards(port, {});
    send({ type: 'keep', language: 'en' });
    await vi.waitFor(async () => expect(await tabState()).toMatchObject({ url: page, site, provider: 'openrouter', language: 'en' }));
    // The cloud starts nothing by itself: the article is not read.
    expect(executeScript.mock.calls.some(([injection]) => injection.files?.includes('/extract-article.js'))).toBe(false);
  });

  it('shows what the panel simplified without asking again', async () => {
    const { port, sent, send } = fakePort(page);
    const simplify = vi.fn();
    expect(await keepAfterPanel(7, page, 'nl')).toBe(true);
    // What the side panel kept (useSimplification).
    await keepAnswer(cloud, site, DUTCH, 'Wat het panel maakte.');
    hostPageCards(port, { simplify: simplify as never, createProvider: (() => ({})) as never });
    send({ type: 'pick', text: DUTCH });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done', text: 'Wat het panel maakte.' } }));
    expect(simplify).not.toHaveBeenCalled();
  });

  it('does nothing when the help on the page is off, on a site the cloud may not use, or without a site', async () => {
    await updateSettings({ pageHelp: false });
    expect(await keepAfterPanel(7, page, 'nl')).toBe(false);
    await updateSettings({ pageHelp: true });
    expect(await keepAfterPanel(7, 'https://www.ad.nl/nieuws/1', 'nl')).toBe(false);
    expect(await keepAfterPanel(7, 'file:///C:/artikel.html', 'nl')).toBe(false);
    expect(executeScript).not.toHaveBeenCalled();
    expect(await tabState()).toBeUndefined();
  });

  it('gives up quietly when ReadDial may not reach the tab any more', async () => {
    executeScript.mockRejectedValue(new Error('Cannot access contents of the page.'));
    expect(await keepAfterPanel(7, page, 'nl')).toBe(false);
    expect(await tabState()).toBeUndefined();
  });

  it('with the local model, starts no work the panel already did, and goes on once the reader clicks', async () => {
    await updateSettings({ provider: 'webllm' });
    await fakeBrowser.storage.local.set({ downloadedModels: [DEFAULT_SETTINGS.localModel] });
    const local = readingSettings({ ...DEFAULT_SETTINGS, provider: 'webllm' }, 'nl');
    // The panel did the first paragraphs and kept them.
    for (const text of blocks.slice(0, AUTO_FIRST_PARAGRAPHS)) await keepAnswer(local, site, text, `Sade: ${text}`);
    const simplify = vi.fn(async (_provider: unknown, text: string) => ({ text: `Sade: ${text}`, model: 'm', promptVersion: 'v2' }));
    const options: HostOptions = {
      simplify: simplify as never,
      createLocalProvider: vi.fn(() => ({})) as never,
      articleBlocks: async () => ({ blocks: blocks.map((text) => ({ kind: 'paragraph' as const, text })), list: false }),
    };
    expect(await keepAfterPanel(7, page, 'nl', options)).toBe(true);
    expect(await tabState()).toMatchObject({ blocks, auto: 'first', language: 'nl' });
    await settle();
    await settle();
    expect(simplify).not.toHaveBeenCalled();

    // A click on a paragraph: the work ahead goes on after it.
    const { port, sent, send } = fakePort(page);
    hostPageCards(port, options);
    send({ type: 'open', index: 1 });
    await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ content: { kind: 'done', text: `Sade: ${blocks[1]}` } }));
    await vi.waitFor(() => expect(simplify).toHaveBeenCalledTimes(blocks.length - AUTO_FIRST_PARAGRAPHS));
  });
});

describe('going to the next article of the same site while the one before is still being read', () => {
  const first = 'https://www.nos.nl/artikel/1';
  const second = 'https://www.nos.nl/artikel/2';
  const texts = (name: string) => Array.from({ length: 4 }, (_, n) => `${DUTCH} (${name}${n})`);
  const asBlocks = (list: string[]) => ({ blocks: list.map((text) => ({ kind: 'paragraph' as const, text })), list: false });
  const tabState = async () =>
    ((await fakeBrowser.storage.session.get('pageCards')).pageCards as Record<number, TabCards> | undefined)?.[7];
  let shown = first;

  beforeEach(async () => {
    fakeBrowser.reset();
    shown = first;
    (fakeBrowser as unknown as { scripting: unknown }).scripting = {
      executeScript: vi.fn(async (injection: { func?: unknown; files?: string[] }) =>
        injection.func
          ? [{ result: true }]
          : injection.files?.includes('/extract-article.js')
            ? [{ documentId: shown, result: { ok: true, title: 't', html: shown, lang: 'nl', siteName: null, url: shown } }]
            : [{}],
      ),
    };
    await updateSettings({ provider: 'webllm' });
    await fakeBrowser.storage.local.set({ downloadedModels: [DEFAULT_SETTINGS.localModel] });
  });

  it('keeps the new article’s paragraphs, and does no work for the old one', async () => {
    let finishFirst: () => void = () => {};
    const simplify = vi.fn(async (_provider: unknown, text: string) => ({ text: `Sade: ${text}`, model: 'm', promptVersion: 'v2' }));
    const options: HostOptions = {
      simplify: simplify as never,
      createLocalProvider: vi.fn(() => ({})) as never,
      articleBlocks: (html) =>
        html === first ? new Promise((resolve) => (finishFirst = () => resolve(asBlocks(texts('eski'))))) : Promise.resolve(asBlocks(texts('yeni'))),
    };
    await startPageCards(7, first);
    const slow = readArticle(7, 'all', options);
    await settle();

    // The reader is on the next article already when the first one's paragraphs come.
    shown = second;
    await startPageCards(7, second);
    await readArticle(7, 'first', options);
    finishFirst();
    await slow;
    expect((await tabState())?.blocks).toEqual(texts('yeni'));
    await vi.waitFor(() => expect(simplify).toHaveBeenCalledTimes(AUTO_FIRST_PARAGRAPHS));
    await settle();
    expect(simplify.mock.calls.every(([, text]) => text.includes('yeni'))).toBe(true);
  });
});
