-- Staff override of what the TV does tonight ('karaoke' or 'billboard'), and the night it belongs to.
ALTER TABLE "Venue" ADD COLUMN "screenMode" TEXT,
ADD COLUMN "screenModeNight" TEXT;
