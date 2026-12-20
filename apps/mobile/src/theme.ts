// MOE TABERNA OPEN MIC app UI — real bar branding scraped from Instagram.
// The brand is the golden graffiti "Moe" script on black with hot-magenta rock
// lasers (see the bar's own posters), so the palette is gold + magenta +
// near-black with an electric-blue tertiary. RN can't load the display webfonts
// as cheaply as a browser can, so this leans on the system font + heavy weights
// + letter-spacing, same tradeoff the previous palette made.
export const colors = {
  // Near-black stage backgrounds sampled from the bar's logo/posters (#0F0F0F).
  bg: '#0d0d0f',
  surface: '#141416',
  surface2: '#1d1d21',
  surface3: '#0d0d0f',
  ink: '#f2f2f2',
  inkSoft: '#b9b9bd',
  inkFaint: '#87878c',
  // Brand primary: the golden-yellow of the "Moe" script (#FEF91B -> #FFD60A).
  gold: '#ffd60a',
  goldInk: '#0d0d0f',
  // Legacy alias: older screens reference `lime` as the primary accent; it now
  // resolves to the brand gold so the whole app re-palettes at once.
  lime: '#ffd60a',
  limeInk: '#0d0d0f',
  // Rock-laser hot pink/magenta from the bar's posters.
  magenta: '#ff2e7e',
  // Cool electric-blue tertiary (navy family from the poster gradient).
  cyan: '#3e8bff',
  navy: '#123a6b',
  purple: '#b07cff',
  silver: '#c7ccd3',
  bronze: '#c17a3f',
  danger: '#ef4a5c',
  success: '#23c98a',
  line: 'rgba(255,255,255,0.12)',
  lineStrong: 'rgba(255,255,255,0.25)',
};

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

// Sharp corners throughout — the design has no border-radius anywhere.
export const radius = { sm: 0, md: 0, lg: 0, pill: 0 };

export const type = {
  display: { fontWeight: '800' as const, letterSpacing: 0.2 },
  displayItalic: { fontWeight: '800' as const, fontStyle: 'italic' as const, letterSpacing: 0.2 },
  heading: { fontWeight: '700' as const },
  body: { fontWeight: '400' as const },
  label: { fontWeight: '600' as const, letterSpacing: 1 },
  mono: { fontFamily: 'monospace' as const },
};