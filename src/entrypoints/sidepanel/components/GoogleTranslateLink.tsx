import type { ReactNode } from 'react';
import { googleTranslateTitle, googleTranslateUrl, translatesTo } from '@/lib/translate/google-link';
import { useUiText } from '../ui-text';

interface GoogleTranslateLinkProps {
  text: string;
  /** Language of the text. */
  from: string;
  /** Language to translate into: the reader's help language. */
  to: string;
  children: ReactNode;
  className?: string;
}

/**
 * Opens Google Translate with the text in a new tab; nothing is sent before the
 * click. Nothing to show when the text is in the help language already.
 */
export function GoogleTranslateLink({ text, from, to, children, className }: GoogleTranslateLinkProps) {
  const t = useUiText();
  if (!translatesTo(from, to)) return null;
  return (
    <a
      className={`translate-link${className ? ` ${className}` : ''}`}
      href={googleTranslateUrl(text, from, to)}
      target="_blank"
      rel="noreferrer"
      title={googleTranslateTitle(text, t)}
    >
      {children}
      <span aria-hidden="true">{'\u00a0'}↗</span>
      <span className="visually-hidden">{t.google.newTab}</span>
    </a>
  );
}
