import { CODE_RULES, normalizeCode } from './code.ts';
import { parseAmount, type Cents } from './money.ts';
import type { Discount } from './pricing.ts';

export interface NewCoupon {
  code: string;
  discount: Discount;
  /** Last day the coupon can be used (inclusive), YYYY-MM-DD in UTC. */
  expiresOn: string;
  usageLimit: number;
  /** null means no minimum. */
  minimumOrder: Cents | null;
}

export interface Coupon extends NewCoupon {
  timesUsed: number;
  createdAt: string;
}

export type FieldErrors = Record<string, string>;

export type ParseResult = { ok: true; coupon: NewCoupon } | { ok: false; errors: FieldErrors };

export const MAX_USAGE_LIMIT = 1_000_000_000;

/**
 * Validates the body of a create request. Collects every field error
 * instead of stopping at the first one, so a form can show them all.
 *
 * Expected shape:
 *   { code, discount: { type: 'percentage' | 'fixed', value }, expiresOn,
 *     usageLimit, minimumOrder? }
 */
export function parseNewCoupon(input: unknown, today: string): ParseResult {
  const body = isRecord(input) ? input : {};
  const errors: FieldErrors = {};

  const code = normalizeCode(body.code);
  if (code === null) errors.code = `Must be ${CODE_RULES}.`;

  const discount = parseDiscount(body.discount, errors);

  const expiresOn = typeof body.expiresOn === 'string' ? body.expiresOn.trim() : '';
  if (!isCalendarDate(expiresOn)) {
    errors.expiresOn = 'Must be a date in YYYY-MM-DD format.';
  } else if (expiresOn < today) {
    errors.expiresOn = 'Must not be in the past.';
  }

  const usageLimit = parseWholeNumber(body.usageLimit);
  if (usageLimit === null || usageLimit < 1 || usageLimit > MAX_USAGE_LIMIT) {
    errors.usageLimit = `Must be a whole number from 1 to ${MAX_USAGE_LIMIT}.`;
  }

  let minimumOrder: Cents | null = null;
  if (body.minimumOrder !== undefined && body.minimumOrder !== null && body.minimumOrder !== '') {
    minimumOrder = parseAmount(body.minimumOrder);
    if (minimumOrder === null) errors.minimumOrder = 'Must be an amount with at most two decimals, or empty for none.';
  }

  if (Object.keys(errors).length > 0 || code === null || discount === null || usageLimit === null) {
    return { ok: false, errors };
  }

  return { ok: true, coupon: { code, discount, expiresOn, usageLimit, minimumOrder } };
}

export type CouponStatus = 'active' | 'expired' | 'used_up';

export type Rejection = 'COUPON_EXPIRED' | 'USAGE_LIMIT_REACHED' | 'MINIMUM_ORDER_NOT_MET';

/** Expired takes precedence over used up: an expired coupon can never be used again. */
export function couponStatus(coupon: Coupon, today: string): CouponStatus {
  if (today > coupon.expiresOn) return 'expired';
  if (coupon.timesUsed >= coupon.usageLimit) return 'used_up';
  return 'active';
}

/**
 * Why a coupon cannot be applied to this cart, or null if it can.
 *
 * - Expiry is inclusive: a coupon expiring 2026-03-31 still works on
 *   2026-03-31 (the SPRING example).
 * - The minimum order is inclusive and is checked against the cart total
 *   before the discount: SAVE10 with a 50.00 minimum works on 50.00 and is
 *   rejected on 49.99.
 * - Checks about the coupon itself come before the check about this cart,
 *   so an expired coupon is reported as expired whatever the cart total.
 *
 * The usage check here only gives an early answer. Two checkouts can both
 * pass it for the last use; storage makes the final decision atomically.
 */
export function rejectionFor(coupon: Coupon, cartTotal: Cents, today: string): Rejection | null {
  const status = couponStatus(coupon, today);
  if (status === 'expired') return 'COUPON_EXPIRED';
  if (status === 'used_up') return 'USAGE_LIMIT_REACHED';
  if (coupon.minimumOrder !== null && cartTotal < coupon.minimumOrder) return 'MINIMUM_ORDER_NOT_MET';
  return null;
}

function parseDiscount(input: unknown, errors: FieldErrors): Discount | null {
  if (!isRecord(input) || (input.type !== 'percentage' && input.type !== 'fixed')) {
    errors.discount = 'Must be { "type": "percentage" | "fixed", "value": ... }.';
    return null;
  }

  if (input.type === 'percentage') {
    const percent = parseWholeNumber(input.value);
    if (percent === null || percent < 1 || percent > 100) {
      errors.discount = 'A percentage must be a whole number from 1 to 100.';
      return null;
    }
    return { type: 'percentage', percent };
  }

  const amount = parseAmount(input.value);
  if (amount === null || amount === 0) {
    errors.discount = 'A fixed discount must be an amount greater than 0 with at most two decimals.';
    return null;
  }
  return { type: 'fixed', amount };
}

function parseWholeNumber(input: unknown): number | null {
  if (typeof input === 'number') return Number.isSafeInteger(input) ? input : null;
  if (typeof input === 'string' && /^\d{1,10}$/.test(input.trim())) return Number(input.trim());
  return null;
}

/** True for a real date in YYYY-MM-DD form (rejects 2027-02-30). */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
