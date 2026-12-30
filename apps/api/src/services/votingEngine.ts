import {
  BATTLE_LEAD,
  BATTLE_RIVAL,
  SocketEvent,
  VOTE_MAX,
  VOTE_MIN,
  VOTING_GRACE_SECONDS,
  cleanSongTitle,
  isBattle,
  songPoints,
  stageName,
  tallyVotes,
  type VoteTally,
} from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { getIo, venueRoom } from '../sockets/io.js';
import { issueRewardForScore } from './rewardEngine.js';
import { awardPrizesQuietly } from './prizes.js';
import { startOfBarNight } from '../utils/venueClock.js';
import { NO_TABLE_MESSAGE, NO_WHATSAPP_MESSAGE, isGuest, isSeatedTonight, missingWhatsapp } from './patron.js';

/**
 * 3.4 Peer Voting — replaces the DSP scoring pipeline (see shared/voting.ts
 * for why). Lifecycle per performance:
 *
 *   NOW_PLAYING  -> the singer is on stage; no ballot yet
 *   completed    -> the song is over: `votingClosesAt = now + grace` and the
 *                   VOTE_OPEN broadcast lands, so the room votes on what it just
 *                   heard rather than on the encore it is waiting for
 *   closesAt     -> `finalizeVotes`: tally frozen into a Score + ranking points,
 *                   reward issued if enough people voted, VOTE_FINAL broadcast
 *
 * The close is scheduled in-process with a timer AND persisted, so a restart
 * can still finalize windows it slept through (`finalizeDueVotes`).
 */

export class VoteError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export async function getTally(queueEntryId: string): Promise<VoteTally> {
  const votes = await prisma.performanceVote.findMany({ where: { queueEntryId }, select: { value: true } });
  return tallyVotes(votes.map((v) => v.value));
}

function isOpen(entry: { status: string; votingClosesAt: Date | null }): boolean {
  return entry.status === 'COMPLETED' && !!entry.votingClosesAt && entry.votingClosesAt.getTime() > Date.now();
}

export async function castVote(queueEntryId: string, voterId: string, value: number): Promise<VoteTally> {
  if (!Number.isInteger(value) || value < VOTE_MIN || value > VOTE_MAX) {
    throw new VoteError(`El voto debe ser un entero entre ${VOTE_MIN} y ${VOTE_MAX}`, 400);
  }

  const entry = await prisma.queueEntry.findUnique({
    where: { id: queueEntryId },
  });
  if (!entry) throw new VoteError('Actuación no encontrada', 404);
  if (entry.requestedById === voterId || entry.partnerId === voterId) {
    throw new VoteError('No puedes votar tu propia actuación', 403);
  }
  if (isBattle(entry) && value !== BATTLE_LEAD && value !== BATTLE_RIVAL) {
    throw new VoteError('En una batalla se vota por uno de los dos', 400);
  }
  if (entry.votesFinalizedAt || !isOpen(entry)) {
    throw new VoteError(
      entry.status === 'PLAYING' ? 'La papeleta abre cuando termine la canción' : 'La votación para esta actuación ya cerró',
      409,
    );
  }

  // 3.2 Vote Integrity: verify voter has active table attendance at this venue tonight
  const voter = await prisma.user.findUnique({ where: { id: voterId }, select: { email: true, whatsapp: true } });
  if (!voter) throw new VoteError('Sesión expirada — vuelve a entrar', 401);
  if (missingWhatsapp(voter)) throw new VoteError(NO_WHATSAPP_MESSAGE, 403);
  if (!(await isSeatedTonight(voterId, entry.venueId))) {
    throw new VoteError(NO_TABLE_MESSAGE, 403);
  }

  // Re-voting overwrites: people change their mind at the last chorus.
  await prisma.performanceVote.upsert({
    where: { queueEntryId_voterId: { queueEntryId, voterId } },
    create: { queueEntryId, voterId, value },
    update: { value },
  });

  await awardPrizesQuietly(voterId, entry.venueId);

  const tally = await getTally(queueEntryId);
  getIo().to(venueRoom(entry.venueId)).emit(SocketEvent.VOTE_UPDATE, { queueEntryId, tally });
  return tally;
}

/**
 * Call when a performance ends. Opens the ballot for the grace period, then
 * freezes it. VOTE_OPEN belongs here and not at song start: the room is asked to
 * judge what it just heard, which is also what holds the queue between songs.
 */
/**
 * The fields every ballot-facing payload reads off an entry. Scalars cannot ride
 * an `include` in Prisma 5, so this select is the one source of truth.
 */
const OPEN_ENTRY_SELECT = {
  id: true,
  venueId: true,
  tableId: true,
  status: true,
  title: true,
  mode: true,
  youtubeVideoId: true,
  position: true,
  requestedById: true,
  guestName: true,
  partnerId: true,
  partnerName: true,
  votingClosesAt: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  table: { select: { label: true } },
  requestedBy: { select: { displayName: true, avatar: true } },
} as const;

/** Adds the name the screens print and, for a battle ballot, the two sides. */
export function withStageName<
  T extends { mode: string; partnerName: string | null; guestName: string | null; requestedBy: { displayName: string | null } | null },
>(entry: T) {
  const leadName = entry.requestedBy?.displayName || entry.guestName || 'Cantante';
  return { ...entry, leadName, singerName: stageName(leadName, entry.partnerName, entry.mode) };
}

export async function scheduleVoteClose(queueEntryId: string): Promise<Date> {
  const closesAt = new Date(Date.now() + VOTING_GRACE_SECONDS * 1000);
  const entry = await prisma.queueEntry.update({
    where: { id: queueEntryId },
    data: { votingClosesAt: closesAt },
    select: OPEN_ENTRY_SELECT,
  });
  getIo()
    .to(venueRoom(entry.venueId))
    .emit(SocketEvent.VOTE_OPEN, { queueEntryId, entry: withStageName(entry), closesAt });
  // Every finish path comes through here, so this is where the singer's song counts.
  for (const id of [entry.requestedById, entry.partnerId]) if (id) await awardPrizesQuietly(id, entry.venueId);

  const timer = setTimeout(() => {
    finalizeVotes(queueEntryId).catch((err) => console.error('[voting] finalize failed', queueEntryId, err));
  }, VOTING_GRACE_SECONDS * 1000);
  timer.unref(); // never keep the process alive just for this

  return closesAt;
}

/**
 * Ranking points for one finished performance: the crowd's score, discounted by
 * how little of the room turned up and by how many *other* songs that singer
 * already sang tonight. See shared/voting.ts (songPoints).
 */
async function rankPoints(
  entry: { id: string; venueId: string; title: string; completedAt: Date | null },
  userId: string,
  score: number,
  voteCount: number,
): Promise<number> {
  const nightStart = startOfBarNight(entry.completedAt ?? new Date());

  const prior = await prisma.queueEntry.findMany({
    where: {
      venueId: entry.venueId,
      OR: [{ requestedById: userId }, { partnerId: userId }],
      status: 'COMPLETED',
      id: { not: entry.id },
      completedAt: { gte: nightStart },
    },
    select: { title: true },
  });

  const ownKey = cleanSongTitle(entry.title).toLowerCase();
  const distinctSongsBefore = new Set(
    prior.map((e) => cleanSongTitle(e.title).toLowerCase()).filter((t) => t && t !== ownKey),
  ).size;

  return songPoints(score, voteCount, distinctSongsBefore);
}

export interface BattleResult {
  lead: { name: string; votes: number };
  rival: { name: string; votes: number };
  /** Null is a draw. */
  winner: string | null;
}

/**
 * Counts the ballot, once. Every singer with an account gets a Score: a duet
 * shares the crowd's stars, a battle splits it by each side's share of the votes.
 * The discount reward stays with whoever asked for the song, and battles give none.
 * Performances nobody voted on get no Score — a 0 would drag the singer's
 * average down for a quiet night, which isn't their fault.
 */
export async function finalizeVotes(queueEntryId: string) {
  // The claim: a timer and a sweep racing each other count it once.
  const claimed = await prisma.queueEntry.updateMany({
    where: { id: queueEntryId, status: 'COMPLETED', votesFinalizedAt: null },
    data: { votesFinalizedAt: new Date() },
  });
  if (!claimed.count) return null;

  const entry = await prisma.queueEntry.findUniqueOrThrow({
    where: { id: queueEntryId },
    include: { requestedBy: { select: { id: true, displayName: true, email: true, phone: true } } },
  });

  const tally = await getTally(queueEntryId);
  const room = getIo().to(venueRoom(entry.venueId));
  const battle = isBattle(entry);
  const leadVotes = tally.distribution[BATTLE_LEAD - 1];
  const rivalVotes = tally.distribution[BATTLE_RIVAL - 1];
  const result: BattleResult | null = battle
    ? {
        lead: { name: entry.requestedBy?.displayName || entry.guestName || 'Cantante', votes: leadVotes },
        rival: { name: entry.partnerName || 'Cantante', votes: rivalVotes },
        winner: null,
      }
    : null;
  if (result && leadVotes !== rivalVotes) result.winner = leadVotes > rivalVotes ? result.lead.name : result.rival.name;

  let reward: Awaited<ReturnType<typeof issueRewardForScore>> = null;
  if (tally.voteCount > 0) {
    // A guest gets no Score row: ranking points and rewards belong to accounts,
    // and that is exactly what the account pitch sells.
    const partner = entry.partnerId
      ? await prisma.user.findUnique({ where: { id: entry.partnerId }, select: { id: true, email: true, phone: true } })
      : null;
    const singers = [
      { user: entry.requestedBy, votes: leadVotes, lead: true },
      { user: partner, votes: rivalVotes, lead: false },
    ];
    for (const singer of singers) {
      if (!singer.user || isGuest(singer.user)) continue;
      const value = battle ? Math.round((singer.votes / tally.voteCount) * 100) : tally.value;
      const score = await prisma.score.create({
        data: {
          queueEntryId,
          userId: singer.user.id,
          value,
          points: await rankPoints(entry, singer.user.id, value, tally.voteCount),
          voteCount: battle ? singer.votes : tally.voteCount,
          averageVote: battle ? null : tally.averageVote,
        },
      });
      if (singer.lead && !battle && tally.rewardEligible) {
        reward = await issueRewardForScore(score.id);
        if (reward) await prisma.score.update({ where: { id: score.id }, data: { tier: reward.tier } });
      }
    }
  }

  room.emit(SocketEvent.VOTE_FINAL, { queueEntryId, tally, reward, battle: result });
  if (reward) room.emit(SocketEvent.REWARD_ISSUED, { userId: entry.requestedById, ...reward });

  return { tally, reward, battle: result };
}

/** Sweep for windows whose timer was lost (restart, crash). Safe to call often. */
export async function finalizeDueVotes(venueId?: string): Promise<number> {
  const due = await prisma.queueEntry.findMany({
    where: {
      ...(venueId ? { venueId } : {}),
      status: 'COMPLETED',
      votesFinalizedAt: null,
      votingClosesAt: { lte: new Date() },
      votes: { some: {} },
    },
    select: { id: true },
  });
  for (const { id } of due) await finalizeVotes(id);
  return due.length;
}

/**
 * The single performance a venue's patrons can vote on right now, if any.
 * Deliberately not the song on stage: the ballot belongs to the performance that
 * just finished, which is the one the room actually heard.
 */
export async function findOpenPerformance(venueId: string) {
  return prisma.queueEntry.findFirst({
    where: { venueId, status: 'COMPLETED', votesFinalizedAt: null, votingClosesAt: { gt: new Date() } },
    orderBy: { completedAt: 'desc' },
    select: OPEN_ENTRY_SELECT,
  });
}
