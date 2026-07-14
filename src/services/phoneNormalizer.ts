/**
 * Normalize Indian phone numbers to 10 digits.
 *
 * "+91 98765 43210" → "9876543210"
 * "09876543210"     → "9876543210"
 * "9876543210"      → "9876543210"
 */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;

  let digits = phone.replace(/[^0-9]/g, "");

  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.substring(2);
  }

  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.substring(1);
  }

  if (digits.length === 0) return null;

  return digits;
}

export function isValidNormalizedPhone(phone: string | null): phone is string {
  return phone !== null && phone.length === 10;
}
