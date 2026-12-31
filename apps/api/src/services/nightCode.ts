import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { barNight } from '../utils/venueClock.js';

// The door code: only someone who can see the bar's TV can put songs on the list.
// It changes with the bar night (06:00 bar time). It is derived from the server's
// signing key, so it needs no storage and survives a restart, and cannot be
// guessed from earlier nights.

const KEEP_SECONDS = 36 * 60 * 60;
const WINDOW_SECONDS = 10 * 60;
// Wrong tries allowed per ten minutes. The address limit is wider because the
// whole bar shares one Wi-Fi. The bar-wide limit holds even if someone fakes
// addresses and opens new accounts: guessing 5 numbers then takes many nights.
const TRIES_PER_PERSON = 8;
const TRIES_PER_ADDRESS = 60;
const TRIES_PER_BAR = 150;

export const NIGHT_CODE_MESSAGE = 'Escribe el código de esta noche: está en la TV del bar.';

export function nightCode(venueId: string, night = barNight().key): string {
  const digest = createHmac('sha256', env.jwtSecret).update(`night-code:${venueId}:${night}`).digest();
  return String(digest.readUInt32BE(0) % 100_000).padStart(5, '0');
}

const confirmedKey = (venueId: string) => `venue:${venueId}:night_ok:${barNight().key}`;

export async function hasNightAccess(venueId: string, userId: string): Promise<boolean> {
  return (await redis.sismember(confirmedKey(venueId), userId)) === 1;
}

export async function confirmNightCode(
  venueId: string,
  userId: string,
  address: string,
  code: string,
): Promise<'ok' | 'wrong' | 'wait'> {
  const counters = [
    { key: `nightcode:tries:user:${userId}`, max: TRIES_PER_PERSON },
    { key: `nightcode:tries:ip:${address}`, max: TRIES_PER_ADDRESS },
    { key: `nightcode:tries:venue:${venueId}`, max: TRIES_PER_BAR },
  ];
  for (const { key, max } of counters) {
    if (Number((await redis.get(key)) ?? 0) >= max) return 'wait';
  }
  if (code !== nightCode(venueId)) {
    for (const { key } of counters) {
      if ((await redis.incr(key)) === 1) await redis.expire(key, WINDOW_SECONDS);
    }
    return 'wrong';
  }
  const key = confirmedKey(venueId);
  await redis.sadd(key, userId);
  await redis.expire(key, KEEP_SECONDS);
  return 'ok';
}

// The TV's own key. The public board payload cannot carry the code (anyone on the
// internet can read it), so the screen proves itself with this: it is handed out
// only after a staff sign-in on that screen, and lasts a year.
export function signTvKey(venueId: string): string {
  return jwt.sign({ kind: 'tv', tvFor: venueId }, env.jwtSecret, { expiresIn: '365d' });
}

export function readTvKey(token: string): string | null {
  try {
    const payload = jwt.verify(token, env.jwtSecret) as { kind?: string; tvFor?: string };
    return payload.kind === 'tv' && payload.tvFor ? payload.tvFor : null;
  } catch {
    return null;
  }
}
