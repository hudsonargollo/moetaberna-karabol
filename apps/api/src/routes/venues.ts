import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Request } from 'express';
import { cleanSongTitle } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { encryptSecret } from '../utils/crypto.js';
import { generateQrDataUrl } from '../utils/qrcode.js';
import { nightOf, startOfBarNight } from '../utils/venueClock.js';
import { LoyverseClient } from '../services/loyverseClient.js';
import { getIo, venueRoom } from '../sockets/io.js';

export const venuesRouter = Router();

const DIACRITICS = new RegExp('[̀-ͯ]', 'g');

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(DIACRITICS, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

/** SUPER_ADMIN can act on any venue; a VENUE_ADMIN only on their own. */
function canManageVenue(req: Request, venueId: string): boolean {
  if (req.auth!.role === 'SUPER_ADMIN') return true;
  return req.auth!.role === 'VENUE_ADMIN' && req.auth!.venueId === venueId;
}

// Public venue directory (minimal metadata for patrons and TV board)
venuesRouter.get('/public', async (_req, res) => {
  const venues = await prisma.venue.findMany({
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      slug: true,
    },
  });
  return res.json(venues);
});

// SUPER_ADMIN — full venue directory for the admin console.
venuesRouter.get('/', requireAuth, requireRole('SUPER_ADMIN'), async (_req, res) => {
  const venues = await prisma.venue.findMany({
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      slug: true,
      posProvider: true,
      createdAt: true,
      _count: { select: { tables: true, users: true } },
    },
  });
  return res.json(venues);
});

const createVenueSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1).optional(),
});

// SUPER_ADMIN — onboard a new venue.
venuesRouter.post('/', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  const parsed = createVenueSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { name } = parsed.data;
  const slug = slugify(parsed.data.slug ?? name);
  if (!slug) return res.status(400).json({ error: 'Could not derive a slug from that name' });

  const existing = await prisma.venue.findUnique({ where: { slug } });
  if (existing) return res.status(409).json({ error: `slug "${slug}" is already taken` });

  const venue = await prisma.venue.create({ data: { name, slug } });
  return res.status(201).json(venue);
});

venuesRouter.get('/:id', requireAuth, async (req, res) => {
  const clean = req.params.id.trim();
  let venue = await prisma.venue.findFirst({
    where: {
      OR: [
        { id: clean },
        { slug: { equals: clean, mode: 'insensitive' } },
        { name: { equals: clean, mode: 'insensitive' } },
      ],
    },
  });
  if (!venue) {
    venue = await prisma.venue.findFirst({
      where: { OR: [{ slug: 'moetaberna' }] },
    }) || await prisma.venue.findFirst();
  }
  if (!venue) return res.status(404).json({ error: 'Venue not found' });
  const { posApiKeyEncrypted: _omit, ...safe } = venue;
  return res.json({ ...safe, posConnected: Boolean(venue.posApiKeyEncrypted) });
});

// Ranking — real, aggregated from Score. `points` is the weighted value (turnout
// x song variety, see shared/voting.ts), not the raw 0-100 tally, so a singer with
// three 4★ songs beaten by a full bar outranks one a friend voted 5★.
// `?scope=tonight` (default) counts since the bar's night began; `?scope=all` is the
// venue's history. No battle wins in here yet: there is no Battle model, so wins
// and streaks the mockup shows stay off this endpoint rather than being invented.
venuesRouter.get('/:id/leaderboard', requireAuth, async (req, res) => {
  const scope = req.query.scope === 'all' ? 'all' : 'tonight';
  const startOfToday = startOfBarNight();

  const scores = await prisma.score.findMany({
    where: {
      ...(scope === 'tonight' ? { createdAt: { gte: startOfToday } } : {}),
      queueEntry: { venueId: req.params.id },
    },
    include: {
      user: { select: { id: true, displayName: true } },
      queueEntry: { select: { title: true } },
    },
  });

  interface Row {
    userId: string;
    displayName: string | null;
    points: number;
    songs: number;
    votes: number;
    average: number | null;
    titles: Set<string>;
    starWeighted: number;
    starWeight: number;
  }
  const byUser = new Map<string, Row>();
  for (const s of scores) {
    const row =
      byUser.get(s.userId) ??
      { userId: s.userId, displayName: s.user.displayName, points: 0, songs: 0, votes: 0, average: null, titles: new Set<string>(), starWeighted: 0, starWeight: 0 };
    row.points += s.points;
    row.votes += s.voteCount;
    row.titles.add(cleanSongTitle(s.queueEntry.title).toLowerCase());
    if (s.averageVote !== null) {
      // Weight the mean by how many people actually cast those votes.
      row.starWeighted += s.averageVote * s.voteCount;
      row.starWeight += s.voteCount;
    }
    byUser.set(s.userId, row);
  }

  const ranking = [...byUser.values()]
    .map(({ titles, starWeighted, starWeight, ...row }) => ({
      ...row,
      songs: titles.size,
      average: starWeight ? Math.round((starWeighted / starWeight) * 10) / 10 : null,
    }))
    .sort((a, b) => b.points - a.points || (b.average ?? 0) - (a.average ?? 0))
    .slice(0, 50);
  return res.json({ scope, ranking });
});

/**
 * Clientes — who actually comes through the door, for the people who run the bar.
 *
 * One row per patron who has sung, voted or sat at a table here: visits tonight
 * and ever, songs, the crowd's average star rating, and the ranking points each
 * night earned. Aggregated in JS rather than SQL because a night is tens of rows,
 * and the same numbers have to be split by "tonight" and "total" anyway.
 */
venuesRouter.get('/:id/customers', requireAuth, async (req, res) => {
  const clean = req.params.id.trim();
  const venue = await prisma.venue.findFirst({
    where: { OR: [{ id: clean }, { slug: { equals: clean, mode: 'insensitive' } }] },
    select: { id: true },
  });
  if (!venue) return res.status(404).json({ error: 'Venue not found' });
  if (req.auth!.role !== 'SUPER_ADMIN' && req.auth!.venueId !== venue.id) {
    return res.status(403).json({ error: 'No eres staff de este bar.' });
  }

  // "Esta noche" on the bar's clock, not the container's: the API runs UTC, so a
  // set that finishes at 02:00 would otherwise land on the wrong night.
  const startOfToday = startOfBarNight();

  const [users, scores, entries, attendances, voteRows] = await Promise.all([
    prisma.user.findMany({
      where: { OR: [{ queueEntries: { some: { venueId: venue.id } } }, { scores: { some: { queueEntry: { venueId: venue.id } } } }, { attendances: { some: { table: { venueId: venue.id } } } }] },
      select: { id: true, displayName: true, phone: true, whatsapp: true, createdAt: true },
    }),
    prisma.score.findMany({
      where: { queueEntry: { venueId: venue.id } },
      select: { userId: true, points: true, averageVote: true, voteCount: true, createdAt: true },
    }),
    prisma.queueEntry.findMany({
      where: { venueId: venue.id, status: { in: ['PLAYING', 'COMPLETED'] } },
      select: { requestedById: true, title: true, createdAt: true },
    }),
    prisma.attendance.findMany({
      where: { table: { venueId: venue.id } },
      select: { userId: true, visitDate: true },
    }),
    prisma.performanceVote.findMany({
      where: { queueEntry: { venueId: venue.id } },
      select: { voterId: true },
    }),
  ]);

  interface Row {
    userId: string;
    displayName: string | null;
    phone: string | null;
    whatsapp: string | null;
    joinedAt: Date;
    visitsTonight: number;
    visitsTotal: number;
    songsTonight: number;
    songsTotal: number;
    pointsTonight: number;
    pointsTotal: number;
    votesCast: number;
    votesReceived: number;
    votesTonight: number;
    turnsScored: number;
    starWeighted: number;
    starWeight: number;
    starsTonightWeighted: number;
    starsTonightWeight: number;
    titlesTonight: Set<string>;
    titlesTotal: Set<string>;
    lastSeen: Date;
  }
  const byUser = new Map<string, Row>();
  const rowOf = (id: string): Row => {
    const existing = byUser.get(id);
    if (existing) return existing;
    const created: Row = {
      userId: id,
      displayName: null,
      phone: null,
      whatsapp: null,
      joinedAt: new Date(0),
      visitsTonight: 0,
      visitsTotal: 0,
      songsTonight: 0,
      songsTotal: 0,
      pointsTonight: 0,
      pointsTotal: 0,
      votesCast: 0,
      votesReceived: 0,
      votesTonight: 0,
      turnsScored: 0,
      starWeighted: 0,
      starWeight: 0,
      starsTonightWeighted: 0,
      starsTonightWeight: 0,
      titlesTonight: new Set(),
      titlesTotal: new Set(),
      lastSeen: new Date(0),
    };
    byUser.set(id, created);
    return created;
  };
  const seen = (row: Row, when: Date | null) => {
    if (when && when > row.lastSeen) row.lastSeen = when;
  };

  for (const u of users) {
    const row = rowOf(u.id);
    row.displayName = u.displayName;
    row.phone = u.phone;
    row.whatsapp = u.whatsapp;
    row.joinedAt = u.createdAt;
    seen(row, u.createdAt);
  }
  for (const a of attendances) {
    const row = rowOf(a.userId);
    row.visitsTotal += 1;
    if (a.visitDate >= startOfToday) row.visitsTonight += 1;
    seen(row, a.visitDate);
  }
  for (const e of entries) {
    // Guest songs have no account behind them — nothing to fold into a customer record.
    if (!e.requestedById) continue;
    const row = rowOf(e.requestedById);
    row.songsTotal += 1;
    row.titlesTotal.add(cleanSongTitle(e.title).toLowerCase());
    if (e.createdAt >= startOfToday) {
      row.songsTonight += 1;
      row.titlesTonight.add(cleanSongTitle(e.title).toLowerCase());
    }
    seen(row, e.createdAt);
  }
  for (const s of scores) {
    const row = rowOf(s.userId);
    row.pointsTotal += s.points;
    // What the room actually handed this singer: every ballot cast on their turns,
    // and how many of those turns reached a tally at all.
    row.votesReceived += s.voteCount;
    row.turnsScored += 1;
    if (s.createdAt >= startOfToday) {
      row.pointsTonight += s.points;
      row.votesTonight += s.voteCount;
      if (s.averageVote !== null) {
        row.starsTonightWeighted += s.averageVote * s.voteCount;
        row.starsTonightWeight += s.voteCount;
      }
    }
    if (s.averageVote !== null) {
      row.starWeighted += s.averageVote * s.voteCount;
      row.starWeight += s.voteCount;
    }
    seen(row, s.createdAt);
  }
  // A table that votes but never sings is still a customer the bar is talking to.
  for (const v of voteRows) rowOf(v.voterId).votesCast += 1;

  const customers = [...byUser.values()]
    .filter((r) => r.visitsTotal > 0 || r.songsTotal > 0 || r.pointsTotal > 0 || r.votesCast > 0)
    .map((r) => ({
      userId: r.userId,
      displayName: r.displayName,
      phone: r.phone,
      whatsapp: r.whatsapp,
      joinedAt: r.joinedAt,
      lastSeen: r.lastSeen.getTime() ? r.lastSeen : null,
      visitsTonight: r.visitsTonight,
      visitsTotal: r.visitsTotal,
      songsTonight: r.songsTonight,
      songsTotal: r.songsTotal,
      songsTonightDistinct: r.titlesTonight.size,
      songsTotalDistinct: r.titlesTotal.size,
      pointsTonight: r.pointsTonight,
      pointsTotal: r.pointsTotal,
      votesCast: r.votesCast,
      votesReceived: r.votesReceived,
      votesTonight: r.votesTonight,
      turnsScored: r.turnsScored,
      average: r.starWeight ? Math.round((r.starWeighted / r.starWeight) * 10) / 10 : null,
      averageTonight: r.starsTonightWeight
        ? Math.round((r.starsTonightWeighted / r.starsTonightWeight) * 10) / 10
        : null,
    }))
    .sort((a, b) => b.pointsTonight - a.pointsTonight || b.pointsTotal - a.pointsTotal || b.visitsTotal - a.visitsTotal);

  return res.json({
    customers,
    podium: customers.filter((c) => c.pointsTonight > 0).slice(0, 3),
  });
});

/**
 * Un cliente, completo. La lista de arriba responde "quiénes vienen"; esto es lo
 * que se abre cuando alguien quiere acordarse de una cara concreta: las noches
 * que vino y en qué mesa se sentó, qué cantó, qué le dio el público y qué canjes
 * tiene encima.
 *
 * Nights are bucketed on the bar's own clock, not UTC — a set that runs past
 * 03:00 still belongs to Thursday. A patron who changes tables mid-evening sat
 * one night, so the joins count and the night count are reported apart.
 */
venuesRouter.get('/:id/customers/:userId', requireAuth, async (req, res) => {
  const clean = req.params.id.trim();
  const venue = await prisma.venue.findFirst({
    where: { OR: [{ id: clean }, { slug: { equals: clean, mode: 'insensitive' } }] },
    select: { id: true },
  });
  if (!venue) return res.status(404).json({ error: 'Venue not found' });
  if (req.auth!.role !== 'SUPER_ADMIN' && req.auth!.venueId !== venue.id) {
    return res.status(403).json({ error: 'No eres staff de este bar.' });
  }

  const userId = req.params.userId.trim();
  const [profile, attendances, entries, votesCast, rewards] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, displayName: true, phone: true, whatsapp: true, email: true, avatar: true, role: true, createdAt: true },
    }),
    prisma.attendance.findMany({
      where: { userId, table: { venueId: venue.id } },
      select: { visitDate: true, table: { select: { label: true } } },
      orderBy: { visitDate: 'asc' },
    }),
    prisma.queueEntry.findMany({
      where: { venueId: venue.id, OR: [{ requestedById: userId }, { partnerId: userId }] },
      select: {
        id: true,
        title: true,
        status: true,
        mode: true,
        createdAt: true,
        scores: { where: { userId }, select: { value: true, points: true, averageVote: true, voteCount: true, tier: true } },
        _count: { select: { votes: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.performanceVote.count({ where: { voterId: userId, queueEntry: { venueId: venue.id } } }),
    prisma.rewardRedemption.findMany({
      where: { userId, deletedAt: null, score: { queueEntry: { venueId: venue.id } } },
      select: { id: true, tier: true, discountPercent: true, createdAt: true, redeemedAt: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  // A stranger's id must not read as an empty record: the bar only shows faces
  // that actually passed through it.
  if (!profile || (attendances.length === 0 && entries.length === 0 && votesCast === 0)) {
    return res.status(404).json({ error: 'Nada registrado de este cliente en esta sede.' });
  }

  const nights = new Map<string, { date: string; tables: string[]; joins: number }>();
  for (const a of attendances) {
    const key = nightOf(a.visitDate).toISOString();
    const night = nights.get(key) ?? { date: key, tables: [], joins: 0 };
    night.joins += 1;
    if (!night.tables.includes(a.table.label)) night.tables.push(a.table.label);
    nights.set(key, night);
  }

  let starWeighted = 0;
  let starWeight = 0;
  let points = 0;
  let best: { points: number; title: string } | null = null;
  for (const e of entries) {
    const scored = e.scores[0];
    if (!scored) continue;
    points += scored.points;
    if (scored.averageVote !== null) {
      starWeighted += scored.averageVote * scored.voteCount;
      starWeight += scored.voteCount;
    }
    if (!best || scored.points > best.points) best = { points: scored.points, title: cleanSongTitle(e.title) };
  }

  return res.json({
    profile,
    nights: [...nights.values()].sort((a, b) => b.date.localeCompare(a.date)),
    songs: entries.map((e) => ({
      id: e.id,
      title: cleanSongTitle(e.title),
      status: e.status,
      mode: e.mode,
      createdAt: e.createdAt,
      votes: e._count.votes,
      score: e.scores[0] ?? null,
    })),
    votesCast,
    rewards,
    totals: {
      nights: nights.size,
      joins: attendances.length,
      songs: entries.length,
      songsDistinct: new Set(entries.map((e) => cleanSongTitle(e.title).toLowerCase())).size,
      points,
      average: starWeight ? Math.round((starWeighted / starWeight) * 10) / 10 : null,
      best,
      lastNight: nights.size ? [...nights.values()].sort((a, b) => b.date.localeCompare(a.date))[0].date : null,
    },
  });
});

const createStaffSchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().min(6).optional(),
  password: z.string().min(8),
  displayName: z.string().min(1),
  role: z.enum(['VENUE_ADMIN', 'VENUE_STAFF']),
});

// SUPER_ADMIN (any venue) or VENUE_ADMIN (their own venue) — add a staff login.
venuesRouter.post('/:id/staff', requireAuth, async (req, res) => {
  if (!canManageVenue(req, req.params.id)) return res.status(403).json({ error: 'Insufficient role' });
  const parsed = createStaffSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { email, phone, password, displayName, role } = parsed.data;
  if (!email && !phone) return res.status(400).json({ error: 'email or phone is required' });

  const venue = await prisma.venue.findUnique({ where: { id: req.params.id } });
  if (!venue) return res.status(404).json({ error: 'Venue not found' });

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: { email, phone, passwordHash, displayName, role, venueId: venue.id },
  });
  return res
    .status(201)
    .json({ id: user.id, email: user.email, phone: user.phone, displayName: user.displayName, role: user.role });
});

const createTableSchema = z.object({ label: z.string().min(1) });

// SUPER_ADMIN (any venue) or VENUE_ADMIN (their own venue) — add a table patrons can join.
venuesRouter.post('/:id/tables', requireAuth, async (req, res) => {
  if (!canManageVenue(req, req.params.id)) return res.status(403).json({ error: 'Insufficient role' });
  const parsed = createTableSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const venue = await prisma.venue.findUnique({ where: { id: req.params.id } });
  if (!venue) return res.status(404).json({ error: 'Venue not found' });

  const pin = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0');
  const qrToken = randomBytes(16).toString('hex');
  const table = await prisma.table.create({
    data: { venueId: venue.id, label: parsed.data.label, pin, qrToken },
  });

  // Printable per-table QR — the mobile app's scanner parses this same
  // slug+qr query-param shape (see TableJoinScreen).
  const joinUrl = `${env.publicAppUrl}/join?slug=${encodeURIComponent(venue.slug)}&qr=${qrToken}`;
  const qrImageDataUrl = await generateQrDataUrl(joinUrl);
  return res.status(201).json({ ...table, joinUrl, qrImageDataUrl });
});

const rewardRulesSchema = z.object({
  goldThreshold: z.number().min(0).max(100).optional(),
  silverThreshold: z.number().min(0).max(100).optional(),
  bronzeThreshold: z.number().min(0).max(100).optional(),
  goldDiscountPercent: z.number().min(0).max(100).optional(),
  silverDiscountPercent: z.number().min(0).max(100).optional(),
  bronzeDiscountPercent: z.number().min(0).max(100).optional(),
});

// 3.2 Reward Rules Engine — customizable thresholds for reward tiers.
venuesRouter.patch('/:id/reward-rules', requireAuth, requireRole('VENUE_ADMIN'), async (req, res) => {
  const parsed = z.object({
    rewardRules: rewardRulesSchema.optional(),
    logoUrl: z.string().url().optional(),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  
  const { rewardRules, logoUrl } = parsed.data;
  const venue = await prisma.venue.update({
    where: { id: req.params.id },
    data: { ...rewardRules, logoUrl },
  });
  return res.json(venue);
});

const posConnectSchema = z.object({
  posProvider: z.literal('loyverse'),
  apiKey: z.string().min(1),
});

// 3.2 Reward Rules Engine — POS integration toggle. Validates the token
// against Loyverse (GET /stores) before persisting it encrypted.
venuesRouter.post('/:id/pos/connect', requireAuth, requireRole('VENUE_ADMIN'), async (req, res) => {
  const parsed = posConnectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { posProvider, apiKey } = parsed.data;

  try {
    const stores = await new LoyverseClient(apiKey).listStores();
    if (stores.length === 0) return res.status(400).json({ error: 'Token valid but no Loyverse stores found' });
  } catch {
    return res.status(400).json({ error: 'Could not authenticate with Loyverse using this API key' });
  }

  await prisma.venue.update({
    where: { id: req.params.id },
    data: { posProvider, posApiKeyEncrypted: encryptSecret(apiKey) },
  });
  return res.json({ connected: true });
});

venuesRouter.post('/:id/pos/disconnect', requireAuth, requireRole('VENUE_ADMIN'), async (req, res) => {
  await prisma.venue.update({ where: { id: req.params.id }, data: { posProvider: null, posApiKeyEncrypted: null } });
  return res.json({ connected: false });
});

// Generate a signed board token for TV / Kiosk display with auto-skip capability
venuesRouter.post('/:id/board-token', requireAuth, async (req, res) => {
  if (!canManageVenue(req, req.params.id) && req.auth!.role !== 'VENUE_STAFF') {
    return res.status(403).json({ error: 'Insufficient role' });
  }
  const token = jwt.sign({ venueId: req.params.id, role: 'BOARD' }, env.jwtSecret, { expiresIn: '30d' });
  return res.json({ token });
});

// P3 Gamification — Staff-triggered crowd reactions on the venue board
const reactionSchema = z.object({
  reaction: z.enum(['fire', 'party', 'crown', 'applause', 'heart']),
});

venuesRouter.post('/:id/react', requireAuth, requireRole('VENUE_STAFF', 'VENUE_ADMIN'), async (req, res) => {
  const parsed = reactionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  getIo().to(venueRoom(req.params.id)).emit('venue:reaction', { reaction: parsed.data.reaction, timestamp: Date.now() });
  return res.json({ ok: true, reaction: parsed.data.reaction });
});
