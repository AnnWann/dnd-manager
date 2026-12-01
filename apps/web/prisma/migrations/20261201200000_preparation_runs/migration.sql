CREATE TABLE "campaign_preparation_run" (
"id" TEXT NOT NULL PRIMARY KEY, "campaignId" TEXT NOT NULL REFERENCES "campaign"("id") ON DELETE CASCADE,
"planId" TEXT NOT NULL, "planRevision" INTEGER NOT NULL, "snapshot" JSONB NOT NULL, "progress" JSONB NOT NULL,
"revision" INTEGER NOT NULL DEFAULT 1, "status" TEXT NOT NULL DEFAULT 'ACTIVE', "createdById" TEXT NOT NULL, "updatedById" TEXT NOT NULL,
"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL, "finishedAt" TIMESTAMP(3));
CREATE INDEX "campaign_preparation_run_campaignId_planId_createdAt_idx" ON "campaign_preparation_run"("campaignId","planId","createdAt");
