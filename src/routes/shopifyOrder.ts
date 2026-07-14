import { Router, Request, Response } from "express";
import { getSupabase } from "../db/supabase";
import { matchLeadsToOrder } from "../services/matchingService";
import {
  isValidNormalizedPhone,
  normalizePhone,
} from "../services/phoneNormalizer";

const router = Router();

interface ShopifyAddress {
  phone?: string | null;
}

interface ShopifyCustomer {
  phone?: string | null;
  email?: string | null;
}

interface ShopifyOrderPayload {
  id?: number | string;
  order_number?: number | string;
  name?: string;
  email?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  total_price?: string | number;
  line_items?: unknown[];
  created_at?: string;
  customer?: ShopifyCustomer | null;
  billing_address?: ShopifyAddress | null;
  shipping_address?: ShopifyAddress | null;
  [key: string]: unknown;
}

function pickPhone(order: ShopifyOrderPayload): string | null {
  const candidates = [
    order.customer?.phone,
    order.billing_address?.phone,
    order.shipping_address?.phone,
    order.phone,
  ];

  for (const c of candidates) {
    if (c != null && String(c).trim().length > 0) {
      return String(c).trim();
    }
  }
  return null;
}

/**
 * POST /api/shopify-order
 * Receives Shopify order-creation webhooks and auto-matches leads by phone + time.
 */
router.post("/", async (req: Request, res: Response) => {
  try {
    const body = req.body as ShopifyOrderPayload;
    console.log("[shopify-order] incoming payload:", JSON.stringify(body));

    const shopifyOrderId = body.id != null ? String(body.id) : null;
    if (!shopifyOrderId) {
      res.status(400).json({
        error: "Validation failed",
        details: "Order id is required",
      });
      return;
    }

    const phoneRaw = pickPhone(body);
    const phoneNormalized = normalizePhone(phoneRaw);

    if (!isValidNormalizedPhone(phoneNormalized)) {
      console.warn(
        "[shopify-order] order has no valid phone; storing without match",
        { shopifyOrderId, phoneRaw, phoneNormalized },
      );
    }

    const orderNumber =
      body.order_number != null
        ? String(body.order_number)
        : body.name != null
          ? String(body.name)
          : null;

    const email =
      (body.email || body.contact_email || body.customer?.email || null) as
        | string
        | null;

    const totalPrice =
      body.total_price != null ? parseFloat(String(body.total_price)) : null;

    const shopifyCreatedAt = body.created_at
      ? new Date(body.created_at).toISOString()
      : new Date().toISOString();

    const supabase = getSupabase();

    const orderRow = {
      shopify_order_id: shopifyOrderId,
      order_number: orderNumber,
      phone: phoneRaw,
      phone_normalized: phoneNormalized,
      email,
      total_price: totalPrice,
      line_items: body.line_items ?? [],
      shopify_created_at: shopifyCreatedAt,
      received_at: new Date().toISOString(),
    };

    const { data: order, error: orderError } = await supabase
      .from("orders")
      .upsert(orderRow, { onConflict: "shopify_order_id" })
      .select()
      .single();

    if (orderError) {
      console.error("[shopify-order] upsert error:", orderError);
      res.status(500).json({
        error: "Failed to upsert order",
        details: orderError.message,
      });
      return;
    }

    console.log("[shopify-order] upserted order:", order.id, shopifyOrderId);

    let matchedLeadIds: number[] = [];
    let matchedCount = 0;

    if (isValidNormalizedPhone(phoneNormalized)) {
      try {
        const match = await matchLeadsToOrder(
          phoneNormalized,
          shopifyOrderId,
          shopifyCreatedAt,
        );
        matchedLeadIds = match.matchedLeadIds;
        matchedCount = match.matchedCount;
        console.log(
          "[shopify-order] matched leads:",
          matchedLeadIds,
          "for order",
          shopifyOrderId,
        );
      } catch (matchErr) {
        const message =
          matchErr instanceof Error ? matchErr.message : String(matchErr);
        console.error("[shopify-order] match error:", message);
        res.status(500).json({
          status: "partial",
          message: "Order saved but lead matching failed",
          order_id: order.id,
          shopify_order_id: shopifyOrderId,
          details: message,
        });
        return;
      }
    }

    res.json({
      status: "ok",
      message:
        matchedCount > 0
          ? `Order saved and ${matchedCount} lead(s) marked converted`
          : "Order saved; no matching unconverted leads",
      order: {
        id: order.id,
        shopify_order_id: shopifyOrderId,
        phone_normalized: phoneNormalized,
      },
      matched_lead_ids: matchedLeadIds,
      matched_count: matchedCount,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[shopify-order] unhandled error:", message);
    res.status(500).json({ error: "Internal server error", details: message });
  }
});

export default router;
