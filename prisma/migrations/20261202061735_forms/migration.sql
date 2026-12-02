-- CreateEnum
CREATE TYPE "FormKind" AS ENUM ('LEAD', 'SEARCH');

-- AlterEnum
ALTER TYPE "IssueCategory" ADD VALUE 'FORM';

-- AlterEnum
ALTER TYPE "JobStage" ADD VALUE 'FORMS';

-- CreateTable
CREATE TABLE "Form" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "FormKind" NOT NULL DEFAULT 'LEAD',
    "method" TEXT NOT NULL DEFAULT 'GET',
    "actionUrl" TEXT,
    "fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fallbackThankYouUrl" TEXT,
    "firstSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Form_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormPlacement" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "discoveredUrlId" TEXT NOT NULL,
    "thankYouUrl" TEXT,
    "thankYouSource" TEXT,
    "firstSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormPlacement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ThankYouPage" (
    "id" TEXT NOT NULL,
    "websiteId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "statusCode" INTEGER,
    "availability" "Availability",
    "finalUrl" TEXT,
    "errorMessage" TEXT,
    "checkedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ThankYouPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Form_websiteId_key_key" ON "Form"("websiteId", "key");

-- CreateIndex
CREATE INDEX "FormPlacement_discoveredUrlId_idx" ON "FormPlacement"("discoveredUrlId");

-- CreateIndex
CREATE INDEX "FormPlacement_formId_thankYouUrl_idx" ON "FormPlacement"("formId", "thankYouUrl");

-- CreateIndex
CREATE UNIQUE INDEX "FormPlacement_formId_discoveredUrlId_key" ON "FormPlacement"("formId", "discoveredUrlId");

-- CreateIndex
CREATE UNIQUE INDEX "ThankYouPage_websiteId_url_key" ON "ThankYouPage"("websiteId", "url");

-- AddForeignKey
ALTER TABLE "Form" ADD CONSTRAINT "Form_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormPlacement" ADD CONSTRAINT "FormPlacement_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormPlacement" ADD CONSTRAINT "FormPlacement_discoveredUrlId_fkey" FOREIGN KEY ("discoveredUrlId") REFERENCES "DiscoveredUrl"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ThankYouPage" ADD CONSTRAINT "ThankYouPage_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;
