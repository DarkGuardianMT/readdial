import type { Block } from './paragraphs';

/** What the injected script sends back from the page. Must be JSON-serializable. */
export type PageExtractResult =
  | {
      ok: true;
      title: string;
      /** Article HTML cleaned by Readability (no scripts, ads or menus). */
      html: string;
      lang: string;
      siteName: string | null;
      /**
       * The address of the document that was read. Taken in the page, not from
       * the tab, because the tab may have moved on between the two.
       */
      url: string;
    }
  | { ok: false; reason: 'no-article' }
  | { ok: false; reason: 'error'; message: string };

/** An article ready to show in the side panel. */
export interface Article {
  source: 'page' | 'paste';
  title: string;
  url: string | null;
  siteName: string | null;
  lang: string;
  blocks: Block[];
  /** The tab the page was read from; only for source "page". */
  tabId?: number;
}

export type ReadPageError =
  /** Chrome does not let extensions read this page (chrome://, Web Store, ...). */
  | 'restricted'
  /** ReadDial has no access to this tab yet (activeTab not granted). */
  | 'no-access'
  /** The page has no article-like text. */
  | 'no-article'
  | 'failed';

export type ReadPageResult =
  | { ok: true; article: Article }
  | { ok: false; error: ReadPageError; detail?: string };
