// End-to-end chain: 3D scene books a table -> the app's picker sees the hold ->
// a patron joins that table by id -> staff see the booking in their list.
//
// Same shape as scripts/verify-table-pick.js: throwaway venue, real HTTP against
// the api container's own server, everything deleted at the end.
//
//   docker cp scripts/verify-booking-chain.js moe-api-1:/workspace/scripts/verify-booking-chain.mjs
//   docker exec moe-api-1 node /workspace/scripts/verify-booking-chain.mjs
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../apps/api/dist/config/db.js';
import { env } from '../apps/api/dist/config/env.js';
import { showNight } from '../apps/api/dist/routes/tables.js';

const API_URL = `http://localhost:${env.port}`;
const stamp = Date.now();

let failures = 0;
function check(condition, msg) {
  if (condition) console.log(`  ✓ ${msg}`);
  else {
    failures += 1;
    console.error(`  ❌ ${msg}`);
  }
}

async function call(method, path, { body, token } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const made = { venues: [], tables: [], users: [] };

async function cleanup() {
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
  console.log(`\n[cleanup] ${sweeps.join(', ')} · ${tables.count} tables · ${users.count} users · ${venues.count} venues removed`);
}

async function run() {
  console.log('--- Booking chain: scene reservation -> picker -> join -> staff list ---');

  const venue = await prisma.venue.create({ data: { name: `Chain Test ${stamp}`, slug: `chain-test-${stamp}` } });
  made.venues.push(venue.id);
  const mkTable = (label) =>
    prisma.table.create({ data: { venueId: venue.id, label, pin: String(100000 + made.tables.length), qrToken: randomBytes(16).toString('hex') } });
  const booked = await mkTable('Mesa Reservada');
  const free = await mkTable('Mesa Libre');
  made.tables.push(booked.id, free.id);

  const patron = await prisma.user.create({ data: { email: `chain-patron-${stamp}@test.local`, displayName: 'Chain Patron' } });
  const staff = await prisma.user.create({
    data: { email: `chain-staff-${stamp}@test.local`, displayName: 'Chain Staff', role: 'VENUE_STAFF', venueId: venue.id },
  });
  made.users.push(patron.id, staff.id);
  const patronToken = jwt.sign({ userId: patron.id, role: 'PATRON', venueId: null }, env.jwtSecret);
  const staffToken = jwt.sign({ userId: staff.id, role: 'VENUE_STAFF', venueId: venue.id }, env.jwtSecret);

  // 1. Walk-in books from the 3D scene — no account, exactly the landing's payload.
  console.log('\n1. POST /tables/:id/reservations (the 3D scene form)');
  const night = showNight(new Date(Date.now() - 4 * 60 * 60 * 1000).getUTCDay());
  const reservation = await call('POST', `/tables/${booked.id}/reservations`, {
    body: { name: 'Clienta Prueba', phone: '+591 70000000', partySize: 4, slot: night },
  });
  check(reservation.status === 201, `booking accepted without a token (got ${reservation.status})`);
  check(typeof reservation.data?.id === 'string', `reservation id returned (${reservation.data?.id})`);
  check(reservation.data?.tableId === booked.id, 'booking landed on the tapped table');
  check(reservation.data?.status === 'REQUESTED', `status starts at REQUESTED (got ${reservation.data?.status})`);
  check(reservation.data?.partySize === 4 && reservation.data?.slot === night, `party + night persisted (${reservation.data?.partySize} pax, ${reservation.data?.slot})`);

  const dbRow = await prisma.reservation.findUnique({ where: { id: reservation.data.id } });
  check(dbRow?.venueId === venue.id && dbRow?.userId === null, 'row is scoped to the venue with no linked user (walk-in)');

  // 2. The picker the app renders now sees the hold.
  console.log('\n2. GET /tables (what the app picker renders)');
  const list = await call('GET', `/tables?venueSlug=${venue.slug}`);
  const bookedRow = list.data.tables.find((t) => t.id === booked.id);
  const freeRow = list.data.tables.find((t) => t.id === free.id);
  check(list.data.night === night, `same night the form booked (night=${list.data.night})`);
  check(bookedRow?.reservedTonight === 1, `the booked table reports reservedTonight=1 (got ${bookedRow?.reservedTonight})`);
  check(freeRow?.reservedTonight === 0, 'an untouched table stays at 0');
  check(bookedRow?.seatedTonight === 0, 'a hold alone does not count as someone seated');

  // 3. A patron at the bar taps that same table in the app.
  console.log('\n3. POST /tables/join { tableId } (tap in the app)');
  const join = await call('POST', '/tables/join', { token: patronToken, body: { venueSlug: venue.slug, tableId: booked.id } });
  check(join.status === 200, `joining a booked table is allowed (got ${join.status})`);
  check(join.data?.tableId === booked.id && join.data?.venueId === venue.id, 'join returns the table + venue the app needs');
  check(join.data?.label === 'Mesa Reservada', `label comes back for the UI (${join.data?.label})`);

  const afterJoin = await call('GET', `/tables?venueSlug=${venue.slug}`);
  const joinedRow = afterJoin.data.tables.find((t) => t.id === booked.id);
  check(joinedRow?.seatedTonight === 1, `seatedTonight now counts the patron (got ${joinedRow?.seatedTonight})`);
  check(joinedRow?.reservedTonight === 1, 'the hold is still visible next to the head count');

  // 4. Staff confirm the booking from the panel's reservation list.
  console.log('\n4. GET /tables/reservations (staff view)');
  const staffList = await call('GET', `/tables/reservations?slot=${night}`, { token: staffToken });
  check(staffList.status === 200, `staff can list reservations (got ${staffList.status})`);
  const seen = Array.isArray(staffList.data) ? staffList.data.find((r) => r.id === reservation.data.id) : null;
  check(!!seen, 'the walk-in booking appears in the staff list');
  check(seen?.table?.label === 'Mesa Reservada', `staff see which table it is (${seen?.table?.label})`);
  check(seen?.name === 'Clienta Prueba' && seen?.partySize === 4, `name + party reach the panel (${seen?.name}, ${seen?.partySize})`);
  const anonList = await call('GET', `/tables/reservations?slot=${night}`);
  check(anonList.status === 401, `the staff list is not public (got ${anonList.status})`);

  // 5. A cancelled hold must stop showing in the picker.
  console.log('\n5. Cancelled hold leaves the picker');
  await prisma.reservation.update({ where: { id: reservation.data.id }, data: { status: 'CANCELLED' } });
  const afterCancel = await call('GET', `/tables?venueSlug=${venue.slug}`);
  check(afterCancel.data.tables.find((t) => t.id === booked.id)?.reservedTonight === 0, 'reservedTonight drops back to 0');
  const staffAfter = await call('GET', `/tables/reservations?slot=${night}`, { token: staffToken });
  check(!staffAfter.data.some((r) => r.id === reservation.data.id), 'cancelled bookings disappear from the staff list too');

  // 6. Regression for the crash the live run found: a token whose patron row is
  //    gone still passes requireAuth, and used to break the FK and kill Node.
  console.log('\n6. Ghost token (signature valid, user row deleted)');
  const ghost = await prisma.user.create({ data: { email: `chain-ghost-${stamp}@test.local`, displayName: 'Chain Ghost' } });
  const ghostToken = jwt.sign({ userId: ghost.id, role: 'PATRON', venueId: null }, env.jwtSecret);
  await prisma.user.delete({ where: { id: ghost.id } });

  const ghostJoin = await call('POST', '/tables/join', { token: ghostToken, body: { venueSlug: venue.slug, tableId: free.id } });
  check(ghostJoin.status === 401, `join refuses a dead session instead of throwing (got ${ghostJoin.status})`);
  check(typeof ghostJoin.data?.error === 'string' && /expirada/i.test(ghostJoin.data?.error ?? ''), `it says why ("${ghostJoin.data?.error}")`);

  const ghostBooking = await call('POST', `/tables/${free.id}/reservations`, {
    token: ghostToken,
    body: { name: 'Cliente Fantasma', partySize: 2, slot: night },
  });
  check(ghostBooking.status === 201, `the scene form still books as a walk-in (got ${ghostBooking.status})`);
  const ghostRow = ghostBooking.data?.id ? await prisma.reservation.findUnique({ where: { id: ghostBooking.data.id } }) : null;
  check(ghostRow?.userId === null, 'the dead id is stored as no user rather than a broken FK');

  const alive = await call('GET', `/tables?venueSlug=${venue.slug}`);
  check(alive.status === 200 && Array.isArray(alive.data?.tables), 'the api is still serving requests right after (no restart)');
}

run()
  .then(async () => {
    await cleanup();
    if (failures) {
      console.error(`\n❌ ${failures} assertion(s) failed`);
      process.exit(1);
    }
    console.log('\n✅ booking -> picker -> join chain verified');
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\n💥 test crashed:', err);
    await cleanup().catch(() => {});
    process.exit(1);
  });
