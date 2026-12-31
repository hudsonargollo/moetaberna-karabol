import { randomBytes } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { BANNED_MUSIC_MESSAGE, SocketEvent, cleanSongTitle, isBannedMusic, isBattle, stageName, NOT_KARAOKE_MESSAGE } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { tenantMiddleware, withTenantScope, requireBoardAccess } from '../middleware/tenant.js';
import { tenantRedis } from '../services/tenantRedis.js';
import { env } from '../config/env.js';
import { redis, RedisKeys } from '../config/redis.js';
import { requireAuth, requireRole, signBoardToken, optionalAuth } from '../middleware/auth.js';
import { QueueEngine } from '../services/queueEngine.js';
import { YoutubeUnavailableError, checkPlayability, findAlternativeKaraoke, isBannedVideo, isKaraokeVideo } from '../services/youtubeClient.js';
import { NIGHT_CODE_MESSAGE, hasNightAccess } from '../services/nightCode.js';
import { currentInterlude } from '../services/interlude.js';
import { screenModeFor, setScreenMode } from '../services/screenMode.js';
import { boardTrack, currentTrack, lineupForTonight } from '../services/music.js';
import { NO_TABLE_QUEUE_MESSAGE, NO_WHATSAPP_MESSAGE, isSeatedTonight, missingWhatsapp } from '../services/patron.js';
import { finalizeDueVotes, findOpenPerformance, getTally, scheduleVoteClose, withStageName } from '../services/votingEngine.js';
import { showNight, venueClock } from '../utils/venueClock.js';
import { generateQrDataUrl } from '../utils/qrcode.js';
import { getIo, venueRoom } from '../sockets/io.js';

export const queueRouter = Router();

const PLAYABILITY_MESSAGE: Record<string, string> = {
  not_found: 'Ese video ya no existe en YouTube',
  not_embeddable: 'El dueño de ese video no permite reproducirlo fuera de YouTube',
  not_public: 'Ese video es privado',
  unavailable: 'Ese video no está disponible',
  region_blocked: 'Ese video está bloqueado en este país',
};

/** Per-tenant Redis client from the shared module-level connection. */
const cache = (venueId: string) => tenantRedis(venueId, { redis });

/**
 * Resolves the venue for a board request. The board is served without an
 * authenticated caller (TV/tablet display + mobile board), so the tenant is
 * identified by a human-supplied identifier (the `venue` query param on the
 * unauthenticated board, or the URL param on the authenticated per-tenant
 * board). Each call resolves the venue itself; no authenticated caller is
 * involved, so cross-tenant access is impossible by construction.
 */
async function resolveBoardTenant(venueIdentifier?: string) {
  const clean = (venueIdentifier || '').toLowerCase().trim();
  if (!clean) return null;
  const venue = await prisma.venue.findFirst({
    where: { OR: [{ slug: clean }, { id: clean }] },
    select: { id: true, slug: true },
  });
  return venue?.id ?? null;
}

/** Marks an entry as playing and tells every device in the venue. */
async function startEntry(venueId: string, queueEntryId: string) {
  const entry = await prisma.queueEntry.update({
    where: { id: queueEntryId },
    data: { status: 'PLAYING', startedAt: new Date() },
  });
  // No ballot here: the room votes on a song once it has heard the whole thing,
  // which is what scheduleVoteClose announces when the entry completes.
  getIo().to(venueRoom(venueId)).emit(SocketEvent.NOW_PLAYING, entry);
  return entry;
}

/**
 * A song the TV stopped reporting on is still a song the room heard. The board
 * poll used to flip these straight to COMPLETED, which left no `votingClosesAt`,
 * no VOTE_OPEN and no ballot for anyone to vote on — completing here goes through
 * the same door the finish buttons use.
 */
async function closeStalePlaying(venueId: string) {
  const stale = await prisma.queueEntry.findMany({
    where: { venueId, status: 'PLAYING', startedAt: { lt: new Date(Date.now() - 10 * 60 * 1000) } },
    select: { id: true },
  });
  for (const { id } of stale) {
    const completed = await prisma.queueEntry.update({
      where: { id },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });
    await scheduleVoteClose(completed.id);
  }
  return stale.length;
}

/**
 * Pops the density rotation and starts the next entry, or returns null when the
 * venue queue is empty.
 *
 * `holdForVotes` keeps the stage dark while a ballot is still open — the gap
 * between songs is the voting window, so the next singer waits for it rather than
 * walking on mid-tap. Staff advance without the flag on purpose: "Play next" from
 * the panel is the override that ends a vote early.
 *
 * `auto` marks an advance nobody pressed a button for (every `holdForVotes` one
 * is). On a billboard night those leave the list alone.
 */
export async function advanceVenue(
  venueId: string,
  engine = new QueueEngine(venueId),
  opts: { holdForVotes?: boolean; auto?: boolean } = {},
) {
  if ((opts.auto || opts.holdForVotes) && (await screenModeFor(venueId)).mode === 'billboard') return null;
  await finalizeDueVotes(venueId); // cheap insurance in case a close timer was lost
  if (opts.holdForVotes) {
    const held = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'COMPLETED', votesFinalizedAt: null, votingClosesAt: { gt: new Date() } },
      select: { id: true },
    });
    if (held) return null;
  }
  for (let attempt = 0; attempt < 8; attempt++) {
    const next = await engine.dequeueNext();
    if (!next) break;
    // The rotation lives in Redis and the row lives in Postgres, so an entry can
    // leave the list (staff removed it, it finished, it was skipped) while its id
    // still waits in a table's pending queue. Never put a dead row back on stage;
    // rebuild the rotation from what is actually pending and look again.
    const fresh = await prisma.queueEntry.findUnique({
      where: { id: next.queueEntryId },
      select: { id: true, status: true, title: true },
    });
    // A song queued before the house rule is skipped, never staged.
    if (fresh?.status === 'PENDING') {
      if (!isBannedMusic(fresh.title)) return startEntry(venueId, fresh.id);
      await prisma.queueEntry.update({ where: { id: fresh.id }, data: { status: 'SKIPPED' } });
    }
    await resyncQueue(venueId);
  }

  const pendingPg = await prisma.queueEntry.findMany({
    where: { venueId, status: 'PENDING' },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, title: true },
  });
  for (const entry of pendingPg) {
    if (!isBannedMusic(entry.title)) return startEntry(venueId, entry.id);
    await prisma.queueEntry.update({ where: { id: entry.id }, data: { status: 'SKIPPED' } });
  }
  return null;
}

const requestSchema = z.object({
  venueId: z.string(),
  tableId: z.string(),
  youtubeVideoId: z.string().regex(/^[\w-]{11}$/, 'not a YouTube video id'),
  title: z.string(),
  singerName: z.string().min(1).optional(),
  mode: z.enum(['SOLO', 'DUO', 'BATTLE']).default('SOLO'),
});

// 3.1 YouTube Integration — patron queues a track for their table. `mode` is
// a label the patron picks (solo/duo/battle) — there's no duo-partner
// matching or battle-round pairing behind it yet, it's stored and shown on
// the queue/TV board so that feature can build on top of real data later.
//
// Nobody asks for a song without a session and a seat: a patron (guests
// included) must have joined a table of this bar tonight. Staff are exempt.
queueRouter.post(
  '/',
  requireAuth,
  async (req, res) => {
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const { venueId: rawVenueId, tableId: rawTableId, youtubeVideoId, title, singerName, mode } = parsed.data;

    // Tenant identification: the venue the patron wants to queue in comes from
    // the request body (mobile posts to /queue, no URL venue param). A PATRON
    // is not bound to a venue in the JWT — the bar travels with the request,
    // from the QR they scanned — so the body venue IS their claim. Venue staff
    // act only on their own bar; SUPER_ADMIN may act on any tenant.
    const auth = req.auth!;
    let venueId: string;
    if (auth.role !== 'SUPER_ADMIN') {
      const bodyVenue = (await prisma.venue.findFirst({
        where: { OR: [{ id: rawVenueId }, { slug: rawVenueId.toLowerCase().trim() }] },
        select: { id: true },
      }))?.id;
      if (!bodyVenue) {
        return res.status(404).json({ error: 'Bar no encontrado.' });
      }
      const own = auth.venueId;
      if (own && own !== bodyVenue) {
        return res.status(403).json({ error: 'No puedes pedir canciones en otro bar.' });
      }
      venueId = own ?? bodyVenue;
    } else {
      const resolved = await prisma.venue.findFirst({ where: { id: rawVenueId } });
      if (!resolved) {
        return res.status(404).json({ error: 'Bar no encontrado.' });
      }
      venueId = resolved.id;
    }

    // Resolve valid table (strictly scoped to this venue)
    let targetTable = await prisma.table.findUnique({ where: { id: rawTableId } });
    if (!targetTable) {
      targetTable = await prisma.table.findFirst({
        where: {
          venueId,
          OR: [
            { label: { equals: rawTableId, mode: 'insensitive' } },
            { label: { equals: `Mesa ${rawTableId}`, mode: 'insensitive' } },
          ],
        },
      });
    }
    if (!targetTable || targetTable.venueId !== venueId) {
      return res.status(404).json({ error: 'Mesa no encontrada. Por favor reingresa a tu mesa.' });
    }
    const tableId = targetTable.id;

    const requester = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, email: true, whatsapp: true },
    });
    if (!requester) return res.status(401).json({ error: 'Sesión expirada — vuelve a entrar' });
    if (auth.role === 'PATRON') {
      if (missingWhatsapp(requester)) return res.status(403).json({ error: NO_WHATSAPP_MESSAGE, reason: 'whatsapp' });
      if (!(await isSeatedTonight(auth.userId, venueId))) {
        return res.status(403).json({ error: NO_TABLE_QUEUE_MESSAGE, reason: 'table' });
      }
      if (!(await hasNightAccess(venueId, auth.userId))) {
        return res.status(403).json({ error: NIGHT_CODE_MESSAGE, reason: 'code', venueId });
      }
    }

    // If singer specified a custom name upon joining list, save to their user profile
    if (singerName && singerName.trim()) {
      await prisma.user.update({
        where: { id: auth.userId },
        data: { displayName: singerName.trim() },
      }).catch(() => {});
    }

    const refused = await songRefusal(venueId, youtubeVideoId, title);
    if (refused) return res.status(422).json(refused);

    const entry = await addToQueue({ venueId, tableId, requestedById: requester.id, youtubeVideoId, title, mode });
    return res.status(201).json(entry);
  },
);

/** Why this song cannot join the list right now, or null when it can. */
export async function songRefusal(venueId: string, youtubeVideoId: string, title: string) {
  // Anti-monopoly cooldown: the same video is not queued twice within 30 minutes.
  if (await cache(venueId).get(`venue:${venueId}:cooldown:${youtubeVideoId}`)) {
    return { error: 'Esta canción ya fue pedida recientemente en el bar. Elige otra versión o espera un momento.' };
  }

  // The TV board plays the official embed, so a video that refuses embedding
  // (or is region-locked here) would be dead air on stage. Verified now, not
  // just at search time, since search results are cached for hours. If
  // YouTube itself is down we fail open — blocking the whole queue over a
  // verification outage is worse than the rare dud.
  try {
    const verdict = (await checkPlayability([youtubeVideoId]))[youtubeVideoId];
    if (!verdict.playable) return { error: PLAYABILITY_MESSAGE[verdict.reason], reason: verdict.reason };
  } catch (err) {
    if (!(err instanceof YoutubeUnavailableError)) throw err;
    console.warn('[queue] could not verify playability, allowing', youtubeVideoId, err.message);
  }

  if (await isBannedVideo(youtubeVideoId, title)) return { error: BANNED_MUSIC_MESSAGE, reason: 'genre' };
  if (!(await isKaraokeVideo(youtubeVideoId))) return { error: NOT_KARAOKE_MESSAGE, reason: 'not_karaoke' };
  return null;
}

export async function addToQueue(song: {
  venueId: string;
  tableId: string;
  requestedById: string;
  youtubeVideoId: string;
  title: string;
  mode: 'SOLO' | 'DUO' | 'BATTLE';
  partnerId?: string;
  partnerName?: string;
}) {
  const { venueId, tableId } = song;
  const position = await prisma.queueEntry.count({ where: { venueId, status: 'PENDING' } });
  const entry = await prisma.queueEntry.create({
    data: { ...song, title: cleanSongTitle(song.title), position },
  });

  const engine = new QueueEngine(venueId);
  await engine.enqueue(tableId, entry.id);
  await cache(venueId).set(`venue:${venueId}:cooldown:${song.youtubeVideoId}`, '1', 'EX', 1800);
  getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { added: entry });

  // Nobody needs to be at the panel for the first song of the night: if nothing
  // is playing, the rotation starts right away. A ballot still open holds it.
  const alreadyPlaying = await prisma.queueEntry.findFirst({ where: { venueId, status: 'PLAYING' } });
  if (!alreadyPlaying) await advanceVenue(venueId, engine, { holdForVotes: true });
  return entry;
}

function attachEtas<T extends { status: string; title?: string; tableId?: string; table?: { label: string } | null; tableLabel?: string; requestedBy?: { displayName: string | null; avatar?: string | null } | null; guestName?: string | null; singerName?: string; partnerName?: string | null; mode?: string }>(entries: T[]) {
  let pendingIdx = 0;
  return entries.map((e) => {
    const tableLabel = e.tableLabel || e.table?.label || 'Mesa Desconocida';
    const singerName = stageName(e.singerName || e.requestedBy?.displayName || e.guestName || 'Cantante', e.partnerName, e.mode ?? 'SOLO');
    // Flat next to singerName because that is how every board card already reads the
    // singer; null means the patron never uploaded a photo, so the board shows initials.
    const singerAvatar = e.requestedBy?.avatar ?? null;
    const title = e.title ? cleanSongTitle(e.title) : e.title;
    const base = { ...e, title, tableLabel, singerName, singerAvatar };
    if (e.status === 'PLAYING') {
      return { ...base, eta: 'AHORA' };
    }
    if (e.status === 'PENDING') {
      const i = pendingIdx++;
      const minutes = Math.round((i + 1) * 4);
      return { ...base, eta: i === 0 ? 'SIGUIENTE' : `~${minutes} min` };
    }
    return { ...base, eta: '' };
  });
}

// P1 TV Board Playback Failure Auto-Skip — triggered securely by the TV board
// using a signed board token (or staff login), skipping the broken video,
// caching it as unplayable, and auto-advancing to the next song.
const reportErrorSchema = z.object({
  queueEntryId: z.string(),
  errorCode: z.number().int(),
});

queueRouter.post(
  '/:tenantId/report-playback-error',
  requireBoardAccess,
  async (req, res) => {
    const { queueEntryId, errorCode } = req.body;
    const venueId = req.tenantId!;

    const entry = await prisma.queueEntry.findUnique({ where: { id: queueEntryId } });
    if (!entry || entry.venueId !== venueId) return res.status(404).json({ error: 'Queue entry not found' });
    if (entry.status !== 'PLAYING') return res.status(400).json({ error: 'Entry is not currently playing' });

    // 1. Silently blacklist this broken video ID in Redis (per-tenant key)
    await cache(venueId).set(
      RedisKeys.ytPlayable(entry.youtubeVideoId),
      JSON.stringify({ playable: false, reason: 'not_embeddable' }),
      'EX',
      60 * 60 * 24 * 7, // 7 days
    );

    // 2. Seamless Fallback: Search for another working karaoke version of THAT SAME song
    const alternative = await findAlternativeKaraoke(entry.title, [entry.youtubeVideoId]);

    if (alternative) {
      console.info(`[queue] Seamless fallback found for "${entry.title}": ${entry.youtubeVideoId} -> ${alternative.youtubeVideoId}`);
      const updated = await prisma.queueEntry.update({
        where: { id: queueEntryId },
        data: {
          youtubeVideoId: alternative.youtubeVideoId,
          title: entry.title,
        },
      });

      getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { updated, fallback: true });
      return res.json({ fallbackFound: true, newYoutubeVideoId: alternative.youtubeVideoId, entry: updated });
    }

    // 3. If no alternative could be found, skip cleanly to the next performer
    console.warn(`[queue] No fallback found for "${entry.title}", skipping entry ${queueEntryId}`);
    const skipped = await prisma.queueEntry.update({
      where: { id: queueEntryId },
      data: { status: 'SKIPPED' },
    });

    const engine = new QueueEngine(venueId);
    await engine.onSongCompleted(entry.tableId);
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_SKIP, { queueEntryId, errorCode });

    const next = await advanceVenue(venueId, engine, { auto: true });
    return res.json({ fallbackFound: false, skipped, next });
  },
);

// Unauthenticated on purpose — meant for a bar's own TV/tablet display, which
// has no login session. Only exposes what a QR code on the table already
// reveals to any patron in the venue (song titles + table labels, no PII),
// same as the /:tenantId/board route below already does for any logged-in patron.
// `voting` carries the live crowd tally for the performance currently open
// for votes, so the board can show the meter without a socket.
// What the guest app needs to say when songs are on hold. Read-only, unlike
// /board, which starts songs.
queueRouter.get('/tonight', async (req, res) => {
  const venueId = await resolveBoardTenant(req.query.venue as string | undefined);
  if (!venueId) return res.status(404).json({ error: 'Venue not found' });
  return res.json({ mode: (await screenModeFor(venueId)).mode });
});

queueRouter.get(
  '/board',
  async (req, res) => {
    const venueId = await resolveBoardTenant(req.query.venue as string | undefined);
    if (!venueId) return res.status(404).json({ error: 'Venue not found' });

    // 1. A song the board stopped reporting on still gets its ballot.
    await closeStalePlaying(venueId);

    // 2. If no song is playing right now but there are pending songs, auto start
    // the first one — except while a ballot is open, which is the point of the gap
    // between songs.
    const currentlyPlaying = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PLAYING' },
    });
    if (!currentlyPlaying) {
      const hasPending = await prisma.queueEntry.findFirst({
        where: { venueId, status: 'PENDING' },
      });
      if (hasPending) {
        await advanceVenue(venueId, new QueueEngine(venueId), { holdForVotes: true });
      }
    }

    // One screen serves the whole room, so the board's QR is the front door and not
    // a seat: no table token, no per-table PIN. The printed per-table QRs (see
    // POST /venues/:id/tables) are what put a patron straight at their own table.
    const venueSlug = (await prisma.venue.findUnique({ where: { id: venueId }, select: { slug: true } }))?.slug;
    const joinUrl = `${env.publicAppUrl}/app?slug=${encodeURIComponent(venueSlug ?? venueId)}`;

    // A venue with no table at all could not take an order, so keep one on hand.
    if (!(await prisma.table.findFirst({ where: { venueId }, select: { id: true } }))) {
      await prisma.table.create({
        data: {
          venueId,
          label: 'Escenario / General',
          pin: String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0'),
          qrToken: randomBytes(16).toString('hex'),
        },
      });
    }

    let qrImageDataUrl: string | null = null;
    try {
      qrImageDataUrl = await generateQrDataUrl(joinUrl);
    } catch {
      // Graceful fallback
    }

    const [entries, open, fullVenue] = await Promise.all([
      prisma.queueEntry.findMany({
        where: { venueId, status: { in: ['PENDING', 'PLAYING'] } },
        orderBy: { position: 'asc' },
        include: {
          table: { select: { label: true } },
          requestedBy: { select: { displayName: true, avatar: true } },
        },
      }),
      findOpenPerformance(venueId),
      prisma.venue.findUnique({ where: { id: venueId }, select: { name: true, slug: true, logoUrl: true } }),
    ]);
    const voting = open
      ? {
          queueEntryId: open.id,
          title: open.title,
          tableId: open.tableId,
          tableLabel: (open as any).table?.label || 'Mesa Desconocida',
          singerName: withStageName(open).singerName,
          // A battle ballot has two sides; everything else leaves this out.
          sides: isBattle(open) ? [withStageName(open).leadName, open.partnerName] : undefined,
          singerAvatar: (open as any).requestedBy?.avatar ?? null,
          closesAt: open.votingClosesAt,
          tally: await getTally(open.id),
        }
      : null;

    return res.json({
      mode: (await screenModeFor(venueId)).mode,
      venueName: fullVenue?.name,
      venueSlug: fullVenue?.slug,
      logoUrl: fullVenue?.logoUrl,
      entries: attachEtas(entries),
      voting,
      qrImageDataUrl,
      joinUrl,
      // Lets the screen advance its own queue without a staff login.
      boardToken: signBoardToken(venueId),
    });
  },
);

// Public unauthenticated per-tenant board — the TV board and the mobile
// board resolve the tenant from the URL param (`:tenantId`); no caller is
// authenticated, so cross-tenant access is impossible by construction.
queueRouter.get(
  '/:tenantId/board',
  async (req, res) => {
    const venueId = await resolveBoardTenant(req.params.tenantId);
    if (!venueId) return res.status(404).json({ error: 'Venue not found' });

    // 1. A song the board stopped reporting on still gets its ballot.
    await closeStalePlaying(venueId);

    // 2. If no song is playing right now but there are pending songs, auto start
    // the first one — except while a ballot is open, which is the point of the gap
    // between songs.
    const currentlyPlaying = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PLAYING' },
    });
    if (!currentlyPlaying) {
      const hasPending = await prisma.queueEntry.findFirst({
        where: { venueId, status: 'PENDING' },
      });
      if (hasPending) {
        await advanceVenue(venueId, new QueueEngine(venueId), { holdForVotes: true });
      }
    }

    // One screen serves the whole room, so the board's QR is the front door and not
    // a seat: no table token, no per-table PIN. The printed per-table QRs (see
    // POST /venues/:id/tables) are what put a patron straight at their own table.
    const venueSlug = (await prisma.venue.findUnique({ where: { id: venueId }, select: { slug: true } }))?.slug;
    const joinUrl = `${env.publicAppUrl}/app?slug=${encodeURIComponent(venueSlug ?? venueId)}`;

    // A venue with no table at all could not take an order, so keep one on hand.
    if (!(await prisma.table.findFirst({ where: { venueId }, select: { id: true } }))) {
      await prisma.table.create({
        data: {
          venueId,
          label: 'Escenario / General',
          pin: String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0'),
          qrToken: randomBytes(16).toString('hex'),
        },
      });
    }

    let qrImageDataUrl: string | null = null;
    try {
      qrImageDataUrl = await generateQrDataUrl(joinUrl);
    } catch {
      // Graceful fallback
    }

    const [entries, open, fullVenue] = await Promise.all([
      prisma.queueEntry.findMany({
        where: { venueId, status: { in: ['PENDING', 'PLAYING'] } },
        orderBy: { position: 'asc' },
        include: {
          table: { select: { label: true } },
          requestedBy: { select: { displayName: true, avatar: true } },
        },
      }),
      findOpenPerformance(venueId),
      prisma.venue.findUnique({ where: { id: venueId }, select: { name: true, slug: true, logoUrl: true } }),
    ]);
    const voting = open
      ? {
          queueEntryId: open.id,
          title: open.title,
          tableId: open.tableId,
          tableLabel: (open as any).table?.label || 'Mesa Desconocida',
          singerName: withStageName(open).singerName,
          // A battle ballot has two sides; everything else leaves this out.
          sides: isBattle(open) ? [withStageName(open).leadName, open.partnerName] : undefined,
          singerAvatar: (open as any).requestedBy?.avatar ?? null,
          closesAt: open.votingClosesAt,
          tally: await getTally(open.id),
        }
      : null;

    return res.json({
      mode: (await screenModeFor(venueId)).mode,
      venueName: fullVenue?.name,
      venueSlug: fullVenue?.slug,
      logoUrl: fullVenue?.logoUrl,
      entries: attachEtas(entries),
      voting,
      qrImageDataUrl,
      joinUrl,
      // Lets the screen advance its own queue without a staff login.
      boardToken: signBoardToken(venueId),
    });
  },
);

// 3.2 Live Queue Dashboard — venue staff advance to the next song per the
// density algorithm (3.3) and broadcast now-playing to every connected device.
//
// "Más cantadas hoy" for the patron search screen: the venue's own queue rows
// from the last 24h, aggregated by video. What the room actually asks for,
// never a canned shelf. Anonymous on purpose — it guides the next singer the
// same way the TV queue does, with no PII.
queueRouter.get(
  '/:tenantId/popular',
  optionalAuth,
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const venueId = req.tenantId!;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const rows = await prisma.queueEntry.groupBy({
      by: ['youtubeVideoId'],
      where: { venueId, createdAt: { gte: since } },
      _count: { _all: true },
      orderBy: { _count: { youtubeVideoId: 'desc' } },
      take: 20,
    });
    const popular = await Promise.all(
      rows.map(async (row) => {
        const latest = await prisma.queueEntry.findFirst({
          where: { venueId, youtubeVideoId: row.youtubeVideoId },
          orderBy: { createdAt: 'desc' },
          select: { title: true },
        });
        return { youtubeVideoId: row.youtubeVideoId, title: latest?.title ?? '', count: row._count._all };
      }),
    );
    const karaoke = await Promise.all(popular.map((song) => isKaraokeVideo(song.youtubeVideoId)));
    return res.json(popular.filter((song, i) => karaoke[i] && !isBannedMusic(song.title)).slice(0, 3));
  },
);

// Tenant scoping chain: requireAuth → tenantMiddleware → withTenantScope.
// tenantMiddleware resolves req.tenantId from the URL param (authoritative
// tenant id), and withTenantScope enforces that the caller's own venue
// (req.auth.venueId) is that tenant — unless the caller is SUPER_ADMIN, who
// is allowed to act on the explicitly requested tenant. Guests read the room's
// list too: the same titles are on the TV for the whole bar, so the queue is
// public by nature.
queueRouter.get(
  '/:tenantId',
  optionalAuth,
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const tenantId = req.tenantId!;
    const entries = await prisma.queueEntry.findMany({
      where: { venueId: tenantId, status: { in: ['PENDING', 'PLAYING'] } },
      orderBy: { position: 'asc' },
      include: {
        table: { select: { label: true } },
        requestedBy: { select: { displayName: true } },
      },
    });
    return res.json(attachEtas(entries));
  },
);

queueRouter.post(
  '/:tenantId/board-advance',
  requireBoardAccess,
  async (req, res) => {
    const venueId = req.tenantId!;

    const currentPlaying = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PLAYING' },
    });

    // The board's own token may only close a song that really started, so holding
    // the public board payload is not a licence to walk the queue skip-by-skip.
    if (currentPlaying && req.boardScreen) {
      const playedMs = currentPlaying.startedAt ? Date.now() - currentPlaying.startedAt.getTime() : 0;
      if (playedMs < 20_000) {
        return res.status(429).json({ error: 'La canción apenas empezó — espera un poco.' });
      }
    }

    if (currentPlaying) {
      const completed = await prisma.queueEntry.update({
        where: { id: currentPlaying.id },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      await new QueueEngine(venueId).onSongCompleted(currentPlaying.tableId);
      const votingClosesAt = await scheduleVoteClose(currentPlaying.id);
      getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { completed, votingClosesAt });
    }

    const engine = new QueueEngine(venueId);
    const next = await advanceVenue(venueId, engine, { holdForVotes: true });
    return res.json({ completed: currentPlaying?.id, next: next?.id });
  },
);

// The between-songs track. The board asks for it whenever the stage is dark with
// songs still waiting, so the room votes to music instead of to silence — and it
// stays the same track for the whole window, because the board re-reads this on
// every poll and a new id would reload the player.
//
// 204 means "no interlude": the lineup is empty and either nobody is waiting or
// YouTube has nothing embeddable for any of the curated tracks. The board then just shows the ballot.
queueRouter.get(
  '/:tenantId/interlude',
  requireBoardAccess,
  async (req, res) => {
    const venueId = req.tenantId!;

    // The staff's own lineup comes first, and plays through the last ballot of a
    // run too, when nobody is left waiting.
    const lineup = await lineupForTonight(venueId);
    const queued = currentTrack(lineup);
    if (queued) return res.json(boardTrack(lineup, queued));

    const waiting = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PENDING' },
      select: { id: true },
    });
    if (!waiting) return res.status(204).send();

    const track = await currentInterlude();
    return track ? res.json(track) : res.status(204).send();
  },
);

// 3.2 Live Queue Dashboard — venue staff advance to the next song per the
// density algorithm (3.3) and broadcast now-playing to every connected device.
queueRouter.post(
  '/:tenantId/advance',
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN'),
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const entry = await advanceVenue(req.tenantId!);
    return entry ? res.json(entry) : res.status(204).send();
  },
);

queueRouter.post(
  '/:tenantId/complete/:queueEntryId',
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'),
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const { queueEntryId } = req.params;
    const venueId = req.tenantId!;

    const found = await prisma.queueEntry.findUnique({ where: { id: queueEntryId } });
    if (!found || found.venueId !== venueId) return res.status(404).json({ error: 'Canción no encontrada en este bar.' });

    const entry = await prisma.queueEntry.update({
      where: { id: queueEntryId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    await new QueueEngine(venueId).onSongCompleted(entry.tableId);
    const votingClosesAt = await scheduleVoteClose(entry.id);
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { completed: entry, votingClosesAt });

    return res.json({ ...entry, votingClosesAt });
  },
);

// 3.1/3.2 Mobile-driven queue advance — the performer's own device marks
// their entry complete and immediately advances the queue, instead of
// requiring venue staff to click "Complete" + "Play next" for every
// performance. Staff keep the routes above for manual overrides (a no-show,
// a skip, etc.) but the common case no longer needs them at all.
queueRouter.post(
  '/:tenantId/finish/:queueEntryId',
  requireAuth,
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const { queueEntryId } = req.params;
    const venueId = req.tenantId!;

    const entry = await prisma.queueEntry.findUnique({ where: { id: queueEntryId } });

    if (!entry || entry.venueId !== venueId) return res.status(404).json({ error: 'Queue entry not found' });
    if (entry.requestedById !== req.auth!.userId && entry.partnerId !== req.auth!.userId) return res.status(403).json({ error: 'Not your performance' });
    if (entry.status !== 'PLAYING') return res.status(400).json({ error: 'This entry is not currently playing' });

    const completed = await prisma.queueEntry.update({
      where: { id: queueEntryId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    const engine = new QueueEngine(venueId);
    await engine.onSongCompleted(completed.tableId);
    const votingClosesAt = await scheduleVoteClose(completed.id);
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { completed, votingClosesAt });

    const next = await advanceVenue(venueId, engine, { holdForVotes: true });
    return res.json({ completed: { ...completed, votingClosesAt }, next });
  },
);

// A skipped performance never gets scored — no vote window is opened.
queueRouter.post(
  '/:tenantId/skip/:queueEntryId',
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'),
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const { queueEntryId } = req.params;
    const venueId = req.tenantId!;

    const found = await prisma.queueEntry.findUnique({ where: { id: queueEntryId } });
    if (!found || found.venueId !== venueId) return res.status(404).json({ error: 'Canción no encontrada en este bar.' });

    const entry = await prisma.queueEntry.update({
      where: { id: queueEntryId },
      data: { status: 'SKIPPED' },
    });

    await new QueueEngine(venueId).onSongCompleted(entry.tableId);
    // Skipping a song that had not sung yet has to pull it out of the rotation
    // too, or dequeueNext would still hand the stage to a row staff just removed.
    if (found.status === 'PENDING') await resyncQueue(venueId);
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_SKIP, { queueEntryId });

    return res.json(entry);
  },
);

// ---------------------------------------------------------------------------
// 3.2 Staff queue control — the venue panel edits La Lista from the bar.
//
// Patrons add their own requests through POST /queue above; everything here is
// the host's side of the same list: add a song for a table that has no phone,
// fix a title or swap the video, drag the running order, move a song to another
// table or another singer, and take a song out.
//
// Two invariants every route below keeps:
//   1. `position` in Postgres is contiguous 0..n-1 over the PENDING set, which
//      is what the board, the app and the ETAs all sort by.
//   2. The Redis density rotation is rebuilt from that order, because the stage
//      plays from Redis, not from `position` — without the rebuild a drag in the
//      panel would only look like it worked.
// ---------------------------------------------------------------------------

const staffQueueScope: RequestHandler[] = [
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'),
  tenantMiddleware,
  withTenantScope,
];

const VIDEO_ID = /^[\w-]{11}$/;

/** Accepts a bare 11-char id or any YouTube link a host would paste from the share sheet. */
function extractVideoId(input: string): string | null {
  const raw = input.trim();
  if (VIDEO_ID.test(raw)) return raw;
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    if (url.hostname === 'youtu.be') {
      const id = url.pathname.slice(1, 12);
      return VIDEO_ID.test(id) ? id : null;
    }
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(url.hostname)) return null;
    const param = url.searchParams.get('v');
    if (param && VIDEO_ID.test(param)) return param;
    const path = url.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{11})/);
    return path ? path[1] : null;
  } catch {
    return null;
  }
}

/**
 * Rewrites `position` to match the PENDING order and re-seeds the Redis
 * rotation from it. Returns the list in its final order.
 */
async function resyncQueue(venueId: string) {
  const ordered = await prisma.queueEntry.findMany({
    where: { venueId, status: 'PENDING' },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, position: true, tableId: true },
  });

  const writes = ordered
    .map((entry, index) =>
      entry.position === index ? null : prisma.queueEntry.update({ where: { id: entry.id }, data: { position: index } }),
    )
    .filter((w): w is NonNullable<typeof w> => w !== null);
  if (writes.length) await prisma.$transaction(writes);

  const playing = await prisma.queueEntry.findFirst({
    where: { venueId, status: 'PLAYING' },
    orderBy: { startedAt: 'asc' },
    select: { tableId: true },
  });
  await new QueueEngine(venueId).rebuild(ordered, playing?.tableId ?? null);

  return ordered.map((entry, index) => ({ ...entry, position: index }));
}

/** Staff name a singer who has no login: reuse tonight's row, else mint a patron. */
type SingerResult = { ok: true; userId: string } | { ok: false; error: string };

async function resolveSinger(venueId: string, input: { userId?: string; singerName?: string }): Promise<SingerResult> {
  if (input.userId) {
    const known = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
    if (!known) return { ok: false, error: 'Ese cantante no existe. Elígelo de la lista o escribe el nombre.' };
    return { ok: true, userId: known.id };
  }

  const name = (input.singerName || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: 'Falta el nombre del cantante.' };
  const repeat = await prisma.user.findFirst({
    where: { displayName: { equals: name, mode: 'insensitive' }, queueEntries: { some: { venueId } } },
    select: { id: true },
  });
  if (repeat) return { ok: true, userId: repeat.id };
  const fresh = await prisma.user.create({ data: { displayName: name, role: 'PATRON' } });
  return { ok: true, userId: fresh.id };
}

/** Tables resolve by id or label ("Mesa 5"), scoped to the caller's venue. */
async function resolveTable(venueId: string, ref: string) {
  const byId = await prisma.table.findUnique({ where: { id: ref } });
  if (byId && byId.venueId === venueId) return byId;
  return prisma.table.findFirst({
    where: {
      venueId,
      OR: [
        { label: { equals: ref, mode: 'insensitive' } },
        { label: { equals: `Mesa ${ref}`, mode: 'insensitive' } },
      ],
    },
  });
}

/** A queued song the caller's venue owns, or null — never leak other tenants' ids. */
async function loadEntry(venueId: string, queueEntryId: string) {
  const entry = await prisma.queueEntry.findUnique({
    where: { id: queueEntryId },
    include: { table: { select: { label: true } }, requestedBy: { select: { displayName: true } } },
  });
  return entry && entry.venueId === venueId ? entry : null;
}

// Everything the editor renders in one round trip: the list, the tables to
// assign to, and who is already singing tonight.
// Tonight's TV: karaoke or billboard, and the staff's one-night override.
queueRouter.get('/:tenantId/mode', ...staffQueueScope, async (req, res) =>
  res.json(await screenModeFor(req.tenantId!)),
);

queueRouter.put('/:tenantId/mode', ...staffQueueScope, async (req, res) => {
  const mode = req.body?.mode;
  if (mode !== null && mode !== 'karaoke' && mode !== 'billboard') {
    return res.status(400).json({ error: 'Modo no válido' });
  }
  await setScreenMode(req.tenantId!, mode);
  return res.json(await screenModeFor(req.tenantId!));
});

queueRouter.get('/:tenantId/manage', ...staffQueueScope, async (req, res) => {
  const venueId = req.tenantId!;
  const since = new Date(Date.now() - 12 * 60 * 60 * 1000);
  const night = showNight(venueClock().day);

  const [entries, tables, singerRows, reserved] = await Promise.all([
    prisma.queueEntry.findMany({
      where: { venueId, status: { in: ['PENDING', 'PLAYING'] } },
      orderBy: { position: 'asc' },
      include: { table: { select: { label: true } }, requestedBy: { select: { displayName: true } } },
    }),
    prisma.table.findMany({
      where: { venueId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, label: true },
    }),
    prisma.queueEntry.groupBy({
      by: ['requestedById'],
      where: { venueId, requestedById: { not: null }, createdAt: { gte: since } },
      _count: { _all: true },
    }),
    // Tonight's holds from the 3D scene, so staff can see which tables are apartadas.
    prisma.reservation.groupBy({
      by: ['tableId'],
      where: { venueId, slot: night, status: { not: 'CANCELLED' } },
      _count: { _all: true },
    }),
  ]);

  const singers = await Promise.all(
    singerRows
      .filter((row): row is typeof row & { requestedById: string } => !!row.requestedById)
      .map(async (row) => {
      const [user, pending] = await Promise.all([
        prisma.user.findUnique({ where: { id: row.requestedById }, select: { displayName: true, phone: true } }),
        prisma.queueEntry.count({ where: { venueId, requestedById: row.requestedById, status: 'PENDING' } }),
      ]);
      return { id: row.requestedById, displayName: user?.displayName ?? 'Cantante', songs: row._count, pending };
    }),
  );
  singers.sort((a, b) => b.pending - a.pending || a.displayName.localeCompare(b.displayName));

  const pendingCount = new Map<string, number>();
  for (const entry of entries) {
    if (entry.status === 'PENDING') pendingCount.set(entry.tableId, (pendingCount.get(entry.tableId) ?? 0) + 1);
  }

  const reservedById = new Map(reserved.map((r) => [r.tableId, r._count._all]));

  return res.json({
    entries: attachEtas(entries),
    tables: tables.map((t) => ({
      ...t,
      pending: pendingCount.get(t.id) ?? 0,
      reservedTonight: reservedById.get(t.id) ?? 0,
    })),
    singers,
  });
});

// Staff add a song for a table — the walk-up case: someone at the bar asks the
// host to put them in, so there is no patron session behind the request.
const addSchema = z.object({
  tableId: z.string().min(1),
  video: z.string().min(6),
  title: z.string().min(1),
  mode: z.enum(['SOLO', 'DUO', 'BATTLE']).default('SOLO'),
  singerName: z.string().max(40).optional(),
  userId: z.string().optional(),
  head: z.boolean().default(false),
});

queueRouter.post('/:tenantId/entries', ...staffQueueScope, async (req, res) => {
  const venueId = req.tenantId!;
  const parsed = addSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { tableId: tableRef, video, title, mode, head } = parsed.data;

  const youtubeVideoId = extractVideoId(video);
  if (!youtubeVideoId) return res.status(400).json({ error: 'Ese enlace de YouTube no tiene un video válido.' });

  const table = await resolveTable(venueId, tableRef);
  if (!table) return res.status(404).json({ error: 'Mesa no encontrada en este bar.' });

  const singer = await resolveSinger(venueId, parsed.data);
  if (!singer.ok) return res.status(400).json({ error: singer.error });

  // Same stage check the patron route runs: the board plays the official
  // embed, so an unembeddable video would be dead air. Staff may still queue a
  // song that is on the 30-minute repeat cooldown — that rule is for patrons.
  try {
    const verdict = (await checkPlayability([youtubeVideoId]))[youtubeVideoId];
    if (!verdict.playable) {
      return res.status(422).json({ error: PLAYABILITY_MESSAGE[verdict.reason], reason: verdict.reason });
    }
  } catch (err) {
    if (!(err instanceof YoutubeUnavailableError)) throw err;
    console.warn('[queue/staff] could not verify playability, allowing', youtubeVideoId, err.message);
  }

  if (await isBannedVideo(youtubeVideoId, title)) return res.status(422).json({ error: BANNED_MUSIC_MESSAGE });
  if (!(await isKaraokeVideo(youtubeVideoId))) return res.status(422).json({ error: NOT_KARAOKE_MESSAGE });

  // `head` sorts ahead of everything queued: the lowest position minus one.
  // resyncQueue() turns that into a clean 0..n-1 right after.
  const top = await prisma.queueEntry.findFirst({
    where: { venueId, status: 'PENDING' },
    orderBy: { position: 'asc' },
    select: { position: true },
  });
  const position = head ? Math.max(-1, (top?.position ?? 0) - 1) : await prisma.queueEntry.count({ where: { venueId, status: 'PENDING' } });

  const entry = await prisma.queueEntry.create({
    data: { venueId, tableId: table.id, requestedById: singer.userId, youtubeVideoId, title: cleanSongTitle(title), mode, position },
  });

  await cache(venueId).set(`venue:${venueId}:cooldown:${youtubeVideoId}`, '1', 'EX', 1800);
  await resyncQueue(venueId);
  getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { added: entry });

  // Answer with the row as it sits after the renumber, so a head insert reports
  // position 0 rather than the sort key it was created with.
  const settled = await prisma.queueEntry.findUnique({ where: { id: entry.id } });
  return res.status(201).json(settled ?? entry);
});

// Fix a title, swap the video (a wrong or dead track), change the mode, or
// re-credit the singer — the running song included, since the board re-reads
// the entry on every poll and rebuilds its embed from youtubeVideoId.
const editSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  video: z.string().min(6).optional(),
  mode: z.enum(['SOLO', 'DUO', 'BATTLE']).optional(),
  singerName: z.string().max(40).optional(),
  userId: z.string().optional(),
});

queueRouter.patch('/:tenantId/entries/:queueEntryId', ...staffQueueScope, async (req, res) => {
  const venueId = req.tenantId!;
  const parsed = editSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  if (!Object.keys(parsed.data).length) return res.status(400).json({ error: 'Nada que guardar.' });

  const entry = await loadEntry(venueId, req.params.queueEntryId);
  if (!entry) return res.status(404).json({ error: 'Canción no encontrada en este bar.' });

  const data: Record<string, unknown> = {};
  if (isBannedMusic(parsed.data.title)) return res.status(422).json({ error: BANNED_MUSIC_MESSAGE });
  if (parsed.data.title) data.title = cleanSongTitle(parsed.data.title);
  if (parsed.data.mode) data.mode = parsed.data.mode;
  if (parsed.data.mode === 'SOLO') Object.assign(data, { partnerId: null, partnerName: null });

  if (parsed.data.video) {
    const youtubeVideoId = extractVideoId(parsed.data.video);
    if (!youtubeVideoId) return res.status(400).json({ error: 'Ese enlace de YouTube no tiene un video válido.' });
    if (youtubeVideoId !== entry.youtubeVideoId) {
      try {
        const verdict = (await checkPlayability([youtubeVideoId]))[youtubeVideoId];
        if (!verdict.playable) {
          return res.status(422).json({ error: PLAYABILITY_MESSAGE[verdict.reason], reason: verdict.reason });
        }
      } catch (err) {
        if (!(err instanceof YoutubeUnavailableError)) throw err;
      }
      if (await isBannedVideo(youtubeVideoId)) return res.status(422).json({ error: BANNED_MUSIC_MESSAGE });
      if (!(await isKaraokeVideo(youtubeVideoId))) return res.status(422).json({ error: NOT_KARAOKE_MESSAGE });
      data.youtubeVideoId = youtubeVideoId;
    }
  }

  if (parsed.data.userId || parsed.data.singerName) {
    const singer = await resolveSinger(venueId, parsed.data);
    if (!singer.ok) return res.status(400).json({ error: singer.error });
    data.requestedById = singer.userId;
  }

  const updated = await prisma.queueEntry.update({
    where: { id: entry.id },
    data,
    include: { table: { select: { label: true } }, requestedBy: { select: { displayName: true } } },
  });

  const room = getIo().to(venueRoom(venueId));
  room.emit(SocketEvent.QUEUE_STATE, { updated });
  if (updated.status === 'PLAYING') room.emit(SocketEvent.NOW_PLAYING, updated);
  return res.json(updated);
});

// Drag-and-drop: the panel sends the pending ids in the order on screen.
// Anything queued between the render and the drop keeps its relative place
// behind them, so a patron joining the list mid-drag is not overwritten.
const reorderSchema = z.object({ order: z.array(z.string()).min(1).max(500) });

queueRouter.post('/:tenantId/reorder', ...staffQueueScope, async (req, res) => {
  const venueId = req.tenantId!;
  const parsed = reorderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const pending = await prisma.queueEntry.findMany({
    where: { venueId, status: 'PENDING' },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, position: true },
  });
  const byId = new Map(pending.map((e) => [e.id, e]));
  const wanted = parsed.data.order.filter((id, index) => byId.has(id) && parsed.data.order.indexOf(id) === index);
  if (!wanted.length) return res.status(400).json({ error: 'Ninguna de esas canciones está en la lista.' });

  const leftovers = pending.filter((e) => !wanted.includes(e.id)).map((e) => e.id);
  const finalOrder = [...wanted, ...leftovers];

  await prisma.$transaction(
    finalOrder
      .map((id, index) =>
        byId.get(id)!.position === index ? null : prisma.queueEntry.update({ where: { id }, data: { position: index } }),
      )
      .filter((w): w is NonNullable<typeof w> => w !== null),
  );
  // resync flattens to 0..n-1 (dropping rows that finished mid-drag) and
  // rewrites the Redis rotation to match what the host just arranged.
  const order = await resyncQueue(venueId);

  getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { reordered: order.map((e) => e.id) });
  return res.json({ order });
});

// Move a queued song to another table and/or another singer.
const assignSchema = z.object({
  queueEntryId: z.string(),
  tableId: z.string().optional(),
  userId: z.string().optional(),
  singerName: z.string().max(40).optional(),
});

queueRouter.post('/:tenantId/assign', ...staffQueueScope, async (req, res) => {
  const venueId = req.tenantId!;
  const parsed = assignSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { queueEntryId, tableId: tableRef } = parsed.data;
  if (!tableRef && !parsed.data.userId && !parsed.data.singerName) {
    return res.status(400).json({ error: 'Di a qué mesa o cantante la mueves.' });
  }

  const entry = await loadEntry(venueId, queueEntryId);
  if (!entry) return res.status(404).json({ error: 'Canción no encontrada en este bar.' });
  if (entry.status === 'PLAYING') {
    return res.status(409).json({ error: 'Está sonando ahora mismo. Complétala o sáltala primero.' });
  }
  if (entry.status !== 'PENDING') return res.status(409).json({ error: 'Esa canción ya salió de la lista.' });

  const data: Record<string, unknown> = {};
  if (tableRef) {
    const table = await resolveTable(venueId, tableRef);
    if (!table) return res.status(404).json({ error: 'Mesa no encontrada en este bar.' });
    if (table.id !== entry.tableId) data.tableId = table.id;
  }
  if (parsed.data.userId || parsed.data.singerName) {
    const singer = await resolveSinger(venueId, parsed.data);
    if (!singer.ok) return res.status(400).json({ error: singer.error });
    if (singer.userId !== entry.requestedById) data.requestedById = singer.userId;
  }
  if (!Object.keys(data).length) return res.json({ ...entry, unchanged: true });

  const updated = await prisma.queueEntry.update({
    where: { id: entry.id },
    data,
    include: { table: { select: { label: true } }, requestedBy: { select: { displayName: true } } },
  });

  // A new table means a new slot in the density rotation.
  await resyncQueue(venueId);
  getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { updated });
  return res.json(updated);
});

// Take a song out of the list. Kept as a row (status SKIPPED) rather than
// deleted, so the night's history and the vote maths stay honest.
queueRouter.delete('/:tenantId/entries/:queueEntryId', ...staffQueueScope, async (req, res) => {
  const venueId = req.tenantId!;

  const entry = await loadEntry(venueId, req.params.queueEntryId);
  if (!entry) return res.status(404).json({ error: 'Canción no encontrada en este bar.' });
  if (entry.status === 'PLAYING') return res.status(409).json({ error: 'Está sonando ahora mismo — usa Saltar.' });
  if (entry.status !== 'PENDING') return res.json(entry);

  const removed = await prisma.queueEntry.update({ where: { id: entry.id }, data: { status: 'SKIPPED' } });
  await resyncQueue(venueId);
  getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_SKIP, { queueEntryId: entry.id, removed: true });

  return res.json(removed);
});
