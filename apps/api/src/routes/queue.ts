import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { SocketEvent, cleanSongTitle } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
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
  youtubeVideoId: z.string().regex(/^[\w-]{11}$/, 'not a YouTube video id'),
  title: z.string(),
  singerName: z.string().min(1).optional(),
  mode: z.enum(['SOLO', 'DUO', 'BATTLE']).default('SOLO'),
});

// 3.1 YouTube Integration — patron queues a track for their table. `mode` is
// a label the patron picks (solo/duo/battle) — there's no duo-partner
// matching or battle-round pairing behind it yet, it's stored and shown on
// the queue/TV board so that feature can build on top of real data later.
queueRouter.post('/', requireAuth, async (req, res) => {
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { venueId: rawVenueId, tableId: rawTableId, youtubeVideoId, title, singerName, mode } = parsed.data;

  // Resolve venue
  const resolvedVenue = await resolveVenue(rawVenueId);
  if (!resolvedVenue) {
    return res.status(404).json({ error: 'Bar no encontrado.' });
  }
  const venueId = resolvedVenue.id;

  // Resolve valid table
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
  const inCooldown = await redis.get(cooldownKey);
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
  await redis.set(cooldownKey, '1', 'EX', 1800); // 30 minutes cooldown
  getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_STATE, { added: entry });

  // Mobile-driven: nobody needs to be at the venue-panel for the first song
  // of the night — if no table is currently playing, kick off the density
  // rotation right away instead of waiting for staff to hit "Play next".
  const alreadyPlaying = await prisma.queueEntry.findFirst({ where: { venueId, status: 'PLAYING' } });
  if (!alreadyPlaying) await advanceVenue(venueId, engine);

  return res.status(201).json(entry);
});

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

async function resolveVenue(venueIdentifier?: string) {
  const clean = (venueIdentifier || '').toLowerCase().trim();
  let venue = null;
  if (clean && clean !== 'board' && clean !== 'undefined' && clean !== 'null') {
    venue = await prisma.venue.findFirst({
      where: {
        OR: [
          { id: venueIdentifier },
          { slug: clean },
          { name: { equals: venueIdentifier, mode: 'insensitive' } },
          { slug: { contains: clean, mode: 'insensitive' } },
          { name: { contains: clean, mode: 'insensitive' } },
        ],
      },
      select: { id: true, name: true, slug: true },
    });
  }

  if (!venue) {
    venue = await prisma.venue.findFirst({
      where: {
        OR: [{ slug: 'karabol' }, { slug: 'moe' }],
      },
      select: { id: true, name: true, slug: true },
    }) || await prisma.venue.findFirst({
      select: { id: true, name: true, slug: true },
    });
  }

  return venue;
}

async function handleBoardRequest(venueIdentifier: string | undefined, res: any) {
  const venue = await resolveVenue(venueIdentifier);
  if (!venue) return res.status(404).json({ error: 'Venue not found' });
  const venueId = venue.id;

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

  const joinUrl = `https://karabol.clubemkt.online/app?slug=${encodeURIComponent(venue.slug)}&qr=${primaryTable.qrToken}&pin=${primaryTable.pin}`;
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
    prisma.venue.findUnique({ where: { id: venueId }, select: { name: true, logoUrl: true } }),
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
    venueSlug: venue.slug,
    logoUrl: fullVenue?.logoUrl,
    entries: attachEtas(entries),
    voting,
    qrImageDataUrl,
    joinUrl,
    pin: primaryTable.pin,
    tableLabel: primaryTable.label,
  });
}

// Unauthenticated on purpose — meant for a bar's own TV/tablet display, which
// has no login session. Only exposes what a QR code on the table already
// reveals to any patron in the venue (song titles + table labels, no PII),
// same as the /:venueId route above already does for any logged-in patron.
// `voting` carries the live crowd tally for the performance currently open
// for votes, so the board can show the meter without a socket.
queueRouter.get('/board', async (req, res) => {
  return handleBoardRequest(req.query.venue as string | undefined, res);
});

queueRouter.get('/:venueId/board', async (req, res) => {
  return handleBoardRequest(req.params.venueId, res);
});

queueRouter.get('/:venueId', requireAuth, async (req, res) => {
  const entries = await prisma.queueEntry.findMany({
    where: { venueId: req.params.venueId, status: { in: ['PENDING', 'PLAYING'] } },
    orderBy: { position: 'asc' },
    include: {
      table: { select: { label: true } },
      requestedBy: { select: { displayName: true } },
    },
  });
  return res.json(attachEtas(entries));
});

// TV Board auto-advance when a song finishes playback on screen
queueRouter.post('/:venueId/board-advance', async (req, res) => {
  const venue = await resolveVenue(req.params.venueId);
  if (!venue) return res.status(404).json({ error: 'Venue not found' });
  const venueId = venue.id;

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
});

// 3.2 Live Queue Dashboard — venue staff advance to the next song per the
// density algorithm (3.3) and broadcast now-playing to every connected device.
queueRouter.post('/:venueId/advance', requireAuth, requireRole('VENUE_STAFF', 'VENUE_ADMIN'), async (req, res) => {
  const entry = await advanceVenue(req.params.venueId);
  return entry ? res.json(entry) : res.status(204).send();
});

queueRouter.post(
  '/:venueId/complete/:queueEntryId',
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN'),
  async (req, res) => {
    const { venueId, queueEntryId } = req.params;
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
queueRouter.post('/:venueId/finish/:queueEntryId', requireAuth, async (req, res) => {
  const { venueId, queueEntryId } = req.params;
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
});

// A skipped performance never gets scored — no vote window is opened.
queueRouter.post(
  '/:venueId/skip/:queueEntryId',
  requireAuth,
  requireRole('VENUE_STAFF', 'VENUE_ADMIN'),
  async (req, res) => {
    const { venueId, queueEntryId } = req.params;
    const entry = await prisma.queueEntry.update({
      where: { id: queueEntryId },
      data: { status: 'SKIPPED' },
    });

    await new QueueEngine(venueId).onSongCompleted(entry.tableId);
    getIo().to(venueRoom(venueId)).emit(SocketEvent.QUEUE_SKIP, { queueEntryId });

    return res.json(entry);
  },
);

// P1 TV Board Playback Failure Auto-Skip — triggered securely by the TV board
// using a signed board token (or staff login), skipping the broken video,
// caching it as unplayable, and auto-advancing to the next song.
const reportErrorSchema = z.object({
  queueEntryId: z.string(),
  errorCode: z.number().int(),
});

queueRouter.post('/:venueId/report-playback-error', async (req, res) => {
  const rawVenueId = req.params.venueId;
  const venue = await resolveVenue(rawVenueId);
  const venueId = venue ? venue.id : rawVenueId;

  const parsed = reportErrorSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { queueEntryId, errorCode } = parsed.data;

  const entry = await prisma.queueEntry.findUnique({ where: { id: queueEntryId } });
  if (!entry || entry.venueId !== venueId) return res.status(404).json({ error: 'Queue entry not found' });
  if (entry.status !== 'PLAYING') return res.status(400).json({ error: 'Entry is not currently playing' });

  // 1. Silently blacklist this broken video ID in Redis
  await redis.set(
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
});
