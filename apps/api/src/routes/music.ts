import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { BANNED_MUSIC_MESSAGE, cleanSongTitle, isBannedMusic } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { tenantMiddleware, withTenantScope, requireBoardAccess } from '../middleware/tenant.js';
import {
  YoutubeUnavailableError,
  channelArtist,
  playlistVideos,
  searchKaraoke,
  videoRef,
  type VideoRef,
} from '../services/youtubeClient.js';
import {
  boardTrack,
  copyTracks,
  currentTrack,
  findList,
  lineupForTonight,
  setCurrent,
  trackAfter,
} from '../services/music.js';
import { parseYoutubeLink } from '../utils/youtubeLink.js';

// The staff's Música tab (lineup, saved playlists, weekday schedule) and the two
// calls the TV makes while it plays. `:listId` is a playlist id or "lineup".

export const musicRouter = Router();

const STAFF = ['VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'];
const staffScope: RequestHandler[] = [
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'),
  tenantMiddleware,
  withTenantScope,
];

const MAX_TRACKS = 300;

/** The list a route names, only if it belongs to the caller's venue. */
async function ownList(venueId: string, listId: string) {
  if (listId === 'lineup') return lineupForTonight(venueId);
  const list = await findList(listId);
  return list && list.venueId === venueId ? list : null;
}

async function overview(venueId: string) {
  const lineup = await lineupForTonight(venueId);
  const [saved, days] = await Promise.all([
    prisma.playlist.findMany({
      where: { venueId, lineupOf: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, _count: { select: { tracks: true } } },
    }),
    prisma.playlistDay.findMany({ where: { venueId }, select: { day: true, playlistId: true } }),
  ]);
  return {
    lineup: { tracks: lineup.tracks, currentTrackId: currentTrack(lineup)?.id ?? null },
    playlists: saved.map((p) => ({ id: p.id, name: p.name, trackCount: p._count.tracks })),
    days: Object.fromEntries(days.map((d) => [d.day, d.playlistId])),
  };
}

musicRouter.get('/:tenantId', ...staffScope, async (req, res) => res.json(await overview(req.tenantId!)));

// Official videos, not karaoke cuts: nobody is singing over these.
musicRouter.get('/:tenantId/search', ...staffScope, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  if (q.length < 2) return res.json([]);
  return res.json(await searchKaraoke(q, 'official video'));
});

const nameSchema = z.string().trim().min(1).max(60);
const NAME_ERROR = 'La playlist necesita un nombre (hasta 60 letras)';
const NOT_FOUND = 'Esa playlist no existe';

musicRouter.post('/:tenantId/playlists', ...staffScope, async (req, res) => {
  const parsed = z.object({ name: nameSchema, fromLineup: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: NAME_ERROR });
  const venueId = req.tenantId!;
  const source = parsed.data.fromLineup ? (await lineupForTonight(venueId)).tracks : [];
  const playlist = await prisma.playlist.create({
    data: {
      venueId,
      name: parsed.data.name,
      tracks: {
        create: source.map((t, position) => ({
          youtubeVideoId: t.youtubeVideoId,
          title: t.title,
          artist: t.artist,
          position,
        })),
      },
    },
  });
  return res.status(201).json({ id: playlist.id });
});

musicRouter.get('/:tenantId/playlists/:listId', ...staffScope, async (req, res) => {
  const list = await ownList(req.tenantId!, req.params.listId);
  if (!list) return res.status(404).json({ error: NOT_FOUND });
  return res.json({ id: list.id, name: list.name, tracks: list.tracks });
});

musicRouter.patch('/:tenantId/playlists/:listId', ...staffScope, async (req, res) => {
  const parsed = z.object({ name: nameSchema }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: NAME_ERROR });
  const list = await ownList(req.tenantId!, req.params.listId);
  if (!list || list.lineupOf) return res.status(404).json({ error: NOT_FOUND });
  await prisma.playlist.update({ where: { id: list.id }, data: { name: parsed.data.name } });
  return res.status(204).send();
});

musicRouter.delete('/:tenantId/playlists/:listId', ...staffScope, async (req, res) => {
  const list = await ownList(req.tenantId!, req.params.listId);
  if (!list || list.lineupOf) return res.status(404).json({ error: NOT_FOUND });
  await prisma.playlist.delete({ where: { id: list.id } });
  return res.status(204).send();
});

musicRouter.post('/:tenantId/playlists/:listId/load', ...staffScope, async (req, res) => {
  const venueId = req.tenantId!;
  const list = await ownList(venueId, req.params.listId);
  if (!list || list.lineupOf) return res.status(404).json({ error: NOT_FOUND });
  if (list.tracks.length === 0) return res.status(400).json({ error: 'Esa playlist está vacía' });
  const lineup = await lineupForTonight(venueId);
  await prisma.$transaction((tx) => copyTracks(tx, list.tracks, lineup.id));
  return res.status(204).send();
});

const addSchema = z.union([
  z.object({ link: z.string().trim().min(1).max(300) }),
  z.object({
    youtubeVideoId: z.string().regex(/^[\w-]{11}$/),
    title: z.string().trim().min(1).max(200),
    artist: z.string().max(120).optional(),
  }),
]);

musicRouter.post('/:tenantId/playlists/:listId/tracks', ...staffScope, async (req, res) => {
  const parsed = addSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Falta la canción o el enlace' });
  const list = await ownList(req.tenantId!, req.params.listId);
  if (!list) return res.status(404).json({ error: NOT_FOUND });

  let found: VideoRef[];
  try {
    if ('link' in parsed.data) {
      const { listId, videoId } = parseYoutubeLink(parsed.data.link);
      if (listId) {
        found = await playlistVideos(listId);
      } else if (videoId) {
        const one = await videoRef(videoId);
        found = one ? [one] : [];
      } else {
        return res.status(400).json({ error: 'Ese enlace no es de un video ni de una playlist de YouTube' });
      }
    } else {
      const { youtubeVideoId, title, artist } = parsed.data;
      found = [{ youtubeVideoId, title, artist: channelArtist(artist) }];
    }
  } catch (err) {
    if (err instanceof YoutubeUnavailableError) {
      return res
        .status(502)
        .json({ error: 'YouTube no respondió. Revisa que la playlist sea pública o inténtalo en un rato.' });
    }
    throw err;
  }

  const offered = found.length;
  found = found.filter((v) => !isBannedMusic(v.title, v.artist));
  if (offered > 0 && found.length === 0) return res.status(422).json({ error: BANNED_MUSIC_MESSAGE });

  const room = MAX_TRACKS - list.tracks.length;
  if (room <= 0) return res.status(400).json({ error: `Esta lista ya tiene ${MAX_TRACKS} canciones` });
  if (found.length === 0) {
    return res.status(400).json({ error: 'No se encontró ninguna canción que se pueda reproducir' });
  }

  const start = list.tracks.reduce((max, t) => Math.max(max, t.position + 1), 0);
  await prisma.playlistTrack.createMany({
    data: found.slice(0, room).map((v, i) => ({
      playlistId: list.id,
      youtubeVideoId: v.youtubeVideoId,
      // "Queen - Bohemian Rhapsody (Official Video)" reads badly under "Queen".
      title: trimArtist(cleanSongTitle(v.title), v.artist),
      artist: v.artist,
      position: start + i,
    })),
  });
  return res.status(201).json({ added: Math.min(found.length, room) });
});

function trimArtist(title: string, artist: string | null): string {
  if (!artist || !title.toLowerCase().startsWith(artist.toLowerCase())) return title;
  return title.slice(artist.length).replace(/^\s*[-–—:|]\s*/, '').trim() || title;
}

musicRouter.delete('/:tenantId/playlists/:listId/tracks/:trackId', ...staffScope, async (req, res) => {
  const list = await ownList(req.tenantId!, req.params.listId);
  const { trackId } = req.params;
  if (!list || !list.tracks.some((t) => t.id === trackId)) {
    return res.status(404).json({ error: 'Esa canción ya no está' });
  }
  // Removing what is playing moves on to the next one.
  if (list.lineupOf && currentTrack(list)?.id === trackId) {
    const next = trackAfter(list, trackId);
    await setCurrent(list.id, next && next.id !== trackId ? next.id : null);
  }
  await prisma.playlistTrack.delete({ where: { id: trackId } });
  return res.status(204).send();
});

musicRouter.put('/:tenantId/playlists/:listId/order', ...staffScope, async (req, res) => {
  const parsed = z.object({ order: z.array(z.string()).max(MAX_TRACKS) }).safeParse(req.body);
  const list = await ownList(req.tenantId!, req.params.listId);
  if (!parsed.success || !list) return res.status(400).json({ error: 'No se pudo ordenar' });
  const left = new Set(list.tracks.map((t) => t.id));
  const order = parsed.data.order.filter((id) => left.delete(id));
  // A track added from another screen meanwhile keeps its place at the end.
  const full = [...order, ...list.tracks.filter((t) => left.has(t.id)).map((t) => t.id)];
  await prisma.$transaction(
    full.map((id, position) => prisma.playlistTrack.update({ where: { id }, data: { position } })),
  );
  return res.status(204).send();
});

/** Staff: play this lineup track now. */
musicRouter.post('/:tenantId/play', ...staffScope, async (req, res) => {
  const lineup = await lineupForTonight(req.tenantId!);
  const track = lineup.tracks.find((t) => t.id === req.body?.trackId);
  if (!track) return res.status(404).json({ error: 'Esa canción ya no está' });
  await setCurrent(lineup.id, track.id);
  return res.status(204).send();
});

musicRouter.put('/:tenantId/days/:day', ...staffScope, async (req, res) => {
  const venueId = req.tenantId!;
  const day = Number(req.params.day);
  if (!Number.isInteger(day) || day < 0 || day > 6) return res.status(400).json({ error: 'Día no válido' });
  const playlistId = typeof req.body?.playlistId === 'string' ? req.body.playlistId : '';
  if (!playlistId) {
    await prisma.playlistDay.deleteMany({ where: { venueId, day } });
    return res.status(204).send();
  }
  const list = await ownList(venueId, playlistId);
  if (!list || list.lineupOf) return res.status(404).json({ error: NOT_FOUND });
  await prisma.playlistDay.upsert({
    where: { venueId_day: { venueId, day } },
    update: { playlistId: list.id },
    create: { venueId, day, playlistId: list.id },
  });
  return res.status(204).send();
});

// ---- the TV ---------------------------------------------------------------

/** The venue's own screen, or staff. A patron's sign-in does not move the music. */
const screenOrStaff: RequestHandler[] = [
  requireBoardAccess,
  (req, res, next) => {
    if (req.boardScreen || STAFF.includes(req.auth?.role ?? '')) return next();
    return res.status(403).json({ error: 'Insufficient role' });
  },
];

/** Where the current track is, so the next break carries on from there. */
musicRouter.post('/:tenantId/position', ...screenOrStaff, async (req, res) => {
  const parsed = z.object({ trackId: z.string(), seconds: z.number().min(0).max(36_000) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Posición no válida' });
  const lineup = await lineupForTonight(req.tenantId!);
  const current = currentTrack(lineup);
  // A late report for a track that was already skipped is ignored.
  if (current?.id === parsed.data.trackId) {
    await prisma.playlist.update({
      where: { id: lineup.id },
      data: { currentTrackId: current.id, positionSec: Math.floor(parsed.data.seconds) },
    });
  }
  return res.status(204).send();
});

/** The track ended or would not play: move to the next and say which. */
musicRouter.post('/:tenantId/ended', ...screenOrStaff, async (req, res) => {
  const lineup = await lineupForTonight(req.tenantId!);
  const current = currentTrack(lineup);
  if (!current) return res.status(204).send();
  if (current.id !== req.body?.trackId) return res.json(boardTrack(lineup, current));
  const next = trackAfter(lineup, current.id)!;
  await setCurrent(lineup.id, next.id);
  return res.json({ ...boardTrack(lineup, next), startAt: 0 });
});
