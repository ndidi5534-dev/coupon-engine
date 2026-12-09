import { utcDate, type Clock } from './clock.ts';
import { normalizeCode } from './code.ts';
import { couponStatus, parseNewCoupon, rejectionFor, type Coupon, type CouponStatus, type FieldErrors } from './coupon.ts';
import { formatAmount, parseAmount } from './money.ts';
import { applyDiscount } from './pricing.ts';
import { CodeTakenError, type CouponRepository } from './repository.ts';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'CODE_TAKEN'
  | 'COUPON_NOT_FOUND'
  | 'COUPON_EXPIRED'
  | 'USAGE_LIMIT_REACHED'
  | 'MINIMUM_ORDER_NOT_MET';

export interface ServiceError {
  ok: false;
  error: ErrorCode;
  message: string;
  fields?: FieldErrors;
}

/** A coupon as the API shows it: amounts as decimal strings, plus derived state. */
export interface CouponView {
  code: string;
  discount: { type: 'percentage'; value: number } | { type: 'fixed'; value: string };
  expiresOn: string;
  usageLimit: number;
  timesUsed: number;
  remainingUses: number;
  minimumOrder: string | null;
  status: CouponStatus;
  createdAt: string;
}

export interface ApplyResult {
  code: string;
  cartTotal: string;
  discount: string;
  total: string;
}

export class CouponService {
  private readonly repo: CouponRepository;
  private readonly clock: Clock;

  constructor(repo: CouponRepository, clock: Clock) {
    this.repo = repo;
    this.clock = clock;
  }

  create(input: unknown): { ok: true; coupon: CouponView } | ServiceError {
    const now = this.clock();
    const parsed = parseNewCoupon(input, utcDate(now));
    if (!parsed.ok) {
      return { ok: false, error: 'VALIDATION_ERROR', message: 'Some fields are invalid.', fields: parsed.errors };
    }

    try {
      const coupon = this.repo.insert(parsed.coupon, now.toISOString());
      return { ok: true, coupon: this.view(coupon) };
    } catch (error) {
      if (error instanceof CodeTakenError) return { ok: false, error: 'CODE_TAKEN', message: error.message };
      throw error;
    }
  }

  get(rawCode: unknown): { ok: true; coupon: CouponView } | ServiceError {
    const coupon = this.findByRawCode(rawCode);
    if (!coupon) return notFound();
    return { ok: true, coupon: this.view(coupon) };
  }

  /**
   * Applies a coupon to a cart total and, if it is accepted, counts it as
   * one use. Rejected attempts are not counted.
   */
  apply(input: unknown): { ok: true; result: ApplyResult } | ServiceError {
    const body = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};

    const fields: FieldErrors = {};
    if (typeof body.code !== 'string' || body.code.trim() === '') fields.code = 'Required.';
    const cartTotal = parseAmount(body.cartTotal);
    if (cartTotal === null || cartTotal === 0) {
      fields.cartTotal = 'Must be an amount greater than 0 with at most two decimals.';
    }
    if (Object.keys(fields).length > 0 || cartTotal === null) {
      return { ok: false, error: 'VALIDATION_ERROR', message: 'Some fields are invalid.', fields };
    }

    const coupon = this.findByRawCode(body.code);
    if (!coupon) return notFound();

    const rejection = rejectionFor(coupon, cartTotal, utcDate(this.clock()));
    if (rejection === 'COUPON_EXPIRED') {
      return { ok: false, error: rejection, message: `This coupon expired on ${coupon.expiresOn}.` };
    }
    if (rejection === 'MINIMUM_ORDER_NOT_MET') {
      const minimum = formatAmount(coupon.minimumOrder ?? 0);
      return { ok: false, error: rejection, message: `This coupon needs an order of at least ${minimum}.` };
    }
    // The early check above can pass for two checkouts at once; recordUse
    // is the one that decides.
    if (rejection === 'USAGE_LIMIT_REACHED' || !this.repo.recordUse(coupon.code)) {
      return { ok: false, error: 'USAGE_LIMIT_REACHED', message: 'This coupon has reached its usage limit.' };
    }

    const price = applyDiscount(cartTotal, coupon.discount);
    return {
      ok: true,
      result: {
        code: coupon.code,
        cartTotal: formatAmount(price.cartTotal),
        discount: formatAmount(price.discount),
        total: formatAmount(price.total),
      },
    };
  }

  private findByRawCode(rawCode: unknown): Coupon | null {
    // A string that is not a valid code cannot match a stored coupon.
    const code = normalizeCode(rawCode);
    return code === null ? null : this.repo.find(code);
  }

  private view(coupon: Coupon): CouponView {
    return {
      code: coupon.code,
      discount:
        coupon.discount.type === 'percentage'
          ? { type: 'percentage', value: coupon.discount.percent }
          : { type: 'fixed', value: formatAmount(coupon.discount.amount) },
      expiresOn: coupon.expiresOn,
      usageLimit: coupon.usageLimit,
      timesUsed: coupon.timesUsed,
      remainingUses: coupon.usageLimit - coupon.timesUsed,
      minimumOrder: coupon.minimumOrder === null ? null : formatAmount(coupon.minimumOrder),
      status: couponStatus(coupon, utcDate(this.clock())),
      createdAt: coupon.createdAt,
    };
  }
}

function notFound(): ServiceError {
  return { ok: false, error: 'COUPON_NOT_FOUND', message: 'No coupon with that code.' };
}
