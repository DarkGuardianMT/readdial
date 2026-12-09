import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { isCommentSection, removeCommentSections } from '@/lib/extract/comments';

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
