-- CreateEnum
CREATE TYPE "PageSpeedStrategy" AS ENUM ('MOBILE', 'DESKTOP');

-- AlterTable
ALTER TABLE "PerformanceResult" ADD COLUMN "strategy" "PageSpeedStrategy",
ADD COLUMN "tbtMs" INTEGER;

-- Every Lighthouse report so far was mobile.
UPDATE "PerformanceResult" SET "strategy" = 'MOBILE' WHERE "source" <> 'HTTP';
