CREATE TABLE "campaign_preparation_proposal" (
"id" TEXT NOT NULL PRIMARY KEY, "campaignId" TEXT NOT NULL REFERENCES "campaign"("id") ON DELETE CASCADE,
"title" TEXT NOT NULL, "description" TEXT NOT NULL DEFAULT '', "agentId" TEXT NOT NULL, "agentName" TEXT NOT NULL, "createdById" TEXT NOT NULL,
"status" TEXT NOT NULL DEFAULT 'PENDING', "changes" JSONB NOT NULL, "approvedChangeIds" JSONB NOT NULL DEFAULT '[]', "publishedEntries" JSONB NOT NULL DEFAULT '[]',
"reviewedById" TEXT, "reviewedAt" TIMESTAMP(3), "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX "campaign_preparation_proposal_campaignId_status_createdAt_idx" ON "campaign_preparation_proposal"("campaignId","status","createdAt");
