import { OPENROUTER_CREDITS_URL } from '@/lib/providers/openrouter-urls';
import { useUiText } from '../ui-text';

/** Shown with a "no credits" error (HTTP 402): where to buy credit. */
export function CreditsLink() {
  const t = useUiText();
  return (
    <p>
      <a className="credit-link" href={OPENROUTER_CREDITS_URL} target="_blank" rel="noreferrer">
        {t.connect.addCredit} ↗
      </a>
    </p>
  );
}
