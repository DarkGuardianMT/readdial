import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { isCommentSection, removeCommentSections, removeNotForReading } from '@/lib/extract/comments';

function documentFrom(body: string): Document {
  return parseHTML(`<!DOCTYPE html><html><head><title>Test</title></head><body>${body}</body></html>`).document as unknown as Document;
}

const ARTICLE = `
  <div class="articleContent"><div class="article">
    <p class="lead">Microsoft maakt de game beschikbaar via de app op moderne smart-tv's. Spelers moeten de game nog wel kopen.</p>
    <p>Voor het spelen is minimaal een internetverbinding van 20 Mbit/s nodig, en een controller die met de tv werkt.</p>
  </div></div>`;

// Shaped like the comment section on Tweakers: custom elements with Dutch names.
const COMMENTS = `
  <twk id="reactieContainer">
    ${Array.from({ length: 12 }, (_, i) => `
      <twk class="reactie"><div class="reactieBody"><div class="reactieContent ugcContent">
        <p>Reactie ${i}: streamen naar een tv werkt prima, maar naar een pc is het een ander verhaal, zeker met een trage verbinding thuis.</p>
      </div></div></twk>`).join('')}
  </twk>`;

describe('removeCommentSections', () => {
  it('removes a Dutch comment section and counts only the outer one', () => {
    const doc = documentFrom(ARTICLE + COMMENTS);
    expect(removeCommentSections(doc)).toBe(1);
    expect(doc.body.textContent).not.toContain('Reactie 0');
    expect(doc.body.textContent).toContain('Microsoft maakt de game');
  });

  it('lets Readability find the article instead of the comments', () => {
    const doc = documentFrom(ARTICLE + COMMENTS);
    removeCommentSections(doc);
    const content = new Readability(doc).parse()?.textContent ?? '';
    expect(content).toContain('Microsoft maakt de game');
    expect(content).not.toContain('Reactie');
  });

  it('removes English comment sections too', () => {
    const doc = documentFrom(`${ARTICLE}<section id="comments"><p>Great article, thanks for writing it up so clearly!</p></section>`);
    expect(removeCommentSections(doc)).toBe(1);
  });
});

describe('isCommentSection', () => {
  it('keeps wrappers that hold the article itself', () => {
    const doc = documentFrom(`<div class="page-with-comments"><h1>Titel</h1>${ARTICLE}</div>`);
    expect(isCommentSection(doc.querySelector('.page-with-comments') as Element)).toBe(false);
    expect(isCommentSection(doc.body)).toBe(false);
  });

  it('keeps opinion pieces named "commentaar"', () => {
    const doc = documentFrom(`<div class="commentaar-body"><p>De regering moet nu kiezen.</p></div>`);
    expect(isCommentSection(doc.querySelector('.commentaar-body') as Element)).toBe(false);
  });

  it('does not confuse "redactie" (editors) with "reactie"', () => {
    const doc = documentFrom(`<div class="redactie"><p>Door de redactie</p></div>`);
    expect(isCommentSection(doc.querySelector('.redactie') as Element)).toBe(false);
  });
});

describe('removeNotForReading', () => {
  const WIKI = `
    <div id="mw-content-text"><div class="mw-parser-output">
      <p>De Elfstedentocht is een schaatstocht langs de elf Friese steden, die alleen bij strenge vorst wordt verreden over natuurijs.</p>
      ${['Geschiedenis', 'Route', 'Winnaars'].map((title) => `
        <div class="mw-heading mw-heading2"><h2 id="${title}">${title}</h2><span class="mw-editsection"><span>[</span><a href="#">bewerken</a> | <a href="#">brontekst bewerken</a><span>]</span></span></div>
        <p>Over de ${title.toLowerCase()} van de tocht is veel geschreven, en de verhalen worden in Friesland nog altijd met trots verteld aan iedereen die het horen wil.</p>
        <p>Ook buiten Friesland volgen miljoenen mensen de tocht op televisie, en in de dorpen langs de route staan duizenden toeschouwers langs het ijs.</p>`).join('')}
      <div class="mw-references-wrap"><ol class="references">
        ${Array.from({ length: 8 }, (_, i) => `<li id="cite_note-${i}"><span class="mw-cite-backlink"><a href="#">↑</a></span> <span class="reference-text">Bron ${i}, Leeuwarder Courant, geraadpleegd op 3 januari 2020.</span></li>`).join('')}
      </ol></div>
    </div></div>`;

  it('removes edit links and references so Readability keeps the headings', () => {
    const doc = documentFrom(WIKI);
    // Three edit links and the reference list (its <ol> goes with it).
    expect(removeNotForReading(doc)).toBe(4);
    const article = new Readability(doc).parse();
    expect(article?.content).toContain('<h2');
    expect(article?.textContent).not.toContain('bewerken');
    expect(article?.textContent).not.toContain('Leeuwarder Courant');
  });
});

describe('removeNotForReading on news sites', () => {
  const PARAGRAPHS = Array.from(
    { length: 6 },
    (_, i) => `<p>Alinea ${i}: de gemeente sluit de weg voor doorgaand verkeer vanaf maandag, zodat er meer ruimte komt voor fietsers en voetgangers.</p>`,
  ).join('');

  it('removes consent placeholders, dialogs and newsletter sign-ups (RTV Utrecht)', () => {
    const doc = documentFrom(`
      <div class="article-wrapper"><div class="text">${PARAGRAPHS}</div>
        <div class="consent-required"><p>Deze informatie ontbreekt vanwege je cookievoorkeuren</p></div>
        <div class="dialog-newsletter-subscriptions"><div class="modern-dialog"><p>Meld je aan voor onze nieuwsbrieven!</p></div></div>
      </div>`);
    expect(removeNotForReading(doc)).toBe(2);
    expect(doc.body.textContent).not.toContain('cookievoorkeuren');
    expect(doc.body.textContent).not.toContain('nieuwsbrieven');
    expect(doc.body.textContent).toContain('Alinea 5');
  });

  it('keeps a box named like a dialog when it holds most of the article (nu.nl)', () => {
    const doc = documentFrom(`<div class="modal-layer"><div class="modal-layer__page-behind"><article>${PARAGRAPHS}</article></div></div>
      <div class="modal-layer__panel"><p>Log in om verder te lezen.</p></div>`);
    removeNotForReading(doc);
    expect(doc.body.textContent).toContain('Alinea 0');
    expect(doc.body.textContent).not.toContain('Log in om verder te lezen');
  });

  it('removes the sections DPG marks as not article text and keeps paragraphs', () => {
    const section = (type: string, text: string) => `<div data-content-type="${type}"><p>${text}</p></div>`;
    const doc = documentFrom(`<article id="article-content">
      ${section('INTRO', 'Het kabinet doet te weinig, schrijft de oud-topman.')}
      ${section('AUTHOR', 'Parlementair verslaggever en columnist')}
      ${section('TIMESTAMP', '11 december 2026, 15:30 Laatste update: 16:52')}
      ${section('PARAGRAPH', 'Wennink schreef een jaar geleden een rapport.')}
      ${section('PODCAST_EPISODE', 'Waarom rechtse partijen onrustig worden')}
      ${section('VIDEO', 'Haags Minuutje | VVD wil dat het kabinet op de schop gaat')}
      ${section('MARKETING', 'Abonneer en krijg toegang tot al onze artikelen')}
      ${section('SUBHEADER', 'Niet genoeg')}
    </article>`);
    expect(removeNotForReading(doc)).toBe(5);
    const text = doc.body.textContent ?? '';
    for (const kept of ['Het kabinet', 'Wennink schreef', 'Niet genoeg']) expect(text).toContain(kept);
    for (const gone of ['verslaggever', 'Laatste update', 'rechtse partijen', 'Haags Minuutje', 'Abonneer']) expect(text).not.toContain(gone);
  });
});

describe('removeNotForReading on English pages', () => {
  const PARAGRAPHS = Array.from(
    { length: 6 },
    (_, i) => `<p>Paragraph ${i}: the council will close the road to through traffic from Monday, so there is more room for cyclists.</p>`,
  ).join('');

  it('removes captions and credits outside a figure (NPR) and bylines (BBC)', () => {
    const doc = documentFrom(`<article>
      <div data-testid="byline" class="Byline-styles__BylineStyled"><span>Madeline Halpert and Kayla Epstein,</span><span>In New York City court</span></div>
      <div class="credit-caption"><div class="caption" aria-label="Image caption"><p>A plane takes off past the tower. <b class="credit" aria-label="Image credit">Anna Moneymaker/Getty Images</b></p></div></div>
      <span class="credit" aria-label="Image credit">Anna Moneymaker/Getty Images</span>
      ${PARAGRAPHS}
    </article>`);
    removeNotForReading(doc);
    const text = doc.body.textContent ?? '';
    for (const gone of ['Halpert', 'takes off', 'Moneymaker']) expect(text).not.toContain(gone);
    expect(text).toContain('Paragraph 5');
  });

  it('removes lists of books at the end of Wikipedia articles', () => {
    const doc = documentFrom(`<div class="mw-parser-output">${PARAGRAPHS}
      <div class="refbegin"><ul><li>Prerau, David (2005). Seize the Daylight. Thunder's Mouth Press.</li></ul></div>
      <div class="toccolours appendix"><ul><li>Gosse Blom Kleine encyclopedie van de Elfstedentocht, uitg. Eerste Friese Schaatsmuseum</li></ul></div>
    </div>`);
    expect(removeNotForReading(doc)).toBe(2);
    expect(doc.body.textContent).not.toContain('Prerau');
    expect(doc.body.textContent).not.toContain('Gosse Blom');
  });
});
