import { Router } from 'express';
import { z } from 'zod';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import {
  YoutubeUnavailableError,
  checkPlayability,
  searchKaraoke,
  searchLocalCatalog,
  SEED_CATALOG,
} from '../services/youtubeClient.js';

export const youtubeRouter = Router();

const searchSchema = z.object({ q: z.string().min(1).max(100) });

// 3.1 YouTube Integration — search with automatic local catalog fallback and query caching
// Public: the song-first onboarding has guests searching before they have an
// account, and a token is never a prerequisite to picking a song.
youtubeRouter.get('/search', optionalAuth, async (req, res) => {
  const parsed = searchSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    return res.json(await searchKaraoke(parsed.data.q));
  } catch (err) {
    if (err instanceof YoutubeUnavailableError) {
      // Degrade gracefully to local catalog
      const fallback = await searchLocalCatalog(parsed.data.q);
      return res.json(fallback.length > 0 ? fallback : SEED_CATALOG.slice(0, 5));
    }
    throw err;
  }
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
