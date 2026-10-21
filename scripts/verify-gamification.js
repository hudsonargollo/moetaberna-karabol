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
  console.log('--- Starting P3 Gamification & Mascot Unlocks E2E Test ---');
  const API_URL = `http://localhost:${env.port}`;

  const testSlug = `test-gamification-venue-${Date.now()}`;
  const venue = await prisma.venue.create({
    data: { name: 'Gamification Lounge', slug: testSlug },
  });

  const staff = await prisma.user.create({
    data: { email: `staff-g-${Date.now()}@test.com`, displayName: 'Staff Gamification', role: 'VENUE_STAFF', venueId: venue.id },
  });
  const patron = await prisma.user.create({
    data: { email: `patron-g-${Date.now()}@test.com`, displayName: 'Patron Gamification' },
  });

  const staffToken = jwt.sign({ userId: staff.id, role: 'VENUE_STAFF', venueId: venue.id }, env.jwtSecret);
  const patronToken = jwt.sign({ userId: patron.id, role: 'PATRON' }, env.jwtSecret);

  // 1. Check mascot unlocks for new patron (0 songs)
  console.log('\n1. Checking initial mascot unlocks');
  const mascotsRes = await fetch(`${API_URL}/users/me/mascots`, {
    headers: { Authorization: `Bearer ${patronToken}` },
  });
  assert(mascotsRes.status === 200, 'GET /users/me/mascots returned 200');
  const mascotData = await mascotsRes.json();
  assert(Array.isArray(mascotData.mascots) && mascotData.mascots.length === 10, 'All 10 mascots returned');

  const karaboy = mascotData.mascots.find((m) => m.id === 'karaboy');
  assert(karaboy.unlocked === true, 'Karaboy unlocked by default');

  const cambitaBefore = mascotData.mascots.find((m) => m.id === 'cambita');
  assert(cambitaBefore.unlocked === false, 'Cambita locked initially (0 songs)');

  // 2. Complete 1 song for patron
  await prisma.queueEntry.create({
    data: {
      venueId: venue.id,
      tableId: (await prisma.table.create({ data: { venueId: venue.id, label: 'Mesa 1', pin: '1234', qrToken: `qr-g-${Date.now()}` } })).id,
      requestedById: patron.id,
      youtubeVideoId: 'fJ9rUzIMcZQ',
      title: 'Bohemian Rhapsody',
      status: 'COMPLETED',
      position: 0,
    },
  });

  // 3. Re-check mascots -> Cambita should now be unlocked
  const mascotsAfterRes = await fetch(`${API_URL}/users/me/mascots`, {
    headers: { Authorization: `Bearer ${patronToken}` },
  });
  const mascotDataAfter = await mascotsAfterRes.json();
  const cambitaAfter = mascotDataAfter.mascots.find((m) => m.id === 'cambita');
  assert(cambitaAfter.unlocked === true, 'Cambita unlocked automatically after 1 completed song');

  // 4. Test staff crowd reaction trigger
  console.log('\n4. Testing staff crowd reaction POST /venues/:id/react');
  const reactRes = await fetch(`${API_URL}/venues/${venue.id}/react`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
    body: JSON.stringify({ reaction: 'fire' }),
  });
  assert(reactRes.status === 200, 'POST /venues/:id/react succeeded with 200');
  const reactData = await reactRes.json();
  assert(reactData.reaction === 'fire', 'Reaction "fire" triggered successfully');

  // Cleanup
  const userIds = [staff.id, patron.id];
  await prisma.queueEntry.deleteMany({ where: { venueId: venue.id } });
  await prisma.table.deleteMany({ where: { venueId: venue.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.venue.delete({ where: { id: venue.id } });

  console.log('\n🎉 ALL P3 GAMIFICATION & MASCOT UNLOCK TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in gamification test:', err);
  process.exit(1);
});
