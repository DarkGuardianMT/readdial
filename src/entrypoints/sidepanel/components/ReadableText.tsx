import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { LocatedPhrase } from '@/lib/phrases/analyze';
import { phraseLabel, segmentText, sentenceAt, sentenceSpanAt, stepWord, wordAt } from '@/lib/phrases/locate';
import type { HelpLanguage } from '@/lib/settings/schema';
import type { TranslationState } from '@/lib/translate/chrome-translator';
import type { PhraseHelp } from '../hooks/usePhraseHelp';
import { useUiText } from '../ui-text';
import type { UiText } from '@/lib/i18n';
import { GoogleTranslateLink } from './GoogleTranslateLink';

interface ReadableTextProps {
  text: string;
  /** Language of the text, so screen readers pronounce it right. */
  lang: string;
  helpLanguage: HelpLanguage;
  phraseHelp: PhraseHelp;
  className?: string;
  /** Extra buttons for the row under the paragraph (for example "Original"). */
  actions?: ReactNode;
  /** Told when the reader opens phrase help here (a card, or a word being looked up) and when it closes. */
  onHelpOpenChange?: (open: boolean) => void;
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
 * once. Keyboard users can do the same: Tab to the paragraph, choose a word
 * with the arrow keys, Enter to explain it; the underlined phrases are also
 * Tab stops.
 *
 * Next to a local model the card also translates the sentence. That is there
 * at once, while the model takes several seconds to find the phrases.
 */
export function ReadableText({ text, lang, helpLanguage, phraseHelp, className, actions, onHelpOpenChange }: ReadableTextProps) {
  const state = phraseHelp.available ? phraseHelp.get(text) : undefined;
  const phrases = state?.phrases ?? [];
  const [active, setActive] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [pending, setPending] = useState<PendingClick | null>(null);
  const [notFound, setNotFound] = useState<string | null>(null);
  /** Where the reader clicked last, for the sentence translation. */
  const [clicked, setClicked] = useState<number | null>(null);
  const t = useUiText();
  const cardId = useId();
  const keysId = useId();
  /** The word the keyboard cursor is on (its start), and whether the paragraph has the focus. */
  const [cursor, setCursor] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);

  // A new text (another level, another page) starts closed.
  const [shownText, setShownText] = useState(text);
  if (shownText !== text) {
    setShownText(text);
    setActive(null);
    setHovered(null);
    setPending(null);
    setNotFound(null);
    setClicked(null);
    setCursor(null);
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
      openPhrase(index);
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
    setCursor(word.start);
    pickWord(word.start, word.word);
  }

  /** Arrow keys, Home and End move between words; Enter or Space explains the word. */
  function handleKeyDown(event: KeyboardEvent<HTMLParagraphElement>) {
    // Keys on an underlined phrase (a button inside) are the button's.
    if (!phraseHelp.available || event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      const word = cursor === null ? undefined : wordAt(text, cursor);
      if (!word) return;
      event.preventDefault();
      pickWord(word.start, word.word);
      return;
    }
    const next = stepWord(text, cursor, event.key);
    if (next === null) return;
    event.preventDefault();
    setCursor(next);
  }

  /** Shows a phrase's meaning; one that was not open already goes in the word notebook. */
  function openPhrase(index: number) {
    const phrase = phrases[index];
    if (phrase && index !== active) phraseHelp.opened(text, phrase);
    setActive(index);
  }

  /** Opens the phrase with this word, looking it up first when needed. */
  function pickWord(offset: number, wordText: string) {
    const word = { start: offset, word: wordText };
    setNotFound(null);
    setClicked(offset);
    const index = phraseIndexAt(phrases, offset);
    if (index >= 0) {
      openPhrase(index);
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

  const shown = active === null ? undefined : phrases[hovered ?? active] ?? phrases[active];
  const { sentences } = phraseHelp;
  const sentenceOffset = shown?.spans[0]?.start ?? clicked;
  // The sentence the card is about (also when Chrome cannot translate it).
  const cardSentence = sentenceOffset !== null && sentenceOffset !== undefined ? sentenceAt(text, sentenceOffset) : '';
  const sentence = sentences ? cardSentence : '';
  // The sentence the card is about is shaded, so the translation's sentence is clear.
  const sentenceSpan = sentenceOffset !== null && sentenceOffset !== undefined ? sentenceSpanAt(text, sentenceOffset) : null;
  const translation = sentence ? sentences?.get(sentence) : undefined;
  useEffect(() => {
    if (sentence) sentences?.translate(sentence);
  }, [sentence]);

  function close() {
    setActive(null);
    setPending(null);
    setNotFound(null);
    setClicked(null);
  }

  // Esc closes the card, wherever the focus is (a mouse click leaves it on the page).
  const cardOpen = shown !== undefined || notFound !== null || translation !== undefined;
  useEffect(() => {
    if (!cardOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [cardOpen]);

  const helpOpen = cardOpen || pending !== null;
  useEffect(() => onHelpOpenChange?.(helpOpen), [helpOpen]);

  const showExplain = phraseHelp.available && (state === undefined || state.status === 'error');

  return (
    <div className="readable">
      <p
        className={`article-paragraph${phraseHelp.available ? ' clickable-text' : ''}${className ? ` ${className}` : ''}`}
        lang={lang}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        tabIndex={phraseHelp.available ? 0 : undefined}
        aria-describedby={phraseHelp.available ? keysId : undefined}
        onFocus={(event) => {
          if (event.target !== event.currentTarget) return;
          setFocused(true);
          setCursor((current) => current ?? clicked ?? stepWord(text, null, 'Home'));
        }}
        onBlur={(event) => {
          if (event.target === event.currentTarget) setFocused(false);
        }}
      >
        {segmentText(text, phrases, sentenceSpan, focused && cursor !== null ? wordAt(text, cursor) : null).map((segment, i) =>
          segment.phrase === undefined ? (
            segment.inSentence || segment.cursor ? (
              <span
                key={i}
                className={[segment.inSentence && 'active-sentence', segment.cursor && 'word-cursor'].filter(Boolean).join(' ')}
              >
                {segment.text}
              </span>
            ) : (
              segment.text
            )
          ) : (
            <button
              key={i}
              type="button"
              className={`phrase-part${hovered === segment.phrase || active === segment.phrase ? ' highlight' : ''}${segment.inSentence ? ' active-sentence' : ''}${segment.cursor ? ' word-cursor' : ''}`}
              aria-expanded={active === segment.phrase}
              onClick={(event) => {
                event.stopPropagation();
                setNotFound(null);
                if (segment.phrase !== undefined) openPhrase(segment.phrase);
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

      {phraseHelp.available && (
        <span id={keysId} className="visually-hidden">
          {t.phrase.keys}
        </span>
      )}

      {(actions || showExplain) && (
        <div className="paragraph-actions">
          {actions}
          {showExplain && (
            <button type="button" className="link-button" onClick={() => phraseHelp.analyze(text)}>
              {t.phrase.explain}
            </button>
          )}
        </div>
      )}

      {state?.status === 'loading' && (
        <p className="hint" role="status">
          {t.phrase.looking}
        </p>
      )}
      {state?.status === 'error' && (
        <p className="hint phrase-error" role="alert">
          {state.message}
        </p>
      )}

      {cardOpen && (
        <div className="phrase-card" id={cardId} role="region" aria-label={t.phrase.region} aria-live="polite">
          {shown ? (
            <PhraseDetails phrase={shown} words={phraseLabel(text, shown.spans)} lang={lang} helpLanguage={helpLanguage} />
          ) : (
            notFound && <p className="hint">{t.phrase.notFound(notFound)}</p>
          )}
          {translation && <SentenceTranslation state={translation} helpLanguage={helpLanguage} />}
          <div className="phrase-card-actions">
            {cardSentence && (
              <GoogleTranslateLink text={cardSentence} from={lang} to={helpLanguage}>
                {t.phrase.openSentence}
              </GoogleTranslateLink>
            )}
            <button type="button" className="link-button phrase-close" onClick={close}>
              {t.phrase.close}
            </button>
          </div>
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

function SentenceTranslation({ state, helpLanguage }: { state: TranslationState; helpLanguage: HelpLanguage }) {
  const t = useUiText();
  return (
    <div className="sentence-translation">
      <p className="sentence-label">{t.phrase.sentenceLabel}</p>
      {state.status === 'done' ? (
        <p className="sentence-text" lang={helpLanguage}>
          {state.text}
        </p>
      ) : (
        <p className="hint">{describeProgress(t, state)}</p>
      )}
    </div>
  );
}

function describeProgress(t: UiText, state: Exclude<TranslationState, { status: 'done' }>): string {
  switch (state.status) {
    case 'preparing':
      return state.progress === undefined
        ? t.phrase.translatorReady
        : t.phrase.downloadingLanguages(Math.round(state.progress * 100));
    case 'translating':
      return t.phrase.translating;
    case 'error':
      return t.phrase.translateFailed;
  }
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
