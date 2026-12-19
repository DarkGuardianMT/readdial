// The panel's few icons, drawn here (no icon library). They take the text
// colour; the button around each one carries its name for screen readers.

const common = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
} as const;

/** A notebook: cover, spine and two lines. */
export function NotebookIcon() {
  return (
    <svg {...common}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 3v18M12.5 8h3.5M12.5 12h3.5" />
    </svg>
  );
}

/** A gear with eight teeth. */
export function SettingsIcon() {
  return (
    <svg {...common}>
      <path d="M18.69 9.95L21.38 10.51L21.38 13.49L18.69 14.05L18.18 15.29L19.69 17.58L17.58 19.69L15.29 18.18L14.05 18.69L13.49 21.38L10.51 21.38L9.95 18.69L8.71 18.18L6.42 19.69L4.31 17.58L5.82 15.29L5.31 14.05L2.62 13.49L2.62 10.51L5.31 9.95L5.82 8.71L4.31 6.42L6.42 4.31L8.71 5.82L9.95 5.31L10.51 2.62L13.49 2.62L14.05 5.31L15.29 5.82L17.58 4.31L19.69 6.42L18.18 8.71Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** A circle, half filled: colours follow the computer and the site. */
export function ThemeAutoIcon() {
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
    </svg>
  );
}

/** A sun: light colours. */
export function ThemeLightIcon() {
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.5 12h-2M21.5 12h-2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </svg>
  );
}

/** A crescent moon: dark colours. */
export function ThemeDarkIcon() {
  return (
    <svg {...common}>
      <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
    </svg>
  );
}

/** An arrow to the left. */
export function BackIcon() {
  return (
    <svg {...common} width={16} height={16}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}
