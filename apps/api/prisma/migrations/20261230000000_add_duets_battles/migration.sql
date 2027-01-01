-- CreateEnum
CREATE TYPE "InviteStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED');

-- DropIndex
DROP INDEX "Score_queueEntryId_key";

-- AlterTable
ALTER TABLE "QueueEntry" ADD COLUMN     "partnerId" TEXT,
ADD COLUMN     "partnerName" TEXT,
ADD COLUMN     "votesFinalizedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SingInvite" (
    "id" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "mode" "PerformanceMode" NOT NULL,
    "youtubeVideoId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "InviteStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SingInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SingInvite_toId_status_idx" ON "SingInvite"("toId", "status");

-- CreateIndex
CREATE INDEX "SingInvite_fromId_status_idx" ON "SingInvite"("fromId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Score_queueEntryId_userId_key" ON "Score"("queueEntryId", "userId");

-- Ballots that already closed are counted: the sweep must not count them again.
UPDATE "QueueEntry" SET "votesFinalizedAt" = "votingClosesAt" WHERE "votingClosesAt" <= (now() AT TIME ZONE 'UTC');
