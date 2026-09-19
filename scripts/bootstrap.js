import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function run() {
  const email = 'hudsonargollo@gmail.com';
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, displayName: 'Admin', role: 'SUPER_ADMIN' },
    update: { role: 'SUPER_ADMIN' }
  });
  console.log('Admin user ready:', user.id);
  process.exit(0);
}

run().catch(console.error);
