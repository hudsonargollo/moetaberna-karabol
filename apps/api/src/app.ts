import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { authRouter } from './routes/auth.js';
import { tablesRouter } from './routes/tables.js';
import { queueRouter } from './routes/queue.js';
import { walletRouter } from './routes/wallet.js';
import { performancesRouter } from './routes/performances.js';
import { youtubeRouter } from './routes/youtube.js';
import { venuesRouter } from './routes/venues.js';
import { usersRouter } from './routes/users.js';

export const app = express();

app.use(cors({ origin: env.corsOrigin }));
app.use(express.json());

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.get('/board', (req, res) => {
  const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  res.redirect(302, `https://karabol.clubemkt.online/board${query}`);
});

app.use('/auth', authRouter);
app.use('/tables', tablesRouter);
app.use('/queue', queueRouter);
app.use('/wallet', walletRouter);
app.use('/performances', performancesRouter);
app.use('/youtube', youtubeRouter);
app.use('/venues', venuesRouter);
app.use('/users', usersRouter);

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});
