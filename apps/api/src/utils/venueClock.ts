// The bar books its nights in America/La_Paz (UTC-4, no DST). Fixed offset on
// purpose: the API container runs UTC, so `new Date().getDay()` would flip
// "tonight" four hours late and credit the wrong night.
const VENUE_OFFSET_MS = 4 * 60 * 60 * 1000;

export function venueClock(now = new Date()) {
  const local = new Date(now.getTime() - VENUE_OFFSET_MS);
  const startOfLocalDay = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + VENUE_OFFSET_MS,
  );
  return { day: local.getUTCDay(), startOfLocalDay };
}

/** Open mic is Wed + Thu. Every day maps to the show night a booking is for. */
export function showNight(day: number): 'miercoles' | 'jueves' {
  return day === 4 || day === 5 || day === 6 ? 'jueves' : 'miercoles';
}

/** The bar-local calendar day a timestamp belongs to, as an instant. */
export function nightOf(at: Date): Date {
  const local = new Date(at.getTime() - VENUE_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + VENUE_OFFSET_MS,
  );
}

// A night at the bar runs past midnight, so the music's "today" turns over at
// 06:00 bar time, not at 00:00.
const NIGHT_ENDS_MS = 6 * 60 * 60 * 1000;

export function barNight(now = new Date()): { key: string; day: number } {
  const local = new Date(now.getTime() - VENUE_OFFSET_MS - NIGHT_ENDS_MS);
  return { key: local.toISOString().slice(0, 10), day: local.getUTCDay() };
}

/**
 * The instant tonight began (06:00 bar time). Anything that asks "was this
 * tonight?" — a seat, a vote, the ranking — counts from here, so the answer does
 * not flip in the middle of the party (server midnight is 20:00 in La Paz).
 */
export function startOfBarNight(now = new Date()): Date {
  const local = new Date(now.getTime() - VENUE_OFFSET_MS - NIGHT_ENDS_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + VENUE_OFFSET_MS + NIGHT_ENDS_MS,
  );
}
