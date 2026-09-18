import { Router } from 'express';
import { prisma } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

export const usersRouter = Router();

// Profile/Home stats — real, computed from Score + QueueEntry. No battles
// count here: there's no Battle model yet (BattleScreen is still a fixed
// local demo), so that stat stays a dash on the client rather than being
// invented.
usersRouter.get('/me/stats', requireAuth, async (req, res) => {
  const userId = req.auth!.userId;

  const [songsCompleted, scoreAgg] = await Promise.all([
    prisma.queueEntry.count({ where: { requestedById: userId, status: 'COMPLETED' } }),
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
    prisma.queueEntry.count({ where: { requestedById: userId, status: 'COMPLETED' } }),
    prisma.score.findMany({ where: { userId }, select: { tier: true } }),
  ]);

  const goldCount = scores.filter((s) => s.tier === 'GOLD').length;
  const silverCount = scores.filter((s) => s.tier === 'SILVER').length;
  const bronzeCount = scores.filter((s) => s.tier === 'BRONZE').length;

  const mascots = [
    { id: 'karaboy', name: 'KARABOY', role: 'El anfitrión', unlocked: true, condition: 'Desbloqueado por defecto' },
    { id: 'sombrero', name: 'SOMBRERO', role: 'El host', unlocked: true, condition: 'Desbloqueado por defecto' },
    { id: 'cambita', name: 'CAMBITA', role: 'La diva', unlocked: songsCompleted >= 1, condition: 'Completa tu 1ª canción' },
    { id: 'alpacho', name: 'ALPACHO', role: 'El campeón', unlocked: bronzeCount > 0 || silverCount > 0 || goldCount > 0, condition: 'Obtén al menos BRONZE' },
    { id: 'supay', name: 'SUPAY', role: 'El hype', unlocked: silverCount > 0 || goldCount > 0, condition: 'Obtén al menos SILVER' },
    { id: 'jucumari', name: 'JUCUMARI', role: 'El vibe', unlocked: goldCount > 0, condition: 'Obtén una actuación GOLD' },
    { id: 'paraba', name: 'LA PARABA', role: 'La bocona', unlocked: songsCompleted >= 3, condition: 'Completa 3 canciones' },
    { id: 'taitetu', name: 'TAITETÚ', role: 'El beat', unlocked: songsCompleted >= 5, condition: 'Completa 5 canciones' },
    { id: 'perechola', name: 'LA PERECHOLA', role: 'La reina', unlocked: goldCount >= 2, condition: 'Obtén 2 actuaciones GOLD' },
    { id: 'capi', name: 'CAPI', role: 'El tranqui', unlocked: songsCompleted >= 10, condition: 'Completa 10 canciones' },
  ];

  return res.json({ songsCompleted, scoresCount: scores.length, goldCount, mascots });
});
