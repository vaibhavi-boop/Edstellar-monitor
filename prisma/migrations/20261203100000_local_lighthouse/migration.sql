-- AlterEnum
ALTER TYPE "PerformanceSource" ADD VALUE 'LIGHTHOUSE';

-- Lighthouse no longer needs an API key: switch it on for the seeded Vercel website.
UPDATE "WebsiteConfiguration" SET "pageSpeedEnabled" = true
WHERE "websiteId" IN (SELECT "id" FROM "Website" WHERE "domain" = 'edstellar-two.vercel.app');
