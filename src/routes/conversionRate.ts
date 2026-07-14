import { Router, Request, Response } from "express";
import { getSupabase } from "../db/supabase";

const router = Router();

interface SegmentRow {
  time_frame: string;
  total_leads: number;
  converted_leads: number;
  conversion_rate: number;
}

function startOfCurrentMonth(): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  ).toISOString();
}

function endOfCurrentMonth(): string {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999),
  ).toISOString();
}

function emptySegment(timeFrame: string): SegmentRow {
  return {
    time_frame: timeFrame,
    total_leads: 0,
    converted_leads: 0,
    conversion_rate: 0,
  };
}

function toNumber(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") return parseFloat(v) || 0;
  return 0;
}

/**
 * GET /api/conversion-rate?source=GoKwik&start_date=ISO&end_date=ISO
 * Defaults: source=GoKwik, current UTC calendar month.
 */
router.get("/", async (req: Request, res: Response) => {
  try {
    const source =
      typeof req.query.source === "string" ? req.query.source : "GoKwik";
    const startDate =
      typeof req.query.start_date === "string"
        ? req.query.start_date
        : startOfCurrentMonth();
    const endDate =
      typeof req.query.end_date === "string"
        ? req.query.end_date
        : endOfCurrentMonth();

    console.log("[conversion-rate] query:", { source, startDate, endDate });

    const supabase = getSupabase();

    const { data, error } = await supabase.rpc("get_conversion_rates", {
      p_source: source,
      p_start_date: startDate,
      p_end_date: endDate,
    });

    if (error) {
      console.error("[conversion-rate] RPC error:", error);
      res.status(500).json({
        error: "Failed to calculate conversion rates",
        details: error.message,
      });
      return;
    }

    const byFrame = new Map<string, SegmentRow>();
    for (const row of data ?? []) {
      const frame = (row.time_frame as string) || "outside_hours";
      byFrame.set(frame, {
        time_frame: frame,
        total_leads: toNumber(row.total_leads),
        converted_leads: toNumber(row.converted_leads),
        conversion_rate: toNumber(row.conversion_rate),
      });
    }

    const businessHours =
      byFrame.get("business_hours") ?? emptySegment("business_hours");
    const outsideHours =
      byFrame.get("outside_hours") ?? emptySegment("outside_hours");
    const segments = [businessHours, outsideHours];

    for (const [frame, seg] of byFrame) {
      if (frame !== "business_hours" && frame !== "outside_hours") {
        segments.push(seg);
      }
    }

    const overallTotal = segments.reduce((sum, s) => sum + s.total_leads, 0);
    const overallConverted = segments.reduce(
      (sum, s) => sum + s.converted_leads,
      0,
    );
    const overall_cr =
      overallTotal === 0
        ? 0
        : Math.round((overallConverted / overallTotal) * 10000) / 100;

    const response = {
      status: "ok",
      filters: {
        source,
        start_date: startDate,
        end_date: endDate,
      },
      overall: {
        total_leads: overallTotal,
        converted_leads: overallConverted,
        conversion_rate: overall_cr,
      },
      segments,
      by_time_frame: {
        business_hours: businessHours,
        outside_hours: outsideHours,
      },
    };

    console.log(
      "[conversion-rate] overall CR:",
      overall_cr,
      "total:",
      overallTotal,
    );

    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[conversion-rate] unhandled error:", message);
    res.status(500).json({ error: "Internal server error", details: message });
  }
});

export default router;
