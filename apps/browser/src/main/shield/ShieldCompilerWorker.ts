import { Worker } from 'node:worker_threads';

const WORKER_SCRIPT = `
const { parentPort, workerData } = require('node:worker_threads');
try {
  const mod = require(workerData.modulePath);
  const engine = mod.MinAdblockEngine.fromRules(workerData.rules);
  const buf = engine.serialize();
  parentPort.postMessage({ ok: true, data: buf });
} catch (err) {
  parentPort.postMessage({ ok: false, error: err && err.message ? err.message : String(err) });
}
`;

/**
 * Compiles raw adblock filter lists into a serialized FlatBuffers buffer inside
 * a dedicated Node worker thread so compiling ~150k rules never blocks the Electron UI thread.
 */
export function compileFilterRulesOffThread(modulePath: string, rules: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let worker: Worker;
    try {
      worker = new Worker(WORKER_SCRIPT, {
        eval: true,
        workerData: { modulePath, rules },
      });
    } catch (err) {
      reject(err);
      return;
    }

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        void worker.terminate();
        reject(new Error('Shield compiler worker timed out'));
      }
    }, 30_000);

    worker.once('message', (msg: { ok: boolean; data?: Uint8Array; error?: string }) => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;
      if (msg.ok && msg.data) {
        resolve(Buffer.from(msg.data));
      } else {
        reject(new Error(msg.error || 'Shield compiler worker failed'));
      }
    });

    worker.once('error', (err) => {
      clearTimeout(timeout);
      if (settled) return;
      settled = true;
      reject(err);
    });

    worker.once('exit', (code) => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        reject(new Error(`Shield compiler worker exited with code ${code}`));
      }
    });
  });
}
