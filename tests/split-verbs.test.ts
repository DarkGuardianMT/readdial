import { describe, expect, it } from 'vitest';
import { analyzePhrases, buildPhraseMessages, wholeVerb } from '@/lib/phrases/analyze';
import { locatePhrases, tokenize } from '@/lib/phrases/locate';
import { completePhrase, splitVerbParticle } from '@/lib/phrases/split-verbs';
import type { ChatProvider } from '@/lib/providers/types';

const at = (text: string, word: string) => text.indexOf(word);
const phrase = (parts: string[], lemma: string) => ({ parts, lemma, meaning: 'm', explanation: 'e' });
const words = (text: string, tokens: number[]) => tokens.map((index) => tokenize(text)[index]?.word).join(' ');

describe('splitVerbParticle', () => {
  it('finds a particle at the end of the clicked verb clause', () => {
    const text = 'De vraag naar fossiele brandstoffen neemt immers langzaam af, terwijl de vraag naar laden toeneemt.';
    expect(splitVerbParticle(text, at(text, 'neemt'), 'nl')).toBe('af');
    // Not past the comma: "toeneemt" is in the next clause.
    expect(splitVerbParticle(text, at(text, 'toeneemt'), 'nl')).toBeNull();
  });

  it('accepts a particle before a preposition or a new clause', () => {
    const clock = 'In West-Europa loopt de klok normaal gesproken al voor op de zonnetijd.';
    expect(splitVerbParticle(clock, at(clock, 'loopt'), 'nl')).toBe('voor');
    const contribute = 'Hiermee draagt Nederland eraan bij dat Oekraïne wapens krijgt.';
    expect(splitVerbParticle(contribute, at(contribute, 'draagt'), 'nl')).toBe('bij');
    const depends = 'Verder hangt de korting af van uw inkomen.';
    expect(splitVerbParticle(depends, at(depends, 'hangt'), 'nl')).toBe('af');
  });

  it('gives no hint for a preposition in the middle of a clause or for small words', () => {
    const text = 'U krijgt het rijbewijs automatisch bijgeschreven op uw rijbewijs.';
    expect(splitVerbParticle(text, at(text, 'krijgt'), 'nl')).toBeNull();
    const depends = 'Verder hangt de korting af van uw inkomen.';
    expect(splitVerbParticle(depends, at(depends, ' de ') + 1, 'nl')).toBeNull();
    expect(splitVerbParticle(depends, at(depends, 'af'), 'nl')).toBeNull();
  });
});

describe('completePhrase', () => {
  it('adds the particle that the dictionary form shows', () => {
    const text = 'De vraag neemt immers langzaam af, terwijl de vraag naar laden toeneemt.';
    const [located] = locatePhrases(text, [phrase(['neemt'], 'afnemen')]);
    const completed = located && completePhrase(text, located, 'nl');
    expect(completed && words(text, completed.tokens)).toBe('neemt af');
    expect(completed?.spans).toEqual([
      { start: at(text, 'neemt'), end: at(text, 'neemt') + 5 },
      { start: at(text, 'af,'), end: at(text, 'af,') + 2 },
    ]);
  });

  it('adds the missing words of a fixed expression next to it', () => {
    const map = 'Zo kunnen zij hun innovaties op de kaart te zetten en nieuwe markten bereiken.';
    const [kaart] = locatePhrases(map, [phrase(['op de kaart'], 'op de kaart zetten')]);
    expect(kaart && words(map, completePhrase(map, kaart, 'nl').tokens)).toBe('op de kaart zetten');
    const good = 'Leerlingen gebruiken AI alleen als dat het leren ten goede komt.';
    const [goede] = locatePhrases(good, [phrase(['ten', 'goede'], 'ten goede komen')]);
    expect(goede && words(good, completePhrase(good, goede, 'nl').tokens)).toBe('ten goede komt');
  });

  it('leaves a phrase alone when nothing is missing or the word belongs to another phrase', () => {
    const text = 'Het aantal neemt af, terwijl de vraag toeneemt.';
    const [joined] = locatePhrases(text, [phrase(['toeneemt'], 'toenemen')]);
    expect(joined && completePhrase(text, joined, 'nl')).toBe(joined);
    const [verb, other] = locatePhrases(text, [phrase(['neemt'], 'afnemen'), phrase(['af'], 'af')]);
    expect(verb && other && words(text, completePhrase(text, verb, 'nl', new Set(other.tokens)).tokens)).toBe('neemt');
  });
});

describe('completePhrase on an English page', () => {
  const complete = (text: string, parts: string[], lemma: string) => {
    const [located] = locatePhrases(text, [phrase(parts, lemma)]);
    return located && words(text, completePhrase(text, located, 'en').tokens);
  };

  it('adds the last word of the dictionary form when it comes right after the phrase', () => {
    expect(complete('She ran out of milk.', ['ran out'], 'run out of')).toBe('ran out of');
  });

  it('adds nothing further away, across punctuation or that is there already', () => {
    expect(complete('They ran out, of course.', ['ran out'], 'run out of')).toBe('ran out');
    expect(complete('He called on them to stop.', ['called on'], 'call on someone to')).toBe('called on');
    expect(complete('It is up to us to go.', ['up to'], 'up to')).toBe('up to');
    expect(complete('We waited for for hours.', ['waited for'], 'wait for')).toBe('waited for');
  });
});

describe('phrase help with split verbs', () => {
  const text = 'De vraag naar fossiele brandstoffen neemt immers langzaam af, terwijl de vraag naar laden toeneemt.';

  it('tells the model about the particle for a clicked verb', () => {
    const messages = buildPhraseMessages(text, { level: 'B1', language: 'nl', helpLanguage: 'en', focus: at(text, 'neemt'), scope: 'clicked' });
    expect(messages[1]?.content).toContain('Possible separable part: "af"');
    expect(messages[0]?.content).toContain('"neemt ... af" is "afnemen"');
    const plain = buildPhraseMessages(text, { level: 'B1', language: 'nl', helpLanguage: 'en', focus: at(text, 'toeneemt'), scope: 'clicked' });
    expect(plain[1]?.content).not.toContain('Possible separable part');
    expect(plain[0]?.content).not.toContain('afnemen');
  });

  it('completes the answer when the model names the whole verb but marks one part', async () => {
    const provider: ChatProvider = {
      id: 'fake',
      label: 'Fake',
      sendsTextOffDevice: false,
      chat: async () => ({ text: '{"phrases":[{"parts":["neemt"],"lemma":"afnemen","meaning":"decrease","explanation":""}]}', model: 'fake' }),
    };
    const result = await analyzePhrases(provider, text, { level: 'B1', language: 'nl', helpLanguage: 'en', focus: at(text, 'neemt'), scope: 'clicked' });
    expect(words(text, result.phrases[0]?.tokens ?? [])).toBe('neemt af');
  });
});

describe('checking a left-out particle', () => {
  const text = 'In West-Europa loopt de klok normaal gesproken al voor op de zonnetijd.';
  const options = { level: 'B1', language: 'nl', helpLanguage: 'en', focus: at(text, 'loopt'), scope: 'clicked' } as const;
  const scripted = (...answers: string[]) => {
    const asked: string[] = [];
    const provider: ChatProvider = {
      id: 'fake',
      label: 'Fake',
      sendsTextOffDevice: false,
      chat: async (messages) => {
        asked.push(messages[1]?.content ?? '');
        return { text: answers[asked.length - 1] ?? '{}', model: 'fake' };
      },
    };
    return { provider, asked };
  };
  const bare = '{"phrases":[{"parts":["loopt"],"lemma":"lopen","meaning":"runs","explanation":"The clock runs."}]}';

  it('joins the particle when the second request says it belongs to the verb', async () => {
    const { provider, asked } = scripted(bare, '{"separable":true,"lemma":"voorlopen","meaning":"to be ahead","explanation":"The clock is ahead of solar time."}');
    const result = await analyzePhrases(provider, text, options);
    expect(asked[1]).toContain('Later word: "voor"');
    expect(asked[1]).toContain('Whole verb: "voorlopen"');
    expect(result.requests).toBe(2);
    expect(result.splitVerb).toBe('joined');
    expect(result.phrases[0]).toMatchObject({ lemma: 'voorlopen', meaning: 'to be ahead', parts: ['loopt', 'voor'] });
    expect(words(text, result.phrases[0]?.tokens ?? [])).toBe('loopt voor');
  });

  it('keeps the answer when the particle is not part of the verb, or the check is unusable', async () => {
    const apart = await analyzePhrases(scripted(bare, '{"separable":false}').provider, text, options);
    expect(apart).toMatchObject({ splitVerb: 'apart', requests: 2 });
    expect(apart.phrases[0]?.meaning).toBe('runs');
    const broken = await analyzePhrases(scripted(bare, 'sorry').provider, text, options);
    expect(broken).toMatchObject({ splitVerb: 'unusable', requests: 2 });
    expect(words(text, broken.phrases[0]?.tokens ?? [])).toBe('loopt');
  });

  it('asks once when the model already joined the particle, or for a whole paragraph', async () => {
    const whole = '{"phrases":[{"parts":["loopt","voor"],"lemma":"voorlopen","meaning":"is ahead","explanation":""}]}';
    const joined = scripted(whole);
    expect((await analyzePhrases(joined.provider, text, options)).requests).toBe(1);
    expect(joined.asked).toHaveLength(1);
    const paragraph = scripted('{"phrases":[{"parts":["loopt"],"lemma":"lopen","meaning":"runs","explanation":""}]}');
    await analyzePhrases(paragraph.provider, text, { ...options, scope: 'paragraph' });
    expect(paragraph.asked).toHaveLength(1);
  });
});

describe('wholeVerb', () => {
  it('writes the particle before a one-word dictionary form', () => {
    expect(wholeVerb('voor', 'lopen', 'nl')).toBe('voorlopen');
    expect(wholeVerb('Af', 'Nemen', 'nl')).toBe('afnemen');
    expect(wholeVerb('af', 'afnemen', 'nl')).toBeNull();
    expect(wholeVerb('op', 'op de kaart zetten', 'nl')).toBeNull();
  });
});
