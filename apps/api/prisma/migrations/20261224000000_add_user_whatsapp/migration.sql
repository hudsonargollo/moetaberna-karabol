-- The patron's WhatsApp line, asked once right after signup so the bar can
-- reach them later (prizes, next open-mic nights). Optional: they can skip it.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "whatsapp" TEXT;
