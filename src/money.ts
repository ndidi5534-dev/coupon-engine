// Money is handled as integer cents everywhere. Decimal strings only exist at
// the edges: parsing user input and formatting responses. This keeps
// arithmetic exact; 33.33 * 0.15 in floating point is not 4.9995.

export type Cents = number;

// Up to 9 whole digits keeps every value far below Number.MAX_SAFE_INTEGER
// once converted to cents, and also caps absurd inputs.
const AMOUNT_PATTERN = /^(\d{1,9})(?:\.(\d{1,2}))?$/;

/**
 * Parses a non-negative amount with at most two decimals ("49.99", "8", 50)
 * into cents. Returns null for anything else, including negative numbers,
 * more than two decimals, and exponent notation.
 */
export function parseAmount(input: unknown): Cents | null {
  let text: string;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    text = String(input);
  } else if (typeof input === 'string') {
    text = input.trim();
  } else {
    return null;
  }

  const match = AMOUNT_PATTERN.exec(text);
  if (!match) return null;

  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  return whole * 100 + fraction;
}

/** Formats cents as a plain decimal string with two places: 2834 -> "28.34". */
export function formatAmount(cents: Cents): string {
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}
