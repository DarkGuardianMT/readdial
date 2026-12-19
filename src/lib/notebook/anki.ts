// "Export to Anki": the notebook as a tab-separated text file that Anki's
// File → Import reads (https://docs.ankiweb.net/importing/text-files.html).
// The header lines tell Anki the separator, that fields hold HTML, and which
// columns are the note's id and its tags. With the id, importing a newer
// export again updates the cards instead of adding them twice.
// Pure module: the side panel turns the text into a file.

import type { NotebookEntry } from './entries';

function escapeHtml(text: string): string {
  return text
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The sentence with the phrase's words in bold. */
function markedSentence(sentence: string, spans: { start: number; end: number }[]): string {
  let html = '';
  let at = 0;
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    if (span.start < at || span.end > sentence.length) continue;
    html += `${escapeHtml(sentence.slice(at, span.start))}<b>${escapeHtml(sentence.slice(span.start, span.end))}</b>`;
    at = span.end;
  }
  return html + escapeHtml(sentence.slice(at));
}

/** "https://www.nos.nl/artikel/1" → "nos.nl"; an Anki tag has no spaces. */
export function siteTag(url: string | null): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return host === '' ? null : host;
  } catch {
    return null;
  }
}

/** A short, stable id from the entry's id, so a second import updates the card. */
function guid(id: string): string {
  let hash = 0x811c9dc5;
  for (const char of id) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let second = 0;
  for (const char of id) second = (Math.imul(second, 31) + (char.codePointAt(0) ?? 0)) >>> 0;
  return `readdial-${hash.toString(36)}${second.toString(36)}`;
}

/**
 * One note per entry. Front: the phrase, and the newest sentence with the
 * phrase in bold. Back: the meaning and explanation of that sentence. Tags:
 * "readdial" and the site.
 */
export function ankiExport(entries: NotebookEntry[]): string {
  const lines = ['#separator:tab', '#html:true', '#guid column:1', '#tags column:4'];
  for (const entry of entries) {
    const example = entry.examples[0];
    if (!example) continue;
    const front = `${escapeHtml(entry.lemma)}<br><br>${markedSentence(example.sentence, example.spans)}`;
    const back = example.explanation
      ? `${escapeHtml(example.meaning)}<br><br>${escapeHtml(example.explanation)}`
      : escapeHtml(example.meaning);
    const tags = ['readdial', siteTag(example.url)].filter(Boolean).join(' ');
    lines.push([guid(entry.id), front, back, tags].join('\t'));
  }
  return `${lines.join('\n')}\n`;
}

/** "readdial-notebook-2026-12-19.txt" */
export function ankiFileName(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `readdial-notebook-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.txt`;
}
