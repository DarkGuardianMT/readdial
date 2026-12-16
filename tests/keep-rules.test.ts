import { describe, expect, it } from 'vitest';
import { renderKeepReport, p95 } from '../eval/keep-report';
import { markRules, openShare, simplifyAroundRules, splitParts, splitSentences } from '../eval/keep-rules';
import { isKeepRunFile, KEEP_RUN_FORMAT, runKeepEval } from '../eval/keep-run';
import type { EvalItem } from '../eval/items';
import type { ChatProvider } from '@/lib/providers/types';

const kinds = (text: string) => markRules(text).map((sentence) => sentence.rules);
const isKept = (sentence: string) => markRules(sentence).every(({ rules }) => rules.length > 0);

/** Answers every request with "Kort: <the paragraph>", or with an error. */
function fakeModel(fail = false) {
  const asked: string[] = [];
  const provider: ChatProvider = {
    id: 'fake',
    label: 'Fake',
    sendsTextOffDevice: false,
    async chat(messages) {
      const text = (messages.at(-1)?.content ?? '').replace(/<\/?page_text>/g, '').trim();
      asked.push(text);
      if (fail) throw new Error('out of memory');
      return { text: `Kort: ${text}`, model: 'fake' };
    },
  };
  return { provider, asked };
}

describe('splitSentences', () => {
  it('splits after . ! ? and keeps titles, initials and decimals whole', () => {
    expect(splitSentences('Dat zei dr. Jansen. Het kost 7.50 euro! Echt? ‘Ja.’ Dat kan.')).toEqual([
      'Dat zei dr. Jansen.',
      'Het kost 7.50 euro!',
      'Echt?',
      '‘Ja.’',
      'Dat kan.',
    ]);
    expect(splitSentences('De brief is van J. de Vries. Hij woont in St. Anna.')).toEqual([
      'De brief is van J. de Vries.',
      'Hij woont in St. Anna.',
    ]);
  });
});

describe('markRules', () => {
  it.each([
    ['U krijgt geld als u werkt en een kind heeft.', 'condition'],
    ['De bus rijdt, tenzij het sneeuwt.', 'condition'],
    ['Komt u te laat, dan begint de les zonder u.', 'condition'],
    ['U hoeft geen formulier in te vullen.', 'negated-duty'],
    ['Honden mogen hier nooit los lopen.', 'negated-duty'],
    ['Er mogen maximaal vier mensen in de lift.', 'limit'],
    ['Auto’s van meer dan 3500 kilo moeten langs de andere weg.', 'limit'],
    ['Bezoekers die een kaartje hebben, kunnen naar binnen.', 'restriction'],
    ['De gemeente beoordeelt of u een parkeerkaart krijgt.', 'undecided'],
  ])('keeps %s', (sentence, kind) => {
    expect(kinds(sentence)).toEqual([expect.arrayContaining([kind])]);
  });

  it.each([
    'Als ouder weet ik hoe druk het is.',
    'Het telt als een overstap.',
    'Het water kwam op meer dan 150 plaatsen over de dijk.',
    'In die tijd konden kinderen niet naar school.',
    'De trein, die nieuw is, kan hard rijden.',
    'De minister noemt het plan niet goed.',
    'Wij moeten niet alleen praten.',
  ])('leaves %s to the model', (sentence) => {
    expect(isKept(sentence)).toBe(false);
  });

  it('keeps a question together with its "Dan …" answer', () => {
    expect(kinds('Bent u ziek? Dan belt u ons. Wij helpen u graag.')).toEqual([['condition'], ['result'], []]);
    expect(kinds('Bent u ziek? Wij helpen u graag.')).toEqual([[], []]);
  });

  it('keeps a requirement together with the sentence it points back to', () => {
    expect(kinds('Winkels kunnen subsidie krijgen. Hiervoor moeten zij een plan maken. De gemeente is blij.')).toEqual([
      ['requirement'],
      ['requirement'],
      [],
    ]);
  });
});

describe('splitParts', () => {
  it('groups neighbours and loses no text', () => {
    const text = 'Het is druk. De zon schijnt. U mag niet parkeren. Kom met de bus.';
    const parts = splitParts(text);
    expect(parts).toEqual([
      { kept: false, original: 'Het is druk. De zon schijnt.' },
      { kept: true, original: 'U mag niet parkeren.' },
      { kept: false, original: 'Kom met de bus.' },
    ]);
    expect(parts.map((part) => part.original).join(' ')).toBe(text);
    expect(openShare([text])).toBeCloseTo(10 / 14);
  });
});

describe('simplifyAroundRules', () => {
  const opts = { level: 'B1', language: 'nl', promptVersion: 'v2' } as const;

  it('never sends a kept sentence and puts everything back in order', async () => {
    const { provider, asked } = fakeModel();
    const result = await simplifyAroundRules(provider, 'Het is druk. U mag niet parkeren. Kom met de bus.', opts);
    expect(result.text).toBe('Kort: Het is druk. U mag niet parkeren. Kort: Kom met de bus.');
    expect(asked).toHaveLength(2);
    expect(asked.join(' ')).not.toContain('parkeren');
  });

  it('asks nothing when the whole paragraph is rules', async () => {
    const { provider, asked } = fakeModel();
    const result = await simplifyAroundRules(provider, 'U mag niet parkeren.', opts);
    expect(result.text).toBe('U mag niet parkeren.');
    expect(asked).toEqual([]);
  });
});

describe('runKeepEval and its report', () => {
  const item = (id: string, text: string): EvalItem => ({ id, text, source_url: '', source: '', license: '', retrieved: '', tags: [] });
  const items = [item('a', 'Het is druk. U mag niet parkeren.'), item('b', 'De zon schijnt.')];
  const rounds = [
    { level: 'B1', round: 1 },
    { level: 'B1', round: 2 },
  ] as const;

  it('asks a paragraph without rules only once, and swaps the order every round', async () => {
    const { provider, asked } = fakeModel();
    const done: string[] = [];
    const pairs = await runKeepEval(provider, items, {
      rounds: [...rounds],
      onPair: (pair, count, total) => done.push(`${pair.id} ${count}/${total}`),
    });
    expect(done).toEqual(['a 1/4', 'b 2/4', 'a 3/4', 'b 4/4']);
    expect(pairs.map((pair) => pair.keep !== undefined)).toEqual([true, false, true, false]);
    expect(asked).toEqual([
      items[0]?.text, 'Het is druk.', items[1]?.text, // round 1: plain first
      'Het is druk.', items[0]?.text, items[1]?.text, // round 2: kept first
    ]);
  });

  it('records an error and goes on', async () => {
    const pairs = await runKeepEval(fakeModel(true).provider, items, { rounds: [rounds[0]] });
    expect(pairs.map((pair) => pair.plain.error)).toEqual(['Error: out of memory', 'Error: out of memory']);
  });

  it('shows both answers with the kept sentences in bold', async () => {
    const pairs = await runKeepEval(fakeModel().provider, items, { rounds: [rounds[0]] });
    const file = {
      format: KEEP_RUN_FORMAT,
      gpu: 'test',
      userAgent: 'Chrome/158',
      promptVersion: 'v2',
      runs: [{ model: 'm', label: 'Model', startedAt: '2026-12-16T10:00:00Z', pairs }],
    } as const;
    expect(isKeepRunFile(JSON.parse(JSON.stringify(file)))).toBe(true);
    const report = renderKeepReport({ ...file, runs: [...file.runs] }, items);
    expect(report).toContain('> **U mag niet parkeren.**');
    expect(report).toContain('43% of the 1 with a rule sentence');
    expect(() => renderKeepReport({ ...file, runs: [...file.runs] }, [item('a', 'Anders.')])).toThrow(/data has changed/);
  });

  it('takes the 95th percentile by rank', () => {
    expect(p95(Array.from({ length: 20 }, (_, i) => i + 1))).toBe(19);
    expect(p95([])).toBeUndefined();
  });
});
