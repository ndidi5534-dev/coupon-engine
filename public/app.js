// Plain browser JavaScript, no build step. All text from the API is written
// with textContent, never innerHTML, so a coupon code can't inject markup.

async function api(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  return response.ok ? { ok: true, data } : { ok: false, error: data.error ?? { message: `HTTP ${response.status}` } };
}

function showError(target, error) {
  target.className = 'result error';
  target.replaceChildren();
  const lines = [error.message];
  for (const [field, message] of Object.entries(error.fields ?? {})) lines.push(`${field}: ${message}`);
  target.textContent = lines.join('\n');
}

function showDetails(target, rows) {
  target.className = 'result ok';
  const list = document.createElement('dl');
  for (const [label, value] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    list.append(dt, dd);
  }
  target.replaceChildren(list);
}

function describeDiscount(discount) {
  return discount.type === 'percentage' ? `${discount.value}%` : `${discount.value} off`;
}

function couponRows(coupon) {
  return [
    ['Code', coupon.code],
    ['Status', coupon.status.replace('_', ' ')],
    ['Discount', describeDiscount(coupon.discount)],
    ['Minimum order', coupon.minimumOrder ?? 'none'],
    ['Expires on', coupon.expiresOn],
    ['Used', `${coupon.timesUsed} of ${coupon.usageLimit} (${coupon.remainingUses} left)`],
    ['Created', new Date(coupon.createdAt).toLocaleString()],
  ];
}

const createForm = document.getElementById('create-form');
const discountHint = document.getElementById('discount-hint');

createForm.discountType.addEventListener('change', () => {
  const percentage = createForm.discountType.value === 'percentage';
  discountHint.textContent = percentage ? 'whole percent, 1–100' : 'amount, e.g. 10.00';
  createForm.discountValue.placeholder = percentage ? '10' : '10.00';
});

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(createForm);
  const percentage = form.get('discountType') === 'percentage';
  const target = document.getElementById('create-result');
  const outcome = await api('POST', '/api/coupons', {
    code: form.get('code'),
    discount: {
      type: form.get('discountType'),
      // Percentages are whole numbers; fixed amounts stay strings so the
      // server parses the exact digits that were typed.
      value: percentage ? Number(form.get('discountValue')) : form.get('discountValue'),
    },
    expiresOn: form.get('expiresOn'),
    usageLimit: Number(form.get('usageLimit')),
    minimumOrder: form.get('minimumOrder') || null,
  });
  if (outcome.ok) showDetails(target, couponRows(outcome.data));
  else showError(target, outcome.error);
});

document.getElementById('apply-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = new FormData(event.target);
  const target = document.getElementById('apply-result');
  const outcome = await api('POST', '/api/apply', { code: form.get('code'), cartTotal: form.get('cartTotal') });
  if (outcome.ok) {
    const { code, cartTotal, discount, total } = outcome.data;
    showDetails(target, [['Coupon', code], ['Cart total', cartTotal], ['Discount', `−${discount}`], ['You pay', total]]);
  } else {
    showError(target, outcome.error);
  }
});

document.getElementById('lookup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const code = new FormData(event.target).get('code').trim();
  const target = document.getElementById('lookup-result');
  const outcome = await api('GET', `/api/coupons/${encodeURIComponent(code)}`);
  if (outcome.ok) showDetails(target, couponRows(outcome.data));
  else showError(target, outcome.error);
});
