import { Router } from 'express';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../config/db.js';
import { requireAuth, type AuthPayload } from '../middleware/auth.js';
import { confirmNightCode, nightCode, readTvKey, signTvKey } from '../services/nightCode.js';

export const nightCodeRouter = Router();

const findVenue = (ref: string) =>
  prisma.venue.findFirst({ where: { OR: [{ id: ref }, { slug: ref.toLowerCase().trim() }] }, select: { id: true } });

// A guest types the code they read on the TV.
nightCodeRouter.post('/', requireAuth, async (req, res) => {
  const parsed = z.object({ venueId: z.string(), code: z.string().regex(/^\d{5}$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'El código tiene 5 números.' });
  const venue = await findVenue(parsed.data.venueId);
  if (!venue) return res.status(404).json({ error: 'Bar no encontrado.' });
  // Cloudflare names the real phone; behind it, X-Real-IP is only Cloudflare itself.
  const address = String(req.headers['cf-connecting-ip'] ?? req.headers['x-real-ip'] ?? req.ip);
  const result = await confirmNightCode(venue.id, req.auth!.userId, address, parsed.data.code);
  if (result === 'wait') return res.status(429).json({ error: 'Demasiados intentos. Espera 10 minutos o pregunta en la barra.' });
  if (result === 'wrong') return res.status(422).json({ error: 'Ese no es el código. Míralo en la TV del bar.' });
  return res.status(204).send();
});

// The code itself, for the TV (its own key) and for this bar's staff.
nightCodeRouter.get('/:venue', async (req, res) => {
  const venue = await findVenue(req.params.venue);
  if (!venue) return res.status(404).json({ error: 'Bar no encontrado.' });
  const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
  let allowed = readTvKey(token) === venue.id;
  if (!allowed && token) {
    try {
      const staff = jwt.verify(token, env.jwtSecret) as AuthPayload;
      allowed =
        staff.role === 'SUPER_ADMIN' ||
        ((staff.role === 'VENUE_ADMIN' || staff.role === 'VENUE_STAFF') && staff.venueId === venue.id);
    } catch {
      allowed = false;
    }
  }
  if (!allowed) return res.status(401).json({ error: 'Solo la TV del bar y el personal ven el código.' });
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ code: nightCode(venue.id), tvKey: signTvKey(venue.id) });
});
