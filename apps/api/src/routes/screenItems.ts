import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { INTERLUDE_TRACKS, pickInterludeTrack } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { tenantMiddleware, withTenantScope, requireBoardAccess } from '../middleware/tenant.js';
import { showNight, venueClock } from '../utils/venueClock.js';
import { searchKaraoke } from '../services/youtubeClient.js';

// The bar's screens content: text/image items that cycle while the room votes
// and videos that play when the list is empty. Staff manage them from the
// panel's Pantallas tab; the board and the patron's ballot read the active
// ones for tonight's slot.

export const screenItemsRouter = Router();

const staffScope: RequestHandler[] = [
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'),
  tenantMiddleware,
  withTenantScope,
];

const VIDEO_ID = /^[\w-]{11}$/;
function extractVideoId(input: string): string | null {
  const raw = input.trim();
  if (VIDEO_ID.test(raw)) return raw;
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (url.hostname === 'youtu.be') return url.pathname.slice(1, 12);
    if (url.hostname.endsWith('youtube.com')) {
      const v = url.searchParams.get('v');
      if (v && VIDEO_ID.test(v)) return v;
    }
    return null;
  } catch {
    return null;
  }
}

const itemBase = z.object({
  kind: z.enum(['TEXT', 'IMAGE', 'VIDEO']),
  text: z.string().trim().min(1).max(120).optional(),
  imageUrl: z.string().trim().min(10).max(2_000_000).optional(),
  videoId: z.string().trim().min(1).max(200).optional(),
  durationSec: z.number().int().min(3).max(120).optional(),
  scope: z.enum(['PERSISTENT', 'NIGHT', 'ONCE']).optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

const itemSchema = itemBase
  .refine((v) => v.kind !== 'TEXT' || Boolean(v.text), {
    message: 'Un mensaje de texto necesita el texto',
    path: ['text'],
  })
  .refine((v) => v.kind !== 'IMAGE' || Boolean(v.imageUrl), {
    message: 'Una imagen necesita la imagen',
    path: ['imageUrl'],
  })
  .refine((v) => v.kind !== 'VIDEO' || Boolean(v.videoId && extractVideoId(v.videoId)), {
    message: 'Un video necesita un enlace de YouTube válido',
    path: ['videoId'],
  });

const patchSchema = itemBase.partial();

const NIGHT_SCOPES: Array<'NIGHT' | 'ONCE'> = ['NIGHT', 'ONCE'];

/** Items the screens should cycle tonight: PERSISTENT always, NIGHT/ONCE only in their slot. */
function activeTonightFilter(night: string) {
  return {
    active: true,
    OR: [{ scope: 'PERSISTENT' as const }, { scope: { in: NIGHT_SCOPES }, slot: night }],
  };
}

export async function activeScreenItems(venueId: string): Promise<{
  night: string;
  items: Array<{
    id: string;
    kind: 'TEXT' | 'IMAGE' | 'VIDEO';
    text: string | null;
    imageUrl: string | null;
    videoId: string | null;
    durationSec: number;
    scope: 'PERSISTENT' | 'NIGHT' | 'ONCE';
  }>;
}> {
  const night = showNight(venueClock().day);
  const items = await prisma.screenItem.findMany({
    where: { venueId, ...activeTonightFilter(night) },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      kind: true,
      text: true,
      imageUrl: true,
      videoId: true,
      durationSec: true,
      scope: true,
    },
  });
  return { night, items };
}

// ---- staff CRUD -----------------------------------------------------------

screenItemsRouter.get('/:tenantId', ...staffScope, async (req, res) => {
  const venueId = req.tenantId!;
  const night = showNight(venueClock().day);
  const items = await prisma.screenItem.findMany({
    where: { venueId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return res.json({ night, items });
});

screenItemsRouter.post('/:tenantId', ...staffScope, async (req, res) => {
  const parsed = itemSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const venueId = req.tenantId!;
  const { kind, text, imageUrl, videoId, durationSec, scope = 'PERSISTENT', active = true, sortOrder = 0 } = parsed.data;
  const night = showNight(venueClock().day);

  const item = await prisma.screenItem.create({
    data: {
      venueId,
      kind,
      text: kind === 'TEXT' ? text : null,
      imageUrl: kind === 'IMAGE' ? imageUrl : null,
      videoId: kind === 'VIDEO' ? extractVideoId(videoId!) : null,
      durationSec: durationSec ?? 8,
      scope,
      slot: scope === 'PERSISTENT' ? null : night,
      active,
      sortOrder,
    },
  });
  return res.status(201).json(item);
});

screenItemsRouter.patch('/:tenantId/:id', ...staffScope, async (req, res) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const venueId = req.tenantId!;
  const existing = await prisma.screenItem.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.venueId !== venueId) return res.status(404).json({ error: 'Item not found' });

  const { kind, text, imageUrl, videoId, durationSec, scope, active, sortOrder } = parsed.data;
  const nextKind = kind ?? existing.kind;
  const nextScope = scope ?? existing.scope;
  const night = showNight(venueClock().day);

  if (nextKind === 'VIDEO' && videoId !== undefined && !extractVideoId(videoId)) {
    return res.status(400).json({ error: 'Un video necesita un enlace de YouTube válido' });
  }

  const item = await prisma.screenItem.update({
    where: { id: existing.id },
    data: {
      ...(kind !== undefined ? { kind } : {}),
      ...(text !== undefined && nextKind === 'TEXT' ? { text } : {}),
      ...(imageUrl !== undefined && nextKind === 'IMAGE' ? { imageUrl } : {}),
      ...(videoId !== undefined && nextKind === 'VIDEO' ? { videoId: extractVideoId(videoId)! } : {}),
      ...(durationSec !== undefined ? { durationSec } : {}),
      ...(scope !== undefined ? { scope: nextScope, slot: nextScope === 'PERSISTENT' ? null : night } : {}),
      ...(active !== undefined ? { active } : {}),
      ...(sortOrder !== undefined ? { sortOrder } : {}),
    },
  });
  return res.json(item);
});

screenItemsRouter.delete('/:tenantId/:id', ...staffScope, async (req, res) => {
  const venueId = req.tenantId!;
  const existing = await prisma.screenItem.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.venueId !== venueId) return res.status(404).json({ error: 'Item not found' });
  await prisma.screenItem.delete({ where: { id: existing.id } });
  return res.status(204).send();
});

// ---- screens read ----------------------------------------------------------

// The board and the patron's ballot ask for tonight's active items. A board
// token unlocks the venue it was minted for; everyone else goes through the
// normal auth → tenant → scope chain.
screenItemsRouter.get('/:tenantId/active', requireBoardAccess, async (req, res) => {
  const venueId = req.tenantId!;
  return res.json(await activeScreenItems(venueId));
});

// What the board plays while the list is empty: the staff's own video items,
// or — until they add any — a curated rock rotation of the ORIGINAL music
// videos (the interlude already resolves 'official video'; karaoke cuts on the
// TV read wrong when nobody is singing them), found through the same cached
// search path, so no hardcoded id can go stale.
// The fallback is cached per venue per night: the board re-polls every minute,
// and a fresh shuffle per call would swap the TV's video mid-play (and burn
// search quota for nothing).
const idleCache = new Map<string, { at: number; videos: Array<{ youtubeVideoId: string; title: string }> }>();
const IDLE_CACHE_MS = 30 * 60 * 1000;
const IDLE_QUALIFIER = 'official video';

screenItemsRouter.get('/:tenantId/idle', requireBoardAccess, async (req, res) => {
  const venueId = req.tenantId!;
  const { night, items } = await activeScreenItems(venueId);
  const staffVideos = items.filter((i) => i.kind === 'VIDEO' && i.videoId);

  if (staffVideos.length > 0) {
    return res.json({ source: 'admin', videos: staffVideos.map((v) => ({ youtubeVideoId: v.videoId! })) });
  }

  const cacheKey = `${venueId}:${night}`;
  const cached = idleCache.get(cacheKey);
  if (cached && Date.now() - cached.at < IDLE_CACHE_MS) {
    return res.json({ source: 'fallback', videos: cached.videos });
  }

  const fallback: Array<{ youtubeVideoId: string; title: string }> = [];
  const seen = new Set<string>();
  for (const track of [...INTERLUDE_TRACKS].sort(() => Math.random() - 0.5).slice(0, 5)) {
    if (seen.has(track.query)) continue;
    seen.add(track.query);
    const results = await searchKaraoke(track.query, IDLE_QUALIFIER);
    const winner = results[0];
    if (winner?.youtubeVideoId) fallback.push({ youtubeVideoId: winner.youtubeVideoId, title: winner.title });
    if (fallback.length >= 5) break;
  }
  idleCache.set(cacheKey, { at: Date.now(), videos: fallback });
  return res.json({ source: 'fallback', videos: fallback });
});
