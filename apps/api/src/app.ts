import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { authRouter } from './routes/auth.js';
import { tablesRouter } from './routes/tables.js';
import { queueRouter } from './routes/queue.js';
import { invitesRouter } from './routes/invites.js';
import { walletRouter } from './routes/wallet.js';
import { performancesRouter } from './routes/performances.js';
import { youtubeRouter } from './routes/youtube.js';
import { venuesRouter } from './routes/venues.js';
import { usersRouter } from './routes/users.js';
import { screenItemsRouter } from './routes/screenItems.js';
import { musicRouter } from './routes/music.js';
import { siteRouter } from './routes/site.js';
import { prizesRouter } from './routes/prizes.js';
import { nightCodeRouter } from './routes/nightCode.js';

export const app = express();

app.use(cors({ origin: env.corsOrigin }));
// Posters and photos arrive inside the request body, so these routes alone take more.
app.use(['/screen-items', '/site'], express.json({ limit: '3mb' }));
app.use(express.json());

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// Public API endpoints the React static front-end calls from its own origin.
// Both were already implemented in their routers; expose them at the root path
// the SPA (deployed on karabol.clubemkt.digital / karaoke.clubemkt.digital)
// actually hits. All other route declarations (queue, wallet, performances,
// youtube, venues, users, auth, tables) are JSON-only up to this point.
app.get('/venues/public', async (_req, res) => {
  const { prisma } = await import('./config/db.js');
  const venues = await prisma.venue.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, slug: true },
  });
  res.setHeader('Vary', 'Origin');
  return res.json(venues);
});

// Board is served by the queue router (GET /board and /:tenantId/board),
// which are tenant-scoped and call the same same-origin API the panel uses.
// No standalone board route is needed here.

app.get('/board', (req, res) => {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  res.redirect(302, `${env.publicAppUrl}/board${query}`);
});

app.use('/auth', authRouter);
app.use('/tables', tablesRouter);
app.use('/queue', queueRouter);
app.use('/invites', invitesRouter);
app.use('/wallet', walletRouter);
app.use('/performances', performancesRouter);
app.use('/youtube', youtubeRouter);
app.use('/venues', venuesRouter);
app.use('/users', usersRouter);
app.use('/screen-items', screenItemsRouter);
app.use('/music', musicRouter);
app.use('/site', siteRouter);
app.use('/prizes', prizesRouter);
app.use('/night-code', nightCodeRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});
