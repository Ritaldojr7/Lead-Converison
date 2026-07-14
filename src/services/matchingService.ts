import { getSupabase } from "../db/supabase";

export interface MatchResult {
  matchedLeadIds: number[];
  matchedCount: number;
}

/**
 * Mark all unconverted leads with the same phone as converted
 * when the lead was created before the Shopify order.
 * One order can convert multiple prior leads.
 */
export async function matchLeadsToOrder(
  phoneNormalized: string,
  shopifyOrderId: string,
  shopifyCreatedAt: string,
): Promise<MatchResult> {
  const supabase = getSupabase();

  const { data: matches, error: matchError } = await supabase
    .from("leads")
    .select("id, zoho_lead_id, zoho_created_at")
    .eq("phone_normalized", phoneNormalized)
    .eq("converted", false)
    .lt("zoho_created_at", shopifyCreatedAt);

  if (matchError) {
    throw new Error(`Lead match query failed: ${matchError.message}`);
  }

  if (!matches || matches.length === 0) {
    return { matchedLeadIds: [], matchedCount: 0 };
  }

  const ids = matches.map((m) => m.id as number);

  const { data: updated, error: updateError } = await supabase
    .from("leads")
    .update({
      converted: true,
      matched_order_id: shopifyOrderId,
    })
    .in("id", ids)
    .select("id");

  if (updateError) {
    throw new Error(`Lead match update failed: ${updateError.message}`);
  }

  const matchedLeadIds = (updated ?? []).map((r) => r.id as number);

  return {
    matchedLeadIds,
    matchedCount: matchedLeadIds.length,
  };
}
