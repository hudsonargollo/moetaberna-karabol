import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

export const tablesRouter = Router();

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

  const venue = await prisma.venue.findFirst({
    where: {
      OR: [
        { slug: { equals: cleanSlug, mode: 'insensitive' } },
        { name: { equals: cleanSlug, mode: 'insensitive' } },
        { id: cleanSlug },
      ],
    },
  });
  if (!venue) return res.status(404).json({ error: `Venue '${venueSlug}' not found` });

  const table = await prisma.table.findFirst({
    where: { venueId: venue.id, ...(cleanQr ? { qrToken: cleanQr } : { pin: cleanPin }) },
  });
  if (!table) return res.status(404).json({ error: `Table PIN '${cleanPin}' not found at ${venue.name}` });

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
