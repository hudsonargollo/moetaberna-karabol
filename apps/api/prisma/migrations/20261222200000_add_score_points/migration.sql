-- The ranking now counts points, not the raw 0-100 score: a tally only counts in
-- full when the room turned out for it, and repeats of the same song count less.
-- See packages/shared/src/voting.ts (songPoints).

-- AlterTable
ALTER TABLE "Score" ADD COLUMN "points" INTEGER NOT NULL DEFAULT 0;

-- Backfill: every performance scored before this column existed keeps its full
-- value, since the per-night vote history needed to re-weight it is not stored.
UPDATE "Score" SET "points" = "value" WHERE "points" = 0;
