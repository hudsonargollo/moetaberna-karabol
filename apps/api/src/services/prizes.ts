import { randomBytes } from 'node:crypto';
import { Prisma, type PrizeRule } from '@prisma/client';
import { prizeTotal, type PrizeActivity, type PrizeProgress } from '@karaokebo/shared';
import { prisma } from '../config/db.js';
import { barNight } from '../utils/venueClock.js';
import { isGuest } from './patron.js';

/**
 * What one person really did at a venue since `from`.
 * A song counts when it was performed: COMPLETED (never SKIPPED) and on stage
 * for at least the venue's minimum. A vote counts when the voter had joined a
 * table of this venue that same night.
 */
export async function prizeActivity(
  userId: string,
  venueId: string,
  from: Date,
  minSongSeconds: number,
): Promise<PrizeActivity> {
  const [entries, votes, seats] = await Promise.all([
    prisma.queueEntry.findMany({
      where: { OR: [{ requestedById: userId }, { partnerId: userId }], venueId, status: 'COMPLETED', completedAt: { gte: from } },
      select: { startedAt: true, completedAt: true },
    }),
    prisma.performanceVote.findMany({
      where: { voterId: userId, createdAt: { gte: from }, queueEntry: { venueId, status: 'COMPLETED' } },
      select: { createdAt: true },
    }),
    prisma.attendance.findMany({ where: { userId, table: { venueId } }, select: { visitDate: true } }),
  ]);

  const songs = entries.filter(
    (e) => e.startedAt && e.completedAt && e.completedAt.getTime() - e.startedAt.getTime() >= minSongSeconds * 1000,
  ).length;
  const seatedNights = new Set(seats.map((s) => barNight(s.visitDate).key));

  return { songs, votes: votes.filter((v) => seatedNights.has(barNight(v.createdAt).key)).length };
}

/**
 * Issues whatever this person has earned and returns their progress per active
 * rule. Safe to call any number of times. Guests get progress but no claims:
 * prizes belong to accounts, like ranking points and discounts.
 */
export async function awardPrizes(userId: string, venueId: string): Promise<PrizeProgress[]> {
  const [venue, user, rules] = await Promise.all([
    prisma.venue.findUnique({
      where: { id: venueId },
      select: { pointsPerSong: true, pointsPerVote: true, prizeMinSongSeconds: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { email: true, phone: true } }),
    prisma.prizeRule.findMany({ where: { venueId, active: true, deletedAt: null }, orderBy: { createdAt: 'asc' } }),
  ]);
  if (!venue || !user) return [];

  const progress: PrizeProgress[] = [];
  for (const rule of rules) {
    const activity = await prizeActivity(userId, venueId, rule.createdAt, venue.prizeMinSongSeconds);
    const total = prizeTotal(rule.goalType, activity, venue.pointsPerSong, venue.pointsPerVote);
    progress.push(await settle(rule, userId, total, !isGuest(user)));
  }
  return progress;
}

async function settle(rule: PrizeRule, userId: string, total: number, canEarn: boolean): Promise<PrizeProgress> {
  const night = barNight().key;
  const claims = await prisma.prizeClaim.findMany({
    where: { ruleId: rule.id, userId },
    select: { seq: true, spent: true, night: true, deletedAt: true },
  });
  // A deleted claim gives back what it spent, simply by not being counted.
  const live = claims.filter((c) => !c.deletedAt);
  let spent = live.reduce((sum, c) => sum + c.spent, 0);
  let tonight = live.filter((c) => c.night === night).length;
  // Without this the returned songs would mint the same prize again seconds later.
  const held = claims.some((c) => c.deletedAt && barNight(c.deletedAt).key === night);
  let seq = claims.reduce((max, c) => Math.max(max, c.seq), 0);

  while (canEarn && !held && tonight < rule.nightlyLimit && total - spent >= rule.goalValue) {
    try {
      await prisma.prizeClaim.create({
        data: {
          ruleId: rule.id,
          userId,
          seq: ++seq,
          spent: rule.goalValue,
          prizeName: rule.name,
          night,
          qrCode: randomBytes(16).toString('hex'),
        },
      });
    } catch (err) {
      // Another request issued this same one a moment ago.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') break;
      throw err;
    }
    spent += rule.goalValue;
    tonight += 1;
  }

  return {
    ruleId: rule.id,
    name: rule.name,
    goalType: rule.goalType,
    goalValue: rule.goalValue,
    current: Math.min(rule.goalValue, Math.max(0, total - spent)),
    nightlyLimit: rule.nightlyLimit,
    doneTonight: tonight >= rule.nightlyLimit,
    heldTonight: held,
  };
}

/** Fire-and-forget form for the singing and voting paths: a prize must never break either. */
export async function awardPrizesQuietly(userId: string, venueId: string): Promise<void> {
  try {
    await awardPrizes(userId, venueId);
  } catch (err) {
    console.error(`[prizes] award failed user=${userId}`, err);
  }
}

export type RedeemResult = 'ok' | 'used' | 'deleted' | 'nightly-limit';

/** Marks a claim used, once. The nightly limit holds here too, so saved-up prizes cannot all be drunk at once. */
export async function redeemClaim(claimId: string, staffId: string): Promise<RedeemResult> {
  const night = barNight().key;
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const claim = await tx.prizeClaim.findUniqueOrThrow({ where: { id: claimId }, include: { rule: true } });
          if (claim.deletedAt) return 'deleted' as const;
          if (claim.redeemedAt) return 'used' as const;
          const tonight = await tx.prizeClaim.count({
            where: { ruleId: claim.ruleId, userId: claim.userId, redeemedNight: night, deletedAt: null },
          });
          if (tonight >= claim.rule.nightlyLimit) return 'nightly-limit' as const;
          await tx.prizeClaim.update({
            where: { id: claimId },
            data: { redeemedAt: new Date(), redeemedNight: night, redeemedById: staffId },
          });
          return 'ok' as const;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err) {
      // Two taps at once: the loser reads again and finds it used.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034' && attempt < 3) continue;
      throw err;
    }
  }
}
