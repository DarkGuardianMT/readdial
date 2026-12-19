import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ankiExport, ankiFileName, siteTag } from '@/lib/notebook/anki';
import {
  addLookup,
  exampleSentence,
  listEntries,
  MAX_ENTRIES,
  MAX_EXAMPLES,
  readEntries,
  removeEntry,
  type Lookup,
  type NotebookEntry,
} from '@/lib/notebook/entries';
import { clearNotebook, deleteNotebookEntry, loadNotebook, saveLookup } from '@/lib/notebook/store';

const TEXT = 'De prijs hangt af van het weer. Morgen neemt de wind af.';

function lookup(extra: Partial<Lookup> = {}): Lookup {
  const start = TEXT.indexOf('hangt');
  const af = TEXT.indexOf('af van');
  return {
    text: TEXT,
    spans: [
      { start, end: start + 5 },
      { start: af, end: af + 6 },
    ],
    lemma: 'afhangen van',
    meaning: 'bağlı olmak',
    explanation: 'Fiyat havaya bağlı.',
    pageLanguage: 'nl',
    helpLanguage: 'tr',
    title: 'Het weer',
    url: 'https://www.nos.nl/artikel/1',
    ...extra,
  };
}

describe('exampleSentence', () => {
  it('keeps the sentence around the phrase, with the phrase’s place in it', () => {
    const at = TEXT.indexOf('neemt');
    const result = exampleSentence(TEXT, [{ start: at, end: at + 5 }]);
    expect(result?.sentence).toBe('Morgen neemt de wind af.');
    const span = result?.spans[0];
    expect(result?.sentence.slice(span?.start, span?.end)).toBe('neemt');
  });

  it('cuts a very long sentence around the phrase', () => {
    const long = `${'woord '.repeat(150)}afhangen ${'woord '.repeat(150)}einde.`;
    const at = long.indexOf('afhangen');
    const result = exampleSentence(long, [{ start: at, end: at + 8 }]);
    expect(result).not.toBeNull();
    expect(result!.sentence.length).toBeLessThanOrEqual(402);
    expect(result!.sentence.startsWith('…')).toBe(true);
    expect(result!.sentence.endsWith('…')).toBe(true);
    const span = result!.spans[0]!;
    expect(result!.sentence.slice(span.start, span.end)).toBe('afhangen');
  });

  it('refuses spans outside the text', () => {
    expect(exampleSentence('kort', [{ start: 2, end: 20 }])).toBeNull();
    expect(exampleSentence('kort', [])).toBeNull();
  });
});

describe('addLookup', () => {
  it('makes a new entry with the sentence, page and one lookup', () => {
    const [entry] = addLookup([], lookup(), 1000);
    expect(entry).toMatchObject({
      id: 'tr|nl|afhangen van',
      lemma: 'afhangen van',
      lookups: 1,
      added: 1000,
      seen: 1000,
    });
    expect(entry?.examples[0]).toMatchObject({
      sentence: 'De prijs hangt af van het weer.',
      meaning: 'bağlı olmak',
      title: 'Het weer',
      url: 'https://www.nos.nl/artikel/1',
    });
  });

  it('counts the same lemma and help language again and adds the new sentence', () => {
    const second = 'Alles hangt af van jou.';
    const at = second.indexOf('hangt');
    const entries = addLookup(
      addLookup([], lookup(), 1000),
      lookup({ text: second, spans: [{ start: at, end: at + 5 }], lemma: 'Afhangen  van' }),
      2000,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]?.lookups).toBe(2);
    expect(entries[0]?.seen).toBe(2000);
    expect(entries[0]?.examples.map((example) => example.sentence)).toEqual([second, 'De prijs hangt af van het weer.']);
  });

  it('does not show the same sentence twice', () => {
    const entries = addLookup(addLookup([], lookup(), 1000), lookup(), 2000);
    expect(entries[0]?.lookups).toBe(2);
    expect(entries[0]?.examples).toHaveLength(1);
  });

  it('keeps another help language apart', () => {
    const entries = addLookup(addLookup([], lookup(), 1000), lookup({ helpLanguage: 'en', meaning: 'to depend on' }), 2000);
    expect(entries).toHaveLength(2);
  });

  it(`keeps at most ${MAX_EXAMPLES} sentences, the newest`, () => {
    let entries: NotebookEntry[] = [];
    for (let i = 0; i < MAX_EXAMPLES + 2; i++) {
      const text = `Zin ${i} hangt ervan af.`;
      const at = text.indexOf('hangt');
      entries = addLookup(entries, lookup({ text, spans: [{ start: at, end: at + 5 }] }), i);
    }
    expect(entries[0]?.lookups).toBe(MAX_EXAMPLES + 2);
    expect(entries[0]?.examples).toHaveLength(MAX_EXAMPLES);
    expect(entries[0]?.examples[0]?.sentence).toBe(`Zin ${MAX_EXAMPLES + 1} hangt ervan af.`);
  });

  it(`keeps at most ${MAX_ENTRIES} entries, dropping the one looked up longest ago`, () => {
    let entries: NotebookEntry[] = [];
    for (let i = 0; i < MAX_ENTRIES + 1; i++) entries = addLookup(entries, lookup({ lemma: `woord ${i}` }), i);
    expect(entries).toHaveLength(MAX_ENTRIES);
    expect(entries.some((entry) => entry.lemma === 'woord 0')).toBe(false);
    expect(entries[0]?.lemma).toBe(`woord ${MAX_ENTRIES}`);
  });

  it('clips long fields and leaves out an empty meaning', () => {
    const [entry] = addLookup([], lookup({ meaning: 'x'.repeat(500), title: 't'.repeat(500) }), 1);
    expect(entry?.examples[0]?.meaning.length).toBeLessThanOrEqual(200);
    expect(entry?.examples[0]?.title.length).toBeLessThanOrEqual(200);
    expect(addLookup([], lookup({ meaning: '  ' }), 1)).toEqual([]);
  });

  it('uses the words as they stand when the model gave no lemma', () => {
    const [entry] = addLookup([], lookup({ lemma: '' }), 1);
    expect(entry?.lemma).toBe('hangt af van');
  });
});

describe('listEntries', () => {
  const entries = [
    { ...addLookup([], lookup({ lemma: 'oud' }), 1)[0]!, lookups: 5 },
    { ...addLookup([], lookup({ lemma: 'nieuw', meaning: 'yeni' }), 9)[0]!, lookups: 1 },
  ];

  it('sorts by newest or by most looked up', () => {
    expect(listEntries(entries, 'newest').map((entry) => entry.lemma)).toEqual(['nieuw', 'oud']);
    expect(listEntries(entries, 'most').map((entry) => entry.lemma)).toEqual(['oud', 'nieuw']);
  });

  it('searches the lemma, the meaning and the sentences', () => {
    expect(listEntries(entries, 'newest', 'YENI').map((entry) => entry.lemma)).toEqual(['nieuw']);
    expect(listEntries(entries, 'newest', 'prijs weer')).toHaveLength(2);
    expect(listEntries(entries, 'newest', 'niets')).toHaveLength(0);
  });
});

describe('removeEntry and readEntries', () => {
  it('removes one entry', () => {
    const entries = addLookup(addLookup([], lookup({ lemma: 'a' }), 1), lookup({ lemma: 'b' }), 2);
    expect(removeEntry(entries, 'tr|nl|a').map((entry) => entry.lemma)).toEqual(['b']);
  });

  it('leaves out what is not an entry', () => {
    expect(readEntries(undefined)).toEqual([]);
    expect(readEntries([{ id: 'x' }, null, ...addLookup([], lookup(), 1)])).toHaveLength(1);
  });
});

describe('notebook storage', () => {
  beforeEach(() => fakeBrowser.reset());

  it('keeps entries in storage.local only, and deletes one or all', async () => {
    await saveLookup(lookup({ lemma: 'a' }));
    await saveLookup(lookup({ lemma: 'b' }));
    expect((await loadNotebook()).map((entry) => entry.lemma)).toEqual(['b', 'a']);
    expect(await fakeBrowser.storage.sync.get(null)).toEqual({});

    await deleteNotebookEntry('tr|nl|b');
    expect((await loadNotebook()).map((entry) => entry.lemma)).toEqual(['a']);

    await clearNotebook();
    expect(await loadNotebook()).toEqual([]);
  });

  it('loses no lookup when several are saved at the same time', async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => saveLookup(lookup({ lemma: `woord ${i % 5}` }))));
    const entries = await loadNotebook();
    expect(entries).toHaveLength(5);
    expect(entries.reduce((sum, entry) => sum + entry.lookups, 0)).toBe(20);
  });
});

describe('ankiExport', () => {
  it('writes a header and one tab-separated note per entry', () => {
    const entries = addLookup([], lookup(), 1);
    const [header1, header2, header3, header4, line, end] = ankiExport(entries).split('\n');
    expect([header1, header2, header3, header4]).toEqual([
      '#separator:tab',
      '#html:true',
      '#guid column:1',
      '#tags column:4',
    ]);
    expect(end).toBe('');
    const fields = line!.split('\t');
    expect(fields).toHaveLength(4);
    expect(fields[0]).toMatch(/^readdial-[0-9a-z]+$/);
    expect(fields[1]).toBe('afhangen van<br><br>De prijs <b>hangt</b> <b>af van</b> het weer.');
    expect(fields[2]).toBe('bağlı olmak<br><br>Fiyat havaya bağlı.');
    expect(fields[3]).toBe('readdial nos.nl');
  });

  it('keeps the same id for the same entry, so a second import updates the card', () => {
    const first = ankiExport(addLookup([], lookup(), 1)).split('\n')[4]!.split('\t')[0];
    const again = ankiExport(addLookup([], lookup({ meaning: 'anders' }), 5)).split('\n')[4]!.split('\t')[0];
    const other = ankiExport(addLookup([], lookup({ lemma: 'anders' }), 5)).split('\n')[4]!.split('\t')[0];
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  it('escapes HTML and never lets a tab or line break split a note', () => {
    const text = 'Een <b>vet</b> "woord"\tmet tab.';
    const at = text.indexOf('woord');
    const entries = addLookup([], lookup({ text, spans: [{ start: at, end: at + 5 }], meaning: 'a\tb\nc & <d>', url: null }), 1);
    const line = ankiExport(entries).split('\n')[4]!;
    const fields = line.split('\t');
    expect(fields).toHaveLength(4);
    expect(fields[1]).toContain('&lt;b&gt;vet&lt;/b&gt; &quot;<b>woord</b>&quot;');
    expect(fields[2]).toBe('a b c &amp; &lt;d&gt;<br><br>Fiyat havaya bağlı.');
    expect(fields[3]).toBe('readdial');
  });

  it('names the site and the file', () => {
    expect(siteTag('https://www.nos.nl/a')).toBe('nos.nl');
    expect(siteTag('not a url')).toBeNull();
    expect(ankiFileName(new Date(2026, 11, 9))).toBe('readdial-notebook-2026-12-09.txt');
  });
});
