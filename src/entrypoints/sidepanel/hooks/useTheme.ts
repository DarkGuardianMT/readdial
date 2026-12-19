import { useEffect } from 'react';
import type { Theme } from '@/lib/settings/schema';

/**
 * Puts the reader's colours on the page (side panel, small window): style.css
 * reads data-theme; without it, the colours follow the computer.
 */
export function useTheme(theme: Theme): void {
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);
}
