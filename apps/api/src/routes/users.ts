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

  const mascots = [
    { id: 'riffa', name: 'RIFFA', role: 'El guitarra', unlocked: true, condition: 'Desbloqueado por defecto' },
    { id: 'furia', name: 'FURIA', role: 'La voz', unlocked: songsCompleted >= 1, condition: 'Completa tu 1ª canción' },
    { id: 'turbo', name: 'TURBO', role: 'El batería', unlocked: goldCount > 0, condition: 'Obtén una actuación GOLD' },
  ];

  return res.json({ songsCompleted, scoresCount: scores.length, goldCount, mascots });
});
