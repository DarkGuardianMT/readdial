import { describe, expect, it } from 'vitest';
import { cardContent, cardHelp } from '@/entrypoints/sidepanel/hooks/usePageCards';
import { pickableElement, pickedText } from '@/lib/page-cards/elements';
import { matchBlocks } from '@/lib/page-cards/match';
import { originalWordHelp } from '@/lib/page-cards/help';
import { knownOffset, pageRange, pageSpans, pageWordAt, pairWords } from '@/lib/page-cards/original-words';
import { pickIndex, pickRefusal } from '@/lib/page-cards/picks';
import { isPageToPanel, isPanelToPage } from '@/lib/page-cards/protocol';
import { startSimplifyQueue } from '@/lib/simplify/queue';
import type { ChatProvider } from '@/lib/providers/types';

describe('matchBlocks', () => {
  const blocks = [
    { index: 1, text: 'De dijk brak in 1953 door bij een zware storm.' },
    { index: 3, text: 'Het water kwam tot aan de daken van de huizen in het dorp.' },
  ];

  it('finds the page elements that hold the paragraphs, in page order', () => {
    const page = ['Menu', 'De  dijk brak in 1953\ndoor bij een zware storm.', 'Advertentie', 'Het water kwam tot aan de daken van de huizen in het dorp.'];
    expect(matchBlocks(blocks, page)).toEqual([-1, 1, -1, 3]);
  });

  it('ignores footnote markers and accepts a paragraph whose end differs', () => {
    const page = ['De dijk brak in 1953[1] door bij een zware storm.', 'Het water kwam tot aan de daken van de huizen in het dorp. Deel dit artikel'];
    expect(matchBlocks(blocks, page)).toEqual([1, 3]);
  });

  it('matches each paragraph to one element only', () => {
    const page = ['De dijk brak in 1953 door bij een zware storm.', 'De dijk brak in 1953 door bij een zware storm.'];
    expect(matchBlocks(blocks, page)).toEqual([1, -1]);
  });

  it('does not guess for short texts', () => {
    expect(matchBlocks([{ index: 0, text: 'Kort stukje tekst.' }], ['Kort stukje tekst. En meer.'])).toEqual([-1]);
  });
});

describe('cardContent', () => {
  const provider = { id: 'webllm', label: 'Local', sendsTextOffDevice: false, chat: async () => ({ text: '', model: 'local' }) } as ChatProvider;
  const settings = { language: 'nl', limits: { maxParagraphsPerPage: 40, maxCharsPerRequest: 2000 } } as never;

  it('says why nothing is simplified', () => {
    expect(cardContent(1, { states: {}, indices: [], provider: null }, settings, 'Allow it first.')).toEqual({
      kind: 'not-simplified',
      reason: 'Allow it first.',
    });
    expect(cardContent(50, { states: {}, indices: [1], provider }, settings, null)).toMatchObject({
      kind: 'not-simplified',
      reason: expect.stringContaining('first 40 paragraphs'),
    });
  });

  it('shows the simplified text', () => {
    const states = { 1: { status: 'done' as const, text: 'In 1953 brak de dijk.' } };
    expect(cardContent(1, { states, indices: [1], provider }, settings, null)).toEqual({
      kind: 'done',
      text: 'In 1953 brak de dijk.',
      lang: 'nl',
      help: null,
    });
  });

  it('shows a text the reader picked, and says why one is not simplified', () => {
    const states = { 70: { status: 'done' as const, text: 'Vijf mensen zijn ziek.' } };
    // Not one of the article's paragraphs, so the page limit does not speak here.
    expect(cardContent(70, { states, indices: [1], provider }, settings, null, null)).toMatchObject({ kind: 'done' });
    expect(cardContent(71, { states, indices: [1], provider }, settings, null, null)).toEqual({ kind: 'waiting' });
    expect(cardContent(72, { states, indices: [1], provider }, settings, null, 'Looks like English.')).toEqual({
      kind: 'not-simplified',
      reason: 'Looks like English.',
    });
    // Consent or setup missing comes first, for picked text too.
    expect(cardContent(70, { states, indices: [1], provider: null }, settings, 'Allow it first.', null)).toEqual({
      kind: 'not-simplified',
      reason: 'Allow it first.',
    });
  });

  it('waits, and passes errors on', () => {
    expect(cardContent(1, { states: { 1: { status: 'working' } }, indices: [1], provider }, settings, null)).toEqual({
      kind: 'waiting',
    });
    expect(
      cardContent(1, { states: { 1: { status: 'error', message: 'Too slow.' } }, indices: [1], provider }, settings, null),
    ).toEqual({ kind: 'error', message: 'Too slow.' });
  });
});

describe('cardHelp', () => {
  const text = 'De regeling hangt af van je inkomen.';
  const phrase = {
    parts: ['hangt', 'af'],
    lemma: 'afhangen van',
    meaning: '-e bağlı olmak',
    explanation: 'Gelirine bağlı.',
    tokens: [2, 3],
    spans: [
      { start: 12, end: 17 },
      { start: 18, end: 20 },
    ],
  };

  it('underlines the phrases and opens the one that was clicked', () => {
    const help = cardHelp(text, { status: 'done', phrases: [phrase] }, { offset: 18, word: 'af', asked: true }, 'tr', undefined);
    expect(help).toMatchObject({
      phrases: [[{ start: 12, end: 17 }, { start: 18, end: 20 }]],
      active: 0,
      looking: false,
      details: { words: 'hangt af', lemma: 'afhangen van', meaning: '-e bağlı olmak', explanation: 'Gelirine bağlı.' },
      sentenceRange: { start: 0, end: text.length },
    });
  });

  it('waits while looking up, then says when nothing was found', () => {
    const click = { offset: 24, word: 'inkomen', asked: true };
    expect(cardHelp(text, { status: 'loading', phrases: [] }, click, 'tr', undefined)).toMatchObject({ looking: true });
    expect(cardHelp(text, { status: 'done', phrases: [phrase] }, click, 'tr', undefined).message).toBe(
      'No explanation was found for “inkomen”.',
    );
    // Not yet asked about this word: no verdict, a second lookup follows.
    expect(cardHelp(text, { status: 'done', phrases: [phrase] }, { ...click, asked: false }, 'tr', undefined).message).toBeUndefined();
  });

  it('passes on the sentence translation and errors', () => {
    const click = { offset: 3, word: 'regeling', asked: true };
    expect(cardHelp(text, undefined, click, 'tr', { status: 'done', text: 'Düzenleme gelirine bağlı.' }).sentence).toEqual({
      text: 'Düzenleme gelirine bağlı.',
    });
    expect(cardHelp(text, undefined, click, 'tr', { status: 'translating' }).sentence).toEqual({
      progress: 'Translating the sentence…',
    });
    expect(cardHelp(text, { status: 'error', phrases: [], message: 'Too slow.' }, click, 'tr', undefined).message).toBe('Too slow.');
  });

  it('shows a word clicked in the original paragraph beside the card text, with places in the original', () => {
    const card = cardHelp('Het hangt af van je geld.', { status: 'done', phrases: [] }, null, 'tr', undefined);
    const clicked = cardHelp(text, { status: 'done', phrases: [phrase] }, { offset: 12, word: 'hangt', asked: true }, 'tr', {
      status: 'done',
      text: 'Düzenleme gelirine bağlı.',
    });
    expect(originalWordHelp(card, clicked)).toEqual({
      helpLanguage: 'tr',
      phrases: [],
      active: null,
      looking: false,
      details: clicked.details,
      sentence: { text: 'Düzenleme gelirine bağlı.' },
      original: { spans: phrase.spans, sentenceRange: { start: 0, end: text.length } },
    });
    const notFound = cardHelp(text, { status: 'done', phrases: [phrase] }, { offset: 24, word: 'inkomen', asked: true }, 'tr', undefined);
    expect(originalWordHelp(card, notFound)).toMatchObject({ message: 'No explanation was found for “inkomen”.', original: { spans: null } });
  });
});

describe('words in the original paragraph', () => {
  const known = 'De regeling hangt af van je inkomen. Vraag het aan bij de gemeente.';
  // The page has a hidden label, a footnote marker and a word split by a tag.
  const page = 'Lees ook De regeling hangt af van je inko' + 'men [1]. Vraag het aan bij de gemeente.';

  it('turns a click on the page into a place in the known text, through the words both share', () => {
    const pairs = pairWords(page, known);
    const at = (word: string) => pageWordAt(pairs, page.indexOf(word) + 1);
    expect(knownOffset(pairs, at('hangt') as number)).toBe(known.indexOf('hangt'));
    expect(knownOffset(pairs, at('gemeente') as number)).toBe(known.indexOf('gemeente'));
    // Words the known text does not have, and space between words.
    expect(knownOffset(pairs, at('Lees') as number)).toBeNull();
    expect(knownOffset(pairs, pageWordAt(pairs, page.indexOf('[1]') + 1) as number)).toBeNull();
    expect(pageWordAt(pairs, page.indexOf('. Vraag') + 1)).toBeNull();
  });

  it('places a phrase in two parts and a whole sentence back on the page', () => {
    const pairs = pairWords(page, known);
    const hangt = known.indexOf('hangt');
    const af = known.indexOf(' af ') + 1;
    const spans = pageSpans(pairs, [
      { start: hangt, end: hangt + 5 },
      { start: af, end: af + 2 },
    ]);
    expect(spans.map((span) => page.slice(span.start, span.end))).toEqual(['hangt', 'af']);
    const range = pageRange(pairs, { start: 0, end: known.indexOf('.') + 1 });
    expect(range && page.slice(range.start, range.end)).toBe('De regeling hangt af van je inko' + 'men');
  });

  it('pairs a repeated word with the right place', () => {
    const text = 'Het huis is oud en het huis is groot.';
    const pairs = pairWords(`Foto. ${text}`, text);
    const second = text.lastIndexOf('huis');
    expect(knownOffset(pairs, pageWordAt(pairs, 6 + second) as number)).toBe(second);
  });
});

describe('page card messages', () => {
  it('accepts only well-formed messages', () => {
    expect(isPageToPanel({ type: 'open', index: 3 })).toBe(true);
    expect(isPageToPanel({ type: 'open', index: 'x' })).toBe(false);
    expect(isPageToPanel({ type: 'ready', found: 2 })).toBe(true);
    expect(isPageToPanel({ type: 'word', index: 2, offset: 14 })).toBe(true);
    expect(isPageToPanel({ type: 'word', index: 2 })).toBe(false);
    expect(isPageToPanel({ type: 'word', index: 2, offset: 14, original: true })).toBe(true);
    expect(isPageToPanel({ type: 'word', index: 2, offset: 14, original: 'yes' })).toBe(false);
    expect(isPageToPanel({ type: 'pick', text: 'Een titel van vier woorden' })).toBe(true);
    expect(isPageToPanel({ type: 'pick', text: ' ' })).toBe(false);
    expect(isPageToPanel({ type: 'pick' })).toBe(false);
    expect(isPanelToPage({ type: 'picked', text: 'Een titel', index: 7 })).toBe(true);
    expect(isPanelToPage({ type: 'picked', index: 7 })).toBe(false);
    expect(isPageToPanel({ type: 'other' })).toBe(false);
    expect(isPanelToPage({ type: 'init', url: 'https://a.nl/', blocks: [] })).toBe(true);
    expect(isPanelToPage({ type: 'card', index: 1.5 })).toBe(false);
    expect(isPanelToPage(null)).toBe(false);
  });
});

describe('moveToFront', () => {
  it('simplifies the paragraph of an open card next', async () => {
    const calls: string[] = [];
    const resolvers: ((text: string) => void)[] = [];
    const queue = startSimplifyQueue({
      texts: ['a', 'b', 'c', 'd', 'e'],
      indices: [0, 1, 2, 3, 4],
      concurrency: 1,
      run: (text) =>
        new Promise((resolve) => {
          calls.push(text);
          resolvers.push(resolve);
        }),
      onChange: () => {},
    });
    queue.moveToFront(4);
    resolvers[0]?.('A');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual(['a', 'e']);
  });
});

describe('startNow', () => {
  it('starts a paragraph the reader asked for at once, as a "user" request', async () => {
    const calls: string[] = [];
    const resolvers: ((text: string) => void)[] = [];
    const queue = startSimplifyQueue({
      texts: ['a', 'b', 'c', 'd'],
      indices: [0, 1, 2, 3],
      concurrency: 1,
      run: (text, _signal, _onText, priority) =>
        new Promise((resolve) => {
          calls.push(`${text}:${priority}`);
          resolvers.push(resolve);
        }),
      onChange: () => {},
    });
    queue.startNow(3);
    expect(calls).toEqual(['a:background', 'd:user']);
    // Already started: a second click changes nothing.
    queue.startNow(3);
    queue.startNow(0);
    expect(calls).toHaveLength(2);
    resolvers[1]?.('D');
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Still one at a time in the background: "b" waits for "a".
    expect(calls).toEqual(['a:background', 'd:user']);
    resolvers[0]?.('A');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toEqual(['a:background', 'd:user', 'b:background']);
  });
});

describe('textElements', () => {
  it('finds paragraphs written as divs but not the divs around them', async () => {
    const { parseHTML } = await import('linkedom');
    const { textElements } = await import('@/lib/page-cards/elements');
    const { document } = parseHTML(`<html><body>
      <div class="article">
        <div class="text">Utrecht - Het duurt nog een maand <a href="#">extra</a>.</div>
        <div class="text"><strong>Ook</strong> de knip blijft.</div>
        <p>Een gewone alinea.</p>
        <ul><li>Een punt</li></ul>
        <div class="empty"> </div>
      </div></body></html>`);
    const texts = textElements(document.body as unknown as Element).map((element) => element.textContent?.trim());
    expect(texts).toEqual(['Utrecht - Het duurt nog een maand extra.', 'Ook de knip blijft.', 'Een gewone alinea.', 'Een punt']);
  });
});

describe('pickableElement', () => {
  const pick = async (html: string, selector: string) => {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML(`<html><body>${html}</body></html>`);
    const target = document.querySelector(selector) as unknown as Element;
    const element = pickableElement(target);
    return element ? pickedText(element) : null;
  };

  it('finds the text around the click: a title, a list item, a table cell, a caption', async () => {
    expect(await pick('<h1><span>Vijf mensen ziek na eten</span></h1>', 'span')).toBe('Vijf mensen ziek na eten');
    expect(await pick('<ul><li>Neem altijd genoeg water <b>mee</b></li></ul>', 'b')).toBe('Neem altijd genoeg water mee');
    expect(await pick('<table><tr><td>Open op maandag en dinsdag</td></tr></table>', 'td')).toBe('Open op maandag en dinsdag');
    expect(await pick('<figure><figcaption>De boom op het plein</figcaption></figure>', 'figcaption')).toBe('De boom op het plein');
    expect(await pick('<div><div class="t">Een alinea in een div.<br>Nog een regel.</div></div>', '.t')).toBe(
      'Een alinea in een div. Nog een regel.',
    );
  });

  it('leaves links, buttons, menus and forms to the page', async () => {
    expect(await pick('<p>Lees hier <a href="#">het hele verhaal van gisteren</a> en meer tekst erbij</p>', 'a')).toBeNull();
    expect(await pick('<p>Een alinea met een <button>knop met veel woorden erop</button></p>', 'button')).toBeNull();
    expect(await pick('<div role="button"><p>Open het menu met alle onderwerpen</p></div>', 'p')).toBeNull();
    expect(await pick('<nav><p>Alle onderwerpen van deze website</p></nav>', 'p')).toBeNull();
    expect(await pick('<form><p>Vul hier je naam en adres in</p><input></form>', 'p')).toBeNull();
    expect(await pick('<div contenteditable="true"><p>Dit schrijft de lezer zelf nu</p></div>', 'p')).toBeNull();
  });

  it('works on sites that wrap the whole page in a form', async () => {
    expect(await pick('<form><h1>Titel</h1><p>De gemeente sluit de weg af.</p></form>', 'p')).toBe('De gemeente sluit de weg af.');
  });

  it('skips very short text, lists of links and the space between blocks', async () => {
    expect(await pick('<p>Foto: ANP</p>', 'p')).toBeNull();
    expect(await pick('<ul><li>2 <a href="#">Brand in een loods in Apeldoorn</a></li></ul>', 'li')).toBeNull();
    expect(await pick('<div class="page"><p>Een gewone alinea met tekst.</p></div>', '.page')).toBeNull();
  });

  it('leaves scripts, buttons and footnote markers out of the text', async () => {
    const html = '<div class="t">De dijk brak in 1953<sup>[1]</sup> door.<script>var a = 1;</script><button>Deel</button> 5 km<sup>2</sup></div>';
    expect(await pick(html, '.t')).toBe('De dijk brak in 1953 door. 5 km2');
  });
});

describe('picked texts', () => {
  const blocks = [
    { kind: 'paragraph' as const, text: 'De eerste alinea van het artikel.' },
    { kind: 'heading' as const, text: 'Een kop in het artikel' },
    { kind: 'paragraph' as const, text: 'De tweede alinea van het artikel.' },
  ];

  it('numbers them after the article and gives the same text the same number', () => {
    const picks: string[] = [];
    expect(pickIndex(blocks, [0, 2], picks, 'Vijf mensen ziek na eten')).toBe(3);
    expect(pickIndex(blocks, [0, 2], picks, 'Een kop in het artikel')).toBe(4);
    expect(pickIndex(blocks, [0, 2], picks, ' Vijf mensen  ziek na eten')).toBe(3);
    expect(picks).toHaveLength(2);
  });

  it('uses the paragraph the article already has', () => {
    const picks: string[] = [];
    expect(pickIndex(blocks, [0, 2], picks, 'De tweede alinea van het artikel.')).toBe(2);
    expect(picks).toEqual([]);
    // Past the page limit it is not simplified with the article, but the reader can pick it.
    expect(pickIndex(blocks, [0], picks, 'De tweede alinea van het artikel.')).toBe(3);
  });

  it('refuses text in another language and more texts than the page limit', () => {
    const options = { readingLanguages: ['nl' as const], maxPerPage: 2, anyLanguage: false };
    const english =
      'The mayor said that the road will be closed for a month because the bridge is old and it has to be repaired before the winter.';
    const dutch =
      'De burgemeester zei dat de weg een maand dicht is omdat de brug oud is en voor de winter moet worden gemaakt door de gemeente.';
    expect(pickRefusal(dutch, 0, options)).toBeNull();
    expect(pickRefusal(english, 0, options)).toContain('looks like English');
    // The reader chose "Simplify anyway" for this page.
    expect(pickRefusal(english, 0, { ...options, anyLanguage: true })).toBeNull();
    // Too short to tell the language: allowed.
    expect(pickRefusal('Breaking news from London', 1, options)).toBeNull();
    expect(pickRefusal(dutch, 2, options)).toContain('2 texts');
  });
});
