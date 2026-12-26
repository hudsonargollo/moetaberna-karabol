-- AlterEnum
ALTER TYPE "ScreenItemKind" ADD VALUE 'CONCERT';

-- AlterTable
ALTER TABLE "ScreenItem" ADD COLUMN "eventDate" TEXT;
