import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { prisma } from '../apps/api/dist/config/db.js';
import { env } from '../apps/api/dist/config/env.js';
import { QueueEngine } from '../apps/api/dist/services/queueEngine.js';

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

async function run() {
  console.log('--- Starting P1 TV Board Playback Error Auto-Skip E2E Test ---');
  const API_URL = `http://localhost:${env.port}`;

  const testSlug = `test-playback-venue-${Date.now()}`;
  const venue = await prisma.venue.create({
    data: { name: 'Playback Test Lounge', slug: testSlug },
  });

  const table1 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 1', pin: '1111', qrToken: `qr-pb-1-${Date.now()}` },
  });
  const table2 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 2', pin: '2222', qrToken: `qr-pb-2-${Date.now()}` },
  });

  const staff = await prisma.user.create({
    data: { email: `staff-pb-${Date.now()}@test.com`, displayName: 'Staff PB', role: 'VENUE_STAFF', venueId: venue.id },
  });
  const patron = await prisma.user.create({
    data: { email: `patron-pb-${Date.now()}@test.com`, displayName: 'Patron PB' },
  });

  const staffToken = jwt.sign({ userId: staff.id, role: 'VENUE_STAFF', venueId: venue.id }, env.jwtSecret);
  const patronToken = jwt.sign({ userId: patron.id, role: 'PATRON' }, env.jwtSecret);

  // 1. Get board token from GET /venues/:id/board-token
  console.log('\n1. Fetching signed board token');
  const tokenRes = await fetch(`${API_URL}/venues/${venue.id}/board-token`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  assert(tokenRes.status === 200, 'GET /venues/:id/board-token returned 200');
  const { token: boardToken } = await tokenRes.json();
  assert(typeof boardToken === 'string' && boardToken.length > 20, 'Received valid signed JWT board token');

  // 2. Enqueue two songs
  const entry1 = await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: table1.id,
      requestedById: patron.id,
      youtubeVideoId: 'BROKEN_ID_101',
      title: 'Broken Song 101',
      status: 'PLAYING',
      position: 0,
      startedAt: new Date(),
    },
  });

  const entry2 = await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: table2.id,
      requestedById: patron.id,
      youtubeVideoId: 'WORKING_ID_OK',
      title: 'Working Song OK',
      status: 'PENDING',
      position: 1,
    },
  });
  await new QueueEngine(venue.id).enqueue(table2.id, entry2.id);

  // 3. Test anonymous / invalid report (should fail with 401/403)
  console.log('\n3. Testing security: anonymous POST /queue/:venueId/report-playback-error rejected');
  const anonRes = await fetch(`${API_URL}/queue/${venue.id}/report-playback-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ queueEntryId: entry1.id, errorCode: 101 }),
  });
  assert(anonRes.status === 401, 'Anonymous report rejected with 401');

  const patronRes = await fetch(`${API_URL}/queue/${venue.id}/report-playback-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${patronToken}` },
    body: JSON.stringify({ queueEntryId: entry1.id, errorCode: 101 }),
  });
  assert(patronRes.status === 403, 'Unauthorized patron report rejected with 403');

  // 4. Test report with valid Board token
  console.log('\n4. Reporting playback error with valid board token -> Auto-skip & advance');
  const boardReportRes = await fetch(`${API_URL}/queue/${venue.id}/report-playback-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${boardToken}` },
    body: JSON.stringify({ queueEntryId: entry1.id, errorCode: 101 }),
  });
  assert(boardReportRes.status === 200, 'Board report-playback-error succeeded with 200');
  const reportData = await boardReportRes.json();
  assert(reportData.skipped.status === 'SKIPPED', 'Broken entry marked SKIPPED');
  assert(reportData.next !== null && reportData.next.id === entry2.id, 'Next song auto-advanced successfully');

  // Cleanup
  const userIds = [staff.id, patron.id];
  await prisma.queueEntry.deleteMany({ where: { venueId: venue.id } });
  await prisma.table.deleteMany({ where: { venueId: venue.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.venue.delete({ where: { id: venue.id } });

  console.log('\n🎉 ALL P1 TV BOARD PLAYBACK ERROR AUTO-SKIP TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in playback test:', err);
  process.exit(1);
});
