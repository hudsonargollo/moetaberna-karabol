import 'dotenv/config';
import { prisma } from '../apps/api/dist/config/db.js';
import { redis } from '../apps/api/dist/config/redis.js';
import { setIo } from '../apps/api/dist/sockets/io.js';
import { castVote, finalizeVotes, finalizeDueVotes, getTally } from '../apps/api/dist/services/votingEngine.js';
import { QueueEngine } from '../apps/api/dist/services/queueEngine.js';
import jwt from 'jsonwebtoken';
import { env } from '../apps/api/dist/config/env.js';

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

// Mock socket.io for engine test
const emittedEvents = [];
setIo({
  to: (room) => ({
    emit: (event, payload) => {
      emittedEvents.push({ room, event, payload });
    },
  }),
});

async function run() {
  console.log('--- Starting P0 Peer Voting & Reward Loop E2E Test ---');

  const testSlug = `test-venue-voting-${Date.now()}`;
  console.log(`1. Setting up test venue: ${testSlug}`);

  const venue = await prisma.venue.create({
    data: {
      name: 'Test Voting Lounge',
      slug: testSlug,
      goldThreshold: 90,
      silverThreshold: 75,
      bronzeThreshold: 60,
      goldDiscountPercent: 30,
      silverDiscountPercent: 20,
      bronzeDiscountPercent: 10,
    },
  });

  const table1 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 1', pin: '1111', qrToken: `qr-t1-${Date.now()}` },
  });
  const table2 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 2', pin: '2222', qrToken: `qr-t2-${Date.now()}` },
  });
  const table3 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 3', pin: '3333', qrToken: `qr-t3-${Date.now()}` },
  });

  const performer = await prisma.user.create({
    data: { email: `performer-${Date.now()}@test.com`, displayName: 'Hudson Performer' },
  });
  const voter1 = await prisma.user.create({
    data: { email: `voter1-${Date.now()}@test.com`, displayName: 'Voter Alice' },
  });
  const voter2 = await prisma.user.create({
    data: { email: `voter2-${Date.now()}@test.com`, displayName: 'Voter Bob' },
  });
  const voter3 = await prisma.user.create({
    data: { email: `voter3-${Date.now()}@test.com`, displayName: 'Voter Carlos' },
  });

  // Record attendance for voters so they are allowed to vote (Vote Integrity P2)
  await prisma.attendance.createMany({
    data: [
      { userId: voter1.id, tableId: table2.id },
      { userId: voter2.id, tableId: table3.id },
      { userId: voter3.id, tableId: table3.id },
    ],
  });

  const engine = new QueueEngine(venue.id);

  // -------------------------------------------------------------
  // Scenario 1: ≥3 Voters, High Score -> GOLD Reward
  // -------------------------------------------------------------
  console.log('\n2. Testing Scenario 1: ≥3 voters with 5★, 5★, 4★ -> Score >= 90 (GOLD Reward)');

  const entry1 = await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: table1.id,
      requestedById: performer.id,
      youtubeVideoId: 'fJ9rUzIMcZQ',
      title: 'Queen - Bohemian Rhapsody',
      status: 'PLAYING',
      position: 0,
      startedAt: new Date(),
    },
  });
  await engine.enqueue(table1.id, entry1.id);

  // Performer tries to vote on self -> should fail
  let selfVoteBlocked = false;
  try {
    await castVote(entry1.id, performer.id, 5);
  } catch (err) {
    if (err.message.includes('propia actuación') || err.status === 403) {
      selfVoteBlocked = true;
    }
  }
  assert(selfVoteBlocked, 'Performer self-vote was correctly rejected with 403');

  // Voters cast votes: 5, 5, 4
  const t1 = await castVote(entry1.id, voter1.id, 5);
  assert(t1.voteCount === 1 && t1.averageVote === 5.0, 'Voter 1 cast 5★');

  const t2 = await castVote(entry1.id, voter2.id, 5);
  assert(t2.voteCount === 2 && t2.averageVote === 5.0, 'Voter 2 cast 5★');

  // Voter 3 casts 4★
  const t3 = await castVote(entry1.id, voter3.id, 4);
  assert(t3.voteCount === 3 && t3.rewardEligible === true, 'Voter 3 cast 4★ -> rewardEligible is true');

  // Check socket events emitted for vote updates
  assert(emittedEvents.some(e => e.event === 'vote:update'), 'Socket event vote:update was emitted');

  // Complete song
  const completed1 = await prisma.queueEntry.update({
    where: { id: entry1.id },
    data: { status: 'COMPLETED', completedAt: new Date(), votingClosesAt: new Date() },
  });
  await engine.onSongCompleted(completed1.tableId);

  // Finalize votes
  const final1 = await finalizeVotes(entry1.id);
  assert(final1 !== null, 'finalizeVotes returned result');
  assert(final1.score.value === 92, `Score computed correctly (expected 92, got ${final1.score.value})`);
  assert(final1.reward !== null, 'Reward was issued');
  assert(final1.reward.tier === 'GOLD', `Reward tier is GOLD (got ${final1.reward.tier})`);

  // Verify DB Score and RewardRedemption records
  const dbScore = await prisma.score.findUnique({ where: { queueEntryId: entry1.id } });
  assert(dbScore !== null && dbScore.tier === 'GOLD', 'DB Score record created with GOLD tier');

  const dbRedemption = await prisma.rewardRedemption.findUnique({ where: { scoreId: dbScore.id } });
  assert(dbRedemption !== null && dbRedemption.discountPercent === 30, 'DB RewardRedemption created with 30% discount');
  assert(typeof dbRedemption.qrCode === 'string' && dbRedemption.qrCode.length >= 16, 'Redemption has valid hex QR code');

  // -------------------------------------------------------------
  // Scenario 2: 2 Voters (< 3 threshold) -> Score recorded, NO Reward
  // -------------------------------------------------------------
  console.log('\n3. Testing Scenario 2: 2 voters with 5★, 5★ (< 3 voter threshold) -> Score recorded, NO Reward');

  const entry2 = await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: table2.id,
      requestedById: voter1.id,
      youtubeVideoId: 'kXYiU_JCYtU',
      title: 'Linkin Park - Numb',
      status: 'PLAYING',
      position: 0,
      startedAt: new Date(),
    },
  });

  await castVote(entry2.id, voter2.id, 5);
  await castVote(entry2.id, voter3.id, 5);

  const tSub = await getTally(entry2.id);
  assert(tSub.voteCount === 2 && tSub.rewardEligible === false, 'Tally has 2 votes and rewardEligible is false');

  await prisma.queueEntry.update({
    where: { id: entry2.id },
    data: { status: 'COMPLETED', completedAt: new Date(), votingClosesAt: new Date() },
  });

  const final2 = await finalizeVotes(entry2.id);
  assert(final2 !== null, 'finalizeVotes created Score for under-threshold performance');
  assert(final2.score.value === 100, `Score is 100 (got ${final2.score.value})`);
  assert(final2.reward === null, 'Reward was NOT issued (below 3 voter minimum)');

  const dbRedemption2 = await prisma.rewardRedemption.findFirst({ where: { scoreId: final2.score.id } });
  assert(dbRedemption2 === null, 'Verified NO RewardRedemption exists in database');

  // -------------------------------------------------------------
  // Scenario 3: Skipped song -> No score, no reward
  // -------------------------------------------------------------
  console.log('\n4. Testing Scenario 3: Skipped song -> No score, no reward');

  const entry3 = await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: table3.id,
      requestedById: voter2.id,
      youtubeVideoId: 'dQw4w9WgXcQ',
      title: 'Rick Astley - Never Gonna Give You Up',
      status: 'SKIPPED',
      position: 0,
    },
  });

  const final3 = await finalizeVotes(entry3.id);
  assert(final3 === null, 'finalizeVotes returned null for SKIPPED entry');

  const dbScore3 = await prisma.score.findUnique({ where: { queueEntryId: entry3.id } });
  assert(dbScore3 === null, 'Verified NO Score exists for SKIPPED song');

  // -------------------------------------------------------------
  // Scenario 4: Process restart mid-grace sweep (finalizeDueVotes)
  // -------------------------------------------------------------
  console.log('\n5. Testing Scenario 4: Startup crash/restart recovery sweep (finalizeDueVotes)');

  const entry4 = await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: table1.id,
      requestedById: performer.id,
      youtubeVideoId: 'L_jWHffIx5E',
      title: 'Smash Mouth - All Star',
      status: 'PLAYING',
      position: 0,
      startedAt: new Date(),
    },
  });

  // Votes cast while playing
  await castVote(entry4.id, voter1.id, 4);
  await castVote(entry4.id, voter2.id, 4);
  await castVote(entry4.id, voter3.id, 4);

  // Performance ended, grace window expired while server was offline
  await prisma.queueEntry.update({
    where: { id: entry4.id },
    data: {
      status: 'COMPLETED',
      completedAt: new Date(Date.now() - 100000),
      votingClosesAt: new Date(Date.now() - 10000),
    },
  });

  // Run startup sweep
  const sweptCount = await finalizeDueVotes(venue.id);
  assert(sweptCount === 1, `finalizeDueVotes finalized 1 due entry (got ${sweptCount})`);

  const dbScore4 = await prisma.score.findUnique({ where: { queueEntryId: entry4.id } });
  assert(dbScore4 !== null && dbScore4.voteCount === 3, 'Sweep created Score row with 3 votes');

  const dbRedemption4 = await prisma.rewardRedemption.findUnique({ where: { scoreId: dbScore4.id } });
  assert(dbRedemption4 !== null, 'Sweep issued reward for eligible performance');

  // Cleanup test data
  const userIds = [performer.id, voter1.id, voter2.id, voter3.id];
  await prisma.attendance.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.rewardRedemption.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.score.deleteMany({ where: { queueEntry: { venueId: venue.id } } });
  await prisma.performanceVote.deleteMany({ where: { queueEntry: { venueId: venue.id } } });
  await prisma.queueEntry.deleteMany({ where: { venueId: venue.id } });
  await prisma.table.deleteMany({ where: { venueId: venue.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.venue.delete({ where: { id: venue.id } });

  console.log('\n🎉 ALL P0 PEER VOTING & REWARD LOOP ACCEPTANCE TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in test script:', err);
  process.exit(1);
});
