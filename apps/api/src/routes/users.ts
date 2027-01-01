import { Router } from 'express';
import { z } from 'zod';
import { missingWhatsapp } from '../services/patron.js';
import { prisma } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

export const usersRouter = Router();

// The phone downscales to a square before it gets here, so a photo that arrives bigger
// than this is not a patron's selfie — it is someone posting through the endpoint.
// express.json() caps every body at 100 kb, which is why the cap lives in characters.
const AVATAR_MAX_CHARS = 90_000;
// Raster only. An svg data URL is text, and text is what a renderer gets tricked into
// running; the board never needs vector avatars.
const AVATAR_SHAPE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/;

const avatarSchema = z.object({ avatar: z.string().max(AVATAR_MAX_CHARS).nullable() });

usersRouter.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.auth!.userId },
    select: { id: true, displayName: true, avatar: true, email: true, whatsapp: true },
  });
  if (!user) return res.status(404).json({ error: 'No such user' });
  const { email, whatsapp, ...profile } = user;
  return res.json({ ...profile, needsWhatsapp: missingWhatsapp({ email, whatsapp }) });
});

usersRouter.patch('/me/avatar', requireAuth, async (req, res) => {
  const parsed = avatarSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Send { avatar: data} or null' });

  const raw = parsed.data.avatar;
  if (raw !== null) {
    if (!AVATAR_SHAPE.test(raw)) return res.status(400).json({ error: 'Avatar must be a base64 jpeg, png or webp' });
  }

  await prisma.user.update({ where: { id: req.auth!.userId }, data: { avatar: raw } });
  return res.json({ ok: true, bytes: raw ? raw.length : 0 });
});

// The line the bar reaches the patron on. Normalized to +<digits> so the
// Clientes roster shows one shape; null clears it (they skipped, or removed it).
const WHATSAPP_MIN_DIGITS = 8;
const WHATSAPP_MAX_DIGITS = 15;

const whatsappSchema = z.object({ whatsapp: z.string().nullable() });

usersRouter.patch('/me/whatsapp', requireAuth, async (req, res) => {
  const parsed = whatsappSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ error: 'Send { whatsapp: "+591..." } or null' });

  const raw = parsed.data.whatsapp;
  if (raw !== null) {
    const digits = raw.replace(/\D/g, '');
    if (digits.length < WHATSAPP_MIN_DIGITS || digits.length > WHATSAPP_MAX_DIGITS) {
      return res.status(400).json({
        error: `El número debe tener entre ${WHATSAPP_MIN_DIGITS} y ${WHATSAPP_MAX_DIGITS} dígitos, con el código de país.`,
      });
    }
    await prisma.user.update({ where: { id: req.auth!.userId }, data: { whatsapp: `+${digits}` } });
    return res.json({ ok: true, whatsapp: `+${digits}` });
  }

  await prisma.user.update({ where: { id: req.auth!.userId }, data: { whatsapp: null } });
  return res.json({ ok: true, whatsapp: null });
});

// Profile/Home stats — real, computed from Score + QueueEntry. No battles
// count here: there's no Battle model yet (BattleScreen is still a fixed
// local demo), so that stat stays a dash on the client rather than being
// invented.
usersRouter.get('/me/stats', requireAuth, async (req, res) => {
  const userId = req.auth!.userId;

  const [songsCompleted, scoreAgg] = await Promise.all([
    prisma.queueEntry.count({ where: { OR: [{ requestedById: userId }, { partnerId: userId }], status: 'COMPLETED' } }),
    prisma.score.aggregate({ where: { userId }, _avg: { value: true } }),
  ]);

  return res.json({
    songsCompleted,
    averageScore: scoreAgg._avg.value !== null ? Math.round(scoreAgg._avg.value * 10) / 10 : null,
  });
});

// P3 Gamification — Mascot unlocks computed dynamically from patron performance history
usersRouter.get('/me/mascots', requireAuth, async (req, res) => {
  const userId = req.auth!.userId;
  const [songsCompleted, scores] = await Promise.all([
    prisma.queueEntry.count({ where: { OR: [{ requestedById: userId }, { partnerId: userId }], status: 'COMPLETED' } }),
    prisma.score.findMany({ where: { userId }, select: { tier: true } }),
  ]);

  const goldCount = scores.filter((s) => s.tier === 'GOLD').length;

  const mascots = [
    { id: 'eliana', name: 'ELIANA', role: 'La anfitriona · la voz de la casa', unlocked: true, condition: 'Desbloqueado por defecto' },
    { id: 'elpirata', name: 'EL PIRATA', role: 'El anfitrión · el rock de la casa', unlocked: songsCompleted >= 1 || goldCount > 0, condition: 'Completa tu 1ª canción' },
  ];

  return res.json({ songsCompleted, scoresCount: scores.length, goldCount, mascots });
});
