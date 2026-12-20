import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { requireAuth, requireRole, optionalAuth } from '../middleware/auth.js';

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

// 3.1 Table Association — a patron scans a QR code (qrToken) or types the table PIN.
const joinSchema = z.object({
  qrToken: z.string().optional(),
  pin: z.string().optional(),
  venueSlug: z.string(),
});

tablesRouter.post('/join', requireAuth, async (req, res) => {
  const parsed = joinSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { qrToken, pin, venueSlug } = parsed.data;
  if (!qrToken && !pin) return res.status(400).json({ error: 'qrToken or pin is required' });

  const cleanSlug = venueSlug.trim();
  const cleanPin = pin?.trim();
  const cleanQr = qrToken?.trim();

  let venue = await prisma.venue.findFirst({
    where: {
      OR: [
        { slug: { equals: cleanSlug, mode: 'insensitive' } },
        { name: { equals: cleanSlug, mode: 'insensitive' } },
        { id: cleanSlug },
      ],
    },
  });

  // Fallback if venue not found by exact slug - try to find by name fragment
  if (!venue) {
    venue = await prisma.venue.findFirst({
      where: {
        OR: [
          { slug: { contains: cleanSlug, mode: 'insensitive' } },
          { name: { contains: cleanSlug, mode: 'insensitive' } },
        ],
      },
    }) || await prisma.venue.findFirst();
  }

  if (!venue) return res.status(404).json({ error: `Venue '${venueSlug}' not found` });

  let table = await prisma.table.findFirst({
    where: { venueId: venue.id, ...(cleanQr ? { qrToken: cleanQr } : { pin: cleanPin }) },
  });

  if (!table && (cleanQr === 'board' || cleanQr === 'stage' || !cleanPin)) {
    table = await prisma.table.findFirst({
      where: { venueId: venue.id },
      orderBy: { createdAt: 'asc' },
    });
  }

  if (!table) {
    if (cleanPin) {
      return res.status(404).json({ error: `Table PIN '${cleanPin}' not found at ${venue.name}` });
    }
    const newPin = String(randomBytes(4).readUInt32BE(0) % 1_000_000).padStart(6, '0');
    const newQrToken = randomBytes(16).toString('hex');
    table = await prisma.table.create({
      data: { venueId: venue.id, label: 'Escenario / General', pin: newPin, qrToken: newQrToken },
    });
  }

  // 3.2 Vote Integrity: persist table attendance for today's session
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const existingAttendance = await prisma.attendance.findFirst({
    where: { userId: req.auth!.userId, tableId: table.id, visitDate: { gte: startOfToday } },
  });
  if (!existingAttendance) {
    await prisma.attendance.create({
      data: { userId: req.auth!.userId, tableId: table.id },
    });
  }

  return res.json({ tableId: table.id, venueId: venue.id, label: table.label });
});

// List the venue's tables so the interactive 3D scene can label + target them.
const listSchema = z.object({ venueSlug: z.string() });

tablesRouter.get('/', async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const venue = await resolveVenue(parsed.data.venueSlug);
  if (!venue) return res.status(404).json({ error: 'Venue not found' });

  const tables = await prisma.table.findMany({
    where: { venueId: venue.id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, label: true },
  });
  return res.json({ venueId: venue.id, venueName: venue.name, tables });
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

  const reservation = await prisma.reservation.create({
    data: {
      venueId: table.venueId,
      tableId: table.id,
      userId: req.auth?.userId ?? null,
      name: name.trim(),
      phone: phone?.trim() || null,
      partySize,
      slot,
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
