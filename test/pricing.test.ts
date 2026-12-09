import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyDiscount } from '../src/pricing.ts';

describe('applyDiscount', () => {
  it('takes a percentage off the cart total', () => {
    assert.deepEqual(applyDiscount(8000, { type: 'percentage', percent: 10 }), {
      cartTotal: 8000,
      discount: 800,
      total: 7200,
    });
    assert.equal(applyDiscount(5000, { type: 'percentage', percent: 10 }).total, 4500);
  });

  it('rounds a percentage discount down to the cent (33.33 at 15% is 28.34)', () => {
    const result = applyDiscount(3333, { type: 'percentage', percent: 15 });
    assert.equal(result.discount, 499);
    assert.equal(result.total, 2834);
  });

  it('takes a fixed amount off the cart total', () => {
    assert.equal(applyDiscount(5000, { type: 'fixed', amount: 1000 }).total, 4000);
  });

  it('never takes the total below zero (10.00 off an 8.00 cart is 0.00)', () => {
    assert.deepEqual(applyDiscount(800, { type: 'fixed', amount: 1000 }), {
      cartTotal: 800,
      discount: 800,
      total: 0,
    });
  });

  it('allows a 100% discount', () => {
    assert.equal(applyDiscount(1999, { type: 'percentage', percent: 100 }).total, 0);
  });

  it('keeps every percentage result in whole cents', () => {
    for (let cart = 1; cart <= 2000; cart += 7) {
      for (const percent of [1, 15, 33, 99]) {
        const { discount, total } = applyDiscount(cart, { type: 'percentage', percent });
        assert.ok(Number.isInteger(discount) && Number.isInteger(total));
        assert.equal(discount + total, cart);
        assert.ok(discount <= (cart * percent) / 100);
      }
    }
  });
});
