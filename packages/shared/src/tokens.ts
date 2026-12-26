// Moe design system, "sophisticated grunge": the single source for colour, type, space,
// radius, elevation and motion. The guest app imports it; the staff panel, TV board and
// landing read the CSS copy written by `scripts/build-design-tokens.mjs`.
export const color = {
  bg: '#141110',
  surface1: '#181412',
  surface2: '#211c19',
  surface3: '#2d2622',
  ink: '#f4ead3',
  inkSoft: '#d9ccb2',
  inkFaint: '#b0a28c',
  gold: '#ffb81c',
  magenta: '#ff8a4c',
  blue: '#86bdb0',
  success: '#9cc474',
  danger: '#ff7d6e',
  /** Edge of anything you can type in or tap: 3:1 on the page background. */
  controlBorder: '#8f8271',
  /** Text on gold, magenta, blue, success or danger fills. */
  onAccent: '#141110',
  /** Second stop of the amber fill used on the main action and the active item. */
  fire: '#f7861c',
  /** Joining, battle and closing. Bone lettering on it. */
  blood: '#a92a17',
} as const;

export const font = {
  /** Titles, names, numbers and buttons. */
  display: "'Oswald', ui-sans-serif, sans-serif",
  /** Everything else. */
  body: "'Manrope', ui-sans-serif, system-ui, sans-serif",
  googleFontsUrl:
    'https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap',
} as const;

export const typeScale = {
  display: [36, 48, 96],
  title: [24, 32, 56],
  heading: [20, 22, 40],
  body: [16, 16, 32],
  label: [14, 14, 28],
  caption: [12, 12, 24],
} as const;

export const space = [4, 8, 12, 16, 24, 32, 48, 64] as const;

export const corner = { sm: 2, md: 3, lg: 3, full: 999 } as const;

export const elevation = {
  1: '0 8px 20px rgba(0, 0, 0, 0.35)',
  2: '0 18px 40px rgba(0, 0, 0, 0.5)',
} as const;

export const motion = {
  duration: { fast: 120, base: 200, slow: 320, stage: 600 },
  easing: { enter: [0.16, 1, 0.3, 1], exit: [0.7, 0, 0.84, 0] },
  reorder: { type: 'spring', stiffness: 420, damping: 34 },
} as const;

export const target = { guest: 48, min: 44 } as const;
