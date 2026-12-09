import { useEffect, useId, useState, type MouseEvent, type ReactNode } from 'react';
import type { LocatedPhrase } from '@/lib/phrases/analyze';
import { phraseLabel, segmentText, wordAt } from '@/lib/phrases/locate';
import type { HelpLanguage } from '@/lib/settings/schema';
import type { PhraseHelp } from '../hooks/usePhraseHelp';

interface ReadableTextProps {
  text: string;
  /** Language of the text, so screen readers pronounce it right. */
  lang: string;
  helpLanguage: HelpLanguage;
  phraseHelp: PhraseHelp;
  className?: string;
  /** Extra buttons for the row under the paragraph (for example "Original"). */
  actions?: ReactNode;
}

interface PendingClick {
  offset: number;
  word: string;
  /** True once a request that names this word has been sent. */
  asked: boolean;
}

/**
 * A paragraph with phrase help. Clicking a word looks up the phrases of the
 * whole paragraph (one request); the phrases are then underlined and open at
 * once. Keyboard users start the lookup with "Explain phrases" and move
 * through the underlined phrases with Tab.
 */
export function ReadableText({ text, lang, helpLanguage, phraseHelp, className, actions }: ReadableTextProps) {
  const state = phraseHelp.available ? phraseHelp.get(text) : undefined;
  const phrases = state?.phrases ?? [];
  const [active, setActive] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pending, setPending] = useState<PendingClick | null>(null);
  const [notFound, setNotFound] = useState<string | null>(null);
  const cardId = useId();

  // A new text (another level, another page) starts closed.
  const [shownText, setShownText] = useState(text);
  if (shownText !== text) {
    setShownText(text);
    setActive(null);
    setHovered(null);
    setPending(null);
    setNotFound(null);
  }

  // Once a lookup finishes, open the phrase the reader clicked. If the answer
  // did not cover that word, ask once more, naming the word.
  useEffect(() => {
    if (!pending || !state || state.status === 'loading') return;
    if (state.status === 'error') {
      setPending(null);
      return;
    }
    const index = phraseIndexAt(phrases, pending.offset);
    if (index >= 0) {
      setActive(index);
      setPending(null);
    } else if (!pending.asked) {
      setPending({ ...pending, asked: true });
      phraseHelp.analyze(text, pending.offset);
    } else {
      setNotFound(pending.word);
      setPending(null);
    }
  }, [state, pending]);

  function handleClick(event: MouseEvent<HTMLParagraphElement>) {
    if (!phraseHelp.available) return;
    // Selecting text to copy it is not a click on a word.
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    const point = offsetFromPoint(event.currentTarget, event.clientX, event.clientY);
    if (point === null) return;
    // A click on the right half of a word's last letter lands just after it.
    const word = wordAt(text, point) ?? wordAt(text, point - 1);
    if (!word) return;
    const offset = word.start;
    setNotFound(null);
    const index = phraseIndexAt(phrases, offset);
    if (index >= 0) {
      setActive(index);
      return;
    }
    setActive(null);
    if (state?.status === 'loading') {
      setPending({ offset, word: word.word, asked: false });
      return;
    }
    setPending({ offset, word: word.word, asked: true });
    phraseHelp.analyze(text, offset);
  }

  // Esc closes the card, wherever the focus is (a mouse click leaves it on the page).
  const cardOpen = active !== null || notFound !== null;
  useEffect(() => {
    if (!cardOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setActive(null);
      setNotFound(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [cardOpen]);

  const shown = active === null ? undefined : phrases[hovered ?? active] ?? phrases[active];
  const showExplain = phraseHelp.available && (state === undefined || state.status === 'error');

  return (
    <div className="readable">
      <p
        className={`article-paragraph${phraseHelp.available ? ' clickable-text' : ''}${className ? ` ${className}` : ''}`}
        lang={lang}
        onClick={handleClick}
      >
        {segmentText(text, phrases).map((segment, i) =>
          segment.phrase === undefined ? (
            segment.text
          ) : (
            <button
              key={i}
              type="button"
              className={`phrase-part${hovered === segment.phrase || active === segment.phrase ? ' highlight' : ''}`}
              aria-expanded={active === segment.phrase}
              onClick={(event) => {
                event.stopPropagation();
                setNotFound(null);
                setActive(segment.phrase ?? null);
              }}
              onMouseEnter={() => setHovered(segment.phrase ?? null)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(segment.phrase ?? null)}
              onBlur={() => setHovered(null)}
            >
              {segment.text}
            </button>
          ),
        )}
      </p>

      {(actions || showExplain) && (
        <div className="paragraph-actions">
          {actions}
          {showExplain && (
            <button type="button" className="link-button" onClick={() => phraseHelp.analyze(text)}>
              Explain phrases
            </button>
          )}
        </div>
      )}

      {state?.status === 'loading' && (
        <p className="hint" role="status">
          Looking up phrases…
        </p>
      )}
      {state?.status === 'error' && (
        <p className="hint phrase-error" role="alert">
          {state.message}
        </p>
      )}

      {(shown || notFound) && (
        <div className="phrase-card" id={cardId} role="region" aria-label="Phrase help" aria-live="polite">
          {shown ? (
            <PhraseDetails phrase={shown} words={phraseLabel(text, shown.spans)} lang={lang} helpLanguage={helpLanguage} />
          ) : (
            <p className="hint">No explanation was found for “{notFound}”.</p>
          )}
          <button
            type="button"
            className="link-button phrase-close"
            onClick={() => {
              setActive(null);
              setNotFound(null);
            }}
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}

function PhraseDetails({
  phrase,
  words,
  lang,
  helpLanguage,
}: {
  phrase: LocatedPhrase;
  words: string;
  lang: string;
  helpLanguage: HelpLanguage;
}) {
  return (
    <div className="phrase-details">
      <p className="phrase-words">
        <strong lang={lang}>{words}</strong>
        {phrase.lemma && phrase.lemma.toLowerCase() !== words.toLowerCase() && (
          <span className="hint" lang={lang}>
            {' '}
            · {phrase.lemma}
          </span>
        )}
      </p>
      <p className="phrase-meaning" lang={helpLanguage}>
        {phrase.meaning}
      </p>
      {phrase.explanation && (
        <p className="phrase-explanation" lang={helpLanguage}>
          {phrase.explanation}
        </p>
      )}
    </div>
  );
}

function phraseIndexAt(phrases: LocatedPhrase[], offset: number): number {
  return phrases.findIndex((phrase) => phrase.spans.some((span) => offset >= span.start && offset < span.end));
}

/** Character offset in the element's text under a screen point, or null. */
function offsetFromPoint(element: HTMLElement, x: number, y: number): number | null {
  const doc = element.ownerDocument;
  let node: Node | null = null;
  let offset = 0;
  if (typeof doc.caretPositionFromPoint === 'function') {
    const position = doc.caretPositionFromPoint(x, y);
    node = position?.offsetNode ?? null;
    offset = position?.offset ?? 0;
  } else if (typeof doc.caretRangeFromPoint === 'function') {
    const range = doc.caretRangeFromPoint(x, y);
    node = range?.startContainer ?? null;
    offset = range?.startOffset ?? 0;
  }
  if (!node || node.nodeType !== Node.TEXT_NODE || !element.contains(node)) return null;
  // The text may be split into several nodes (underlined phrases): add up the ones before.
  const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let total = 0;
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    if (current === node) return total + offset;
    total += current.textContent?.length ?? 0;
  }
  return null;
}
