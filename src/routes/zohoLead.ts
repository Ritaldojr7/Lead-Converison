import { Router, Request, Response } from "express";
import { getSupabase } from "../db/supabase";
import {
  isValidNormalizedPhone,
  normalizePhone,
} from "../services/phoneNormalizer";
import { classifyTimeFrame } from "../services/timeFrameClassifier";

const router = Router();

interface ZohoLeadPayload {
  id?: string | number;
  Id?: string | number;
  Phone?: string;
  Mobile?: string;
  Email?: string;
  Cart_Value?: number | string;
  Amount?: number | string;
  Lead_Source?: string;
  Lead_Source1?: string;
  Lead_Status?: string;
  Created_Time?: string;
  Created_Time1?: string;
  Products?: string;
  Product_Name?: string;
  Agent_Status?: string;
  Call_Status?: string;
  Disposition?: string;
  Lead_Disposition?: string;
  [key: string]: unknown;
}

function pickString(...values: unknown[]): string | null {
  for (const v of values) {
    if (v == null) continue;
    const s = String(v).trim();
    if (s.length > 0) return s;
  }
  return null;
}

function parseCartValue(raw: unknown): number | null {
  if (raw == null || raw === "") return null;
  const n =
    typeof raw === "number"
      ? raw
      : parseFloat(String(raw).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function extractAgentStatus(body: ZohoLeadPayload): string | null {
  return pickString(
    body.Agent_Status,
    body.Call_Status,
    body.Disposition,
    body.Lead_Disposition,
    body["Agent Status"],
    body["Call Status"],
    body["Lead Disposition"],
  );
}

/**
 * POST /api/zoho-lead
 * Receives Zoho CRM lead create/update webhooks.
 * Never overwrites converted / matched_order_id.
 */
router.post("/", async (req: Request, res: Response) => {
  try {
    const body = req.body as ZohoLeadPayload;
    console.log("[zoho-lead] incoming payload:", JSON.stringify(body));

    const zohoLeadId = pickString(body.id, body.Id);
    if (!zohoLeadId) {
      res.status(400).json({
        error: "Validation failed",
        details: "Lead id is required (id / Id)",
      });
      return;
    }

    const phoneRaw = pickString(body.Phone, body.Mobile, body.phone, body.mobile);
    const phoneNormalized = normalizePhone(phoneRaw);

    if (!isValidNormalizedPhone(phoneNormalized)) {
      res.status(400).json({
        error: "Validation failed",
        details:
          "A valid phone/mobile number is required and must normalize to 10 digits",
        phone_received: phoneRaw,
        phone_normalized: phoneNormalized,
      });
      return;
    }

    const cartValue = parseCartValue(
      body.Cart_Value ?? body.Amount ?? body.cart_value,
    );
    const zohoCreatedAt = pickString(
      body.Created_Time,
      body.Created_Time1,
      body.created_time,
    );
    const timeFrame = classifyTimeFrame(zohoCreatedAt);

    const email = pickString(body.Email, body.email);
    const leadSource =
      pickString(body.Lead_Source, body.Lead_Source1, body.lead_source) ??
      "GoKwik";
    const leadStatus = pickString(body.Lead_Status, body.lead_status);
    const products = pickString(body.Products, body.Product_Name, body.products);
    const agentStatus = extractAgentStatus(body);

    const supabase = getSupabase();

    // Omit converted / matched_order_id so Shopify-owned state is preserved
    const leadFields = {
      zoho_lead_id: zohoLeadId,
      phone: phoneRaw,
      phone_normalized: phoneNormalized,
      email,
      lead_source: leadSource,
      cart_value: cartValue,
      products,
      lead_status: leadStatus,
      agent_status: agentStatus,
      time_frame: timeFrame,
      zoho_created_at: zohoCreatedAt
        ? new Date(zohoCreatedAt).toISOString()
        : null,
      received_at: new Date().toISOString(),
    };

    const { data: existing, error: existingError } = await supabase
      .from("leads")
      .select("id, converted, matched_order_id")
      .eq("zoho_lead_id", zohoLeadId)
      .maybeSingle();

    if (existingError) {
      console.error("[zoho-lead] fetch existing error:", existingError);
      res.status(500).json({
        error: "Failed to check existing lead",
        details: existingError.message,
      });
      return;
    }

    let data;
    let error;

    if (existing) {
      ({ data, error } = await supabase
        .from("leads")
        .update(leadFields)
        .eq("zoho_lead_id", zohoLeadId)
        .select()
        .single());
    } else {
      ({ data, error } = await supabase
        .from("leads")
        .insert({ ...leadFields, converted: false })
        .select()
        .single());

      // Concurrent create race on unique zoho_lead_id → update instead
      if (error?.code === "23505") {
        ({ data, error } = await supabase
          .from("leads")
          .update(leadFields)
          .eq("zoho_lead_id", zohoLeadId)
          .select()
          .single());
      }
    }

    if (error) {
      console.error("[zoho-lead] save error:", error);
      res.status(500).json({
        error: "Failed to save lead",
        details: error.message,
      });
      return;
    }

    const preserved = existing?.converted === true;
    console.log("[zoho-lead] saved lead:", data.id, zohoLeadId, {
      preserved_conversion: preserved,
    });

    res.json({
      status: "ok",
      message: preserved
        ? "Lead updated; conversion status preserved"
        : existing
          ? "Lead updated"
          : "Lead created",
      lead: {
        id: data.id,
        zoho_lead_id: zohoLeadId,
        phone_normalized: phoneNormalized,
        time_frame: timeFrame,
        converted: data.converted,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[zoho-lead] unhandled error:", message);
    res.status(500).json({ error: "Internal server error", details: message });
  }
});

export default router;
