export type TimeFrame = "business_hours" | "outside_hours";

/**
 * Classify time frame from a UTC timestamp using IST (UTC+5:30).
 *
 * Business hours:  10:00 – 18:59 IST
 * Outside hours:   19:00 – 09:59 IST
 */
export function classifyTimeFrame(
  utcIso: string | Date | null | undefined,
): TimeFrame {
  if (!utcIso) return "outside_hours";

  const date = typeof utcIso === "string" ? new Date(utcIso) : utcIso;
  if (Number.isNaN(date.getTime())) return "outside_hours";

  // Convert UTC → IST by adding 5 hours 30 minutes
  const istMs = date.getTime() + (5 * 60 + 30) * 60 * 1000;
  const ist = new Date(istMs);
  const hour = ist.getUTCHours();

  // 10:00 – 18:59 IST inclusive
  if (hour >= 10 && hour < 19) {
    return "business_hours";
  }

  return "outside_hours";
}
