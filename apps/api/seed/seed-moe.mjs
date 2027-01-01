// Idempotent seed for the Moe Taberna Open Mic instance.
// Runs inside the api container (see infra/deploy-moe.sh):
//   docker compose -f docker-compose.moe.yml exec -T api node seed/seed-moe.mjs
//
// Reads ADMIN_EMAIL / ADMIN_PASSWORD from the environment (both optional —
// the venue is seeded regardless). Re-running is safe: the venue upserts on
// its unique slug and the admin user is only created when missing.

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const venue = await prisma.venue.upsert({
  where: { slug: 'moetaberna' },
  update: { name: 'Moe Taberna' },
  create: { name: 'Moe Taberna', slug: 'moetaberna' },
});
console.log(`[seed] venue ready: ${venue.name} (slug=${venue.slug}, id=${venue.id})`);

// Seed the room's tables so the interactive 3D scene and QR flow have real
// targets. Idempotent: upserts on the (venueId, label) unique pair.
const TABLE_LABELS = [
  'Mesa 1', 'Mesa 2', 'Mesa 3', 'Mesa 4', 'Mesa 5', 'Mesa 6',
  'Mesa 7', 'Mesa 8', 'Barra 1', 'Barra 2',
  // added later, so new ones go at the end (the PIN follows the position)
  'Mesa 9', 'Mesa 10', 'Mesa 11', 'Mesa 12', 'Mesa 13', 'Mesa 14', 'Mesa 15',
  'Sofá 1', 'Sofá 2', 'Sofá 3', 'Sofá 4', 'Sofá 5',
];
for (const [i, label] of TABLE_LABELS.entries()) {
  await prisma.table.upsert({
    where: { venueId_label: { venueId: venue.id, label } },
    update: {},
    create: {
      venueId: venue.id,
      label,
      pin: String(100000 + i * 7),
      qrToken: `moe-${venue.slug}-${label.toLowerCase().replace(/\s+/g, '-')}`,
    },
  });
}
const tableCount = await prisma.table.count({ where: { venueId: venue.id } });
console.log(`[seed] tables ready: ${tableCount}`);

const email = process.env.ADMIN_EMAIL?.trim();
const password = process.env.ADMIN_PASSWORD;
if (email && password) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`[seed] admin already exists: ${email} (role=${existing.role})`);
  } else {
    await prisma.user.create({
      data: {
        email,
        displayName: 'Moe Taberna Admin',
        role: 'VENUE_ADMIN',
        venueId: venue.id,
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    console.log(`[seed] created VENUE_ADMIN: ${email} — change the password after first login`);
  }
} else {
  console.log('[seed] ADMIN_EMAIL/ADMIN_PASSWORD not set — skipping admin user');
}

await prisma.$disconnect();