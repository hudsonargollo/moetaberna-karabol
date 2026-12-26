import { prisma } from '../config/db.js';
import { barNight } from '../utils/venueClock.js';

/**
 * What the TV does tonight. Wednesday and Thursday are karaoke; the other nights
 * show the concert billboard with the break playlist. Staff can override it for
 * one night (a holiday, a private event), and the override lapses at 06:00.
 */

export type ScreenMode = 'karaoke' | 'billboard';

const KARAOKE_DAYS = [3, 4];

export async function screenModeFor(venueId: string, now = new Date()) {
  const night = barNight(now);
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { screenMode: true, screenModeNight: true },
  });
  const automatic: ScreenMode = KARAOKE_DAYS.includes(night.day) ? 'karaoke' : 'billboard';
  const override =
    venue?.screenModeNight === night.key && (venue.screenMode === 'karaoke' || venue.screenMode === 'billboard')
      ? (venue.screenMode as ScreenMode)
      : null;
  return { mode: override ?? automatic, automatic, override };
}

export async function setScreenMode(venueId: string, mode: ScreenMode | null) {
  await prisma.venue.update({
    where: { id: venueId },
    data: { screenMode: mode, screenModeNight: mode ? barNight().key : null },
  });
}
