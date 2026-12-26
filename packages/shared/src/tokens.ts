// Moe design system: the single source for colour, type, space, radius,
// elevation and motion. The guest app imports it; the staff panel, TV board and
// landing read the CSS copy written by `scripts/build-design-tokens.mjs`.
export const color = {
  bg: '#0b0b0e',
  surface1: '#141418',
  surface2: '#1e1e24',
  surface3: '#2a2a32',
  ink: '#f5f5f7',
  inkSoft: '#c4c4cc',
  inkFaint: '#9a9aa6',
  gold: '#ffd60a',
  magenta: '#ff5c9a',
  blue: '#6ea8ff',
  success: '#34d399',
  danger: '#ff6b7a',
  /** Edge of anything you can type in or tap: 3:1 on the page background. */
  controlBorder: '#6b6b78',
  /** Text on gold, magenta, blue, success or danger fills. */
  onAccent: '#0b0b0e',
} as const;

export const font = {
  /** Titles and numbers. */
  display: "'Baloo 2', ui-sans-serif, sans-serif",
  /** Everything else. */
  body: "'Manrope', ui-sans-serif, system-ui, sans-serif",
  googleFontsUrl:
    'https://fonts.googleapis.com/css2?family=Baloo+2:wght@500;600;700;800&family=Manrope:wght@400;500;600;700;800&display=swap',
} as const;

/** [phone, desktop, TV] in px. */
export const typeScale = {
  display: [36, 48, 96],
  title: [24, 32, 56],
  heading: [20, 22, 40],
  body: [16, 16, 32],
  label: [14, 14, 28],
  caption: [12, 12, 24],
} as const;

export const space = [4, 8, 12, 16, 24, 32, 48, 64] as const;

export const corner = { sm: 8, md: 12, lg: 20, full: 999 } as const;

export const elevation = {
  1: '0 4px 12px rgba(0, 0, 0, 0.35)',
  2: '0 16px 40px rgba(0, 0, 0, 0.5)',
} as const;

export const motion = {
  duration: { fast: 120, base: 200, slow: 320, stage: 600 },
  easing: { enter: [0.16, 1, 0.3, 1], exit: [0.7, 0, 0.84, 0] },
  reorder: { type: 'spring', stiffness: 420, damping: 34 },
} as const;

export const target = { guest: 48, min: 44 } as const;
