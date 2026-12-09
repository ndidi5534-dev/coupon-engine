import type { Cents } from './money.ts';

export type Discount =
  | { type: 'percentage'; percent: number } // whole percent, 1 to 100
  | { type: 'fixed'; amount: Cents };

export interface PriceBreakdown {
  cartTotal: Cents;
  discount: Cents;
  total: Cents;
}

/**
 * Applies a discount to a cart total.
 *
 * Two rules come from the worked examples:
 * - A percentage discount is rounded down to the cent, so rounding never
 *   favours the customer: 15% of 33.33 is 4.9995, the discount is 4.99 and
 *   the total is 28.34 (rounding half up would give 28.33).
 * - The discount is capped at the cart total, so the total never goes
 *   below zero: 10.00 off an 8.00 cart is 0.00.
 */
export function applyDiscount(cartTotal: Cents, discount: Discount): PriceBreakdown {
  const uncapped =
    discount.type === 'percentage'
      ? Math.floor((cartTotal * discount.percent) / 100)
      : discount.amount;
  const applied = Math.min(uncapped, cartTotal);
  return { cartTotal, discount: applied, total: cartTotal - applied };
}
