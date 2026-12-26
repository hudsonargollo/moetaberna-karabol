// Moe Taberna design system for the guest app. Values live in
// packages/shared/src/tokens.ts; this maps them to the names the screens use.
import { Platform } from 'react-native';
import { color, corner, font, space } from '@karaokebo/shared';

export const colors = {
  bg: color.bg,
  surface: color.surface1,
  surface2: color.surface2,
  surface3: color.surface3,
  ink: color.ink,
  inkSoft: color.inkSoft,
  inkFaint: color.inkFaint,
  gold: color.gold,
  goldInk: color.onAccent,
  // Legacy alias: older screens reference `lime` as the primary accent.
  lime: color.gold,
  limeInk: color.onAccent,
  magenta: color.magenta,
  cyan: color.blue,
  navy: '#123a6b',
  purple: '#b07cff',
  silver: '#c7ccd3',
  bronze: '#c17a3f',
  danger: color.danger,
  success: color.success,
  controlBorder: color.controlBorder,
  line: 'rgba(255,255,255,0.12)',
  lineStrong: 'rgba(255,255,255,0.25)',
};

export const spacing = { xs: space[0], sm: space[1], md: space[2], lg: space[3], xl: space[4], xxl: space[5] };

export const radius = { sm: corner.sm, md: corner.md, lg: corner.lg, pill: corner.full };

// Web loads the two brand fonts (lib/webStyles); native keeps the system font.
export const fonts = {
  display: Platform.OS === 'web' ? font.display : undefined,
  body: Platform.OS === 'web' ? font.body : undefined,
};

export const type = {
  display: { fontWeight: '800' as const, letterSpacing: 0.2 },
  displayItalic: { fontWeight: '800' as const, fontStyle: 'italic' as const, letterSpacing: 0.2 },
  heading: { fontWeight: '700' as const },
  body: { fontWeight: '400' as const },
  label: { fontWeight: '600' as const, letterSpacing: 1 },
  mono: { fontFamily: 'monospace' as const },
};
