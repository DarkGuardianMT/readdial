import { describe, expect, it } from 'vitest';
import { isBoilerplate, isListLine, startsSiteList } from '@/lib/extract/boilerplate';
import { cleanBlocks } from '@/lib/extract/paragraphs';
import type { Block } from '@/lib/extract/paragraphs';

const p = (text: string): Block => ({ kind: 'paragraph', text });
const h = (text: string): Block => ({ kind: 'heading', text });

const ARTICLE = 'De gemeente sluit de weg voor doorgaand verkeer vanaf maandag, zodat er meer ruimte komt voor fietsers.';

describe('isBoilerplate', () => {
  it('finds date and reading-time lines', () => {
    expect(isBoilerplate('11 dec 2026 om 14:21')).toBe(true);
    expect(isBoilerplate('11 december 2026, 15:11')).toBe(true);
    expect(isBoilerplate('Vandaag, 16:30 • Aangepast vandaag, 17:02 • 2 minuten leestijd')).toBe(true);
    expect(isBoilerplate('Gepubliceerd op 11 december 2026, 13:45Leestijd 3 min')).toBe(true);
  });

  it("finds the site's own calls to action", () => {
    expect(isBoilerplate('💬 WhatsApp ons! Heb jij een tip voor de redactie? Stuur ons een bericht.')).toBe(true);
    expect(isBoilerplate('Om een vraag te kunnen stellen dien je in te loggen. Log in of maak binnen 1 minuut jouw gratis account aan.')).toBe(true);
  });

  it('finds cookie notices, notification prompts and podcast lead-ins', () => {
    expect(isBoilerplate('Je cookiekeuze ontbreekt.')).toBe(true);
    expect(isBoilerplate('Blijf altijd op de hoogte.')).toBe(true);
    expect(isBoilerplate('Wil je meldingen krijgen bij belangrijk nieuws?')).toBe(true);
    expect(isBoilerplate('Luister hieronder ook naar de AD Media Podcast. Al onze podcasts vind je hier.')).toBe(true);
    expect(isBoilerplate('11 december 2026, 15:30Laatste update: 16:52')).toBe(true);
    expect(isBoilerplate('Een opmerking over dit artikel of een tip? Neem contact op met de redactie.')).toBe(true);
  });

  it('finds reference lines and video lengths', () => {
    expect(isBoilerplate('↑ Elfstedentocht 1997, geraadpleegd op 3 januari 2020.')).toBe(true);
    expect(isBoilerplate('1 minuut en 12 seconden')).toBe(true);
  });

  it('keeps article sentences that only mention a date or a time', () => {
    expect(isBoilerplate(ARTICLE)).toBe(false);
    expect(isBoilerplate('De wedstrijd begint zaterdag om 14:30 uur in het stadion van Utrecht, zegt de organisatie.')).toBe(false);
    expect(isBoilerplate('Op 11 december 2026 om 16:30 sloeg de bliksem in een boerderij in Friesland in.')).toBe(false);
  });
});

describe('site lists', () => {
  it('recognizes the start of a list of other articles', () => {
    expect(startsSiteList('Lees ook')).toBe(true);
    expect(startsSiteList('KIJK OOK naar deze nieuwsvideo’s:')).toBe(true);
    expect(startsSiteList('Colofon')).toBe(true);
    expect(startsSiteList('Lees ook wat de minister er gisteren over zei in de Tweede Kamer, want dat was opvallend genoeg heel iets anders dan eerder.')).toBe(false);
  });

  it('treats short lines without a full stop as list lines', () => {
    expect(isListLine('Meisje loopt nietsvermoedend langs loerende poema in VS')).toBe(true);
    expect(isListLine('Drie dagen lang kreeg de Nederlander alleen water.')).toBe(false);
  });
});

describe('cleanBlocks with site text', () => {
  it('drops a date line, a call to action and a list of videos', () => {
    const blocks = cleanBlocks([
      p('11 december 2026, 15:11'),
      p(ARTICLE),
      p('Heb jij een tip voor de redactie? WhatsApp ons!'),
      p('KIJK OOK naar deze nieuwsvideo’s:'),
      p('Meisje loopt nietsvermoedend langs loerende poema in VS'),
      p('1 minuut en 12 seconden'),
      p('Waterhoos raast vlak achter vrachtschip langs in Argentinië'),
    ]);
    expect(blocks).toEqual([p(ARTICLE)]);
  });

  it('goes on with the article after a "Lees ook" box', () => {
    const after = 'Volgens de wethouder kost het organiseren van de vrijstelling meer tijd dan eerst werd gedacht.';
    const blocks = cleanBlocks([
      p(ARTICLE),
      h('Lees ook'),
      p('Wethouder: knip mag nog even genegeerd worden'),
      h('Meer tijd nodig'),
      p(after),
    ]);
    expect(blocks).toEqual([p(ARTICLE), h('Meer tijd nodig'), p(after)]);
  });

  it('ends a list at the first full paragraph', () => {
    const after = 'Het onderzoek naar de oorzaak van de explosie in de keuken van het hotel loopt nog.';
    const blocks = cleanBlocks([p(ARTICLE), p('Lees meer'), p('Brand in Apeldoorn'), p(after)]);
    expect(blocks).toEqual([p(ARTICLE), p(after)]);
  });
});
