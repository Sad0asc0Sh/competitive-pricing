import { db } from "@/db";
import { discountCampaigns } from "@/db/schema";
import { CampaignEditor } from "@/components/campaign-editor";
import { ensureDefaults } from "@/lib/services/bootstrap";
import { desc } from "drizzle-orm";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  await ensureDefaults();
  const rows = await db.select().from(discountCampaigns).orderBy(desc(discountCampaigns.priority));
  return (
    <div className="space-y-5 sm:space-y-6">
      <CampaignEditor campaigns={rows} />
    </div>
  );
}
