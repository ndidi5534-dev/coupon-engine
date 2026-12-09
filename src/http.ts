import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { CouponService, ErrorCode, ServiceError } from './service.ts';

// Routes:
//   POST /api/coupons          create a coupon            201 | 400 | 409
//   GET  /api/coupons/:code    a coupon's current state   200 | 404
//   POST /api/apply            apply a code to a cart     200 | 400 | 404 | 422
//   GET  /, /app.js            the frontend

const MAX_BODY_BYTES = 10_000;

// The frontend is two fixed files, read once at startup. Serving a fixed
// list instead of mapping URLs onto the filesystem rules out path traversal.
const STATIC_FILES = new Map([
  ['/', staticFile('index.html', 'text/html; charset=utf-8')],
  ['/app.js', staticFile('app.js', 'text/javascript; charset=utf-8')],
]);

function staticFile(name: string, type: string) {
  return { type, body: readFileSync(new URL(`../public/${name}`, import.meta.url)) };
}

const STATUS_FOR: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  COUPON_NOT_FOUND: 404,
  CODE_TAKEN: 409,
  // The request is well formed but the business rules refuse it.
  COUPON_EXPIRED: 422,
  USAGE_LIMIT_REACHED: 422,
  MINIMUM_ORDER_NOT_MET: 422,
};

class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function createApp(service: CouponService): Server {
  return createServer(async (req, res) => {
    try {
      await route(service, req, res);
    } catch (error) {
      if (error instanceof HttpError) {
        sendJson(res, error.status, { error: { code: error.code, message: error.message } });
      } else {
        console.error(error);
        sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } });
      }
    }
  });
}

async function route(service: CouponService, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');

  if (pathname === '/api/coupons') {
    allowMethod(req, 'POST');
    const outcome = service.create(await readJson(req));
    return outcome.ok ? sendJson(res, 201, outcome.coupon) : sendServiceError(res, outcome);
  }

  const couponPath = /^\/api\/coupons\/([^/]+)$/.exec(pathname);
  if (couponPath) {
    allowMethod(req, 'GET');
    const outcome = service.get(decodePathSegment(couponPath[1] ?? ''));
    return outcome.ok ? sendJson(res, 200, outcome.coupon) : sendServiceError(res, outcome);
  }

  if (pathname === '/api/apply') {
    allowMethod(req, 'POST');
    const outcome = service.apply(await readJson(req));
    return outcome.ok ? sendJson(res, 200, outcome.result) : sendServiceError(res, outcome);
  }

  const file = STATIC_FILES.get(pathname);
  if (file) {
    allowMethod(req, 'GET');
    res.writeHead(200, { 'Content-Type': file.type });
    res.end(file.body);
    return;
  }

  throw new HttpError(404, 'NOT_FOUND', `No route for ${req.method} ${pathname}.`);
}

function allowMethod(req: IncomingMessage, method: string): void {
  if (req.method !== method) {
    throw new HttpError(405, 'METHOD_NOT_ALLOWED', `Use ${method} for this route.`);
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }
}

/** A malformed escape like %E0%A4%A can't be a valid code; treat it as unknown. */
function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return '';
  }
}

function sendServiceError(res: ServerResponse, outcome: ServiceError): void {
  const { error, message, fields } = outcome;
  sendJson(res, STATUS_FOR[error], { error: { code: error, message, ...(fields ? { fields } : {}) } });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}
