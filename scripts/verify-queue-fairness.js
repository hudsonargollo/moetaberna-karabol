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
  console.log('--- Starting P1 Queue Fairness (Anti-Monopoly + ETA) E2E Test ---');
  const API_URL = `http://localhost:${env.port}`;

  const testSlug = `test-fairness-venue-${Date.now()}`;
  const venue = await prisma.venue.create({
    data: { name: 'Fairness Lounge', slug: testSlug },
  });

  const table1 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 1', pin: '1111', qrToken: `qr-f-1-${Date.now()}` },
  });
  const table2 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 2', pin: '2222', qrToken: `qr-f-2-${Date.now()}` },
  });

  const patron = await prisma.user.create({
    data: { email: `patron-f-${Date.now()}@test.com`, displayName: 'Patron Fairness', whatsapp: '+59170000001' },
  });
  // Singing needs a seat in this bar tonight.
  await prisma.attendance.create({ data: { userId: patron.id, tableId: table1.id } });
  const patronToken = jwt.sign({ userId: patron.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);

  // 1. Enqueue song A first time -> should succeed (201)
  console.log('\n1. Enqueueing song first time (Anti-Monopoly Cooldown Test)');
  const res1 = await fetch(`${API_URL}/queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patronToken}` },
    body: JSON.stringify({
      venueId: venue.id,
      tableId: table1.id,
      youtubeVideoId: 'fJ9rUzIMcZQ',
      title: 'Queen - We Are The Champions',
      mode: 'SOLO',
    }),
  });
  if (res1.status !== 201) {
    console.log('res1 error body:', await res1.text());
  }
  assert(res1.status === 201, 'First enqueue succeeded with 201');

  // 2. Enqueue same song A second time immediately -> should be rejected with 422 (cooldown)
  const res2 = await fetch(`${API_URL}/queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patronToken}` },
    body: JSON.stringify({
      venueId: venue.id,
      tableId: table2.id,
      youtubeVideoId: 'fJ9rUzIMcZQ',
      title: 'Queen - We Are The Champions',
      mode: 'SOLO',
    }),
  });
  assert(res2.status === 422, 'Second enqueue of same song within cooldown rejected with 422');
  const errJson = await res2.json();
  assert(errJson.error.includes('recientemente'), 'Error message mentions recent play/queue');

  // 3. Enqueue different song B -> should succeed (201)
  const res3 = await fetch(`${API_URL}/queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patronToken}` },
    body: JSON.stringify({
      venueId: venue.id,
      tableId: table2.id,
      youtubeVideoId: 'kXYiU_JCYtU',
      title: 'Michael Jackson - Thriller',
      mode: 'SOLO',
    }),
  });
  assert(res3.status === 201, 'Enqueueing different song succeeded');

  // Enqueue song C -> should succeed (201)
  const res4 = await fetch(`${API_URL}/queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patronToken}` },
    body: JSON.stringify({
      venueId: venue.id,
      tableId: table1.id,
      youtubeVideoId: 'dQw4w9WgXcQ',
      title: 'Rick Astley - Never Gonna Give You Up',
      mode: 'SOLO',
    }),
  });
  assert(res4.status === 201, 'Enqueueing third song succeeded');

  // 4. Check ETA on queue endpoint GET /queue/:venueId and GET /queue/:venueId/board
  console.log('\n4. Verifying ETA estimation on queue entries');
  const getQueueRes = await fetch(`${API_URL}/queue/${venue.id}`, {
    headers: { Authorization: `Bearer ${patronToken}` },
  });
  assert(getQueueRes.status === 200, 'GET /queue/:venueId returned 200');
  const queueEntries = await getQueueRes.json();
  console.log('queueEntries:', queueEntries);
  assert(queueEntries.length >= 2, 'Queue has entries');
  assert(queueEntries[0].eta === 'AHORA' || queueEntries[0].eta === 'SIGUIENTE', 'First entry has correct ETA');
  assert(typeof queueEntries[2].eta === 'string' && queueEntries[2].eta.includes('min'), 'Third entry has estimated time in minutes (~X min)');

  const boardRes = await fetch(`${API_URL}/queue/${venue.id}/board`);
  assert(boardRes.status === 200, 'GET /queue/:venueId/board returned 200');
  const boardData = await boardRes.json();
  assert(Array.isArray(boardData.entries) && boardData.entries[1].eta, 'Board entries include ETA');

  // Cleanup
  await prisma.queueEntry.deleteMany({ where: { venueId: venue.id } });
  await prisma.attendance.deleteMany({ where: { userId: patron.id } });
  await prisma.table.deleteMany({ where: { venueId: venue.id } });
  await prisma.user.deleteMany({ where: { id: patron.id } });
  await prisma.venue.delete({ where: { id: venue.id } });

  console.log('\n🎉 ALL P1 QUEUE FAIRNESS (ANTI-MONOPOLY + ETA) TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in fairness test:', err);
  process.exit(1);
});
