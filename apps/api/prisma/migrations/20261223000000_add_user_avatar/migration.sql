-- The patron picks their own face for the night instead of a bar mascot, so the
-- TV board can print a photo next to the name. Stored as a downscaled data URL
-- (the phone resizes it) — no object store, no new volume on the shared box.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "avatar" TEXT;
