import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { prisma } from '../apps/api/dist/config/db.js';
import { env } from '../apps/api/dist/config/env.js';

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

async function run() {
  console.log('--- Starting P2 Vote Integrity (Table Attendance Gating) E2E Test ---');
  const API_URL = `http://localhost:${env.port}`;

  const testSlug = `test-integrity-venue-${Date.now()}`;
  const venue = await prisma.venue.create({
    data: { name: 'Integrity Lounge', slug: testSlug },
  });

  const table = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 5', pin: '5555', qrToken: `qr-i-1-${Date.now()}` },
  });

  const performer = await prisma.user.create({
    data: { email: `perf-i-${Date.now()}@test.com`, displayName: 'Performer Integrity' },
  });
  const outsider = await prisma.user.create({
    data: { email: `outsider-i-${Date.now()}@test.com`, displayName: 'Outsider Voter' },
  });
  const joinedVoter = await prisma.user.create({
    data: { email: `joined-i-${Date.now()}@test.com`, displayName: 'Joined Voter' },
  });

  const performerToken = jwt.sign({ userId: performer.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);
  const outsiderToken = jwt.sign({ userId: outsider.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);
  const joinedVoterToken = jwt.sign({ userId: joinedVoter.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);

  // 1. Create a playing entry
  const entry = await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: table.id,
      requestedById: performer.id,
      youtubeVideoId: 'fJ9rUzIMcZQ',
      title: 'Queen - Bohemian Rhapsody',
      status: 'PLAYING',
      position: 0,
      startedAt: new Date(),
    },
  });

  // 2. Outsider (has NOT joined a table) attempts to vote -> should get 403
  console.log('\n2. Testing outsider vote without table join -> 403');
  const voteOutsiderRes = await fetch(`${API_URL}/performances/${entry.id}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outsiderToken}` },
    body: JSON.stringify({ value: 5 }),
  });
  assert(voteOutsiderRes.status === 403, 'Outsider vote rejected with 403');
  const errJson = await voteOutsiderRes.json();
  assert(errJson.error.includes('mesa'), 'Error message requires joining a table');

  // 3. Joined voter joins table via POST /tables/join
  console.log('\n3. Joined voter joins table via POST /tables/join');
  const joinRes = await fetch(`${API_URL}/tables/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${joinedVoterToken}` },
    body: JSON.stringify({ venueSlug: venue.slug, pin: '5555' }),
  });
  assert(joinRes.status === 200, 'POST /tables/join succeeded with 200');

  // 4. Joined voter votes -> should succeed (200)
  console.log('\n4. Joined voter casts vote -> 200');
  const voteJoinedRes = await fetch(`${API_URL}/performances/${entry.id}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${joinedVoterToken}` },
    body: JSON.stringify({ value: 5 }),
  });
  assert(voteJoinedRes.status === 200, 'Joined voter vote accepted with 200');

  // Cleanup
  const userIds = [performer.id, outsider.id, joinedVoter.id];
  await prisma.attendance.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.performanceVote.deleteMany({ where: { queueEntryId: entry.id } });
  await prisma.queueEntry.delete({ where: { id: entry.id } });
  await prisma.table.delete({ where: { id: table.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.venue.delete({ where: { id: venue.id } });

  console.log('\n🎉 ALL P2 VOTE INTEGRITY (ATTENDANCE GATING) TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in vote integrity test:', err);
  process.exit(1);
});
