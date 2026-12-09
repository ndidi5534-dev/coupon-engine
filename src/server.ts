import { fileURLToPath } from 'node:url';
import { systemClock } from './clock.ts';
import { createApp } from './http.ts';
import { CouponRepository } from './repository.ts';
import { CouponService } from './service.ts';

const port = Number(process.env.PORT ?? 3000);
const dbPath = process.env.DB_PATH ?? fileURLToPath(new URL('../data/coupons.db', import.meta.url));

const repo = new CouponRepository(dbPath);
const server = createApp(new CouponService(repo, systemClock));

server.listen(port, () => {
  console.log(`Coupon engine running on http://localhost:${port}`);
  console.log(`Database: ${dbPath}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      repo.close();
      process.exit(0);
    });
  });
}
