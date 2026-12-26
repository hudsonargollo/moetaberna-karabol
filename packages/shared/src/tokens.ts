// Moe design system, "rust and gig posters": the single source for colour, type, space, radius,
// elevation and motion. The guest app imports it; the staff panel, TV board and
// landing read the CSS copy written by `scripts/build-design-tokens.mjs`.
export const color = {
  bg: '#100c0a',
  surface1: '#1b1512',
  surface2: '#261d17',
  surface3: '#34271f',
  ink: '#f3e8d2',
  inkSoft: '#d6c6a8',
  inkFaint: '#ad9a7e',
  gold: '#f2ac3a',
  magenta: '#f27a52',
  blue: '#86bdb0',
  success: '#9cc474',
  danger: '#ff7d6e',
  /** Edge of anything you can type in or tap: 3:1 on the page background. */
  controlBorder: '#8c735f',
  /** Text on gold, magenta, blue, success or danger fills. */
  onAccent: '#170e08',
  /** Main action: rust paint with cream lettering. */
  rust: '#a3422a',
  onRust: '#fff0cc',
  /** Second action and torn posters: cream paper with dark ink. */
  paper: '#e9dcbc',
  paperInk: '#2b1d12',
} as const;

export const font = {
  /** Titles and numbers. */
  display: "'Anton', 'Oswald', ui-sans-serif, sans-serif",
  /** Everything else. */
  body: "'Manrope', ui-sans-serif, system-ui, sans-serif",
  googleFontsUrl:
    'https://fonts.googleapis.com/css2?family=Anton&family=Permanent+Marker&family=Manrope:wght@400;500;600;700;800&display=swap',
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

export const corner = { sm: 2, md: 3, lg: 4, full: 999 } as const;

export const elevation = {
  // Hard offset edge first, soft drop second: things sit on the wall like cut board.
  1: '0 3px 0 #000000a6, 0 6px 12px rgba(0, 0, 0, 0.4)',
  2: '0 5px 0 #000000a6, 0 18px 40px rgba(0, 0, 0, 0.55)',
} as const;

export const motion = {
  duration: { fast: 120, base: 200, slow: 320, stage: 600 },
  easing: { enter: [0.16, 1, 0.3, 1], exit: [0.7, 0, 0.84, 0] },
  reorder: { type: 'spring', stiffness: 420, damping: 34 },
} as const;

export const target = { guest: 48, min: 44 } as const;
