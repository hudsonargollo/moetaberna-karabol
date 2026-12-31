import 'dotenv/config';
import jwt from 'jsonwebtoken';
import { prisma } from '../apps/api/dist/config/db.js';
import { env } from '../apps/api/dist/config/env.js';
import { issueRewardForScore } from '../apps/api/dist/services/rewardEngine.js';

function assert(condition, msg) {
  if (!condition) {
    console.error(`❌ ASSERTION FAILED: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

const API_URL = `http://localhost:${env.port}`;
const run_id = Date.now();

async function call(method, path, token, body) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const sign = (u) => jwt.sign({ userId: u.id, role: u.role, venueId: u.venueId }, env.jwtSecret);

async function run() {
  console.log('--- Venue prizes E2E ---');
  const venue = await prisma.venue.create({ data: { name: 'Prize Lounge', slug: `test-prizes-${run_id}` } });
  const other = await prisma.venue.create({ data: { name: 'Other Lounge', slug: `test-prizes-other-${run_id}` } });
  const table = await prisma.table.create({ data: { venueId: venue.id, label: 'Mesa 1', pin: '1', qrToken: `qr-p-${run_id}` } });
  const mk = (name, extra = {}) =>
    prisma.user.create({ data: { displayName: name, email: `${name}-${run_id}@test.com`, whatsapp: '+59170000000', ...extra } });
  const admin = await mk('admin', { role: 'VENUE_ADMIN', venueId: venue.id });
  const barman = await mk('barman', { role: 'VENUE_STAFF', venueId: venue.id });
  const stranger = await mk('stranger', { role: 'VENUE_STAFF', venueId: other.id });
  const singer = await mk('singer');
  const voter = await mk('voter');
  const guest = await mk('guest', { email: null, whatsapp: null });
  const [adminT, barT, strangerT, singerT, voterT, guestT] = [admin, barman, stranger, singer, voter, guest].map(sign);

  console.log('\n1. Venue creates and edits rules');
  const rulesPath = `/prizes/venue/${venue.id}/rules`;
  const draft = { name: 'Cerveza gratis', goalType: 'SONGS', goalValue: 3, nightlyLimit: 1 };
  assert((await call('POST', rulesPath, singerT, draft)).status === 403, 'a patron cannot create a rule');
  assert((await call('POST', rulesPath, barT, draft)).status === 403, 'bar staff cannot create a rule');
  assert((await call('POST', rulesPath, strangerT, draft)).status === 403, 'another venue cannot create a rule here');
  const made = await call('POST', rulesPath, adminT, draft);
  assert(made.status === 201, 'the venue admin creates it');
  const edited = await call('PATCH', `/prizes/rules/${made.body.id}`, adminT, { goalValue: 2, goalType: 'POINTS' });
  assert(edited.body.goalValue === 2 && edited.body.goalType === 'SONGS' && edited.body.active, 'edits the goal; the unit stays');
  const points = (await call('POST', rulesPath, adminT, { name: 'Nachos', goalType: 'POINTS', goalValue: 14, nightlyLimit: 5 })).body;

  const prizes = async (token) => (await call('GET', `/wallet/prizes?venueId=${venue.id}`, token)).body;
  const of = (data, id) => data.progress.find((p) => p.ruleId === id);

  console.log('\n2. Only performed songs count');
  let n = 0;
  const song = (userId, status, seconds) =>
    prisma.queueEntry.create({
      data: {
        venueId: venue.id, tableId: table.id, requestedById: userId, youtubeVideoId: 'fJ9rUzIMcZQ',
        title: `Song ${++n}`, position: n, status,
        startedAt: new Date(Date.now() - seconds * 1000), completedAt: new Date(),
      },
    });
  await song(singer.id, 'SKIPPED', 200);
  await song(singer.id, 'PENDING', 200);
  await song(singer.id, 'COMPLETED', 5);
  let data = await prizes(singerT);
  assert(of(data, made.body.id).current === 0 && data.claims.length === 0, 'skipped, waiting and 5-second songs count nothing');
  await song(singer.id, 'COMPLETED', 200);
  data = await prizes(singerT);
  assert(of(data, made.body.id).current === 1 && of(data, points.id).current === 10, '1 of 2 songs, 10 of 14 points');

  console.log('\n3. Only votes from people at a table count');
  const perf = await song(voter.id, 'SKIPPED', 200);
  const addVote = async (who) => {
    const e = await song(guest.id, 'COMPLETED', 200);
    await prisma.performanceVote.create({ data: { queueEntryId: e.id, voterId: who, value: 5 } });
    return e;
  };
  await addVote(singer.id);
  await addVote(singer.id);
  assert(of(await prizes(singerT), points.id).current === 10, 'votes without a seat add nothing');
  await prisma.performanceVote.create({ data: { queueEntryId: perf.id, voterId: singer.id, value: 5 } });
  await prisma.attendance.create({ data: { userId: singer.id, tableId: table.id } });
  data = await prizes(singerT);
  assert(data.claims.filter((c) => c.prizeName === 'Nachos').length === 1, 'seated: 10 + 2 + 2 points earns it (a vote on a skipped song adds nothing)');
  assert(of(data, points.id).current === 0, 'the points are spent');

  console.log('\n4. The goal issues one QR, once, and the nightly limit holds');
  for (let i = 0; i < 4; i++) await song(singer.id, 'COMPLETED', 200);
  await Promise.all([prizes(singerT), prizes(singerT), prizes(singerT)]);
  data = await prizes(singerT);
  const beers = data.claims.filter((c) => c.prizeName === 'Cerveza gratis');
  assert(beers.length === 1 && of(data, made.body.id).doneTonight, 'one beer tonight however often it is asked');
  assert(beers[0].qrImageDataUrl.startsWith('data:image/png'), 'it comes with a QR image');

  console.log('\n5. Redeemed only once, only at this venue');
  const code = beers[0].qrCode;
  assert((await call('POST', `/wallet/redeem/${code}`, singerT)).status === 403, 'the patron cannot redeem it');
  assert((await call('GET', `/wallet/verify/${code}`, strangerT)).status === 404, 'another venue does not see it');
  const look = await call('GET', `/wallet/verify/${code}`, barT);
  assert(look.body.kind === 'prize' && look.body.prizeName === 'Cerveza gratis', 'staff see what to hand over');
  const taps = await Promise.all([1, 2, 3].map(() => call('POST', `/wallet/redeem/${code}`, barT)));
  assert(taps.filter((t) => t.status === 200).length === 1 && taps.filter((t) => t.status === 409).length === 2, 'three taps at once: one wins');

  // Last night's unused beer cannot be added to tonight's.
  const saved = await prisma.prizeClaim.create({
    data: { ruleId: made.body.id, userId: singer.id, seq: 99, spent: 0, prizeName: 'Cerveza gratis', night: '2000-01-01', qrCode: `old-${run_id}` },
  });
  const second = await call('POST', `/wallet/redeem/${saved.qrCode}`, barT);
  assert(second.status === 409 && /hoy/.test(second.body.error), 'a saved one waits for another night');

  console.log('\n6. Guests see progress but earn no claim');
  const g = await prizes(guestT);
  assert(g.needsAccount === true && g.claims.length === 0 && of(g, made.body.id).current === 2, 'guest: progress, no QR');

  console.log('\n7. Off rules and settings');
  await call('PATCH', `/prizes/rules/${points.id}`, adminT, { active: false });
  assert(!of(await prizes(singerT), points.id), 'an inactive rule shows no progress');
  const set = await call('PATCH', `/prizes/venue/${venue.id}/settings`, adminT, { pointsPerSong: 20, pointsPerVote: 1, prizeMinSongSeconds: 30 });
  assert(set.body.pointsPerSong === 20, 'the venue sets what songs and votes are worth');

  console.log('\n8. Discount rewards still redeem, once');
  const discount = await prisma.rewardRedemption.create({
    data: { userId: singer.id, tier: 'GOLD', discountPercent: 30, qrCode: `disc-${run_id}` },
  });
  const seen = await call('GET', `/wallet/verify/${discount.qrCode}`, barT);
  assert(seen.body.kind === 'discount' && seen.body.discountPercent === 30, 'verify shows the discount');
  assert((await call('POST', `/wallet/redeem/${discount.qrCode}`, barT)).status === 200, 'redeems');
  assert((await call('POST', `/wallet/redeem/${discount.qrCode}`, barT)).status === 409, 'not twice');
  assert((await call('GET', '/wallet', singerT)).body.length === 1, 'GET /wallet keeps its old shape');
  assert((await call('GET', '/wallet/verify/nope', barT)).status === 404, 'unknown code is 404');

  console.log('\n9. The real finish and vote paths award by themselves');
  const live = await mk('live');
  const fan = await mk('fan');
  await prisma.attendance.create({ data: { userId: fan.id, tableId: table.id } });
  const one = (await call('POST', rulesPath, adminT, { name: 'Shot', goalType: 'SONGS', goalValue: 1, nightlyLimit: 1 })).body;
  const vote1 = (await call('POST', rulesPath, adminT, { name: 'Voto', goalType: 'POINTS', goalValue: 1, nightlyLimit: 1 })).body;
  const stage = await song(live.id, 'PLAYING', 120);
  assert((await call('POST', `/queue/${venue.id}/complete/${stage.id}`, adminT)).status === 200, 'staff finish the song');
  assert((await prisma.prizeClaim.count({ where: { userId: live.id, ruleId: one.id } })) === 1, 'the singer has the prize without opening the app');
  assert((await call('POST', `/performances/${stage.id}/vote`, sign(fan), { value: 5 })).status === 200, 'a seated patron votes');
  assert((await prisma.prizeClaim.count({ where: { userId: fan.id, ruleId: vote1.id } })) === 1, 'the vote counts at once');

  const scored = await song(live.id, 'COMPLETED', 200);
  const score = await prisma.score.create({ data: { queueEntryId: scored.id, userId: live.id, value: 95, voteCount: 3 } });
  const reward = await issueRewardForScore(score.id);
  assert(reward?.tier === 'GOLD', 'the discount engine still issues its reward');

  console.log('\n10. Deleting a canje: staff only, once, songs come back, who and when kept');
  const del = (kind, id, token) => call('DELETE', `/wallet/canjes/${kind}/${id}`, token);
  const list = async (token, q = '') => call('GET', `/wallet/venue/${venue.id}/canjes${q}`, token);
  const drinker = await mk('drinker');
  const beer = (await call('POST', rulesPath, adminT, { name: 'Pinta', goalType: 'SONGS', goalValue: 2, nightlyLimit: 3 })).body;
  for (let i = 0; i < 3; i++) await song(drinker.id, 'COMPLETED', 200);
  const drinkerT = sign(drinker);
  const mine = async () => (await prizes(drinkerT));
  const claim = (await mine()).claims.find((c) => c.prizeName === 'Pinta');
  assert(claim && of(await mine(), beer.id).current === 1, 'earns it with 2 of 3 songs');
  await call('POST', `/wallet/redeem/${claim.qrCode}`, barT);
  assert((await del('prize', claim.id)).status === 401, 'no token: refused');
  assert((await del('prize', claim.id, drinkerT)).status === 403, 'the patron cannot delete');
  assert((await del('prize', claim.id, strangerT)).status === 404, 'another venue cannot delete');
  assert((await list(drinkerT)).status === 403 && (await list(strangerT)).status === 403, 'nor list them');
  const both = await Promise.all([del('prize', claim.id, barT), del('prize', claim.id, adminT)]);
  assert(both.map((r) => r.status).sort().join() === '204,409', 'two deletes at once: one wins');
  const after = await mine();
  assert(!after.claims.some((c) => c.prizeName === 'Pinta'), 'gone from the wallet and not minted again tonight');
  assert(of(after, beer.id).current === 2 && of(after, beer.id).heldTonight, 'the songs are back (full bar, held until tomorrow)');
  assert((await call('GET', `/wallet/verify/${claim.qrCode}`, barT)).status === 404, 'its code is dead');
  assert((await call('POST', `/wallet/redeem/${claim.qrCode}`, barT)).status === 404, 'and cannot be redeemed');
  const row = (await list(barT, `?userId=${drinker.id}`)).body.find((r) => r.id === claim.id);
  assert(row.deletedAt && ['barman', 'admin'].includes(row.deletedBy) && row.spent === 2, 'who and when are recorded');
  await prisma.prizeClaim.update({ where: { id: claim.id }, data: { deletedAt: new Date(Date.now() - 3 * 86_400_000) } });
  const later = await mine();
  assert(later.claims.filter((c) => c.prizeName === 'Pinta').length === 1 && of(later, beer.id).current === 1, 'another night the returned songs earn it again, once');

  const reward2 = await prisma.rewardRedemption.findUnique({ where: { qrCode: reward.qrCode } });
  assert((await list(barT)).body.some((r) => r.id === reward2.id && r.kind === 'discount'), 'discounts are listed');
  assert((await del('discount', reward2.id, strangerT)).status === 404, 'another venue cannot delete a discount');
  assert((await del('discount', reward2.id, barT)).status === 204 && (await del('discount', reward2.id, barT)).status === 409, 'staff delete it, once');
  assert((await call('GET', '/wallet', sign(live))).body.every((r) => r.id !== reward2.id), 'gone from the wallet');
  assert((await call('POST', `/wallet/redeem/${reward.qrCode}`, barT)).status === 404, 'and cannot be redeemed');
  assert((await del('other', claim.id, barT)).status === 404, 'unknown kind is 404');

  // Cleanup
  const users = [admin, barman, stranger, singer, voter, guest, live, fan, drinker].map((u) => u.id);
  await prisma.prizeClaim.deleteMany({ where: { userId: { in: users } } });
  await prisma.prizeRule.deleteMany({ where: { venueId: venue.id } });
  await prisma.rewardRedemption.deleteMany({ where: { userId: { in: users } } });
  await prisma.performanceVote.deleteMany({ where: { voterId: { in: users } } });
  await prisma.score.deleteMany({ where: { userId: { in: users } } });
  await prisma.queueEntry.deleteMany({ where: { venueId: venue.id } });
  await prisma.attendance.deleteMany({ where: { userId: { in: users } } });
  await prisma.table.deleteMany({ where: { venueId: venue.id } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.venue.deleteMany({ where: { id: { in: [venue.id, other.id] } } });
  console.log('\n🎉 ALL PRIZE TESTS PASSED');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
