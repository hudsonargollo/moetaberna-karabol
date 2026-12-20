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