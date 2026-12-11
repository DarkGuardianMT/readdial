// Messages between the side panel and the script that shows cards on the
// page (src/entrypoints/page-cards.ts). The panel opens the connection with
// tabs.connect, so only the one tab that was read takes part.

export const PAGE_CARDS_PORT = 'readdial-page-cards';

/** What the card shows for one paragraph. */
export type CardContent =
  | { kind: 'waiting' }
  | { kind: 'done'; text: string; lang: string; changedNumbers: string[] }
  | { kind: 'error'; message: string }
  /** Not simplified, and why (setup, consent, page limit). */
  | { kind: 'not-simplified'; reason: string };

export type PanelToPage =
  | { type: 'init'; url: string; blocks: { index: number; text: string }[] }
  | { type: 'card'; index: number; label: string; content: CardContent }
  | { type: 'off' };

export type PageToPanel =
  | { type: 'ready'; found: number }
  /** The tab shows another page than the one that was read. */
  | { type: 'stale' }
  | { type: 'open'; index: number }
  | { type: 'retry'; index: number }
  | { type: 'closed' };

function hasType(value: unknown): value is { type: unknown } {
  return typeof value === 'object' && value !== null && 'type' in value;
}

export function isPageToPanel(value: unknown): value is PageToPanel {
  if (!hasType(value)) return false;
  switch (value.type) {
    case 'ready':
      return typeof (value as { found?: unknown }).found === 'number';
    case 'open':
    case 'retry':
      return Number.isInteger((value as { index?: unknown }).index);
    case 'stale':
    case 'closed':
      return true;
    default:
      return false;
  }
}

export function isPanelToPage(value: unknown): value is PanelToPage {
  if (!hasType(value)) return false;
  switch (value.type) {
    case 'init':
      return typeof (value as { url?: unknown }).url === 'string' && Array.isArray((value as { blocks?: unknown }).blocks);
    case 'card':
      return Number.isInteger((value as { index?: unknown }).index);
    case 'off':
      return true;
    default:
      return false;
  }
}
