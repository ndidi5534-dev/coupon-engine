import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Coupon, NewCoupon } from './coupon.ts';
import type { Discount } from './pricing.ts';

export class CodeTakenError extends Error {
  constructor(code: string) {
    super(`A coupon with code ${code} already exists.`);
  }
}

// Discount values are integers in both cases: a whole percent, or cents.
// The CHECK constraints repeat the most important rules from validation so
// a bug elsewhere cannot write a coupon that is used more than its limit.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS coupons (
    code           TEXT    PRIMARY KEY,
    discount_type  TEXT    NOT NULL CHECK (discount_type IN ('percentage', 'fixed')),
    discount_value INTEGER NOT NULL CHECK (discount_value > 0),
    expires_on     TEXT    NOT NULL,
    usage_limit    INTEGER NOT NULL CHECK (usage_limit >= 1),
    times_used     INTEGER NOT NULL DEFAULT 0 CHECK (times_used BETWEEN 0 AND usage_limit),
    minimum_order  INTEGER CHECK (minimum_order >= 0),
    created_at     TEXT    NOT NULL
  ) STRICT
`;

export class CouponRepository {
  private readonly db: DatabaseSync;

  /** Opens (and if needed creates) the database at `path`; ':memory:' for tests. */
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    // WAL lets readers work while a write is in progress; the busy timeout
    // makes a second process wait for the write lock instead of failing.
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
    this.db.exec(SCHEMA);
  }

  /** Stores a new coupon. Throws CodeTakenError if the code is already used. */
  insert(coupon: NewCoupon, createdAt: string): Coupon {
    const { changes } = this.db
      .prepare(
        `INSERT INTO coupons (code, discount_type, discount_value, expires_on, usage_limit, minimum_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (code) DO NOTHING`,
      )
      .run(
        coupon.code,
        coupon.discount.type,
        coupon.discount.type === 'percentage' ? coupon.discount.percent : coupon.discount.amount,
        coupon.expiresOn,
        coupon.usageLimit,
        coupon.minimumOrder,
        createdAt,
      );
    if (changes === 0) throw new CodeTakenError(coupon.code);
    return { ...coupon, timesUsed: 0, createdAt };
  }

  find(code: string): Coupon | null {
    const row = this.db.prepare('SELECT * FROM coupons WHERE code = ?').get(code);
    return row ? toCoupon(row) : null;
  }

  /**
   * Records one use of the coupon if it is still below its usage limit and
   * returns whether it did. The check and the increment are one UPDATE
   * statement, so when two checkouts race for the last use, SQLite's write
   * lock lets exactly one of them through.
   */
  recordUse(code: string): boolean {
    const { changes } = this.db
      .prepare('UPDATE coupons SET times_used = times_used + 1 WHERE code = ? AND times_used < usage_limit')
      .run(code);
    return changes === 1;
  }

  close(): void {
    this.db.close();
  }
}

function toCoupon(row: Record<string, unknown>): Coupon {
  const value = Number(row.discount_value);
  const discount: Discount =
    row.discount_type === 'percentage' ? { type: 'percentage', percent: value } : { type: 'fixed', amount: value };
  return {
    code: String(row.code),
    discount,
    expiresOn: String(row.expires_on),
    usageLimit: Number(row.usage_limit),
    timesUsed: Number(row.times_used),
    minimumOrder: row.minimum_order === null ? null : Number(row.minimum_order),
    createdAt: String(row.created_at),
  };
}
