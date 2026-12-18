import { describe, expect, it } from 'vitest';
import { describeLoss, lostMeaning } from '../eval/meaning-loss';

const kinds = (original: string, simplified: string) => lostMeaning(original, simplified).map((loss) => loss.kind);

describe('lostMeaning', () => {
  it('finds a lost negation and names the word', () => {
    expect(
      lostMeaning(
        'De belasting geldt voor stroom die mensen zelf niet gebruiken.',
        'De belasting geldt voor stroom die mensen gebruiken.',
      ),
    ).toEqual([{ kind: 'negation', words: ['niet'] }]);
  });

  it('accepts a negation said another way, and one that is added', () => {
    expect(kinds('Er komt niet meer geld.', 'Er komt geen geld meer.')).toEqual([]);
    expect(kinds('Het is onwenselijk.', 'Dat is niet goed.')).toEqual([]);
    expect(kinds('Het gaat door.', 'Het gaat niet niet door.')).toEqual([]);
  });

  it('sees "nooit" becoming "niet" as a weaker sentence', () => {
    expect(lostMeaning('Dat mag nooit gebeuren.', 'Dat mag niet gebeuren.')).toEqual([
      { kind: 'negation', words: ['nooit'] },
    ]);
  });

  it('does not count "niet alleen … maar ook"', () => {
    expect(kinds('Het geldt niet alleen voor ouders, maar ook voor kinderen.', 'Het geldt voor ouders en kinderen.')).toEqual(
      [],
    );
  });

  it('counts "als" only as a condition before a subject', () => {
    expect(lostMeaning('Als u werkt, krijgt u minder.', 'U werkt. U krijgt minder.')).toEqual([
      { kind: 'condition', words: ['als'] },
    ]);
    expect(kinds('Hij werkte als leraar.', 'Hij was leraar.')).toEqual([]);
    expect(kinds('Dit telt als een overstap.', 'Dit is een overstap.')).toEqual([]);
  });

  it('finds a lost condition that starts with the verb', () => {
    const original = 'Wordt de trein meer dan een uur te laat ingecheckt, dan geldt de regel niet.';
    const loss = lostMeaning(original, 'De trein is laat. De regel geldt dan niet.');
    expect(loss).toEqual([{ kind: 'condition', words: [] }]);
    expect(kinds(original, 'Is de trein meer dan een uur te laat, dan geldt de regel niet.')).toEqual([]);
  });

  it('finds lost uncertainty, but not in "zo veel mogelijk"', () => {
    expect(lostMeaning('Het virus is misschien al in het land.', 'Het virus is al in het land.')).toEqual([
      { kind: 'uncertainty', words: ['misschien'] },
    ]);
    expect(kinds('Doe zo veel mogelijk thuis.', 'Doe veel thuis.')).toEqual([]);
  });

  it('leaves out "kan" and "mag" on purpose', () => {
    expect(kinds('U kunt het geld benutten.', 'U gebruikt het geld.')).toEqual([]);
  });
});

describe('describing a loss', () => {
  const loss = [
    { kind: 'negation' as const, words: ['niet'] },
    { kind: 'uncertainty' as const, words: ['misschien'] },
    { kind: 'condition' as const, words: [] },
  ];

  it('lists the words for the reader', () => {
    expect(describeLoss(loss)).toBe('“niet”, “misschien” and a condition');
    expect(describeLoss([loss[0]!])).toBe('“niet”');
  });

});

describe('lostMeaning in English', () => {
  const kinds = (original: string, simplified: string) => lostMeaning(original, simplified, 'en').map((loss) => loss.kind);

  it('finds a lost "not", condition or uncertainty', () => {
    expect(kinds('You may not be eligible.', 'You are eligible.')).toEqual(['negation', 'uncertainty']);
    expect(kinds('If you work, you get less.', 'You work. You get less.')).toEqual(['condition']);
    expect(kinds('You can stay as long as you pay.', 'You can stay. You pay.')).toEqual(['condition']);
    expect(kinds('It will never happen.', 'It will not happen.')).toEqual(['negation']);
  });

  it('accepts safe rewrites', () => {
    expect(kinds('You cannot go unless you pay.', "If you don't pay, you can't go.")).toEqual([]);
    expect(kinds('Unless you pay, you cannot go.', 'Do you not pay? Then you cannot go.')).toEqual([]);
    expect(kinds('Not only cats but also dogs came.', 'Cats came. Dogs came too.')).toEqual([]);
  });
});
