-- CreateEnum
CREATE TYPE "PrizeGoal" AS ENUM ('SONGS', 'POINTS');

-- AlterTable
ALTER TABLE "Venue" ADD COLUMN     "pointsPerSong" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "pointsPerVote" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "prizeMinSongSeconds" INTEGER NOT NULL DEFAULT 60;

-- CreateTable
CREATE TABLE "PrizeRule" (
    "id" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "goalType" "PrizeGoal" NOT NULL,
    "goalValue" INTEGER NOT NULL,
    "nightlyLimit" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PrizeRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrizeClaim" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "spent" INTEGER NOT NULL,
    "prizeName" TEXT NOT NULL,
    "night" TEXT NOT NULL,
    "qrCode" TEXT NOT NULL,
    "redeemedAt" TIMESTAMP(3),
    "redeemedNight" TEXT,
    "redeemedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PrizeClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PrizeRule_venueId_active_idx" ON "PrizeRule"("venueId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "PrizeClaim_qrCode_key" ON "PrizeClaim"("qrCode");

-- CreateIndex
CREATE INDEX "PrizeClaim_userId_idx" ON "PrizeClaim"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PrizeClaim_ruleId_userId_seq_key" ON "PrizeClaim"("ruleId", "userId", "seq");

-- AddForeignKey
ALTER TABLE "PrizeRule" ADD CONSTRAINT "PrizeRule_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrizeClaim" ADD CONSTRAINT "PrizeClaim_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "PrizeRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrizeClaim" ADD CONSTRAINT "PrizeClaim_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

