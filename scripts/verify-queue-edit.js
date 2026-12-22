// Live check for "edit the queue from the admin panel" (staff CRUD).
//
// Same shape as scripts/verify-table-pick.js: run it inside the api container so
// it talks to the real HTTP server, the real Postgres and the real Redis, then
// deletes everything it created. It builds two throwaway venues so cross-tenant
// rejection can be proven, not assumed. The api image has no root package.json,
// so the copy inside the container must be .mjs for ESM:
//
//   docker cp scripts/verify-queue-edit.js moe-api-1:/workspace/scripts/verify-queue-edit.mjs
//   docker exec moe-api-1 node /workspace/scripts/verify-queue-edit.mjs
//
// From the repo root it is just `npm run test:queueedit`.
//
// YouTube is kept out of the loop on purpose: checkPlayability() reads the
// per-video Redis verdict first, so the script seeds its own verdicts (one
// playable, one refused) instead of spending API quota. That also lets both
// branches of the playability gate be exercised.
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../apps/api/dist/config/db.js';
import { env } from '../apps/api/dist/config/env.js';
import { redis, RedisKeys } from '../apps/api/dist/config/redis.js';

const API_URL = `http://localhost:${env.port}`;
const stamp = Date.now();
const VID = (tag) => `QA${String(stamp).slice(-8)}${tag}`; // exactly 11 chars, like a real YouTube id
const VIDEOS = { a: VID('A'), b: VID('B'), c: VID('C'), dead: VID('X') };

let failures = 0;
function check(condition, msg) {
  if (condition) console.log(`  ✓ ${msg}`);
  else {
    failures += 1;
    console.error(`  ❌ ${msg}`);
  }
}

const made = { venues: [], tables: [], users: [], entries: [], redis: [] };

function token(user) {
  return jwt.sign({ userId: user.id, role: user.role, venueId: user.venueId ?? null }, env.jwtSecret, { expiresIn: '10m' });
}

async function call(method, path, user, body) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${user ? token(user) : 'missing'}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null), res };
}

/** The rotation as Redis holds it right now — the order the stage really plays. */
async function engineState(venueId) {
  const rotation = await redis.lrange(`venue:${venueId}:rotation`, 0, -1);
  const active = await redis.hgetall(`venue:${venueId}:active`);
  const pending = {};
  for (const tableId of rotation.concat(active.tableId ? [active.tableId] : [])) {
    pending[tableId] = await redis.lrange(`venue:${venueId}:pending:${tableId}`, 0, -1);
  }
  return { rotation, active, pending };
}

async function cleanup() {
  const sweeps = [];
  for (const [name, model] of [
    ['votes', prisma.performanceVote],
    ['redemptions', prisma.rewardRedemption],
    ['scores', prisma.score],
  ]) {
    const r = await model.deleteMany({ where: { queueEntryId: { in: made.entries } } }).catch(async () => ({ count: 0 }));
    sweeps.push(`${r.count} ${name}`);
  }
  const entries = await prisma.queueEntry.deleteMany({ where: { id: { in: made.entries } } });
  const attendance = await prisma.attendance.deleteMany({ where: { userId: { in: made.users } } });
  const users = await prisma.user.deleteMany({ where: { id: { in: made.users } } });
  const tables = await prisma.table.deleteMany({ where: { id: { in: made.tables } } });
  const venues = await prisma.venue.deleteMany({ where: { id: { in: made.venues } } });
  for (const key of made.redis) await redis.del(key).catch(() => 0);
  console.log(
    `\n[cleanup] ${sweeps.join(', ')} · ${entries.count} entries · ${attendance.count} attendance · ${users.count} users · ${tables.count} tables · ${venues.count} venues · ${made.redis.length} redis keys removed`,
  );
}

async function run() {
  console.log('--- Staff queue editing: add / edit / drag-reorder / assign / remove ---');

  // Verdicts are read from Redis before YouTube is ever called.
  for (const id of [VIDEOS.a, VIDEOS.b, VIDEOS.c]) {
    await redis.set(RedisKeys.ytPlayable(id), JSON.stringify({ playable: true }), 'EX', 600);
    made.redis.push(RedisKeys.ytPlayable(id));
  }
  await redis.set(RedisKeys.ytPlayable(VIDEOS.dead), JSON.stringify({ playable: false, reason: 'not_embeddable' }), 'EX', 600);
  made.redis.push(RedisKeys.ytPlayable(VIDEOS.dead));

  const mk = async (tag) => {
    const venue = await prisma.venue.create({ data: { name: `QA Queue ${tag}`, slug: `qa-queue-${tag}-${stamp}` } });
    made.venues.push(venue.id);
    const t1 = await prisma.table.create({
      data: { venueId: venue.id, label: `QA ${tag}-1`, qrToken: randomBytes(12).toString('hex'), pin: '000000' },
    });
    const t2 = await prisma.table.create({
      data: { venueId: venue.id, label: `QA ${tag}-2`, qrToken: randomBytes(12).toString('hex'), pin: '000001' },
    });
    made.tables.push(t1.id, t2.id);
    const staff = await prisma.user.create({ data: { displayName: `QA Staff ${tag}`, role: 'VENUE_ADMIN', venueId: venue.id } });
    made.users.push(staff.id);
    return { venue, tables: [t1, t2], staff };
  };

  const A = await mk('A');
  const B = await mk('B');
  const patron = await prisma.user.create({ data: { displayName: 'QA Patron', role: 'PATRON', venueId: A.venue.id } });
  made.users.push(patron.id);

  const manage = (v) => call('GET', `/queue/${v.venue.id}/manage`, v.staff);
  const track = (entry) => {
    if (entry?.id) made.entries.push(entry.id);
    return entry;
  };

  // --- 1. add a walk-up song for a table, by pasted link ---
  console.log('\n1. POST /queue/:tenant/entries (host adds for a table)');
  const addRes = await call('POST', `/queue/${A.venue.id}/entries`, A.staff, {
    tableId: A.tables[0].id,
    video: `https://www.youtube.com/watch?v=${VIDEOS.a}`,
    title: 'Bolero (Karaoke) [Official Version]',
    singerName: 'QA Walkin',
  });
  const first = track(addRes.data);
  check(
    addRes.status === 201 && first?.id && first.position === 0,
    `added at the end of an empty list (${addRes.status}, position ${first?.position})${first?.id ? '' : ' · ' + JSON.stringify(addRes.data).slice(0, 160)}`,
  );
  check(first?.title === 'Bolero', `title cleaned of karaoke noise: "${first?.title}"`);
  check(first?.youtubeVideoId === VIDEOS.a, 'link parsed to its video id');
  const walkin = await prisma.user.findUnique({ where: { id: first?.requestedById } });
  check(walkin?.role === 'PATRON' && walkin?.displayName === 'QA Walkin', 'a singer login was minted for the walk-up');
  if (walkin) made.users.push(walkin.id);

  const bad = await call('POST', `/queue/${A.venue.id}/entries`, A.staff, {
    tableId: A.tables[0].id,
    video: VIDEOS.dead,
    title: 'No Embeddable',
    singerName: 'QA Walkin',
  });
  check(bad.status === 422, `an unembeddable video is refused on stage with ${bad.status}`);

  // --- 2. add one at the head ---
  console.log('\n2. head insert');
  const head = track(
    (
      await call('POST', `/queue/${A.venue.id}/entries`, A.staff, {
        tableId: A.tables[1].id,
        video: VIDEOS.b,
        title: 'Siguiente Inmediata',
        singerName: 'QA Cabecera',
        head: true,
      })
    ).data,
  );
  check(head?.position === 0, `"${head?.title}" landed at position ${head?.position} (the row ahead of it slid back)`);
  const afterHead = await manage(A);
  const listed = afterHead.data.entries;
  check(
    listed.map((e) => e.id).join() === [head.id, first.id].join(),
    'manage returns the head insert first, and the earlier song behind it',
  );
  check(listed.every((e, i) => e.position === i), 'positions stayed contiguous 0..n-1');
  check(
    listed[0].tableLabel === 'QA A-2' && listed[0].singerName === 'QA Cabecera',
    `rows carry labels, not cuids (${listed[0].tableLabel} / ${listed[0].singerName})`,
  );
  const tableRow = afterHead.data.tables.find((t) => t.id === A.tables[0].id);
  check(afterHead.data.tables.length === 2 && tableRow.pending === 1, 'tables come back with their pending counts');
  check(afterHead.data.singers.some((s) => s.displayName === 'QA Walkin'), 'tonight’s singers are offered in the picker');

  const plain = await call('GET', `/queue/${A.venue.id}/manage`, patron);
  check(plain.status === 403, `a patron token is kept out of the staff editor (${plain.status})`);

  // --- 3. the drag has to reach the stage, so check the rotation Redis holds ---
  console.log('\n3. Redis rotation mirrors the on-screen order');
  let engine = await engineState(A.venue.id);
  check(engine.rotation[0] === A.tables[1].id, `first table in rotation is the head row's table (${engine.rotation[0]})`);
  check(engine.pending[A.tables[1].id]?.[0] === head.id, 'that table’s pending list starts with the head song');

  // --- 4. reorder ---
  console.log('\n4. POST /queue/:tenant/reorder (drag-and-drop)');
  const third = track(
    (
      await call('POST', `/queue/${A.venue.id}/entries`, A.staff, {
        tableId: A.tables[0].id,
        video: VIDEOS.c,
        title: 'Tercera en Discordia',
        singerName: 'QA Tercio',
      })
    ).data,
  );
  const reversed = [third.id, head.id, first.id];
  const reord = await call('POST', `/queue/${A.venue.id}/reorder`, A.staff, { order: reversed });
  check(reord.status === 200, `reorder accepted (${reord.status})`);
  check(
    reord.data.order.map((e) => e.id).join() === reversed.join(),
    `final order ${reord.data.order.map((e) => e.id.slice(-1)).join('>')}`,
  );
  const reread = await manage(A);
  check(
    reread.data.entries.map((e) => e.id).join() === reversed.join(),
    'the board order now matches what the host dragged',
  );
  engine = await engineState(A.venue.id);
  check(engine.pending[A.tables[0].id]?.[0] === third.id, 'Mesa A-1’s pending list leads with the dragged song');
  check(engine.rotation[0] === A.tables[0].id, 'the dragged song’s table now leads the rotation');

  const ghost = await call('POST', `/queue/${A.venue.id}/reorder`, A.staff, { order: ['not-a-real-entry'] });
  check(ghost.status === 400, `an order of nothing but unknown ids is rejected (${ghost.status})`);

  // --- 5. edit ---
  console.log('\n5. PATCH /queue/:tenant/entries/:id (fix title / video / mode)');
  const edited = await call('PATCH', `/queue/${A.venue.id}/entries/${first.id}`, A.staff, {
    title: 'Corregida  (Karaoke)',
    mode: 'DUO',
    video: `https://youtu.be/${VIDEOS.b}`,
  });
  check(edited.status === 200, `edit answered ${edited.status}`);
  check(edited.data.title === 'Corregida', `title rewritten to "${edited.data.title}"`);
  check(edited.data.mode === 'DUO' && edited.data.youtubeVideoId === VIDEOS.b, 'mode and video both stored');
  const refusedEdit = await call('PATCH', `/queue/${A.venue.id}/entries/${first.id}`, A.staff, { video: VIDEOS.dead });
  check(refusedEdit.status === 422, `swapping to an unplayable video is refused (${refusedEdit.status})`);

  // --- 6. assign to another table ---
  console.log('\n6. POST /queue/:tenant/assign (move a song to another table/singer)');
  const assigned = await call('POST', `/queue/${A.venue.id}/assign`, A.staff, {
    queueEntryId: first.id,
    tableId: A.tables[1].label, // by label, the way a host reads the room
    singerName: 'QA Nueva Voz',
  });
  check(assigned.status === 200 && assigned.data.tableId === A.tables[1].id, 'moved by table label');
  check(
    assigned.data.requestedBy?.displayName === 'QA Nueva Voz' && assigned.data.requestedById !== first.requestedById,
    `re-credited to ${assigned.data.requestedBy?.displayName}`,
);
  engine = await engineState(A.venue.id);
  check(!engine.pending[A.tables[0].id]?.includes(first.id), 'the old table’s pending list no longer holds it');
  check(engine.pending[A.tables[1].id]?.includes(first.id), 'the new table’s pending list does');

  // --- 7. remove, and prove the stage can no longer pick it ---
  console.log('\n7. DELETE /queue/:tenant/entries/:id (take one out)');
  const removed = await call('DELETE', `/queue/${A.venue.id}/entries/${third.id}`, A.staff);
  check(removed.status === 200 && removed.data.status === 'SKIPPED', `removed from the list as ${removed.data?.status}`);
  engine = await engineState(A.venue.id);
  const stillQueued = Object.values(engine.pending).flat().includes(third.id);
  check(!stillQueued, 'its id is gone from every pending queue in Redis');

  const topNow = (await manage(A)).data.entries.filter((e) => e.status === 'PENDING')[0];
  const advanced = await call('POST', `/queue/${A.venue.id}/advance`, A.staff);
  check(advanced.status === 200, `advance answered ${advanced.status}`);
  check(advanced.data?.id === topNow?.id, `the song on stage is the top row (${advanced.data?.title})`);
  check(advanced.data?.id !== third.id, 'the removed song did not sneak back onto the stage');

  const dupAdvance = await call('POST', `/queue/${A.venue.id}/advance`, A.staff);
  check(dupAdvance.status === 204 || dupAdvance.data?.id !== advanced.data?.id, 'a second advance does not restart the same song');

  // --- 8. tenant walls ---
  console.log('\n8. cross-tenant + role guards');
  // The tenant wall answers 403 (the scope middleware stops it before the row is
  // looked up) and the entry guard answers 404; either way the edit must not land.
  const blocked = (r) => r.status === 403 || r.status === 404;
  const steal = await call('PATCH', `/queue/${A.venue.id}/entries/${head.id}`, B.staff, { title: 'De Otro Bar' });
  check(blocked(steal), `another venue’s admin cannot edit it (${steal.status})`);
  const stealSkip = await call('POST', `/queue/${A.venue.id}/skip/${head.id}`, B.staff);
  check(blocked(stealSkip), `…nor skip it (${stealSkip.status})`);
  const stealDelete = await call('DELETE', `/queue/${A.venue.id}/entries/${head.id}`, B.staff);
  check(blocked(stealDelete), `…nor delete it (${stealDelete.status})`);
  const untouched = await prisma.queueEntry.findUnique({ where: { id: head.id }, select: { title: true, status: true } });
  // head is the song that got advanced to PLAYING in section 7 — the status
  // proves B's skip never touched it, not that the row simply never changed.
  check(
    untouched?.title === 'Siguiente Inmediata' && untouched?.status === 'PLAYING',
    `and the row is untouched (title "${untouched?.title}", still ${untouched?.status})`,
  );
  const noToken = await call('GET', `/queue/${A.venue.id}/manage`, null);
  check(noToken.status === 401, `anonymous gets ${noToken.status}`);
  const assignPlaying = await call('POST', `/queue/${A.venue.id}/assign`, A.staff, {
    queueEntryId: advanced.data.id,
    tableId: A.tables[0].id,
  });
  check(assignPlaying.status === 409, `a song that is singing now cannot be moved (${assignPlaying.status})`);

  await cleanup();
  if (failures) {
    console.error(`\n❌ ${failures} queue-edit check(s) failed`);
    process.exit(1);
  }
  console.log('\n✅ staff queue editing verified');
}

run().catch(async (err) => {
  console.error('\n💥 harness error:', err);
  await cleanup();
  process.exit(1);
});
