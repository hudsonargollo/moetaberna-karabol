import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { prisma } from '../apps/api/dist/config/db.js';
import { env } from '../apps/api/dist/config/env.js';
import { setIo } from '../apps/api/dist/sockets/io.js';

setIo({
  to: () => ({
    emit: () => {},
  }),
});

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

async function run() {
  console.log('--- Starting P0 Peer Voting & Reward Loop LIVE HTTP API Test ---');
  const API_URL = `http://localhost:${env.port}`;

  const testSlug = `test-http-venue-${Date.now()}`;
  console.log(`1. Setting up venue and users: ${testSlug}`);

  const venue = await prisma.venue.create({
    data: {
      name: 'HTTP Test Lounge',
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
    data: { venueId: venue.id, label: 'Mesa 1', pin: '1111', qrToken: `qr-http-1-${Date.now()}` },
  });
  const table2 = await prisma.table.create({
    data: { venueId: venue.id, label: 'Mesa 2', pin: '2222', qrToken: `qr-http-2-${Date.now()}` },
  });

  const performer = await prisma.user.create({
    data: { email: `performer-http-${Date.now()}@test.com`, displayName: 'Hudson Live', whatsapp: '+59170000001' },
  });
  const voter1 = await prisma.user.create({
    data: { email: `voter1-http-${Date.now()}@test.com`, displayName: 'Alice Live', whatsapp: '+59170000001' },
  });
  const voter2 = await prisma.user.create({
    data: { email: `voter2-http-${Date.now()}@test.com`, displayName: 'Bob Live', whatsapp: '+59170000001' },
  });
  const voter3 = await prisma.user.create({
    data: { email: `voter3-http-${Date.now()}@test.com`, displayName: 'Carlos Live', whatsapp: '+59170000001' },
  });

  // Singing and voting both need a seat in this bar tonight.
  await prisma.attendance.createMany({
    data: [
      { userId: performer.id, tableId: table1.id },
      { userId: voter1.id, tableId: table1.id },
      { userId: voter2.id, tableId: table2.id },
      { userId: voter3.id, tableId: table2.id },
    ],
  });

  const staffUser = await prisma.user.create({
    data: { email: `staff-http-${Date.now()}@test.com`, displayName: 'Staff Person', role: 'VENUE_STAFF', venueId: venue.id },
  });

  // Mint JWT tokens
  const performerToken = jwt.sign({ userId: performer.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);
  const voter1Token = jwt.sign({ userId: voter1.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);
  const voter2Token = jwt.sign({ userId: voter2.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);
  const voter3Token = jwt.sign({ userId: voter3.id, role: 'PATRON', venueId: venue.id }, env.jwtSecret);
  const staffToken = jwt.sign({ userId: staffUser.id, role: 'VENUE_STAFF', venueId: venue.id }, env.jwtSecret);

  // 2. Enqueue song via POST /queue
  console.log('\n2. Enqueueing song via POST /queue');
  const enqRes = await fetch(`${API_URL}/queue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${performerToken}` },
    body: JSON.stringify({
      venueId: venue.id,
      tableId: table1.id,
      youtubeVideoId: 'dQw4w9WgXcQ',
      title: 'Never Gonna Give You Up',
      mode: 'SOLO',
    }),
  });
  assert(enqRes.status === 201, `POST /queue succeeded with 201 (status=${enqRes.status})`);
  const enqData = await enqRes.json();
  const queueEntryId = enqData.id;

  // 3. Check /performances/venue/:id/open endpoint
  console.log('\n3. Polling open performance via GET /performances/venue/:venueId/open');
  const openRes = await fetch(`${API_URL}/performances/venue/${venue.id}/open`, {
    headers: { Authorization: `Bearer ${voter1Token}` },
  });
  assert(openRes.status === 200, `GET /performances/venue/:venueId/open returned 200`);
  const openData = await openRes.json();
  assert(openData.entry.id === queueEntryId, 'Open performance matches queued entry');
  assert(openData.isMine === false, 'isMine is false for voter1');

  // Check from performer's view
  const openPerfRes = await fetch(`${API_URL}/performances/venue/${venue.id}/open`, {
    headers: { Authorization: `Bearer ${performerToken}` },
  });
  const openPerfData = await openPerfRes.json();
  assert(openPerfData.isMine === true, 'isMine is true for performer');

  // 4. Performer self-voting fails with 403
  console.log('\n4. Testing self-voting rejection via POST /performances/:id/vote');
  const selfVoteRes = await fetch(`${API_URL}/performances/${queueEntryId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${performerToken}` },
    body: JSON.stringify({ value: 5 }),
  });
  assert(selfVoteRes.status === 403, `Self vote rejected with 403 (status=${selfVoteRes.status})`);

  // 5. 3 Patrons cast votes via HTTP
  console.log('\n5. 3 Patrons cast votes (5★, 5★, 4★) via HTTP API');
  const v1Res = await fetch(`${API_URL}/performances/${queueEntryId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${voter1Token}` },
    body: JSON.stringify({ value: 5 }),
  });
  assert(v1Res.status === 200, 'Voter 1 vote accepted');

  const v2Res = await fetch(`${API_URL}/performances/${queueEntryId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${voter2Token}` },
    body: JSON.stringify({ value: 5 }),
  });
  assert(v2Res.status === 200, 'Voter 2 vote accepted');

  const v3Res = await fetch(`${API_URL}/performances/${queueEntryId}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${voter3Token}` },
    body: JSON.stringify({ value: 4 }),
  });
  assert(v3Res.status === 200, 'Voter 3 vote accepted');
  const v3Data = await v3Res.json();
  assert(v3Data.rewardEligible === true, 'Tally shows rewardEligible=true');

  // 6. Check Board endpoint GET /queue/:venueId/board
  console.log('\n6. Checking TV board endpoint GET /queue/:venueId/board');
  const boardRes = await fetch(`${API_URL}/queue/${venue.id}/board`);
  assert(boardRes.status === 200, 'Board endpoint returned 200 without auth');
  const boardData = await boardRes.json();
  assert(boardData.voting !== null, 'Board returns active voting data');
  assert(boardData.voting.tally.voteCount === 3, 'Board shows 3 votes');

  // 7. Performer finishes performance via POST /queue/:venueId/finish/:queueEntryId
  console.log('\n7. Finishing performance via POST /queue/:venueId/finish/:queueEntryId');
  const finishRes = await fetch(`${API_URL}/queue/${venue.id}/finish/${queueEntryId}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${performerToken}` },
  });
  assert(finishRes.status === 200, `Finish song returned 200 (status=${finishRes.status})`);
  const finishData = await finishRes.json();
  assert(finishData.completed.status === 'COMPLETED', 'Performance marked COMPLETED');

  // 8. Finalize votes (simulate grace expiration)
  console.log('\n8. Finalizing votes and checking RewardRedemption & Wallet');
  await prisma.queueEntry.update({
    where: { id: queueEntryId },
    data: { votingClosesAt: new Date(Date.now() - 1000) },
  });
  await fetch(`${API_URL}/performances/${queueEntryId}/tally`, {
    headers: { Authorization: `Bearer ${performerToken}` },
  });
  const { finalizeDueVotes } = await import('../apps/api/dist/services/votingEngine.js');
  await finalizeDueVotes(venue.id);

  // 9. Performer queries GET /wallet
  const walletRes = await fetch(`${API_URL}/wallet`, {
    headers: { Authorization: `Bearer ${performerToken}` },
  });
  assert(walletRes.status === 200, 'GET /wallet returned 200');
  const walletData = await walletRes.json();
  assert(Array.isArray(walletData) && walletData.length >= 1, 'Wallet has redemption');
  const item = walletData[0];
  assert(item.tier === 'GOLD' && item.discountPercent === 30, 'Wallet has GOLD 30% discount');
  assert(typeof item.qrImageDataUrl === 'string' && item.qrImageDataUrl.startsWith('data:image/png;base64,'), 'QR code PNG data URL rendered');

  // 10. Staff verifies & redeems the QR code via GET /wallet/verify/:qrCode and POST /wallet/redeem/:qrCode
  console.log('\n9. Staff verifies & redeems reward QR via GET /wallet/verify/:qrCode and POST /wallet/redeem/:qrCode');
  const verifyRes = await fetch(`${API_URL}/wallet/verify/${item.qrCode}`, {
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  assert(verifyRes.status === 200, `GET /wallet/verify/:qrCode returned 200`);
  const verifyData = await verifyRes.json();
  assert(verifyData.tier === 'GOLD' && verifyData.discountPercent === 30, 'Verified GOLD 30% discount');

  const redeemRes = await fetch(`${API_URL}/wallet/redeem/${item.qrCode}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  assert(redeemRes.status === 200, `POST /wallet/redeem/:qrCode succeeded with 200 (status=${redeemRes.status})`);
  const redeemData = await redeemRes.json();
  assert(redeemData.tier === 'GOLD' && redeemData.discountPercent === 30 && redeemData.redeemedAt !== null, 'Redeemed GOLD reward');

  // Re-redeeming should fail with 409
  const reRedeemRes = await fetch(`${API_URL}/wallet/redeem/${item.qrCode}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${staffToken}` },
  });
  assert(reRedeemRes.status === 409, 'Double redemption correctly rejected with 409 Conflict');

  // Cleanup
  const userIds = [performer.id, voter1.id, voter2.id, voter3.id, staffUser.id];
  await prisma.attendance.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.rewardRedemption.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.score.deleteMany({ where: { queueEntry: { venueId: venue.id } } });
  await prisma.performanceVote.deleteMany({ where: { queueEntry: { venueId: venue.id } } });
  await prisma.queueEntry.deleteMany({ where: { venueId: venue.id } });
  await prisma.table.deleteMany({ where: { venueId: venue.id } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.venue.delete({ where: { id: venue.id } });

  console.log('\n🎉 ALL LIVE HTTP API & WALLET / REDEMPTION TESTS PASSED!');
  process.exit(0);
}

run().catch((err) => {
  console.error('Fatal error in HTTP test:', err);
  process.exit(1);
});
