import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { couponStatus, parseNewCoupon, rejectionFor, type Coupon } from '../src/coupon.ts';

const TODAY = '2026-12-09';

const valid = {
  code: 'save10',
  discount: { type: 'percentage', value: 10 },
  expiresOn: '2027-06-30',
  usageLimit: 100,
  minimumOrder: '50.00',
};

function errorsFor(overrides: Record<string, unknown>) {
  const result = parseNewCoupon({ ...valid, ...overrides }, TODAY);
  assert.equal(result.ok, false);
  return result.ok ? {} : result.errors;
}

describe('parseNewCoupon', () => {
  it('accepts a valid percentage coupon and normalizes it', () => {
    assert.deepEqual(parseNewCoupon(valid, TODAY), {
      ok: true,
      coupon: {
        code: 'SAVE10',
        discount: { type: 'percentage', percent: 10 },
        expiresOn: '2027-06-30',
        usageLimit: 100,
        minimumOrder: 5000,
      },
    });
  });

  it('accepts a fixed coupon with no minimum order', () => {
    const result = parseNewCoupon(
      { code: 'TENOFF', discount: { type: 'fixed', value: '10.00' }, expiresOn: '2027-06-30', usageLimit: 1 },
      TODAY,
    );
    assert.ok(result.ok);
    assert.deepEqual(result.coupon.discount, { type: 'fixed', amount: 1000 });
    assert.equal(result.coupon.minimumOrder, null);
  });

  it('treats a null or empty minimum order as none', () => {
    for (const minimumOrder of [null, '']) {
      const result = parseNewCoupon({ ...valid, minimumOrder }, TODAY);
      assert.ok(result.ok);
      assert.equal(result.coupon.minimumOrder, null);
    }
  });

  it('allows a coupon that expires today', () => {
    assert.ok(parseNewCoupon({ ...valid, expiresOn: TODAY }, TODAY).ok);
  });

  it('rejects an expiry date in the past', () => {
    assert.match(errorsFor({ expiresOn: '2026-12-08' }).expiresOn ?? '', /past/);
  });

  it('rejects dates that do not exist or are badly formatted', () => {
    for (const expiresOn of ['2027-02-30', '2027-13-01', '30/06/2027', '2027-6-30', '', 20270630]) {
      assert.ok(errorsFor({ expiresOn }).expiresOn, `expected ${String(expiresOn)} to be rejected`);
    }
  });

  it('rejects percentages outside 1 to 100 and fractional percentages', () => {
    for (const value of [0, 101, 12.5, -5, '10%']) {
      assert.ok(errorsFor({ discount: { type: 'percentage', value } }).discount, `expected ${value} to be rejected`);
    }
  });

  it('rejects a zero or malformed fixed discount', () => {
    for (const value of [0, '0.00', '-5', '10.005', 'ten']) {
      assert.ok(errorsFor({ discount: { type: 'fixed', value } }).discount, `expected ${value} to be rejected`);
    }
  });

  it('rejects an unknown discount type', () => {
    assert.ok(errorsFor({ discount: { type: 'bogo', value: 1 } }).discount);
    assert.ok(errorsFor({ discount: 10 }).discount);
  });

  it('requires a usage limit of at least 1', () => {
    for (const usageLimit of [0, -1, 1.5, undefined, null, 'lots']) {
      assert.ok(errorsFor({ usageLimit }).usageLimit, `expected ${String(usageLimit)} to be rejected`);
    }
  });

  it('reports every invalid field at once', () => {
    const result = parseNewCoupon({}, TODAY);
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.ok ? {} : result.errors).sort(), ['code', 'discount', 'expiresOn', 'usageLimit']);
  });
});

function coupon(overrides: Partial<Coupon> = {}): Coupon {
  return {
    code: 'SAVE10',
    discount: { type: 'percentage', percent: 10 },
    expiresOn: '2027-06-30',
    usageLimit: 100,
    minimumOrder: 5000,
    timesUsed: 0,
    createdAt: '2026-12-09T10:00:00.000Z',
    ...overrides,
  };
}

describe('rejectionFor', () => {
  it('accepts a cart exactly at the minimum order (SAVE10 on 50.00)', () => {
    assert.equal(rejectionFor(coupon(), 5000, TODAY), null);
  });

  it('rejects a cart one cent below the minimum order (SAVE10 on 49.99)', () => {
    assert.equal(rejectionFor(coupon(), 4999, TODAY), 'MINIMUM_ORDER_NOT_MET');
  });

  it('ignores the minimum when there is none', () => {
    assert.equal(rejectionFor(coupon({ minimumOrder: null }), 1, TODAY), null);
  });

  it('still accepts a coupon on its expiry date (SPRING on 2026-03-31)', () => {
    assert.equal(rejectionFor(coupon({ expiresOn: '2026-03-31' }), 10000, '2026-03-31'), null);
  });

  it('rejects a coupon the day after it expires', () => {
    assert.equal(rejectionFor(coupon({ expiresOn: '2026-03-31' }), 10000, '2026-04-01'), 'COUPON_EXPIRED');
  });

  it('rejects a coupon that has reached its usage limit', () => {
    assert.equal(rejectionFor(coupon({ usageLimit: 3, timesUsed: 3 }), 10000, TODAY), 'USAGE_LIMIT_REACHED');
    assert.equal(rejectionFor(coupon({ usageLimit: 3, timesUsed: 2 }), 10000, TODAY), null);
  });

  it('reports problems with the coupon before problems with the cart', () => {
    const expiredAndTooSmall = coupon({ expiresOn: '2026-01-01' });
    assert.equal(rejectionFor(expiredAndTooSmall, 100, TODAY), 'COUPON_EXPIRED');
    const usedUpAndTooSmall = coupon({ usageLimit: 1, timesUsed: 1 });
    assert.equal(rejectionFor(usedUpAndTooSmall, 100, TODAY), 'USAGE_LIMIT_REACHED');
  });
});

describe('couponStatus', () => {
  it('is active, used_up or expired', () => {
    assert.equal(couponStatus(coupon(), TODAY), 'active');
    assert.equal(couponStatus(coupon({ usageLimit: 1, timesUsed: 1 }), TODAY), 'used_up');
    assert.equal(couponStatus(coupon({ expiresOn: '2026-12-08' }), TODAY), 'expired');
  });

  it('reports expired over used_up', () => {
    assert.equal(couponStatus(coupon({ expiresOn: '2026-12-08', usageLimit: 1, timesUsed: 1 }), TODAY), 'expired');
  });
});
