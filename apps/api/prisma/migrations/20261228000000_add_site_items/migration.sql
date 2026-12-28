-- Website content: the Friday and Saturday promos and the photo gallery. Additive only.
CREATE TYPE "SiteItemKind" AS ENUM ('PROMO', 'PHOTO');

CREATE TABLE "SiteItem" (
    "id" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "kind" "SiteItemKind" NOT NULL,
    "day" INTEGER,
    "title" TEXT,
    "detail" TEXT,
    "eventDate" TEXT,
    "imageUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SiteItem_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SiteItem_venueId_day_key" ON "SiteItem"("venueId", "day");
CREATE INDEX "SiteItem_venueId_kind_idx" ON "SiteItem"("venueId", "kind");

ALTER TABLE "SiteItem" ADD CONSTRAINT "SiteItem_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
