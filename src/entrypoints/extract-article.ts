// Injected into the current tab when the user clicks the toolbar button or
// "Read this page", and when they go on to another article in that tab.
// It is never registered as a content script, so it does not run on any page
// by itself. Readability works on a copy of the page, so the page is not changed.

import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { readArticle } from '@/lib/extract/readable';
import type { PageExtractResult } from '@/lib/extract/types';

export default defineUnlistedScript((): PageExtractResult => {
  try {
    const article = readArticle(document);
    if (!article?.content) {
      return { ok: false, reason: 'no-article', title: document.title, lang: document.documentElement.lang || '', url: location.href };
    }

    return {
      ok: true,
      title: article.title || document.title,
      html: article.content,
      lang: article.lang || document.documentElement.lang || '',
      siteName: article.siteName || null,
      url: location.href,
    };
  } catch (error) {
    return { ok: false, reason: 'error', message: error instanceof Error ? error.message : String(error) };
  }
});
