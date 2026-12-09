import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodeTakenError, CouponRepository } from '../src/repository.ts';
import type { NewCoupon } from '../src/coupon.ts';

const CREATED_AT = '2026-12-09T10:00:00.000Z';

const save10: NewCoupon = {
  code: 'SAVE10',
  discount: { type: 'percentage', percent: 10 },
  expiresOn: '2027-06-30',
  usageLimit: 2,
  minimumOrder: 5000,
};

const tenoff: NewCoupon = {
  code: 'TENOFF',
  discount: { type: 'fixed', amount: 1000 },
  expiresOn: '2027-06-30',
  usageLimit: 1,
  minimumOrder: null,
};

describe('CouponRepository', () => {
  let repo: CouponRepository;

  beforeEach(() => {
    repo = new CouponRepository(':memory:');
  });

  it('stores and reads back both discount types', () => {
    repo.insert(save10, CREATED_AT);
    repo.insert(tenoff, CREATED_AT);
    assert.deepEqual(repo.find('SAVE10'), { ...save10, timesUsed: 0, createdAt: CREATED_AT });
    assert.deepEqual(repo.find('TENOFF'), { ...tenoff, timesUsed: 0, createdAt: CREATED_AT });
  });

  it('returns null for an unknown code', () => {
    assert.equal(repo.find('NOPE'), null);
  });

  it('refuses a second coupon with the same code', () => {
    repo.insert(save10, CREATED_AT);
    assert.throws(() => repo.insert({ ...save10, usageLimit: 99 }, CREATED_AT), CodeTakenError);
    assert.equal(repo.find('SAVE10')?.usageLimit, 2);
  });

  it('records uses up to the limit and no further', () => {
    repo.insert(save10, CREATED_AT);
    assert.equal(repo.recordUse('SAVE10'), true);
    assert.equal(repo.recordUse('SAVE10'), true);
    assert.equal(repo.recordUse('SAVE10'), false);
    assert.equal(repo.find('SAVE10')?.timesUsed, 2);
  });

  it('records nothing for an unknown code', () => {
    assert.equal(repo.recordUse('NOPE'), false);
  });
});

describe('CouponRepository with two connections to one file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'coupon-engine-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('lets only one of two checkouts take the last use', () => {
    const path = join(dir, 'race.db');
    const first = new CouponRepository(path);
    const second = new CouponRepository(path);
    first.insert(tenoff, CREATED_AT);

    // Both checkouts have read the coupon and seen one use left.
    assert.equal(first.find('TENOFF')?.timesUsed, 0);
    assert.equal(second.find('TENOFF')?.timesUsed, 0);

    const results = [first.recordUse('TENOFF'), second.recordUse('TENOFF')];
    assert.deepEqual(results.sort(), [false, true]);
    assert.equal(first.find('TENOFF')?.timesUsed, 1);

    first.close();
    second.close();
  });

  it('keeps coupons after the database is reopened', () => {
    const path = join(dir, 'reopen.db');
    const before = new CouponRepository(path);
    before.insert(save10, CREATED_AT);
    before.recordUse('SAVE10');
    before.close();

    const reopened = new CouponRepository(path);
    assert.equal(reopened.find('SAVE10')?.timesUsed, 1);
    reopened.close();
  });
});
