import { createHash } from 'node:crypto';
import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { BANNED_MUSIC_MESSAGE, INTERLUDE_TRACKS, pickInterludeTrack } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { tenantMiddleware, withTenantScope, requireBoardAccess } from '../middleware/tenant.js';
import { barNight, showNight, venueClock } from '../utils/venueClock.js';
import { isBannedVideo, searchKaraoke } from '../services/youtubeClient.js';
import { lineupForTonight } from '../services/music.js';
import {
  MAX_CHUNK,
  UploadError,
  addChunk,
  dropIfUnused,
  isMediaName,
  isUploadedVideo,
  mediaExists,
  mediaFile,
  mediaRoot,
  startUpload,
} from '../services/screenMedia.js';

// The bar's screens content: text, image and concert items that cycle while the
// room votes, and videos that play when the list is empty. Staff manage them from the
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
  kind: z.enum(['TEXT', 'IMAGE', 'VIDEO', 'CONCERT']),
  text: z.string().trim().min(1).max(120).optional(),
  imageUrl: z.string().trim().min(10).max(2_000_000).optional(),
  videoId: z.string().trim().min(1).max(200).optional(),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'La fecha no existe')
    .optional(),
  durationSec: z.number().int().min(3).max(120).optional(),
  scope: z.enum(['PERSISTENT', 'NIGHT', 'ONCE']).optional(),
  active: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

const CONCERT_INCOMPLETE = 'Un concierto necesita artista, fecha y afiche';
const concertComplete = (v: { text?: string | null; eventDate?: string | null; imageUrl?: string | null }) =>
  Boolean(v.text && v.eventDate && v.imageUrl);

const itemSchema = itemBase
  .refine((v) => v.kind !== 'TEXT' || Boolean(v.text), {
    message: 'Un mensaje de texto necesita el texto',
    path: ['text'],
  })
  .refine((v) => v.kind !== 'IMAGE' || Boolean(v.imageUrl), {
    message: 'Una imagen necesita la imagen',
    path: ['imageUrl'],
  })
  // A video is a YouTube link or an uploaded file, whose address travels in imageUrl.
  .refine((v) => v.kind !== 'VIDEO' || (v.videoId ? Boolean(extractVideoId(v.videoId)) : Boolean(v.imageUrl)), {
    message: 'Un video necesita un archivo o un enlace de YouTube válido',
    path: ['videoId'],
  })
  .refine((v) => v.kind !== 'CONCERT' || concertComplete(v), { message: CONCERT_INCOMPLETE, path: ['eventDate'] });

const patchSchema = itemBase.partial();

const BAD_UPLOAD = 'Ese archivo ya no está. Vuelve a subirlo.';

/** An address into the uploads must be this venue's, exist, and fit the item's kind. */
async function badUpload(venueId: string, kind: string, url: string | undefined): Promise<boolean> {
  if (!url?.startsWith('/')) return kind === 'VIDEO' && url !== undefined;
  const file = mediaFile(venueId, url);
  if (!file || !(await mediaExists(venueId, file))) return true;
  return isUploadedVideo(venueId, url) !== (kind === 'VIDEO');
}

const NIGHT_SCOPES: Array<'NIGHT' | 'ONCE'> = ['NIGHT', 'ONCE'];

/** Items the screens should cycle tonight: PERSISTENT always, NIGHT/ONCE only in their slot. */
function activeTonightFilter(night: string) {
  return {
    active: true,
    AND: [
      { OR: [{ scope: 'PERSISTENT' as const }, { scope: { in: NIGHT_SCOPES }, slot: night }] },
      // A concert stays up through the night of the show, then drops off by itself.
      { OR: [{ kind: { not: 'CONCERT' as const } }, { eventDate: { gte: barNight().key } }] },
    ],
  };
}

export async function activeScreenItems(venueId: string): Promise<{
  night: string;
  items: Array<{
    id: string;
    kind: 'TEXT' | 'IMAGE' | 'VIDEO' | 'CONCERT';
    text: string | null;
    imageUrl: string | null;
    videoId: string | null;
    eventDate: string | null;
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
      eventDate: true,
      durationSec: true,
      scope: true,
      updatedAt: true,
    },
  });
  return {
    night,
    // Screens re-ask every few seconds, so an uploaded poster goes as a
    // cacheable address instead of the whole picture each time.
    items: items.map(({ updatedAt, ...item }) =>
      item.kind === 'CONCERT' && item.imageUrl?.startsWith('data:')
        ? { ...item, imageUrl: `/screen-items/${venueId}/${item.id}/poster?v=${updatedAt.getTime()}` }
        : item,
    ),
  };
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
  const { kind, text, imageUrl, videoId, durationSec, eventDate, active = true, sortOrder = 0 } = parsed.data;
  if (kind === 'VIDEO' && videoId && (await isBannedVideo(extractVideoId(videoId)!))) {
    return res.status(422).json({ error: BANNED_MUSIC_MESSAGE });
  }
  const upload = kind === 'VIDEO' && videoId ? undefined : kind === 'TEXT' ? undefined : imageUrl;
  if (await badUpload(venueId, kind, upload)) return res.status(400).json({ error: BAD_UPLOAD });
  // A concert's lifetime is its date, not a night slot.
  const scope = kind === 'CONCERT' ? 'PERSISTENT' : (parsed.data.scope ?? 'PERSISTENT');
  const night = showNight(venueClock().day);

  const item = await prisma.screenItem.create({
    data: {
      venueId,
      kind,
      text: kind === 'TEXT' || kind === 'CONCERT' ? text : null,
      imageUrl: kind === 'IMAGE' || kind === 'CONCERT' ? imageUrl : (upload ?? null),
      videoId: kind === 'VIDEO' && videoId ? extractVideoId(videoId) : null,
      eventDate: kind === 'CONCERT' ? eventDate : null,
      durationSec: durationSec ?? (kind === 'CONCERT' ? 12 : 8),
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

  const { kind, text, imageUrl, videoId, eventDate, durationSec, active, sortOrder } = parsed.data;
  const nextKind = kind ?? existing.kind;
  const scope = nextKind === 'CONCERT' ? 'PERSISTENT' : parsed.data.scope;
  const nextScope = scope ?? existing.scope;
  const night = showNight(venueClock().day);

  if (nextKind === 'VIDEO' && videoId !== undefined && !extractVideoId(videoId)) {
    return res.status(400).json({ error: 'Un video necesita un enlace de YouTube válido' });
  }
  if (nextKind === 'VIDEO' && videoId !== undefined && (await isBannedVideo(extractVideoId(videoId)!))) {
    return res.status(422).json({ error: BANNED_MUSIC_MESSAGE });
  }

  if (
    nextKind === 'CONCERT' &&
    !concertComplete({
      text: text ?? existing.text,
      eventDate: eventDate ?? existing.eventDate,
      imageUrl: imageUrl ?? existing.imageUrl,
    })
  ) {
    return res.status(400).json({ error: CONCERT_INCOMPLETE });
  }

  // Choosing one source of a video lets go of the other.
  const picture = nextKind !== 'TEXT' && !(nextKind === 'VIDEO' && videoId !== undefined) ? imageUrl : undefined;
  if (picture !== undefined && (await badUpload(venueId, nextKind, picture))) {
    return res.status(400).json({ error: BAD_UPLOAD });
  }
  const nextImage = nextKind === 'VIDEO' && videoId !== undefined ? null : (picture ?? existing.imageUrl);
  const nextVideo =
    nextKind !== 'VIDEO' ? existing.videoId : videoId !== undefined ? extractVideoId(videoId) : picture !== undefined ? null : existing.videoId;
  if (kind !== undefined || videoId !== undefined || imageUrl !== undefined) {
    if (nextKind === 'VIDEO' && !nextVideo && !isUploadedVideo(venueId, nextImage)) {
      return res.status(400).json({ error: 'Un video necesita un archivo o un enlace de YouTube válido' });
    }
    if ((nextKind === 'IMAGE' || nextKind === 'CONCERT') && (!nextImage || isUploadedVideo(venueId, nextImage))) {
      return res.status(400).json({ error: 'Falta la imagen' });
    }
  }

  const item = await prisma.screenItem.update({
    where: { id: existing.id },
    data: {
      ...(kind !== undefined ? { kind } : {}),
      ...(text !== undefined && (nextKind === 'TEXT' || nextKind === 'CONCERT') ? { text } : {}),
      ...(nextImage !== existing.imageUrl ? { imageUrl: nextImage } : {}),
      ...(eventDate !== undefined && nextKind === 'CONCERT' ? { eventDate } : {}),
      ...(nextVideo !== existing.videoId ? { videoId: nextVideo } : {}),
      ...(durationSec !== undefined ? { durationSec } : {}),
      ...(scope !== undefined ? { scope: nextScope, slot: nextScope === 'PERSISTENT' ? null : night } : {}),
      ...(active !== undefined ? { active } : {}),
      ...(sortOrder !== undefined ? { sortOrder } : {}),
    },
  });
  if (item.imageUrl !== existing.imageUrl) await dropIfUnused(venueId, existing.imageUrl);
  return res.json(item);
});

screenItemsRouter.delete('/:tenantId/:id', ...staffScope, async (req, res) => {
  const venueId = req.tenantId!;
  const existing = await prisma.screenItem.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.venueId !== venueId) return res.status(404).json({ error: 'Item not found' });
  await prisma.screenItem.delete({ where: { id: existing.id } });
  await dropIfUnused(venueId, existing.imageUrl);
  return res.status(204).send();
});

// ---- uploads -----------------------------------------------------------

const uploadFailed = (res: express.Response, err: unknown) => {
  if (err instanceof UploadError) return res.status(err.status).json({ error: err.message });
  console.error('[screen-items] upload failed', err);
  return res.status(500).json({ error: 'No se pudo guardar el archivo en el servidor.' });
};

screenItemsRouter.post('/:tenantId/media', ...staffScope, async (req, res) => {
  const parsed = z.object({ type: z.string(), size: z.number().int().positive() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Falta el archivo' });
  try {
    return res.status(201).json({ file: await startUpload(req.tenantId!, parsed.data.type, parsed.data.size) });
  } catch (err) {
    return uploadFailed(res, err);
  }
});

screenItemsRouter.put(
  '/:tenantId/media/:file',
  ...staffScope,
  express.raw({ type: 'application/octet-stream', limit: MAX_CHUNK }),
  async (req, res) => {
    const at = z.object({ offset: z.coerce.number().int().min(0), size: z.coerce.number().int().positive() }).safeParse(req.query);
    if (!at.success || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: 'La subida no cuadra.' });
    try {
      return res.json(await addChunk(req.tenantId!, req.params.file, at.data.offset, at.data.size, req.body));
    } catch (err) {
      return uploadFailed(res, err);
    }
  },
);

// ---- screens read ----------------------------------------------------------

// Uploaded pictures and videos. Public like the poster: <img> and <video> carry
// no credentials, and the names are random. sendFile answers Range requests.
screenItemsRouter.get('/:tenantId/media/:file', (req, res) => {
  const { tenantId, file } = req.params;
  if (!isMediaName(file)) return res.status(404).end();
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(file, { root: mediaRoot(tenantId), maxAge: '365d', immutable: true }, (err) => {
    if (err && !res.headersSent) res.status(404).end();
  });
});

// An uploaded concert poster. Public on purpose: it is an advertisement, and an
// <img> cannot send the screen's credentials.
screenItemsRouter.get('/:tenantId/:id/poster', async (req, res) => {
  const item = await prisma.screenItem.findUnique({ where: { id: req.params.id } });
  if (!item || item.venueId !== req.params.tenantId || item.kind !== 'CONCERT') return res.status(404).end();
  const data = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(item.imageUrl ?? '');
  if (!data) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.type(data[1]).send(Buffer.from(data[2], 'base64'));
});

// The board and the patron's ballot ask for tonight's active items. A board
// token unlocks the venue it was minted for; everyone else goes through the
// normal auth → tenant → scope chain.
screenItemsRouter.get('/:tenantId/active', requireBoardAccess, async (req, res) => {
  const venueId = req.tenantId!;
  return res.json(await activeScreenItems(venueId));
});

// What the board plays while the list is empty: the staff's own video items,
// else the Música tab's lineup, or — with that empty too — a curated rock rotation of the ORIGINAL music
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
  const saved = items.filter((i) => i.kind === 'VIDEO' && (i.videoId || isUploadedVideo(venueId, i.imageUrl)));
  const banned = await Promise.all(saved.map((v) => (v.videoId ? isBannedVideo(v.videoId) : false)));
  const staffVideos = saved.filter((_, i) => !banned[i]);

  if (staffVideos.length > 0) {
    const videos = staffVideos.map((v) => (v.videoId ? { youtubeVideoId: v.videoId } : { fileUrl: v.imageUrl! }));
    return res.json({ source: 'admin', videos });
  }

  // The big screen takes the lineup in its own order (the mini-player goes down
  // the list), shuffled by night so a board re-poll never swaps the video mid-play.
  const lineup = await lineupForTonight(venueId);
  if (lineup.tracks.length > 0) {
    const rank = (id: string) => createHash('sha1').update(`${night}:${id}`).digest('hex');
    const videos = lineup.tracks
      .map((t) => ({ youtubeVideoId: t.youtubeVideoId, title: t.artist ? `${t.artist} - ${t.title}` : t.title }))
      .sort((a, b) => rank(a.youtubeVideoId).localeCompare(rank(b.youtubeVideoId)));
    return res.json({ source: 'lineup', videos });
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
