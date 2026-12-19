import { describe, expect, it } from 'vitest';
import { isBoilerplate, isListLine, startsSiteList } from '@/lib/extract/boilerplate';
import { cleanBlocks } from '@/lib/extract/paragraphs';
import type { Block } from '@/lib/extract/paragraphs';
import { loadPhraseItems, loadSplit } from '../eval/data';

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

  it('finds lines that only say when the article appeared or changed', () => {
    // nu.nl shows this between the title and the lead; it was read as the first paragraph.
    expect(isBoilerplate('Update: 1 uur geleden')).toBe(true);
    expect(isBoilerplate('Laatst bijgewerkt: 25 minuten geleden')).toBe(true);
    expect(isBoilerplate('Geüpdatet een paar minuten geleden')).toBe(true);
    // Omroep Brabant.
    expect(isBoilerplate('Vandaag (16 december) om 06:30 •')).toBe(true);
    expect(isBoilerplate('Woensdag 16 december 2026, 14.21 uur')).toBe(true);
    expect(isBoilerplate('Gewijzigd op 16-12-2026 om 09:05')).toBe(true);
    expect(isBoilerplate('Gisteren, 16:30 uur')).toBe(true);
  });

  it('keeps short article sentences that tell when something happened', () => {
    expect(isBoilerplate('Het ongeluk gebeurde 1 uur geleden.')).toBe(false);
    expect(isBoilerplate('Twee uur geleden begon de brand in de loods.')).toBe(false);
    expect(isBoilerplate('De update komt vandaag om 14:30 uur.')).toBe(false);
    expect(isBoilerplate('Zo doe je dat op maandag')).toBe(false);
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

  it('starts with the lead on nu.nl, not with the update line above it', () => {
    const lead = 'In het dorp zijn vijf mensen ziek geworden na het eten van vlees, melden de autoriteiten.';
    const blocks = cleanBlocks([p('16 dec 2026 om 11:42'), p('Update: 1 uur geleden'), p(lead), p(ARTICLE)]);
    expect(blocks).toEqual([p(lead), p(ARTICLE)]);
  });
});

describe('English site text', () => {
  it('finds date, update and reading-time lines', () => {
    // BBC, Guardian, GOV.UK, AP, Reuters, CNN.
    expect(isBoilerplate('2 hours ago')).toBe(true);
    expect(isBoilerplate('Updated 18 December 2026')).toBe(true);
    expect(isBoilerplate('Thu 18 Dec 2026 10.15 GMT')).toBe(true);
    expect(isBoilerplate('Last modified on Thu 18 Dec 2026 12.30 GMT')).toBe(true);
    // GOV.UK shows these on two lines.
    expect(isBoilerplate('Published 18 December 2026')).toBe(true);
    expect(isBoilerplate('Last updated 18 December 2026 — see all updates')).toBe(true);
    expect(isBoilerplate('Updated 3:15 PM GMT+1, December 18, 2026')).toBe(true);
    expect(isBoilerplate('December 18, 2026 10:15 AM GMT+1 Updated 2 hours ago')).toBe(true);
    expect(isBoilerplate('Updated 10:15 AM EST, Thu December 18, 2026')).toBe(true);
    expect(isBoilerplate('5 min read')).toBe(true);
    expect(isBoilerplate('Reading time: 3 minutes')).toBe(true);
  });

  it('keeps short article sentences that tell when something happened', () => {
    expect(isBoilerplate('The fire started two hours ago.')).toBe(false);
    expect(isBoilerplate('The update comes today at 2.30pm.')).toBe(false);
    expect(isBoilerplate('He sat on the bench on Monday.')).toBe(false);
    expect(isBoilerplate('APTs replaced assured shorthold tenancies on 1 May 2026.')).toBe(false);
    expect(isBoilerplate('You may be asked for a letter from your doctor.')).toBe(false);
  });

  it("finds the site's own calls to action and video lengths", () => {
    expect(isBoilerplate('Sign up for our morning newsletter to get the news first.')).toBe(true);
    expect(isBoilerplate('Follow us on Facebook, Instagram and X.')).toBe(true);
    expect(isBoilerplate('2 minutes 35 seconds')).toBe(true);
  });

  it('recognizes the start of a list of other articles, but not a sentence', () => {
    for (const line of ['Related', 'More on this story', 'Read more:', 'Most read', 'You may also like', 'See also', 'More from Politics']) {
      expect(startsSiteList(line), line).toBe(true);
    }
    expect(startsSiteList('Read more about how to apply on the council website.')).toBe(false);
    expect(startsSiteList('Recommended doses are lower for children.')).toBe(false);
  });
});

describe('English site text on real pages (2026-12-19)', () => {
  it('finds Google source prompts, donation appeals and glued time lines', () => {
    expect(isBoilerplate('See more DutchNews articles in your Google search results')).toBe(true);
    expect(isBoilerplate('Add as a favourite source on Google Add DutchNews as a favourite source on Google')).toBe(true);
    expect(
      isBoilerplate(
        'We could not provide the Dutch News service, and keep it free of charge, without the generous support of our readers. Your donations allow us to report on issues you tell us matter, and provide you with a summary of the most important Dutch news each day.',
      ),
    ).toBe(true);
    expect(isBoilerplate('Sat 19 Dec 2026 at 6:25pmSat 19 Dec 2026 at 6:25pm')).toBe(true);
    expect(isBoilerplate('Friday, 18 December 2026 - 09:34')).toBe(true);
  });

  it('keeps article sentences about donations and times', () => {
    expect(isBoilerplate('The charity said donations had fallen by a third since the start of the year.')).toBe(false);
    expect(isBoilerplate('The iPhone went on sale at 6pm.')).toBe(false);
  });

  it('starts lists at reference and link headings, as whole lines only', () => {
    for (const line of ['Recommended Stories', 'External links', 'References', 'Zie ook', 'Externe links', 'Bronnen, noten en/of referenties', 'Literatuur']) {
      expect(startsSiteList(line), line).toBe(true);
    }
    expect(startsSiteList('Zie ook de website van de gemeente.')).toBe(false);
    expect(startsSiteList('References to the war were removed from the speech.')).toBe(false);
  });
});

describe('no eval paragraph is taken for site text', () => {
  it('keeps every Dutch and English paragraph and phrase sentence', () => {
    for (const language of ['nl', 'en'] as const) {
      const texts = [
        ...loadSplit('dev', language),
        ...loadSplit('test', language),
        ...loadPhraseItems(language),
      ].map((item) => item.text);
      for (const text of texts) {
        expect(isBoilerplate(text), text).toBe(false);
        expect(startsSiteList(text), text).toBe(false);
      }
    }
  });
});
