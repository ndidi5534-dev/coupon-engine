import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CouponRepository } from '../src/repository.ts';
import { CouponService } from '../src/service.ts';

function serviceOn(date: string) {
  let now = new Date(`${date}T12:00:00Z`);
  const service = new CouponService(new CouponRepository(':memory:'), () => now);
  return {
    service,
    setDate(next: string) {
      now = new Date(`${next}T12:00:00Z`);
    },
  };
}

describe('worked examples from the brief', () => {
  const coupons = {
    SAVE10: { discount: { type: 'percentage', value: 10 }, minimumOrder: '50.00', expiresOn: '2027-06-30' },
    TENOFF: { discount: { type: 'fixed', value: '10.00' }, minimumOrder: null, expiresOn: '2027-06-30' },
    SAVE15: { discount: { type: 'percentage', value: 15 }, minimumOrder: null, expiresOn: '2027-06-30' },
    SPRING: { discount: { type: 'percentage', value: 20 }, minimumOrder: null, expiresOn: '2026-03-31' },
  } as const;

  const examples: Array<{ code: keyof typeof coupons; cartTotal: string; on: string; expected: string }> = [
    { code: 'SAVE10', cartTotal: '80.00', on: '2026-12-09', expected: '72.00' },
    { code: 'SAVE10', cartTotal: '50.00', on: '2026-12-09', expected: '45.00' },
    { code: 'SAVE10', cartTotal: '49.99', on: '2026-12-09', expected: 'MINIMUM_ORDER_NOT_MET' },
    { code: 'TENOFF', cartTotal: '8.00', on: '2026-12-09', expected: '0.00' },
    { code: 'SAVE15', cartTotal: '33.33', on: '2026-12-09', expected: '28.34' },
    { code: 'SPRING', cartTotal: '100.00', on: '2026-03-31', expected: '80.00' },
  ];

  for (const example of examples) {
    it(`${example.code} on ${example.cartTotal} (${example.on}) gives ${example.expected}`, () => {
      const { service } = serviceOn(example.on);
      const created = service.create({ code: example.code, usageLimit: 100, ...coupons[example.code] });
      assert.ok(created.ok, JSON.stringify(created));

      const applied = service.apply({ code: example.code, cartTotal: example.cartTotal });
      assert.equal(applied.ok ? applied.result.total : applied.error, example.expected);
    });
  }
});

describe('CouponService', () => {
  let ctx: ReturnType<typeof serviceOn>;

  beforeEach(() => {
    ctx = serviceOn('2026-12-09');
    ctx.service.create({
      code: 'SAVE10',
      discount: { type: 'percentage', value: 10 },
      expiresOn: '2027-06-30',
      usageLimit: 2,
      minimumOrder: '50.00',
    });
  });

  it('shows a new coupon with no uses', () => {
    const found = ctx.service.get('SAVE10');
    assert.ok(found.ok);
    assert.deepEqual(found.coupon, {
      code: 'SAVE10',
      discount: { type: 'percentage', value: 10 },
      expiresOn: '2027-06-30',
      usageLimit: 2,
      timesUsed: 0,
      remainingUses: 2,
      minimumOrder: '50.00',
      status: 'active',
      createdAt: '2026-12-09T12:00:00.000Z',
    });
  });

  it('counts accepted uses and not rejected ones', () => {
    assert.ok(ctx.service.apply({ code: 'SAVE10', cartTotal: '80.00' }).ok);
    assert.equal(ctx.service.apply({ code: 'SAVE10', cartTotal: '10.00' }).ok, false);
    const found = ctx.service.get('SAVE10');
    assert.ok(found.ok);
    assert.equal(found.coupon.timesUsed, 1);
  });

  it('rejects the coupon once the usage limit is reached', () => {
    ctx.service.apply({ code: 'SAVE10', cartTotal: '80.00' });
    ctx.service.apply({ code: 'SAVE10', cartTotal: '80.00' });
    const third = ctx.service.apply({ code: 'SAVE10', cartTotal: '80.00' });
    assert.equal(third.ok ? 'applied' : third.error, 'USAGE_LIMIT_REACHED');

    const found = ctx.service.get('SAVE10');
    assert.ok(found.ok);
    assert.equal(found.coupon.status, 'used_up');
    assert.equal(found.coupon.remainingUses, 0);
  });

  it('finds coupons whatever the case of the code', () => {
    assert.ok(ctx.service.get(' save10 ').ok);
    const applied = ctx.service.apply({ code: 'Save10', cartTotal: '80.00' });
    assert.ok(applied.ok);
    assert.equal(applied.result.code, 'SAVE10');
  });

  it('reports an expired coupon with its expiry date', () => {
    ctx.setDate('2027-07-01');
    const applied = ctx.service.apply({ code: 'SAVE10', cartTotal: '80.00' });
    assert.equal(applied.ok, false);
    assert.equal(applied.ok ? '' : applied.error, 'COUPON_EXPIRED');
    assert.match(applied.ok ? '' : applied.message, /2027-06-30/);

    const found = ctx.service.get('SAVE10');
    assert.equal(found.ok && found.coupon.status, 'expired');
  });

  it('says how much the minimum order is', () => {
    const applied = ctx.service.apply({ code: 'SAVE10', cartTotal: '49.99' });
    assert.match(applied.ok ? '' : applied.message, /50\.00/);
  });

  it('returns COUPON_NOT_FOUND for unknown or malformed codes', () => {
    for (const code of ['NOPE', 'not a code!']) {
      const applied = ctx.service.apply({ code, cartTotal: '80.00' });
      assert.equal(applied.ok ? '' : applied.error, 'COUPON_NOT_FOUND');
      const found = ctx.service.get(code);
      assert.equal(found.ok ? '' : found.error, 'COUPON_NOT_FOUND');
    }
  });

  it('validates the apply request', () => {
    const applied = ctx.service.apply({ code: '', cartTotal: '0' });
    assert.equal(applied.ok, false);
    assert.equal(applied.ok ? '' : applied.error, 'VALIDATION_ERROR');
    assert.deepEqual(Object.keys((applied.ok ? undefined : applied.fields) ?? {}).sort(), ['cartTotal', 'code']);
  });

  it('refuses a duplicate code, regardless of case', () => {
    const duplicate = ctx.service.create({
      code: 'save10',
      discount: { type: 'fixed', value: '5' },
      expiresOn: '2027-06-30',
      usageLimit: 1,
    });
    assert.equal(duplicate.ok ? '' : duplicate.error, 'CODE_TAKEN');
  });

  it('returns field errors for an invalid coupon', () => {
    const created = ctx.service.create({ code: 'x' });
    assert.equal(created.ok ? '' : created.error, 'VALIDATION_ERROR');
    assert.ok(created.ok ? false : created.fields?.code);
  });
});
