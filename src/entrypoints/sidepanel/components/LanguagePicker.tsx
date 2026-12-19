import { PAGE_LANGUAGES, type PageLanguage } from '@/lib/settings/schema';
import { useUiText } from '../ui-text';

/**
 * The language of the page being read, in the panel's top row, next to the
 * level. ReadDial tells it from the page's words; when it is wrong, the reader
 * picks the right one here (for this page only).
 */
export function LanguagePicker({ language, onChange }: { language: PageLanguage; onChange: (language: PageLanguage) => void }) {
  const t = useUiText();
  return (
    <select
      className="language-picker"
      aria-label={t.app.pageLanguage}
      title={t.app.pageLanguage}
      value={language}
      onChange={(event) => onChange(event.target.value as PageLanguage)}
    >
      {PAGE_LANGUAGES.map(({ code }) => (
        <option key={code} value={code}>
          {t.languages[code]}
        </option>
      ))}
    </select>
  );
}
