import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/http.ts';
import { CouponRepository } from '../src/repository.ts';
import { CouponService } from '../src/service.ts';

describe('HTTP API', () => {
  const server = createApp(
    new CouponService(new CouponRepository(':memory:'), () => new Date('2026-12-09T12:00:00Z')),
  );
  let base = '';

  before(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server.close();
  });

  async function call(method: string, path: string, body?: unknown) {
    const response = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as any };
  }

  const save10 = {
    code: 'SAVE10',
    discount: { type: 'percentage', value: 10 },
    expiresOn: '2027-06-30',
    usageLimit: 5,
    minimumOrder: '50.00',
  };

  it('creates a coupon (201)', async () => {
    const { status, body } = await call('POST', '/api/coupons', save10);
    assert.equal(status, 201);
    assert.equal(body.code, 'SAVE10');
    assert.equal(body.status, 'active');
  });

  it('refuses a duplicate code (409)', async () => {
    const { status, body } = await call('POST', '/api/coupons', { ...save10, code: 'save10' });
    assert.equal(status, 409);
    assert.equal(body.error.code, 'CODE_TAKEN');
  });

  it('returns field errors for invalid input (400)', async () => {
    const { status, body } = await call('POST', '/api/coupons', { ...save10, code: 'A', usageLimit: 0 });
    assert.equal(status, 400);
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(Object.keys(body.error.fields).sort(), ['code', 'usageLimit']);
  });

  it('applies a coupon (200)', async () => {
    const { status, body } = await call('POST', '/api/apply', { code: 'save10', cartTotal: '80.00' });
    assert.equal(status, 200);
    assert.deepEqual(body, { code: 'SAVE10', cartTotal: '80.00', discount: '8.00', total: '72.00' });
  });

  it('accepts the cart total as a JSON number', async () => {
    const { status, body } = await call('POST', '/api/apply', { code: 'SAVE10', cartTotal: 50 });
    assert.equal(status, 200);
    assert.equal(body.total, '45.00');
  });

  it('rejects a cart below the minimum order (422)', async () => {
    const { status, body } = await call('POST', '/api/apply', { code: 'SAVE10', cartTotal: '49.99' });
    assert.equal(status, 422);
    assert.equal(body.error.code, 'MINIMUM_ORDER_NOT_MET');
  });

  it('shows the coupon with its use count', async () => {
    const { status, body } = await call('GET', '/api/coupons/save10');
    assert.equal(status, 200);
    assert.equal(body.timesUsed, 2);
    assert.equal(body.remainingUses, 3);
  });

  it('returns 404 for an unknown coupon', async () => {
    assert.equal((await call('GET', '/api/coupons/NOPE')).status, 404);
    assert.equal((await call('GET', '/api/coupons/%E0%A4%A')).status, 404);
    assert.equal((await call('POST', '/api/apply', { code: 'NOPE', cartTotal: '10' })).status, 404);
  });

  it('rejects a body that is not JSON (400)', async () => {
    const { status, body } = await call('POST', '/api/apply', '{not json');
    assert.equal(status, 400);
    assert.equal(body.error.code, 'INVALID_JSON');
  });

  it('rejects an oversized body (413)', async () => {
    const { status } = await call('POST', '/api/coupons', { ...save10, padding: 'x'.repeat(20_000) });
    assert.equal(status, 413);
  });

  it('serves the frontend page and script', async () => {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type') ?? '', /text\/html/);
    assert.match(await page.text(), /<script src="\/app.js">/);

    const script = await fetch(`${base}/app.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type') ?? '', /javascript/);
  });

  it('does not serve other files', async () => {
    assert.equal((await fetch(`${base}/index.html/../../package.json`)).status, 404);
    assert.equal((await fetch(`${base}/%2e%2e/package.json`)).status, 404);
  });

  it('returns 405 for the wrong method and 404 for unknown routes', async () => {
    assert.equal((await call('GET', '/api/apply')).status, 405);
    assert.equal((await call('DELETE', '/api/coupons/SAVE10')).status, 405);
    assert.equal((await call('GET', '/api/nothing')).status, 404);
  });
});
