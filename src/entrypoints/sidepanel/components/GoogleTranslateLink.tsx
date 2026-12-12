import type { ReactNode } from 'react';
import { GOOGLE_TRANSLATE_TITLE, googleTranslateUrl } from '@/lib/translate/google-link';

interface GoogleTranslateLinkProps {
  text: string;
  /** Language of the text. */
  from: string;
  /** Language to translate into: the reader's help language. */
  to: string;
  children: ReactNode;
  className?: string;
}

/** Opens Google Translate with the text in a new tab; nothing is sent before the click. */
export function GoogleTranslateLink({ text, from, to, children, className }: GoogleTranslateLinkProps) {
  return (
    <a
      className={`translate-link${className ? ` ${className}` : ''}`}
      href={googleTranslateUrl(text, from, to)}
      target="_blank"
      rel="noreferrer"
      title={GOOGLE_TRANSLATE_TITLE}
    >
      {children}
      <span aria-hidden="true"> ↗</span>
      <span className="visually-hidden"> (opens Google Translate in a new tab; the text goes to Google)</span>
    </a>
  );
}
