// Live check for "pick a table in the app" (no QR, no PIN).
//
// Runs inside the api container against its own HTTP server, exactly like
// scripts/verify-voting-http.js: it builds a throwaway venue (or two), exercises
// POST /tables/join + GET /tables, then deletes everything it created. The api
// image carries no root package.json, so the copy in the container has to be
// .mjs for ESM to be picked up:
//
//   docker cp scripts/verify-table-pick.js moe-api-1:/workspace/scripts/verify-table-pick.mjs
//   docker exec moe-api-1 node /workspace/scripts/verify-table-pick.mjs
//
// From the repo root (npm workspaces layout) it is just `npm run test:tablepick`.
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../apps/api/dist/config/db.js';
import { redis, RedisKeys } from '../apps/api/dist/config/redis.js';
import { env } from '../apps/api/dist/config/env.js';
import { showNight } from '../apps/api/dist/routes/tables.js';

const API_URL = `http://localhost:${env.port}`;
const stamp = Date.now();

let failures = 0;
function check(condition, msg) {
  if (condition) {
    console.log(`  ✓ ${msg}`);
  } else {
    failures += 1;
    console.error(`  ❌ ${msg}`);
  }
}

async function postJoin(token, body) {
  const res = await fetch(`${API_URL}/tables/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

async function getTables(slug) {
  const res = await fetch(`${API_URL}/tables?venueSlug=${encodeURIComponent(slug)}`);
  return { status: res.status, data: await res.json().catch(() => null) };
}

async function getHost(slug) {
  const url = slug === null ? '/tables/host' : `/tables/host?venueSlug=${encodeURIComponent(slug)}`;
  const res = await fetch(`${API_URL}${url}`);
  return { status: res.status, data: await res.json().catch(() => null) };
}

const made = { venues: [], tables: [], users: [] };

async function cleanup() {
  // Children first: attendance/reservations/queue point at the tables, tables at
  // the venues. Deleting by tableId sweeps rows the API created on its own too.
  const sweeps = [];
  for (const [name, model] of [
    ['attendance', prisma.attendance],
    ['reservation', prisma.reservation],
    ['queueEntry', prisma.queueEntry],
  ]) {
    const r = await model.deleteMany({ where: { tableId: { in: made.tables } } });
    sweeps.push(`${r.count} ${name}`);
  }
  const tables = await prisma.table.deleteMany({ where: { id: { in: made.tables } } });
  const users = await prisma.user.deleteMany({ where: { id: { in: made.users } } });
  const venues = await prisma.venue.deleteMany({ where: { id: { in: made.venues } } });
  // The greeter counter is Redis-only; leave it behind and the next run starts
  // on the wrong owner.
  let keys = 0;
  try {
    keys = await redis.del(...made.venues.map(RedisKeys.hostRotation));
  } catch (err) {
    console.error('[cleanup] host counters left in redis:', err?.message ?? err);
  }
  console.log(
    `\n[cleanup] ${sweeps.join(', ')} · ${tables.count} tables · ${users.count} users · ${venues.count} venues · ${keys} host counters removed`,
  );
}

async function run() {
  console.log('--- Direct table pick: POST /tables/join {tableId} + GET /tables status ---');

  const venueA = await prisma.venue.create({
    data: { name: `Pick Test A ${stamp}`, slug: `pick-test-a-${stamp}` },
  });
  const venueB = await prisma.venue.create({
    data: { name: `Pick Test B ${stamp}`, slug: `pick-test-b-${stamp}` },
  });
  made.venues.push(venueA.id, venueB.id);

  const mkTable = (venueId, label, pin) =>
    prisma.table.create({
      data: { venueId, label, pin, qrToken: randomBytes(16).toString('hex') },
    });

  const t1 = await mkTable(venueA.id, 'Mesa Uno', '111111');
  const t2 = await mkTable(venueA.id, 'Mesa Dos', '222222');
  const tB = await mkTable(venueB.id, 'Mesa Ajena', '333333');
  made.tables.push(t1.id, t2.id, tB.id);

  const patron = await prisma.user.create({
    data: { email: `pick-patron-${stamp}@test.local`, displayName: 'Pick Patron' },
  });
  made.users.push(patron.id);
  const token = jwt.sign({ userId: patron.id, role: 'PATRON', venueId: null }, env.jwtSecret);

  // 1. Baseline list — nothing seated, nothing reserved, landing shape intact.
  console.log('\n1. GET /tables on a fresh venue');
  const before = await getTables(venueA.slug);
  check(before.status === 200, `GET /tables returns 200 (got ${before.status})`);
  check(before.data?.tables?.length === 2, `lists both tables (got ${before.data?.tables?.length})`);
  check(
    before.data.tables.every((t) => t.seatedTonight === 0 && t.reservedTonight === 0),
    'seatedTonight / reservedTonight start at 0 when there is no activity',
  );
  check(
    before.data.tables.every((t => typeof t.id === 'string' && typeof t.label === 'string')),
    'id + label still present for the 3D landing scene',
  );
  check(typeof before.data.night === 'string', `nights are named (night=${before.data.night})`);

  // 2. The new path: pick a table with no QR and no PIN.
  console.log('\n2. POST /tables/join with tableId only');
  const picked = await postJoin(token, { venueSlug: venueA.slug, tableId: t1.id });
  check(picked.status === 200, `direct pick joins with 200 (got ${picked.status})`);
  check(picked.data?.tableId === t1.id, `joined the tapped table (got ${picked.data?.tableId})`);
  check(picked.data?.venueId === venueA.id, `scoped to that venue (got ${picked.data?.venueId})`);
  check(picked.data?.label === 'Mesa Uno', `returns the label for the UI (got ${picked.data?.label})`);

  const attendance = await prisma.attendance.findMany({ where: { userId: patron.id, tableId: t1.id } });
  check(attendance.length === 1, `attendance row written for vote integrity (${attendance.length})`);

  // 3. Same pick must be idempotent for the head count on the same day.
  console.log('\n3. Re-picking the same table');
  await postJoin(token, { venueSlug: venueA.slug, tableId: t1.id });
  const again = await prisma.attendance.count({ where: { userId: patron.id, tableId: t1.id } });
  check(again === 1, `double join does not inflate the count (got ${again})`);
  const afterPick = await getTables(venueA.slug);
  const t1Row = afterPick.data.tables.find((t) => t.id === t1.id);
  const t2Row = afterPick.data.tables.find((t) => t.id === t2.id);
  check(t1Row?.seatedTonight === 1, `seatedTonight counts the patron at Mesa Uno (got ${t1Row?.seatedTonight})`);
  check(t2Row?.seatedTonight === 0, 'a table nobody joined still reads 0');

  // The API names the La Paz show night, not the container's UTC day.
  const lapazDay = new Date(Date.now() - 4 * 60 * 60 * 1000).getUTCDay();
  check(
    afterPick.data.night === showNight(lapazDay) && ['miercoles', 'jueves'].includes(afterPick.data.night),
    `night follows the bar's clock (night=${afterPick.data.night}, showNight(${lapazDay})=${showNight(lapazDay)})`,
  );

  // 4. Reservations booked for tonight show up as "apartada".
  console.log('\n4. Reservation for the upcoming show night');
  const reservation = await prisma.reservation.create({
    data: {
      venueId: venueA.id,
      tableId: t1.id,
      userId: patron.id,
      name: 'Walk-in',
      partySize: 4,
      slot: afterPick.data.night,
      status: 'CONFIRMED',
    },
  });
  const withHold = await getTables(venueA.slug);
  check(
    withHold.data.tables.find((t) => t.id === t1.id)?.reservedTonight === 1,
    'reservedTonight counts the hold on the booked night',
  );
  check(
    withHold.data.tables.find((t) => t.id === t2.id)?.reservedTonight === 0,
    'the other table is unaffected by that hold',
  );

  // 5. Regressions: the QR and PIN doors stay open.
  console.log('\n5. QR + PIN paths still work');
  const byPin = await postJoin(token, { venueSlug: venueA.slug, pin: t2.pin });
  check(byPin.status === 200 && byPin.data?.tableId === t2.id, `PIN join works (${byPin.status}/${byPin.data?.tableId})`);
  const byQr = await postJoin(token, { venueSlug: venueA.slug, qrToken: t1.qrToken });
  check(byQr.status === 200 && byQr.data?.tableId === t1.id, `QR join works (${byQr.status}/${byQr.data?.tableId})`);
  const byBoard = await postJoin(token, { venueSlug: venueA.slug, qrToken: 'board' });
  check(
    byBoard.status === 200 && [t1.id, t2.id].includes(byBoard.data?.tableId),
    `board QR still lands on a table of the venue (${byBoard.status}/${byBoard.data?.label})`,
  );
  const badPin = await postJoin(token, { venueSlug: venueA.slug, pin: '999999' });
  check(badPin.status === 404, `unknown PIN still 404s (got ${badPin.status})`);
  const noCred = await postJoin(token, { venueSlug: venueA.slug });
  check(noCred.status === 400, `missing credentials 400s (got ${noCred.status})`);
  const anon = await fetch(`${API_URL}/tables/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ venueSlug: venueA.slug, tableId: t1.id }),
  });
  check(anon.status === 401, `a pick without a token is refused (got ${anon.status})`);

  // 6. A stale pick must fail loudly instead of inventing a table.
  console.log('\n6. Stale / foreign table ids');
  const tablesBefore = await prisma.table.count({ where: { venueId: venueA.id } });
  const ghost = await postJoin(token, { venueSlug: venueA.slug, tableId: 'cuid_that_does_not_exist' });
  const tablesAfter = await prisma.table.count({ where: { venueId: venueA.id } });
  check(ghost.status === 404, `unknown tableId 404s (got ${ghost.status})`);
  check(typeof ghost.data?.error === 'string', `404 carries a readable message ("${ghost.data?.error}")`);
  check(tablesAfter === tablesBefore, `no phantom table was created (${tablesBefore} → ${tablesAfter})`);

  const foreign = await postJoin(token, { venueSlug: venueA.slug, tableId: tB.id });
  check(
    foreign.status === 200 && foreign.data?.venueId === venueB.id && foreign.data?.tableId === tB.id,
    `a id from another bar follows that bar rather than the mistyped slug (${foreign.status}/${foreign.data?.venueId === venueB.id ? 'venue B' : 'venue A'})`,
  );

  // 7. The welcome step hands the door over to the other owner per visitor.
  console.log('\n7. GET /tables/host (who greets the visitor)');
  const fresh = await getHost(venueB.slug); // venue B has never been greeted
  check(fresh.status === 200, `the welcome host is public (got ${fresh.status})`);
  check(['eliana', 'elpirata'].includes(fresh.data?.host), `it names an owner (${fresh.data?.host})`);
  check(fresh.data?.turn === 1, `a bar with no visitors yet starts at turn 1 (got ${fresh.data?.turn})`);
  check(fresh.data?.host === 'eliana', `turn 1 is the first of the crew (${fresh.data?.host})`);

  const queue = [];
  for (let i = 0; i < 5; i++) queue.push((await getHost(venueA.slug)).data?.host);
  const flips = queue.slice(1).filter((h, i) => h !== queue[i]).length;
  check(flips === 4, `every next visitor gets the other owner (${queue.join(' → ')})`);
  check(new Set(queue).size === 2, 'both owners appear across five loads');

  const noSlug = await getHost(null);
  check(noSlug.status === 400, `no venueSlug is a 400, not a guess (${noSlug.status})`);

  return { venueA, venueB };
}

run()
  .then(async () => {
    await cleanup();
    if (failures) {
      console.error(`\n❌ ${failures} assertion(s) failed`);
      process.exit(1);
    }
    console.log('\n✅ direct table pick verified');
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\n💥 test crashed:', err);
    await cleanup().catch(() => {});
    process.exit(1);
  });
