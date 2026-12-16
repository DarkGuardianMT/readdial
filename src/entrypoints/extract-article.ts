// Injected into the current tab when the user clicks the toolbar button or
// "Read this page", and when they go on to another article in that tab.
// It is never registered as a content script, so it does not run on any page
// by itself. Readability works on a copy of the page, so the page is not changed.

import { Readability } from '@mozilla/readability';
import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { removeCommentSections, removeNotForReading } from '@/lib/extract/comments';
import type { PageExtractResult } from '@/lib/extract/types';

export default defineUnlistedScript((): PageExtractResult => {
  try {
    // Reader comments can outweigh the article; take them out of the copy first.
    // If that leaves nothing, try once more with the untouched page.
    const cleaned = document.cloneNode(true) as Document;
    removeNotForReading(cleaned);
    const removed = removeCommentSections(cleaned);
    let article = new Readability(cleaned).parse();
    if (!article?.content && removed > 0) {
      const untouched = document.cloneNode(true) as Document;
      removeNotForReading(untouched);
      article = new Readability(untouched).parse();
    }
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
