-- AlterTable
ALTER TABLE "WebsiteConfiguration" ADD COLUMN "pageSpeedHost" TEXT;

-- The seeded Vercel deployment: run PageSpeed Insights against the live site.
UPDATE "WebsiteConfiguration" SET "pageSpeedHost" = 'www.edstellar.com'
WHERE "websiteId" IN (SELECT "id" FROM "Website" WHERE "domain" = 'edstellar-two.vercel.app');
