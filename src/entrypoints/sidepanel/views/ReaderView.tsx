import { useId, useState } from 'react';
import { countParagraphs, splitPastedText } from '@/lib/extract/paragraphs';
import { readActivePage } from '@/lib/extract/read-page';
import type { Article, ReadPageError } from '@/lib/extract/types';
import { TARGET_LANGUAGES, type Settings } from '@/lib/settings/schema';

interface ReaderViewProps {
  settings: Settings;
  setupComplete: boolean;
  onOpenSettings: () => void;
}

type ReaderState =
  | { status: 'idle' }
  | { status: 'reading' }
  | { status: 'error'; error: ReadPageError; detail?: string }
  | { status: 'ready'; article: Article };

const ERROR_MESSAGES: Record<ReadPageError, string> = {
  restricted:
    'Chrome does not let extensions read this page (browser pages, the Web Store and similar). Open an article on a normal website, or paste the text below.',
  'no-access':
    'ReadDial cannot read this tab yet. Click the ReadDial button in the toolbar while the article is open, then try again. Or paste the text below.',
  'no-article': 'No article text was found on this page. You can paste the text below instead.',
  failed: 'Something went wrong while reading this page. You can paste the text below instead.',
};

export function ReaderView({ settings, setupComplete, onOpenSettings }: ReaderViewProps) {
  const [state, setState] = useState<ReaderState>({ status: 'idle' });
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const pasteId = useId();

  async function handleReadPage() {
    setState({ status: 'reading' });
    try {
      const result = await readActivePage();
      if (result.ok) {
        setState({ status: 'ready', article: result.article });
        setPasteOpen(false);
      } else {
        setState({ status: 'error', error: result.error, detail: result.detail });
        setPasteOpen(true);
      }
    } catch (error) {
      setState({
        status: 'error',
        error: 'failed',
        detail: error instanceof Error ? error.message : String(error),
      });
      setPasteOpen(true);
    }
  }

  function handleUsePastedText() {
    const blocks = splitPastedText(pasteText);
    if (blocks.length === 0) return;
    setState({
      status: 'ready',
      article: { source: 'paste', title: 'Pasted text', url: null, siteName: null, lang: '', blocks },
    });
    setPasteOpen(false);
  }

  return (
    <section className="view reader">
      {!setupComplete && (
        <div className="notice">
          <p>Add an API key and a model to simplify text. You can already read the original text.</p>
          <button type="button" className="button secondary" onClick={onOpenSettings}>
            Open settings
          </button>
        </div>
      )}

      <div className="reader-actions">
        <button
          type="button"
          className="button"
          onClick={handleReadPage}
          disabled={state.status === 'reading'}
        >
          {state.status === 'reading' ? 'Reading…' : 'Read this page'}
        </button>
        <button
          type="button"
          className="button secondary"
          aria-expanded={pasteOpen}
          aria-controls={pasteId}
          onClick={() => setPasteOpen((open) => !open)}
        >
          Paste text
        </button>
      </div>

      {state.status === 'error' && (
        <div className="notice error-notice" role="alert">
          <p>{ERROR_MESSAGES[state.error]}</p>
          {state.detail && <p className="hint">Details: {state.detail}</p>}
        </div>
      )}

      {pasteOpen && (
        <div className="paste" id={pasteId}>
          <label className="field-label" htmlFor={`${pasteId}-text`}>
            Paste the text you want to read
          </label>
          <textarea
            id={`${pasteId}-text`}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={8}
            placeholder="Leave an empty line between paragraphs."
          />
          <button
            type="button"
            className="button"
            onClick={handleUsePastedText}
            disabled={pasteText.trim() === ''}
          >
            Show text
          </button>
        </div>
      )}

      {state.status === 'idle' && !pasteOpen && (
        <p className="placeholder">
          Open an article, then click “Read this page”. Its main text appears here, without menus or ads.
        </p>
      )}

      {state.status === 'ready' && <ArticleView article={state.article} settings={settings} />}
    </section>
  );
}

function ArticleView({ article, settings }: { article: Article; settings: Settings }) {
  const paragraphs = countParagraphs(article.blocks);
  const limit = settings.limits.maxParagraphsPerPage;
  const host = article.url ? safeHost(article.url) : null;
  const target = TARGET_LANGUAGES.find((lang) => lang.code === settings.targetLanguage);
  const pageLang = article.lang.toLowerCase();
  const otherLanguage = pageLang !== '' && !pageLang.startsWith(settings.targetLanguage);

  return (
    <article className="article">
      <header className="article-header">
        <h2 className="article-title">{article.title}</h2>
        <p className="hint">
          {[article.siteName ?? host, `${paragraphs} paragraph${paragraphs === 1 ? '' : 's'}`]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {otherLanguage && (
          <p className="hint">
            This page says its language is “{article.lang}”, not {target?.label ?? settings.targetLanguage}.
          </p>
        )}
        {paragraphs > limit && (
          <p className="hint">Long page: only the first {limit} paragraphs will be simplified.</p>
        )}
      </header>

      {article.blocks.map((block, index) =>
        block.kind === 'heading' ? (
          <h3 key={index} className="article-heading">
            {block.text}
          </h3>
        ) : (
          <p key={index} className="article-paragraph">
            {block.text}
          </p>
        ),
      )}
    </article>
  );
}

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}
