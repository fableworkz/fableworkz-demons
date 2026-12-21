// Runs a strategy-lab test on a second thread, so Jarvis keeps answering you while a long test works.
// The test itself is the same runLab as everywhere else. If a second thread can't start, it runs here instead,
// in small pieces (runLabAsync), which is slower to answer but still works.
import { Worker } from 'node:worker_threads';
import { runLabAsync } from './lab.js';

const WORKER = new URL('./labworker.js', import.meta.url);

// signal: an AbortSignal; aborting stops the test at once (the second thread is closed).
export function runLabOffThread(history, strategies, opts = {}, { signal = null, useWorker = true } = {}) {
  if (signal && signal.aborted) return Promise.reject(new Error('stopped'));
  if (!useWorker) return runLabAsync(history, strategies, opts);
  return new Promise((resolve, reject) => {
    let w, settled = false;
    const done = (fn, v) => { if (settled) return; settled = true; if (signal) signal.removeEventListener('abort', onAbort); try { w && w.terminate(); } catch {} fn(v); };
    const onAbort = () => done(reject, new Error('stopped'));
    try { w = new Worker(WORKER, { workerData: { history, strategies, opts } }); }
    catch { settled = true; runLabAsync(history, strategies, opts).then(resolve, reject); return; }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    w.once('message', m => m && m.error ? done(reject, new Error(m.error)) : done(resolve, m.result));
    w.once('error', e => done(reject, e));
    w.once('exit', code => done(reject, new Error(`the test thread stopped (${code})`)));
  });
}
