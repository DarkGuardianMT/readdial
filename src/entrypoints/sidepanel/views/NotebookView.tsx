import { useState, type ReactNode } from 'react';
import { ankiExport, ankiFileName } from '@/lib/notebook/anki';
import { listEntries } from '@/lib/notebook/entries';
import { deleteNotebookEntry, type NotebookEntry, type NotebookExample, type NotebookSort } from '@/lib/notebook/store';
import { useNotebook } from '../hooks/useNotebook';
import { useUiText } from '../ui-text';

/**
 * The word notebook: the phrases the reader opened, newest or most looked up
 * first, with a search. An entry opens to its sentences, the phrase marked,
 * with the site each one was on. Everything here is in chrome.storage.local.
 */
export function NotebookView() {
  const t = useUiText();
  const entries = useNotebook();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<NotebookSort>('newest');
  const [open, setOpen] = useState<string | null>(null);

  if (entries === null) return <p className="placeholder">{t.app.loading}</p>;
  if (entries.length === 0) return <p className="notebook-empty">{t.notebook.empty}</p>;

  const shown = listEntries(entries, sort, search.trim());

  return (
    <div className="notebook">
      <div className="notebook-tools">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t.notebook.search}
          placeholder={t.notebook.searchPlaceholder}
        />
        <select value={sort} onChange={(event) => setSort(event.target.value as NotebookSort)} aria-label={t.notebook.sort}>
          <option value="newest">{t.notebook.newest}</option>
          <option value="most">{t.notebook.most}</option>
        </select>
      </div>

      <div className="notebook-summary">
        <span className="hint">{t.notebook.count(entries.length)}</span>
        <button
          type="button"
          className="button secondary"
          onClick={() => downloadAnki(listEntries(entries, sort))}
        >
          {t.notebook.exportAnki}
        </button>
      </div>

      {shown.length === 0 ? (
        <p className="hint">{t.notebook.noMatch(search.trim())}</p>
      ) : (
        <ul className="notebook-list">
          {shown.map((entry) => (
            <Entry
              key={entry.id}
              entry={entry}
              open={open === entry.id}
              onToggle={() => setOpen(open === entry.id ? null : entry.id)}
            />
          ))}
        </ul>
      )}

      <p className="hint notebook-note">{t.notebook.exportHint}</p>
      <p className="hint notebook-note">{t.notebook.kept}</p>
    </div>
  );
}

function Entry({ entry, open, onToggle }: { entry: NotebookEntry; open: boolean; onToggle: () => void }) {
  const t = useUiText();
  const first = entry.examples[0];
  const detailsId = `notebook-${encodeURIComponent(entry.id)}`;
  return (
    <li className="notebook-entry">
      <div className="notebook-row">
        <button type="button" className="notebook-head" aria-expanded={open} aria-controls={detailsId} onClick={onToggle}>
          <span className="notebook-lemma" lang={entry.pageLanguage}>
            {entry.lemma}
          </span>
          <span className="notebook-meaning" lang={entry.helpLanguage}>
            {first?.meaning}
          </span>
        </button>
        <span className="notebook-count" title={t.notebook.lookups(entry.lookups)}>
          <span aria-hidden="true">{entry.lookups}×</span>
          <span className="visually-hidden">{t.notebook.lookups(entry.lookups)}</span>
        </span>
        <button
          type="button"
          className="link-button notebook-remove"
          onClick={() => void deleteNotebookEntry(entry.id)}
          aria-label={t.notebook.removeLabel(entry.lemma)}
        >
          {t.notebook.remove}
        </button>
      </div>
      {open && (
        <div className="notebook-details" id={detailsId}>
          {entry.examples.map((example, i) => (
            <Example key={i} example={example} entry={entry} />
          ))}
        </div>
      )}
    </li>
  );
}

function Example({ example, entry }: { example: NotebookExample; entry: NotebookEntry }) {
  const t = useUiText();
  return (
    <div className="notebook-example">
      <p className="sentence-text" lang={entry.pageLanguage}>
        {marked(example.sentence, example.spans)}
      </p>
      <p className="notebook-example-meaning" lang={entry.helpLanguage}>
        <strong>{example.meaning}</strong>
        {example.explanation && <> · {example.explanation}</>}
      </p>
      <p className="hint notebook-source">
        {example.site ?? t.notebook.pasted}
        {' · '}
        {new Date(example.seen).toLocaleDateString(entry.helpLanguage)}
      </p>
    </div>
  );
}

/** The sentence with the phrase's words marked. */
function marked(sentence: string, spans: { start: number; end: number }[]): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    if (span.start < at || span.end > sentence.length) continue;
    parts.push(sentence.slice(at, span.start));
    parts.push(
      <mark key={span.start} className="notebook-mark">
        {sentence.slice(span.start, span.end)}
      </mark>,
    );
    at = span.end;
  }
  parts.push(sentence.slice(at));
  return parts;
}

/** Saves the Anki file through a link to a blob made in this page: no download permission is needed. */
function downloadAnki(entries: NotebookEntry[]) {
  const blob = new Blob([ankiExport(entries)], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = ankiFileName(new Date());
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
