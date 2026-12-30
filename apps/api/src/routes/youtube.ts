import { Router, type Request } from 'express';
import { z } from 'zod';
import { isBannedMusic } from '@karaokebo/shared';
import { redis } from '../config/redis.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import {
  YoutubeUnavailableError,
  checkPlayability,
  isQuotaExhausted,
  searchKaraoke,
  searchLocalCatalog,
} from '../services/youtubeClient.js';

export const youtubeRouter = Router();

const searchSchema = z.object({ q: z.string().min(1).max(100), suggest: z.string().optional() });

// The whole bar may share one address, so this only stops a runaway client from
// spending the day's searches in minutes.
const LIVE_PER_WINDOW = 30;
const WINDOW_SECONDS = 600;

async function overLimit(req: Request): Promise<boolean> {
  const ip = req.header('cf-connecting-ip') ?? req.header('x-real-ip') ?? req.ip;
  const key = `yt:rate:${ip}`;
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, WINDOW_SECONDS);
  return count > LIVE_PER_WINDOW;
}

// 3.1 YouTube Integration — search with automatic local catalog fallback and query caching
// Public: the song-first onboarding has guests searching before they have an
// account, and a token is never a prerequisite to picking a song.
// `suggest=1` is what a client sends while someone types: catalog only, no quota.
youtubeRouter.get('/search', optionalAuth, async (req, res) => {
  const parsed = searchSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { q, suggest } = parsed.data;

  if (suggest) return res.json(isBannedMusic(q) ? [] : await searchLocalCatalog(q));

  const limited = await overLimit(req);
  const results = limited ? (isBannedMusic(q) ? [] : await searchLocalCatalog(q)) : await searchKaraoke(q);
  if (results.length === 0 && !isBannedMusic(q) && (limited || (await isQuotaExhausted()))) {
    return res.status(503).json({ error: 'YouTube no está disponible ahora. Prueba con otra canción o pide ayuda en la barra.' });
  }
  return res.json(results);
});

// Popular / offline catalog endpoint
youtubeRouter.get('/catalog', requireAuth, async (_req, res) => {
  const songs = await searchLocalCatalog('*');
  return res.json(songs);
});

// Lets a client pre-check a video (e.g. one pasted by URL) before queueing it.
youtubeRouter.get('/playable/:videoId', requireAuth, async (req, res) => {
  try {
    const verdicts = await checkPlayability([req.params.videoId]);
    return res.json(verdicts[req.params.videoId]);
  } catch (err) {
    if (err instanceof YoutubeUnavailableError) return res.status(503).json({ error: 'No se pudo verificar el video' });
    throw err;
  }
});
