import type { ProviderId } from '../settings/schema';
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
  /** Nothing to read was found; the reader can still click text on this page. */
  | { ok: false; reason: 'no-article'; title: string; lang: string; url: string }
  | { ok: false; reason: 'error'; message: string };

/** An article ready to show in the side panel. */
export interface Article {
  source: 'page' | 'paste';
  title: string;
  url: string | null;
  siteName: string | null;
  lang: string;
  blocks: Block[];
  /** Tables on the page that the panel does not show; only for source "page". */
  tables?: number;
  /** The tab the page was read from; only for source "page". */
  tabId?: number;
  /**
   * Only for source "paste": the note next to the paste box said that the text
   * goes to this cloud. Without it (the note said the text stays on this
   * computer, or there was no note yet) the text is not sent before the reader
   * says yes, also when a cloud model is chosen later or in another window; the
   * same for another cloud than this one.
   */
  pastedFor?: ProviderId;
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
  /** list: a home or section page with mostly links; not simplified unless the reader asks for it. */
  | { ok: true; article: Article; list: boolean }
  | {
      ok: false;
      error: ReadPageError;
      detail?: string;
      /** For "no-article": the page without any text, so the reader can pick text on the page itself. */
      page?: Article;
    };
