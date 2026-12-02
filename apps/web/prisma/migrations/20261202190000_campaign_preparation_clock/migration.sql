CREATE TABLE "campaign_preparation_clock" (
    "campaignId" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "campaign_preparation_clock_pkey" PRIMARY KEY ("campaignId"),
    CONSTRAINT "campaign_preparation_clock_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "campaign_preparation_clock_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "campaign_preparation_entry"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "campaign_preparation_clock_calendarId_idx" ON "campaign_preparation_clock"("calendarId");
