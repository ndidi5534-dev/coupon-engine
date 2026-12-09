# Coupon Engine

A small coupon service with a minimal frontend: create coupons, apply them to a cart total, and look up their current state. TypeScript on Node, SQLite for storage, no runtime dependencies.

## 1. How to run

You need **Node.js 24 or newer** (it includes npm): https://nodejs.org. Nothing else: SQLite is built into Node, and Node runs the TypeScript files directly, so there is no build step.

```sh
git clone https://github.com/ndidi5534-dev/coupon-engine.git
cd coupon-engine
npm install        # dev tooling only: typescript and @types/node
npm start          # http://localhost:3000
```

Open http://localhost:3000 for the page. Data is stored in `data/coupons.db`, which is created on first start; delete it to start over. `PORT` and `DB_PATH` environment variables override the defaults.

**Tests:** `npm test` runs 75 unit and API tests with Node's built-in test runner. `npm run typecheck` runs the TypeScript compiler. CI runs both on Node 24 and 26.

**Example requests** (from a second terminal; on Windows use Git Bash or WSL for these `curl` commands):

```sh
# Create a coupon
curl -X POST localhost:3000/api/coupons -H 'Content-Type: application/json' \
  -d '{"code":"SAVE10","discount":{"type":"percentage","value":10},"expiresOn":"2027-06-30","usageLimit":100,"minimumOrder":"50.00"}'

# Apply it to a cart  ->  {"code":"SAVE10","cartTotal":"80.00","discount":"8.00","total":"72.00"}
curl -X POST localhost:3000/api/apply -H 'Content-Type: application/json' \
  -d '{"code":"save10","cartTotal":"80.00"}'

# Look up its current state (timesUsed, remainingUses, status)
curl localhost:3000/api/coupons/SAVE10
```

A fixed discount is `{"type":"fixed","value":"10.00"}`. `minimumOrder` is optional.

| Route | | Responses |
|---|---|---|
| `POST /api/coupons` | create | 201, 400 invalid fields, 409 code taken |
| `POST /api/apply` | apply `{ code, cartTotal }` | 200, 400, 404 unknown code, 422 expired / used up / minimum not met |
| `GET /api/coupons/:code` | current state | 200, 404 |

Errors look like `{"error":{"code":"MINIMUM_ORDER_NOT_MET","message":"This coupon needs an order of at least 50.00."}}`, with a `fields` object for validation errors.

## 2. Decisions

**Persistence: SQLite.** A usage limit only means something if the count survives a restart, which rules out in-memory storage. A JSON file can't take two writes at once without hand-written locking. Postgres is what I'd run in production, but it would make you install a database server to review this. SQLite gives real transactions in one file, and `node:sqlite` ships with Node, so there's no native module to compile.

**Usage limits under concurrency.** Two checkouts can try to take the last use at the same moment. The check and the increment are one statement, `UPDATE … SET times_used = times_used + 1 WHERE code = ? AND times_used < usage_limit`, so exactly one wins. A test races four threads for 200 uses and fails if more than 200 succeed. A `CHECK` constraint also keeps `times_used` within the limit.

**Coupon codes.** 3–32 ASCII letters, digits or hyphens, starting and ending with a letter or digit. They're **case-insensitive**: trimmed and stored upper-case, so `save10` works. People type codes by hand, so I'm strict about characters but lenient about case and spaces. Codes are unique.

**Money.** All amounts are integer cents. Input with more than two decimals is rejected, not rounded.

**Rules implied by the worked examples.**
- *SAVE15 on 33.33 is 28.34.* 15% is 4.9995. Rounding half up would give 28.33, so a percentage discount is **rounded down to the cent**: rounding never favours the customer.
- *TENOFF on 8.00 is 0.00.* The discount is capped at the cart total, so the total never goes negative.
- *SAVE10 works on 50.00 and not on 49.99.* The minimum is inclusive and checked against the total before the discount.
- *SPRING works on its expiry date.* The expiry date is the last valid day, inclusive. Dates are compared in **UTC**, because the brief gives no time zone and the server shouldn't depend on where it runs.

**Other gaps I filled.**
- **Applying a coupon uses it.** The brief has one apply operation and asks how many times a coupon has been used, so a successful apply counts. Rejected attempts don't.
- **Usage limit is required** and at least 1; I left out "unlimited" because the brief lists the limit as part of every coupon. Minimum order is optional (the examples show "none").
- **Percentages are whole numbers 1–100.** Fixed discounts must be above zero.
- **Expiry dates in the past are rejected at creation.** Today is allowed.
- **Check order:** expired, then used up, then minimum order. Problems with the coupon come before problems with this cart.
- **422 vs 400.** 400 means the request is malformed; 422 means it's valid but the coupon rules refuse it. A malformed code at checkout is reported as "not found", since the customer only needs to know it doesn't work.

**Stack.** Plain `node:http`, because three routes don't need a framework. The frontend is one HTML page and one script with no build step, served by the same process. Tests use `node:test`.

## 3. What I didn't build

- **Reserve on apply, confirm on payment.** In a real checkout, applying a coupon and paying are separate steps. Here apply consumes the use immediately, because the brief has a single apply operation.
- **Protection against double submits.** Applying twice to the same cart counts twice. The fix is an idempotency key per cart, but there's no cart identity in the brief.
- **Authentication.** Anyone who can reach the API can create coupons. The brief has no users or roles, and adding fake ones would be scope for its own sake.
- **Per-customer limits** ("once per customer"). There are no customers in the model.
- **Rate limiting / code guessing.** This belongs in front of the service (gateway or WAF), not in it.
- **Listing, editing or deleting coupons.** Not asked for. Editing a coupon that's already been used also raises policy questions (does lowering the limit below `timesUsed` cancel uses?).
- **Multiple currencies, coupon stacking, per-product coupons.** All amounts are one currency and one coupon applies to the whole cart total.
- **Browser tests for the page.** The API behind it is tested; the page itself was checked by hand.

## 4. In production

- **Postgres** with the same conditional `UPDATE` (or `SELECT … FOR UPDATE`), shared by several app instances behind a load balancer. Schema migrations instead of `CREATE TABLE IF NOT EXISTS`.
- **Reservations:** apply reserves a use with an expiry, order completion confirms it, and abandoned carts release it after a timeout. Keyed by cart/order id, which also makes apply idempotent.
- **Hot coupons:** a single row for a popular code becomes a write hotspot at checkout peaks. If it showed up in metrics, I'd move to pre-allocated or sharded counters.
- **Authentication** for coupon management, with an audit log of who created or changed what.
- **Rate limiting** on apply per session/IP, and identical responses for unknown and expired codes if enumeration becomes a concern.
- **The merchant's time zone** for expiry, instead of UTC.
- **Observability:** metrics for apply latency and rejection reasons (a spike in `USAGE_LIMIT_REACHED` or `COUPON_NOT_FOUND` is a business signal), plus structured logs.

## 5. AI Usage

I used Claude Code to help with parts of this project:

- **Clarifying requirements:** I used Claude to go through the requirements and make sure I understood each one before I started building.
- **Code and tests:** Claude helped write the application code and the automated tests.

I did the following myself:

- **Manual testing:** I tested the application by hand to confirm it behaves as the requirements describe, in addition to running the automated tests.
- **Commits:** I wrote all the Git commits and commit messages.
- **Pull requests:** I wrote all the PR descriptions.
Places where its output was wrong or not good enough:

A race test that could not fail. The first test for the usage-limit race called two database connections one after the other, so the second call always saw the first one's write. When a deliberately broken read-then-write version was run against it, it still passed: the test proved nothing. It was replaced with four worker threads racing for 200 uses, which catches the broken version on every run. Fixed in 4be32e1.
A response field that would be wrong under load. The first version of the apply response included remainingUses, computed from a value read before the use was recorded. With concurrent checkouts that number can already be stale. It was removed before committing; the lookup endpoint reports it from the database instead. See f41416e.
