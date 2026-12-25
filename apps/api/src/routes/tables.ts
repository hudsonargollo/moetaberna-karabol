import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { redis, RedisKeys } from '../config/redis.js';
import { requireAuth, requireRole, optionalAuth } from '../middleware/auth.js';
import { showNight, venueClock } from '../utils/venueClock.js';

export const tablesRouter = Router();

/** Resolve a venue from a slug / name / id, with a loose fragment fallback. */
async function resolveVenue(raw: string) {
  const cleanSlug = raw.trim();
  let venue = await prisma.venue.findFirst({
    where: {
      OR: [
        { slug: { equals: cleanSlug, mode: 'insensitive' } },
        { name: { equals: cleanSlug, mode: 'insensitive' } },
        { id: cleanSlug },
      ],
    },
  });
  if (!venue) {
    venue =
      (await prisma.venue.findFirst({
        where: {
          OR: [
            { slug: { contains: cleanSlug, mode: 'insensitive' } },
            { name: { contains: cleanSlug, mode: 'insensitive' } },
          ],
        },
      })) ||
      (await prisma.venue.findFirst());
  }
  return venue;
}

// The bar's own clock lives in utils/venueClock — the customers record groups a
// patron's nights with the same helper this route uses to count who is seated.

// 3.1 Table Association — a patron scans a QR code (qrToken), types the table
// PIN, or taps their table in the app's list (tableId).
const joinSchema = z.object({
  qrToken: z.string().optional(),
  pin: z.string().optional(),
  tableId: z.string().optional(),
  venueSlug: z.string(),
});

type JoinCreds = { qrToken?: string; pin?: string; tableId?: string };
type TableRef = { id: string; venueId: string; label: string };
type JoinTarget =
  | { ok: true; venueId: string; venueName: string; table: TableRef }
  | { ok: false; status: number; error: string };

/**
 * Which table a set of join credentials points at, and who owns it.
 *
 * `createFallback` belongs to /join alone: the TV board's QR names the bar and no
 * table, so a join still has to land somewhere. /preview runs it off, because
 * answering "where would this seat you?" must not build a table on the way.
 */
async function findJoinTarget(
  venueSlug: string,
  creds: JoinCreds,
  opts: { createFallback?: boolean } = {},
): Promise<JoinTarget> {
  const cleanPin = creds.pin?.trim();
  const cleanQr = creds.qrToken?.trim();
  const cleanTableId = creds.tableId?.trim();

  let venue = await resolveVenue(venueSlug);
  if (!venue) return { ok: false, status: 404, error: `Venue '${venueSlug}' not found` };

  let table: TableRef | null = null;

  if (cleanTableId) {
    // Direct pick: the table has to belong to the venue the app is naming.
    table = await prisma.table.findFirst({ where: { id: cleanTableId, venueId: venue.id } });
    if (!table) {
      const elsewhere = await prisma.table.findUnique({ where: { id: cleanTableId } });
      const owner = elsewhere ? await prisma.venue.findUnique({ where: { id: elsewhere.venueId } }) : null;
      if (elsewhere && owner) {
        venue = owner;
        table = elsewhere;
      }
    }
  } else {
    table = await prisma.table.findFirst({
      where: { venueId: venue.id, ...(cleanQr ? { qrToken: cleanQr } : { pin: cleanPin }) },
    });
  }

  // The TV / stage board carries no per-table token, so it takes the first table.
  if (!table && !cleanTableId && (cleanQr || !cleanPin)) {
    table = await prisma.table.findFirst({
      where: { venueId: venue.id },
      orderBy: { createdAt: 'asc' },
    });
  }

  if (table) return { ok: true, venueId: venue.id, venueName: venue.name, table };

  if (cleanPin) {
    return { ok: false, status: 404, error: `Table PIN '${cleanPin}' not found at ${venue.name}` };
  }
  if (cleanTableId) {
    return { ok: false, status: 404, error: 'Esa mesa ya no está en la lista — pide el QR al personal' };
  }
  if (!opts.createFallback) {
    return { ok: false, status: 404, error: 'Esa mesa ya no está en la lista — pide el QR al personal' };
  }

  const newPin = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0');
  const newQrToken = randomBytes(16).toString('hex');
  const created = await prisma.table.create({
    data: { venueId: venue.id, label: 'Escenario / General', pin: newPin, qrToken: newQrToken },
  });
  return { ok: true, venueId: venue.id, venueName: venue.name, table: created };
}

tablesRouter.post('/join', optionalAuth, async (req, res) => {
  const parsed = joinSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { qrToken, pin, tableId, venueSlug } = parsed.data;
  if (!qrToken && !pin && !tableId) {
    return res.status(400).json({ error: 'qrToken, pin or tableId is required' });
  }

  // A valid token whose user row was deleted (test cleanup, account removal)
  // would blow the foreign key on Attendance below, so answer it here with
  // something the app can recover from. Guests carry no token at all: the
  // head-count write below is simply skipped and the seat is still theirs.
  if (req.auth) {
    const actor = await prisma.user.findUnique({
      where: { id: req.auth.userId },
      select: { id: true },
    });
    if (!actor) return res.status(401).json({ error: 'Sesión expirada — vuelve a entrar' });
  }

  const found = await findJoinTarget(venueSlug, { qrToken, pin, tableId }, { createFallback: true });
  if (!found.ok) return res.status(found.status).json({ error: found.error });
  const { venueId, table } = found;

  // 3.2 Vote Integrity: persist table attendance for today's session.
  if (req.auth) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    try {
      const existingAttendance = await prisma.attendance.findFirst({
        where: { userId: req.auth.userId, tableId: table.id, visitDate: { gte: startOfToday } },
      });
      if (!existingAttendance) {
        await prisma.attendance.create({
          data: { userId: req.auth.userId, tableId: table.id },
        });
      }
    } catch (err) {
      // The seat is found either way; a failed head-count write must not turn a
      // working join into an error screen.
      console.error('[tables] attendance write failed', err);
    }
  }

  return res.json({ tableId: table.id, venueId, label: table.label });
});

// Where a set of credentials would seat this patron — without seating them. The
// app asks this before it moves someone who already owns a table tonight, so
// scanning another table's QR is a decision they make, not a silent relocation.
tablesRouter.post('/preview', requireAuth, async (req, res) => {
  const parsed = joinSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { qrToken, pin, tableId, venueSlug } = parsed.data;
  if (!qrToken && !pin && !tableId) {
    return res.status(400).json({ error: 'qrToken, pin or tableId is required' });
  }

  const found = await findJoinTarget(venueSlug, { qrToken, pin, tableId });
  if (!found.ok) return res.status(found.status).json({ error: found.error });
  return res.json({ venueId: found.venueId, tableId: found.table.id, label: found.table.label });
});

// List the venue's tables so the interactive 3D scene can label + target them,
// and so the app can offer them as a tappable picker with live status.
const listSchema = z.object({ venueSlug: z.string() });

tablesRouter.get('/', async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const venue = await resolveVenue(parsed.data.venueSlug);
  if (!venue) return res.status(404).json({ error: 'Venue not found' });

  const { day, startOfLocalDay } = venueClock();
  const night = showNight(day);

  const [tables, seated, reserved] = await Promise.all([
    prisma.table.findMany({
      where: { venueId: venue.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, label: true },
    }),
    // Heads actually in the app at that table since the bar's midnight.
    prisma.attendance.groupBy({
      by: ['tableId'],
      where: { table: { venueId: venue.id }, visitDate: { gte: startOfLocalDay } },
      _count: { _all: true },
    }),
    // Table holds raised from the 3D scene for this show night.
    prisma.reservation.groupBy({
      by: ['tableId'],
      where: { venueId: venue.id, slot: night, status: { not: 'CANCELLED' } },
      _count: { _all: true },
    }),
  ]);

  const seatedById = new Map(seated.map((s) => [s.tableId, s._count._all]));
  const reservedById = new Map(reserved.map((r) => [r.tableId, r._count._all]));

  return res.json({
    venueId: venue.id,
    venueName: venue.name,
    night,
    tables: tables.map((t) => ({
      id: t.id,
      label: t.label,
      seatedTonight: seatedById.get(t.id) ?? 0,
      reservedTonight: reservedById.get(t.id) ?? 0,
    })),
  });
});

// The app's welcome step is hosted by one owner at a time, and the hand-off is
// meant to be visible to the room: whoever walks in next gets the other one.
// So the counter lives in Redis rather than in localStorage — two phones on the
// same table still see different hosts.
export const HOSTS = ['eliana', 'elpirata'] as const;

const hostSchema = z.object({ venueSlug: z.string() });

tablesRouter.get('/host', async (req, res) => {
  const parsed = hostSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const venue = await resolveVenue(parsed.data.venueSlug);
  if (!venue) return res.status(404).json({ error: 'Venue not found' });

  // A stalled Redis must never hold up a greeting: give it 400ms, then fall
  // back to a local coin flip so the welcome still renders.
  const turn = await Promise.race([
    redis.incr(RedisKeys.hostRotation(venue.id)).then(Number),
    new Promise<number>((resolve) => setTimeout(() => resolve(0), 400)),
  ]).catch(() => 0);

  const index = turn > 0 ? (turn - 1) % HOSTS.length : Math.floor(Math.random() * HOSTS.length);
  return res.json({ host: HOSTS[index], turn: turn || null });
});

// Raise a table reservation. Optional auth links the patron when logged in;
// walk-ins can book with name + phone alone.
const reserveSchema = z.object({
  name: z.string().min(2).max(80),
  phone: z.string().max(30).optional(),
  partySize: z.coerce.number().int().min(1).max(20).default(2),
  slot: z.string().min(4).max(40),
  note: z.string().max(280).optional(),
});

tablesRouter.post('/:tableId/reservations', optionalAuth, async (req, res) => {
  const parsed = reserveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { name, phone, partySize, slot, note } = parsed.data;

  const table = await prisma.table.findUnique({ where: { id: req.params.tableId } });
  if (!table) return res.status(404).json({ error: 'Table not found' });

  // One night, one booking: a table already apartada for that slot closes to
  // further reservations, and the refusal tells the patron what happened.
  const slotClean = slot.trim();
  const taken = await prisma.reservation.findFirst({
    where: { tableId: table.id, slot: slotClean, status: { not: 'CANCELLED' } },
    select: { id: true },
  });
  if (taken) {
    const slotLabel = slotClean === 'miercoles' ? 'el Miércoles' : slotClean === 'jueves' ? 'el Jueves' : 'esa noche';
    return res.status(409).json({ error: `Esa mesa ya está apartada para ${slotLabel} — probá con otra.` });
  }

  // optionalAuth only proves the JWT signature. A token whose patron row is
  // gone would break the Reservation_userId_fkey below, so book them as a
  // walk-in instead — the name on the form is what the staff actually need.
  let bookedBy: string | null = null;
  if (req.auth?.userId) {
    const actor = await prisma.user.findUnique({ where: { id: req.auth.userId }, select: { id: true } });
    bookedBy = actor?.id ?? null;
  }

  const reservation = await prisma.reservation.create({
    data: {
      venueId: table.venueId,
      tableId: table.id,
      userId: bookedBy,
      name: name.trim(),
      phone: phone?.trim() || null,
      partySize,
      slot: slotClean,
      note: note?.trim() || null,
    },
    select: { id: true, tableId: true, name: true, partySize: true, slot: true, status: true },
  });
  return res.status(201).json(reservation);
});

// Staff view of reservations (optionally filtered by slot) for the panel.
tablesRouter.get('/reservations', requireAuth, requireRole('VENUE_STAFF', 'VENUE_ADMIN', 'SUPER_ADMIN'), async (req, res) => {
  const slot = typeof req.query.slot === 'string' ? req.query.slot : undefined;
  const venueId = req.auth!.venueId;
  if (!venueId && req.auth!.role !== 'SUPER_ADMIN') return res.status(403).json({ error: 'No venue scope' });

  const reservations = await prisma.reservation.findMany({
    where: {
      ...(venueId ? { venueId } : {}),
      ...(slot ? { slot } : {}),
      status: { not: 'CANCELLED' },
    },
    orderBy: { slot: 'asc' },
    include: { table: { select: { label: true } } },
  });
  return res.json(reservations);
});
