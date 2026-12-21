import { json, relay, withUser, withWrite } from "@/lib/api";
import { getCampaigns } from "@/lib/n8n";
import { campaignWriteSchema } from "@/lib/schemas";
import { campaignWrite } from "@/lib/writes";

// Rows of the Campaigns tab (one per recipient). 503 when n8n is unreachable.
export const GET = withUser("/api/campaigns", async () => {
  const r = await getCampaigns();
  return r.status === 200 ? json(r, 200) : relay(r);
});

export const POST = withWrite("/api/campaigns", campaignWriteSchema, async ({ user, body, log }) => {
  log.action = `campaign_${body.action}`;
  return campaignWrite(user, body);
});
