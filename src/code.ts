// A coupon code is 3 to 32 characters: ASCII letters, digits and hyphens,
// starting and ending with a letter or digit. Codes are case-insensitive
// and stored upper-case, so "save10", " SAVE10 " and "Save10" are the same
// coupon. People type codes by hand at checkout; being strict about the
// characters but lenient about case and surrounding spaces avoids failed
// checkouts for no good reason.

const CODE_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{1,30})[A-Za-z0-9]$/;

export const CODE_RULES = '3 to 32 letters, digits or hyphens, starting and ending with a letter or digit';

/**
 * Returns the canonical (upper-case) form of a code, or null if the input is
 * not a valid code. The pattern is checked before upper-casing because
 * toUpperCase can turn non-ASCII input into ASCII ("ß" becomes "SS").
 */
export function normalizeCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!CODE_PATTERN.test(trimmed)) return null;
  return trimmed.toUpperCase();
}
