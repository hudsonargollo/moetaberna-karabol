import { Router } from 'express';
import { z } from 'zod';
import { INVITE_SECONDS, SocketEvent, cleanSongTitle } from '@karaokebo/shared';
import type { SingInvite } from '@prisma/client';
import { prisma } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { NO_TABLE_QUEUE_MESSAGE, NO_WHATSAPP_MESSAGE, isSeatedTonight, missingWhatsapp } from '../services/patron.js';
import { NIGHT_CODE_MESSAGE, hasNightAccess } from '../services/nightCode.js';
import { getIo, userRoom } from '../sockets/io.js';
import { startOfBarNight } from '../utils/venueClock.js';
import { addToQueue, songRefusal } from './queue.js';

/**
 * Duets and battles between two real phones: one patron picks a song and a
 * person in the bar, that person accepts on theirs, and only then does the song
 * join the list with both names on it.
 */
export const invitesRouter = Router();

/** After a "no", the same person cannot be asked again by the same one for this long. */
const DECLINE_PAUSE_MS = 5 * 60 * 1000;

const ping = (invite: SingInvite) =>
  getIo().to(userRoom(invite.fromId)).to(userRoom(invite.toId)).emit(SocketEvent.INVITE, { inviteId: invite.id });

async function names(ids: string[]) {
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true, avatar: true } });
  return new Map(users.map((u) => [u.id, u]));
}

/** Why this person cannot take part tonight, or null. */
async function blocked(userId: string, venueId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, whatsapp: true, role: true } });
  if (!user) return { status: 401, error: 'Sesión expirada — vuelve a entrar' };
  if (missingWhatsapp(user)) return { status: 403, error: NO_WHATSAPP_MESSAGE };
  if (!(await isSeatedTonight(userId, venueId))) return { status: 403, error: NO_TABLE_QUEUE_MESSAGE };
  if (user.role === 'PATRON' && !(await hasNightAccess(venueId, userId))) {
    return { status: 403, error: NIGHT_CODE_MESSAGE, reason: 'code', venueId };
  }
  return null;
}

// Who can be asked: everyone else who sat at a table of this bar tonight. Only
// for someone who is sitting here too.
invitesRouter.get('/people/:venueId', requireAuth, async (req, res) => {
  const { venueId } = req.params;
  const me = req.auth!.userId;
  if (!(await isSeatedTonight(me, venueId))) return res.status(403).json({ error: NO_TABLE_QUEUE_MESSAGE });

  const seats = await prisma.attendance.findMany({
    where: {
      visitDate: { gte: startOfBarNight() },
      table: { venueId },
      userId: { not: me },
      user: { role: 'PATRON', displayName: { not: null } },
    },
    orderBy: { visitDate: 'desc' },
    select: { userId: true, table: { select: { label: true } }, user: { select: { displayName: true, avatar: true } } },
  });

  const seen = new Set<string>();
  const people = [];
  for (const seat of seats) {
    if (seen.has(seat.userId)) continue;
    seen.add(seat.userId);
    const room = await getIo().in(userRoom(seat.userId)).fetchSockets();
    people.push({
      userId: seat.userId,
      name: seat.user.displayName,
      avatar: seat.user.avatar,
      tableLabel: seat.table.label,
      online: room.length > 0,
    });
  }
  people.sort((a, b) => Number(b.online) - Number(a.online));
  return res.json(people);
});

// The invites a phone has to know about: waiting for my answer, and my own.
invitesRouter.get('/mine/:venueId', requireAuth, async (req, res) => {
  const me = req.auth!.userId;
  const rows = await prisma.singInvite.findMany({
    where: {
      venueId: req.params.venueId,
      OR: [{ toId: me }, { fromId: me }],
      createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
  });
  const who = await names(rows.flatMap((r) => [r.fromId, r.toId]));
  return res.json(
    rows.map((r) => ({
      id: r.id,
      mode: r.mode,
      title: r.title,
      status: r.status === 'PENDING' && r.expiresAt.getTime() <= Date.now() ? 'EXPIRED' : r.status,
      incoming: r.toId === me,
      name: who.get(r.toId === me ? r.fromId : r.toId)?.displayName ?? 'Cantante',
      expiresAt: r.expiresAt,
    })),
  );
});

const inviteSchema = z.object({
  venueId: z.string(),
  tableId: z.string(),
  toId: z.string(),
  mode: z.enum(['DUO', 'BATTLE']),
  youtubeVideoId: z.string().regex(/^[\w-]{11}$/),
  title: z.string().min(1),
  singerName: z.string().min(1).max(40).optional(),
});

invitesRouter.post('/', requireAuth, async (req, res) => {
  const parsed = inviteSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { venueId, tableId, toId, mode, youtubeVideoId, title, singerName } = parsed.data;
  const me = req.auth!.userId;
  if (toId === me) return res.status(400).json({ error: 'Elige a otra persona' });

  const no = await blocked(me, venueId);
  if (no) {
    const { status, ...body } = no;
    return res.status(status).json(body);
  }
  const table = await prisma.table.findFirst({ where: { id: tableId, venueId }, select: { id: true } });
  if (!table) return res.status(404).json({ error: 'Mesa no encontrada. Por favor reingresa a tu mesa.' });
  if (!(await isSeatedTonight(toId, venueId))) return res.status(409).json({ error: 'Esa persona ya no está en el bar' });

  const snubbed = await prisma.singInvite.findFirst({
    where: { fromId: me, toId, status: 'DECLINED', createdAt: { gte: new Date(Date.now() - DECLINE_PAUSE_MS) } },
  });
  if (snubbed) return res.status(429).json({ error: 'Te dijo que no hace un momento — prueba con otra persona' });

  const refused = await songRefusal(venueId, youtubeVideoId, title);
  if (refused) return res.status(422).json(refused);

  if (singerName) await prisma.user.update({ where: { id: me }, data: { displayName: singerName.trim() } });

  // One open invite per person: asking someone else withdraws the last one.
  const old = await prisma.singInvite.findMany({ where: { fromId: me, status: 'PENDING' } });
  await prisma.singInvite.updateMany({ where: { fromId: me, status: 'PENDING' }, data: { status: 'CANCELLED' } });
  old.forEach(ping);

  const invite = await prisma.singInvite.create({
    data: {
      venueId,
      tableId,
      fromId: me,
      toId,
      mode,
      youtubeVideoId,
      title: cleanSongTitle(title),
      expiresAt: new Date(Date.now() + INVITE_SECONDS * 1000),
    },
  });
  ping(invite);
  return res.status(201).json({ id: invite.id, expiresAt: invite.expiresAt });
});

invitesRouter.post('/:id/accept', requireAuth, async (req, res) => {
  const me = req.auth!.userId;
  const invite = await prisma.singInvite.findUnique({ where: { id: req.params.id } });
  if (!invite || invite.toId !== me) return res.status(404).json({ error: 'Invitación no encontrada' });
  if (invite.status !== 'PENDING' || invite.expiresAt.getTime() <= Date.now()) {
    return res.status(409).json({ error: 'La invitación ya no está vigente' });
  }
  const no = await blocked(me, invite.venueId);
  if (no) {
    const { status, ...body } = no;
    return res.status(status).json(body);
  }
  const refused = await songRefusal(invite.venueId, invite.youtubeVideoId, invite.title);
  if (refused) return res.status(422).json(refused);

  // The claim: two taps, or a tap racing a cancel, add the song only once.
  const claimed = await prisma.singInvite.updateMany({
    where: { id: invite.id, status: 'PENDING' },
    data: { status: 'ACCEPTED' },
  });
  if (!claimed.count) return res.status(409).json({ error: 'La invitación ya no está vigente' });

  const who = await names([me]);
  const entry = await addToQueue({
    venueId: invite.venueId,
    tableId: invite.tableId,
    requestedById: invite.fromId,
    partnerId: me,
    partnerName: who.get(me)?.displayName ?? 'Cantante',
    youtubeVideoId: invite.youtubeVideoId,
    title: invite.title,
    mode: invite.mode,
  });
  ping(invite);
  return res.status(201).json(entry);
});

// "No" from whoever was asked, "never mind" from whoever asked.
invitesRouter.post('/:id/decline', requireAuth, async (req, res) => {
  const me = req.auth!.userId;
  const invite = await prisma.singInvite.findUnique({ where: { id: req.params.id } });
  if (!invite || (invite.toId !== me && invite.fromId !== me)) return res.status(404).json({ error: 'Invitación no encontrada' });
  await prisma.singInvite.updateMany({
    where: { id: invite.id, status: 'PENDING' },
    data: { status: invite.toId === me ? 'DECLINED' : 'CANCELLED' },
  });
  ping(invite);
  return res.status(204).send();
});
