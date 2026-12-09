// Runs in a worker thread with its own database connection: waits for the
// start signal, then tries to record `attempts` uses as fast as it can and
// reports how many succeeded.
import { parentPort, workerData } from 'node:worker_threads';
import { CouponRepository } from '../../src/repository.ts';

const { path, code, attempts, start } = workerData as {
  path: string;
  code: string;
  attempts: number;
  start: SharedArrayBuffer;
};

const repo = new CouponRepository(path);
parentPort?.postMessage('ready');
Atomics.wait(new Int32Array(start), 0, 0);

let recorded = 0;
for (let i = 0; i < attempts; i++) {
  if (repo.recordUse(code)) recorded++;
}
repo.close();
parentPort?.postMessage(recorded);
