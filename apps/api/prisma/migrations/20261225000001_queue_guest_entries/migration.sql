-- 4.0 Guest-first onboarding: a song can be queued before the patron has an
-- account. requestedById becomes optional (guests carry guestName), and the FK
-- now SET NULLs so deleting a user keeps their history rows.
ALTER TABLE "QueueEntry" DROP CONSTRAINT "QueueEntry_requestedById_fkey";
ALTER TABLE "QueueEntry" ALTER COLUMN "requestedById" DROP NOT NULL;
ALTER TABLE "QueueEntry" ADD COLUMN "guestName" TEXT;
ALTER TABLE "QueueEntry" ADD CONSTRAINT "QueueEntry_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
