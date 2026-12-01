CREATE TABLE "campaign_preparation_entry" (
"id" TEXT NOT NULL PRIMARY KEY, "campaignId" TEXT NOT NULL REFERENCES "campaign"("id") ON DELETE CASCADE,
"kind" TEXT NOT NULL, "title" TEXT NOT NULL, "body" TEXT NOT NULL DEFAULT '', "data" JSONB NOT NULL DEFAULT '{}',
"revision" INTEGER NOT NULL DEFAULT 1, "archived" BOOLEAN NOT NULL DEFAULT false,
"createdById" TEXT NOT NULL, "updatedById" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL);
CREATE INDEX "campaign_preparation_entry_campaignId_archived_kind_idx" ON "campaign_preparation_entry"("campaignId","archived","kind");
CREATE TABLE "campaign_preparation_version" ("id" TEXT NOT NULL PRIMARY KEY, "entryId" TEXT NOT NULL REFERENCES "campaign_preparation_entry"("id") ON DELETE CASCADE, "revision" INTEGER NOT NULL, "snapshot" JSONB NOT NULL, "actorId" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX "campaign_preparation_version_entryId_revision_key" ON "campaign_preparation_version"("entryId","revision");
