import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { flattenWrappers, readArticle } from '@/lib/extract/readable';

// Shaped like a BBC article in the browser (December 2026), with made-up text
// of the same lengths: the article is split into eight boxes, each nested four
// levels deep, with an advert between them and beside two of them.

const WORDS = 'shoppers in the city now expect parcels within hours and the two retailers are racing to meet them says an analyst who studies delivery ';
/** Text of `length` characters with `commas` commas. */
function text(length: number, commas: number): string {
  let out = '';
  while (out.length < length) out += WORDS;
  const chars = out.slice(0, length).split('');
  for (let c = 1; c <= commas; c++) {
    const space = chars.indexOf(' ', Math.floor((length * c) / (commas + 1)));
    if (space > 0) chars[space - 1] = ',';
  }
  return chars.join('');
}
const C = (name: string) => `${name}-styles__${name}Styled`;
const block = (component: string, inner: string) =>
  `<div data-component="${component}" class="${C('Container')}"><div class="${C('Grid')}">${inner}</div></div>`;
const item = (inner: string) => `<div class="${C('GridItem')}">${inner}</div>`;
const slot = (id: string) =>
  `<div data-testid="ad-unit" data-component="ad-slot" class="AdSlot-styles__AdSlotContainerStyled"><div id="dotcom-${id}" class="dotcom-ad"></div></div>`;
type Paragraph = [number, number];
type Part = Paragraph | 'figure' | 'links';
const figure = `<figure class="components-styles__ImageWithCaptionStyled"><div data-testid="image"><span class="Image-styles__CreditStyled">Getty Images</span></div><figcaption class="Caption-styles__CaptionStyled">${text(60, 0)}</figcaption></figure>`;
const card = (n: number) =>
  `<div data-testid="chester-card"><a data-testid="external-anchor"><h2 data-testid="card-headline">${text(n, 0)}</h2></a></div>`;
const links = `<div class="Links-styles__LinksContainerStyled"><span data-testid="links-title">More on this story</span><div data-testid="links-grid">${card(42)}${card(55)}${card(39)}</div></div>`;
const chunk = (parts: Part[], side: string | null) =>
  `<div>${block(
    'layout-block',
    item(`<div class="${C('LayoutBlock')}">${parts
      .map((part) => (part === 'figure' ? figure : part === 'links' ? links : `<p class="${C('Paragraph')}">${text(...part)}</p>`))
      .join('')}</div>`) + (side ? item(`<div class="AsideBlock-styles__AsideBlockStickyStyled">${slot(side)}</div>`) : ''),
  )}</div>`;
const between = (n: number) => block('advertisement-block', item(slot(`mid_${n}`)));
const CHUNKS: [Part[], string | null][] = [
  [[[200, 1], [78, 1], [153, 2], [85, 3], [131, 0], [177, 1], [284, 1], [184, 4]], 'sid_1'],
  [[[81, 1], [96, 0], [85, 0], [265, 3], [287, 2], 'figure', [111, 1], [77, 0]], null],
  [[[135, 1], [217, 2], [85, 0], [172, 2], [202, 1], [111, 2], [195, 2], 'figure'], 'sid_2'],
  [[[234, 1], [168, 3], [118, 2], [144, 1], [110, 4], [273, 4], [203, 5], [258, 3]], null],
  [[[209, 1], [203, 0], [198, 0], [81, 0], [169, 3], [105, 1], [122, 2], [130, 3]], null],
  [['figure', [201, 2], [213, 2], [169, 2], [160, 1], [214, 1], [116, 2], [88, 2]], null],
  [[[184, 2], [192, 2], [122, 1], [118, 1], 'figure', [266, 4], [160, 3], [149, 3]], null],
  [[[268, 3], [261, 5], 'links'], null],
];
const PARAGRAPHS = CHUNKS.flatMap(([parts]) => parts.filter((part) => Array.isArray(part))).length;
const BBC = `<!DOCTYPE html><html lang="en"><head><title>Amazon versus Walmart</title></head><body><div id="__next"><div class="app"><main id="bbc-main">${slot('top')}<article>
  <div>${block('headline-block', item(`<h1>Amazon versus Walmart – the race for faster delivery</h1>`))}</div>
  <div>${block('byline-block', item(`<div data-testid="byline" class="${C('Byline')}"><time>2 days ago</time><span>Zoe Corbyn</span></div>`))}</div>
  ${CHUNKS.map(([parts, side], n) => chunk(parts, side) + between(n + 1)).join('')}
  ${block('tag-list-block', item('<div class="TagList-styles__TagListStyled"><a>Amazon</a><a>Walmart</a></div>'))}
</article></main></div></div></body></html>`;

const page = (html: string) => parseHTML(html).document as unknown as Document;
const paragraphs = (html: string | null | undefined) => (html?.match(/<p[ >]/g) ?? []).length;

describe('readArticle', () => {
  it('reads every box of an article split by adverts, where Readability alone takes one', () => {
    expect(paragraphs(new Readability(page(BBC)).parse()?.content)).toBeLessThan(10);
    const article = readArticle(page(BBC));
    expect(paragraphs(article?.content)).toBe(PARAGRAPHS);
    // The links to other stories in the last box are not paragraphs of it.
    expect(article?.textContent).not.toContain('More on this story');
  });

  it('leaves the page itself as it was', () => {
    const doc = page(BBC);
    const before = doc.body.innerHTML;
    readArticle(doc);
    expect(doc.body.innerHTML).toBe(before);
  });

  it('gives what Readability gives when it found the whole article', () => {
    const plain = `<!DOCTYPE html><html><head><title>T</title></head><body><nav><a>Home</a></nav><article><div class="wrap"><div class="body">
      ${Array.from({ length: 6 }, (_, n) => `<p>${n}: ${text(220, 2)}</p>`).join('')}
    </div></div></article></body></html>`;
    expect(readArticle(page(plain))?.content).toBe(new Readability(page(plain)).parse()?.content);
  });
});

describe('flattenWrappers', () => {
  it('drops empty boxes and wrappers of one box, keeping text, pictures and boxes side by side', () => {
    const doc = page(
      '<article><div><div><div><p>One</p><p>Two</p></div></div><div><div id="ad"></div></div><div><img src="a.png"></div><section><span>Own</span> text</section></div></article>',
    );
    const article = doc.querySelector('article') as Element;
    flattenWrappers(article);
    expect(article.innerHTML).toBe('<div><div><p>One</p><p>Two</p></div><img src="a.png"><section><span>Own</span> text</section></div>');
  });
});
