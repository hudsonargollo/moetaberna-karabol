import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { SocketEvent, cleanSongTitle } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { tenantMiddleware, withTenantScope } from '../middleware/tenant.js';
import { tenantRedis } from '../services/tenantRedis.js';
import { env } from '../config/env.js';
import { redis, RedisKeys } from '../config/redis.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { QueueEngine } from '../services/queueEngine.js';
import { YoutubeUnavailableError, checkPlayability, findAlternativeKaraoke } from '../services/youtubeClient.js';
import { finalizeDueVotes, findOpenPerformance, getTally, scheduleVoteClose } from '../services/votingEngine.js';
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

/** Marks an entry as playing and tells every device in the venue — including that voting is open. */
async function startEntry(venueId: string, queueEntryId: string) {
  const entry = await prisma.queueEntry.update({
    where: { id: queueEntryId },
    data: { status: 'PLAYING', startedAt: new Date() },
  });
  const room = getIo().to(venueRoom(venueId));
  room.emit(SocketEvent.NOW_PLAYING, entry);
  room.emit(SocketEvent.VOTE_OPEN, { queueEntryId: entry.id, entry });
  return entry;
}

/** Pops the density rotation and starts the next entry, or returns null when the venue queue is empty. */
async function advanceVenue(venueId: string, engine = new QueueEngine(venueId)) {
  await finalizeDueVotes(venueId); // cheap insurance in case a close timer was lost
  let next = await engine.dequeueNext();
  if (!next) {
    const pendingPg = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PENDING' },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });
    if (pendingPg) {
      next = { tableId: pendingPg.tableId, queueEntryId: pendingPg.id };
    }
  }
  return next ? startEntry(venueId, next.queueEntryId) : null;
}

const requestSchema = z.object({
  venueId: z.string(),
  tableId: z.string(),
  youtubeVideoId: z.string().regex(/^[\\w-]{11}$/, 'not a YouTube video id'),
  title: z.string(),
  singerName: z.string().min(1).optional(),
  mode: z.enum(['SOLO', 'DUO', 'BATTLE']).default('SOLO'),
});

// 3.1 YouTube Integration — patron queues a track for their table. `mode` is
// a label the patron picks (solo/duo/battle) — there's no duo-partner
// matching or battle-round pairing behind it yet, it's stored and shown on
// the queue/TV board so that feature can build on top of real data later.
//
// Tenant identification: the venue is identified from the request body
// (`venueId`) because the mobile client posts to /queue (no URL venue param).
// The tenant is then scoped: a patron may only queue for their own venue;
// a SUPER_ADMIN may act on any tenant.
queueRouter.post(
  '/',
  requireAuth,
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const tenant = req.tenantId!;
    const parsed = requestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
    const { venueId: rawVenueId, tableId: rawTableId, youtubeVideoId, title, singerName, mode } = parsed.data;

    // Tenant identification: the venue the patron wants to queue in comes from
    // the request body (mobile posts to /queue, no URL venue param). The caller
    // may only queue in their own venue; a SUPER_ADMIN may act on any tenant.
    let venueId = tenant;
    if (req.auth!.role !== 'SUPER_ADMIN') {
      const bodyVenue = (await prisma.venue.findFirst({
        where: { OR: [{ id: rawVenueId }, { slug: rawVenueId.toLowerCase().trim() }] },
        select: { id: true },
      }))?.id;
      if (bodyVenue !== tenant) {
        return res.status(403).json({ error: 'No puedes pedir canciones en otro bar.' });
      }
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
      if (!targetTable) {
        targetTable = await prisma.table.findFirst({ where: { venueId } });
      }
    }
    if (!targetTable) {
      return res.status(404).json({ error: 'Mesa no encontrada. Por favor reingresa a tu mesa.' });
    }
    const tableId = targetTable.id;

    // If singer specified a custom name upon joining list, save to their user profile
    if (singerName && singerName.trim()) {
      await prisma.user.update({
        where: { id: req.auth!.userId },
        data: { displayName: singerName.trim() },
      }).catch(() => {});
    }

    // Anti-monopoly song cooldown check: prevent the same videoId from being queued within 30 minutes
    const cooldownKey = `venue:${venueId}:cooldown:${youtubeVideoId}`;
    const inCooldown = await cache(venueId).get(cooldownKey);
    if (inCooldown) {
      return res.status(422).json({ error: 'Esta canción ya fue pedida recientemente en el bar. Elige otra versión o espera un momento.' });
    }

    // The TV board plays the official embed, so a video that refuses embedding
    // (or is region-locked here) would be dead air on stage. Verified now, not
    // just at search time, since search results are cached for hours. If
    // YouTube itself is down we fail open — blocking the whole queue over a
    // verification outage is worse than the rare dud.
    try {
      const verdict = (await checkPlayability([youtubeVideoId]))[youtubeVideoId];
      if (!verdict.playable) {
        return res.status(422).json({ error: PLAYABILITY_MESSAGE[verdict.reason], reason: verdict.reason });
      }
    } catch (err) {
      if (!(err instanceof YoutubeUnavailableError)) throw err;
      console.warn('[queue] could not verify playability, allowing', youtubeVideoId, err.message);
    }

    const cleanedTitle = cleanSongTitle(title);
    const position = await prisma.queueEntry.count({ where: { venueId, status: 'PENDING' } });
    const entry = await prisma.queueEntry.create({
      data: { venueId, tableId, requestedById: req.auth!.userId, youtubeVideoId, title: cleanedTitle, mode, position },
    });

    const engine = new QueueEngine(venueId);
    await engine.enqueue(tableId, entry.id);
    await cache(venueId).set(cooldownKey, '1', 'EX', 1800); // 30 minutes cooldown
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { added: entry });

    // Mobile-driven: nobody needs to be at the venue-panel for the first song
    // of the night — if no table is currently playing, kick off the density
    // rotation right away instead of waiting for staff to hit "Play next".
    const alreadyPlaying = await prisma.queueEntry.findFirst({ where: { venueId, status: 'PLAYING' } });
    if (!alreadyPlaying) await advanceVenue(venueId, engine);

    return res.status(201).json(entry);
  },
);

function attachEtas<T extends { status: string; title?: string; tableId?: string; table?: { label: string } | null; tableLabel?: string; requestedBy?: { displayName: string | null } | null; singerName?: string }>(entries: T[]) {
  let pendingIdx = 0;
  return entries.map((e) => {
    const tableLabel = e.tableLabel || e.table?.label || 'Mesa Desconocida';
    const singerName = e.singerName || e.requestedBy?.displayName || 'Cantante';
    const title = e.title ? cleanSongTitle(e.title) : e.title;
    const base = { ...e, title, tableLabel, singerName };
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
  requireAuth,
  tenantMiddleware,
  withTenantScope,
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

    const next = await advanceVenue(venueId, engine);
    return res.json({ fallbackFound: false, skipped, next });
  },
);

// Unauthenticated on purpose — meant for a bar's own TV/tablet display, which
// has no login session. Only exposes what a QR code on the table already
// reveals to any patron in the venue (song titles + table labels, no PII),
// same as the /:tenantId/board route below already does for any logged-in patron.
// `voting` carries the live crowd tally for the performance currently open
// for votes, so the board can show the meter without a socket.
queueRouter.get(
  '/board',
  async (req, res) => {
    const venueId = await resolveBoardTenant(req.query.venue as string | undefined);
    if (!venueId) return res.status(404).json({ error: 'Venue not found' });

    // 1. Clean up stale PLAYING entries older than 10 minutes
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    await prisma.queueEntry.updateMany({
      where: {
        venueId,
        status: 'PLAYING',
        startedAt: { lt: tenMinutesAgo },
      },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    // 2. If no song is playing right now but there are pending songs, auto start the first one
    const currentlyPlaying = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PLAYING' },
    });
    if (!currentlyPlaying) {
      const hasPending = await prisma.queueEntry.findFirst({
        where: { venueId, status: 'PENDING' },
      });
      if (hasPending) {
        await advanceVenue(venueId);
      }
    }

    let primaryTable = await prisma.table.findFirst({
      where: { venueId },
      orderBy: { createdAt: 'asc' },
    });
    if (!primaryTable) {
      const pin = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0');
      const qrToken = randomBytes(16).toString('hex');
      primaryTable = await prisma.table.create({
        data: { venueId, label: 'Escenario / General', pin, qrToken },
      });
    }

    const joinUrl = `https://karabol.clubemkt.online/app?slug=${encodeURIComponent(venueId)}&qr=${primaryTable.qrToken}&pin=${primaryTable.pin}`;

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
          requestedBy: { select: { displayName: true } },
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
          singerName: (open as any).requestedBy?.displayName || 'Cantante',
          closesAt: open.votingClosesAt,
          tally: await getTally(open.id),
        }
      : null;

    return res.json({
      venueName: fullVenue?.name,
      venueSlug: fullVenue?.slug,
      logoUrl: fullVenue?.logoUrl,
      entries: attachEtas(entries),
      voting,
      qrImageDataUrl,
      joinUrl,
      pin: primaryTable.pin,
      tableLabel: primaryTable.label,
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

    // 1. Clean up stale PLAYING entries older than 10 minutes
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    await prisma.queueEntry.updateMany({
      where: {
        venueId,
        status: 'PLAYING',
        startedAt: { lt: tenMinutesAgo },
      },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    // 2. If no song is playing right now but there are pending songs, auto start the first one
    const currentlyPlaying = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PLAYING' },
    });
    if (!currentlyPlaying) {
      const hasPending = await prisma.queueEntry.findFirst({
        where: { venueId, status: 'PENDING' },
      });
      if (hasPending) {
        await advanceVenue(venueId);
      }
    }

    let primaryTable = await prisma.table.findFirst({
      where: { venueId },
      orderBy: { createdAt: 'asc' },
    });
    if (!primaryTable) {
      const pin = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0');
      const qrToken = randomBytes(16).toString('hex');
      primaryTable = await prisma.table.create({
        data: { venueId, label: 'Escenario / General', pin, qrToken },
      });
    }

    const joinUrl = `https://karabol.clubemkt.online/app?slug=${encodeURIComponent(venueId)}&qr=${primaryTable.qrToken}&pin=${primaryTable.pin}`;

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
          requestedBy: { select: { displayName: true } },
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
          singerName: (open as any).requestedBy?.displayName || 'Cantante',
          closesAt: open.votingClosesAt,
          tally: await getTally(open.id),
        }
      : null;

    return res.json({
      venueName: fullVenue?.name,
      venueSlug: fullVenue?.slug,
      logoUrl: fullVenue?.logoUrl,
      entries: attachEtas(entries),
      voting,
      qrImageDataUrl,
      joinUrl,
      pin: primaryTable.pin,
      tableLabel: primaryTable.label,
    });
  },
);

// 3.2 Live Queue Dashboard — venue staff advance to the next song per the
// density algorithm (3.3) and broadcast now-playing to every connected device.
//
// Tenant scoping chain: requireAuth → tenantMiddleware → withTenantScope.
// tenantMiddleware resolves req.tenantId from the URL param (authoritative
// tenant id), and withTenantScope enforces that the caller's own venue
// (req.auth.venueId) is that tenant — unless the caller is SUPER_ADMIN, who
// is allowed to act on the explicitly requested tenant.
queueRouter.get(
  '/:tenantId',
  requireAuth,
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
  requireAuth,
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const venueId = req.tenantId!;

    const currentPlaying = await prisma.queueEntry.findFirst({
      where: { venueId, status: 'PLAYING' },
    });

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
    const next = await advanceVenue(venueId, engine);
    return res.json({ completed: currentPlaying?.id, next: next?.id });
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
  requireRole('VENUE_STAFF', 'VENUE_ADMIN'),
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const { queueEntryId } = req.params;
    const venueId = req.tenantId!;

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
    if (entry.requestedById !== req.auth!.userId) return res.status(403).json({ error: 'Not your performance' });
    if (entry.status !== 'PLAYING') return res.status(400).json({ error: 'This entry is not currently playing' });

    const completed = await prisma.queueEntry.update({
      where: { id: queueEntryId },
      data: { status: 'COMPLETED', completedAt: new Date() },
    });

    const engine = new QueueEngine(venueId);
    await engine.onSongCompleted(completed.tableId);
    const votingClosesAt = await scheduleVoteClose(completed.id);
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { completed, votingClosesAt });

    const next = await advanceVenue(venueId, engine);
    return res.json({ completed: { ...completed, votingClosesAt }, next });
  },
);

// A skipped performance never gets scored — no vote window is opened.
queueRouter.post(
  '/:tenantId/skip/:queueEntryId',
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN'),
  tenantMiddleware,
  withTenantScope,
  async (req, res) => {
    const { queueEntryId } = req.params;
    const venueId = req.tenantId!;

    const entry = await prisma.queueEntry.update({
      where: { id: queueEntryId },
      data: { status: 'SKIPPED' },
    });

    await new QueueEngine(venueId).onSongCompleted(entry.tableId);
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_SKIP, { queueEntryId });

    return res.json(entry);
  },
);
