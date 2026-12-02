CREATE TABLE "campaign_preparation_world" (
    "campaignId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" JSONB NOT NULL,
    CONSTRAINT "campaign_preparation_world_pkey" PRIMARY KEY ("campaignId"),
    CONSTRAINT "campaign_preparation_world_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
