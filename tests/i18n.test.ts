import { afterEach, describe, expect, it } from 'vitest';
import { setUiLanguage, uiLanguage, uiText } from '@/lib/i18n';
import { en } from '@/lib/i18n/en';
import { tr } from '@/lib/i18n/tr';
import { validateSettings, DEFAULT_SETTINGS } from '@/lib/settings/schema';

/** Every text in a table, functions called with sample arguments. */
function allTexts(table: unknown, path = ''): [string, string][] {
  if (typeof table === 'string') return [[path, table]];
  if (typeof table === 'function') {
    const samples = [3, 5, 'x', 'y', 'z', 'w'];
    const value = (table as (...args: unknown[]) => unknown)(...samples.slice(0, table.length));
    return [[path, String(value)]];
  }
  return Object.entries(table as Record<string, unknown>).flatMap(([key, value]) =>
    allTexts(value, path ? `${path}.${key}` : key),
  );
}

afterEach(() => setUiLanguage('en'));

describe('interface texts', () => {
  it('has a Turkish text for every English one, none empty', () => {
    const english = allTexts(en);
    const turkish = new Map(allTexts(tr));
    for (const [path] of english) {
      expect(turkish.get(path), path).toBeTruthy();
    }
    expect(turkish.size).toBe(english.length);
  });

  it('really is Turkish: most texts differ from the English ones', () => {
    const english = new Map(allTexts(en));
    const same = allTexts(tr).filter(([path, text]) => english.get(path) === text);
    // Brand names and labels such as "ReadDial · B1 · …" may stay the same.
    expect(same.length).toBeLessThan(10);
  });

  it('follows the language set last, English by default', () => {
    expect(uiLanguage()).toBe('en');
    expect(uiText().app.settings).toBe('Settings');
    setUiLanguage('tr');
    expect(uiText().app.settings).toBe('Ayarlar');
    expect(uiText('en').app.settings).toBe('Settings');
  });

  it('gives settings errors in the interface language', () => {
    const bad = { ...DEFAULT_SETTINGS, model: 'a b' };
    expect(validateSettings(bad).model).toBe('Model id cannot contain spaces.');
    setUiLanguage('tr');
    expect(validateSettings(bad).model).toBe('Model kimliğinde boşluk olamaz.');
  });
});
