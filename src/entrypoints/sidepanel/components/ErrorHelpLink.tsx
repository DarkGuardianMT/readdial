import { ERROR_LINKS, type ErrorLink } from '@/lib/providers/errors';
import { useUiText } from '../ui-text';

/** Shown with an error the reader can do something about on the provider's own page. */
export function ErrorHelpLink({ link }: { link: ErrorLink }) {
  const t = useUiText();
  const { url, label } = ERROR_LINKS[link];
  return (
    <p>
      <a className="credit-link" href={url} target="_blank" rel="noreferrer">
        {label(t)} ↗
      </a>
    </p>
  );
}
