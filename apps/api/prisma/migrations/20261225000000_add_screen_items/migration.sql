-- Screens content: text / image / video items the bar's screens cycle while
-- the room votes, and the videos that play when the list is empty. Staff
-- manage them from the panel's Pantallas tab.

-- CreateEnum
CREATE TYPE "ScreenItemKind" AS ENUM ('TEXT', 'IMAGE', 'VIDEO');

-- CreateEnum
CREATE TYPE "ScreenItemScope" AS ENUM ('PERSISTENT', 'NIGHT', 'ONCE');

-- CreateTable
CREATE TABLE "ScreenItem" (
    "id" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "kind" "ScreenItemKind" NOT NULL,
    "text" TEXT,
    "imageUrl" TEXT,
    "videoId" TEXT,
    "durationSec" INTEGER NOT NULL DEFAULT 8,
    "scope" "ScreenItemScope" NOT NULL DEFAULT 'PERSISTENT',
    "slot" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScreenItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ScreenItem_venueId_active_idx" ON "ScreenItem"("venueId", "active");

-- AddForeignKey
ALTER TABLE "ScreenItem" ADD CONSTRAINT "ScreenItem_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
