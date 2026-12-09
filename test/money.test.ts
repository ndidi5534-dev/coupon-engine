import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatAmount, parseAmount } from '../src/money.ts';

describe('parseAmount', () => {
  it('parses decimal strings into cents', () => {
    assert.equal(parseAmount('49.99'), 4999);
    assert.equal(parseAmount('50'), 5000);
    assert.equal(parseAmount('50.5'), 5050);
    assert.equal(parseAmount('0.01'), 1);
    assert.equal(parseAmount(' 8.00 '), 800);
  });

  it('accepts JSON numbers', () => {
    assert.equal(parseAmount(33.33), 3333);
    assert.equal(parseAmount(80), 8000);
    assert.equal(parseAmount(0), 0);
  });

  it('rejects negative amounts', () => {
    assert.equal(parseAmount('-1'), null);
    assert.equal(parseAmount(-1), null);
  });

  it('rejects more than two decimals instead of silently rounding', () => {
    assert.equal(parseAmount('10.005'), null);
    assert.equal(parseAmount(10.005), null);
  });

  it('rejects anything that is not a plain amount', () => {
    for (const input of ['', 'abc', '1,000.00', '$10', '1e3', '.5', '5.', null, undefined, true, {}, NaN, Infinity, 1e21]) {
      assert.equal(parseAmount(input), null, `expected ${String(input)} to be rejected`);
    }
  });
});

describe('formatAmount', () => {
  it('always prints two decimals', () => {
    assert.equal(formatAmount(2834), '28.34');
    assert.equal(formatAmount(7200), '72.00');
    assert.equal(formatAmount(5), '0.05');
    assert.equal(formatAmount(0), '0.00');
  });

  it('round-trips with parseAmount', () => {
    for (const text of ['0.00', '0.01', '49.99', '100.00', '123456789.99']) {
      assert.equal(formatAmount(parseAmount(text)!), text);
    }
  });
});
