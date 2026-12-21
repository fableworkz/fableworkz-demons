// The second thread for labpool.js: runs one strategy-lab test and sends back the result.
import { parentPort, workerData } from 'node:worker_threads';
import { runLab } from './lab.js';

try {
  const { history, strategies, opts } = workerData;
  parentPort.postMessage({ result: runLab(history, strategies, opts) });
} catch (e) {
  parentPort.postMessage({ error: String(e && e.message || e) });
}
