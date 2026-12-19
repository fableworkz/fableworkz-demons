// "Hey Jarvis" detector that runs on this computer, so the name is noticed even when Chrome's speech
// recognition misses it. It follows the openWakeWord pipeline (github.com/dscripka/openWakeWord):
// 16 kHz audio in 80 ms chunks -> mel spectrogram -> speech embedding -> "hey jarvis" score from 0 to 1.
// Works with onnxruntime in the browser (onnxruntime-web) or in Node (onnxruntime-node) for the tests.

export const CHUNK = 1280; // 80 ms at 16 kHz
const MEL_KEEP = 970, FEAT_KEEP = 120;

export async function createWakeWord(ort, { mel, embedding, model }, { threads = 1 } = {}) {
  const opt = { executionProviders: ['wasm'], intraOpNumThreads: threads, interOpNumThreads: 1 };
  const make = async b => { try { return await ort.InferenceSession.create(b, opt); } catch { return ort.InferenceSession.create(b); } };
  const [melS, embS, wwS] = await Promise.all([make(mel), make(embedding), make(model)]);
  const wwIn = wwS.inputNames[0];
  const nFeat = 16;

  async function melspec(samples) { // samples: Float32Array of int16-scale values
    const out = await melS.run({ input: new ort.Tensor('float32', samples, [1, samples.length]) });
    const t = out[melS.outputNames[0]], d = t.data, frames = d.length / 32, rows = [];
    for (let f = 0; f < frames; f++) { const r = new Float32Array(32); for (let k = 0; k < 32; k++) r[k] = d[f * 32 + k] / 10 + 2; rows.push(r); }
    return rows;
  }
  async function embed(windows) { // windows: arrays of 76 mel rows
    const n = windows.length, buf = new Float32Array(n * 76 * 32);
    windows.forEach((w, i) => w.forEach((r, j) => buf.set(r, (i * 76 + j) * 32)));
    const out = await embS.run({ input_1: new ort.Tensor('float32', buf, [n, 76, 32, 1]) });
    const d = out[embS.outputNames[0]].data, rows = [];
    for (let i = 0; i < n; i++) rows.push(d.slice(i * 96, (i + 1) * 96));
    return rows;
  }

  let raw = new Float32Array(0), melBuf, featBuf, acc = 0, count = 0;
  async function reset() {
    raw = new Float32Array(0); acc = 0; count = 0;
    melBuf = Array.from({ length: 76 }, () => new Float32Array(32).fill(1));
    const z = await melspec(new Float32Array(160000)), wins = [];
    for (let i = 0; i + 76 <= z.length; i += 8) wins.push(z.slice(i, i + 76));
    featBuf = await embed(wins);
  }
  await reset();

  // Feed 1280 samples (int16 values, as numbers). Returns the "hey jarvis" score for this chunk.
  async function feed(chunk) {
    const merged = new Float32Array(raw.length + chunk.length); merged.set(raw); merged.set(chunk, raw.length);
    raw = merged.length > 16000 ? merged.slice(merged.length - 16000) : merged;
    acc += chunk.length;
    if (acc >= CHUNK) {
      const want = acc + 160 * 3;
      melBuf.push(...await melspec(raw.slice(Math.max(0, raw.length - want))));
      if (melBuf.length > MEL_KEEP) melBuf = melBuf.slice(melBuf.length - MEL_KEEP);
      for (let i = Math.floor(acc / CHUNK) - 1; i >= 0; i--) {
        const end = melBuf.length - 8 * i, win = melBuf.slice(end - 76, end);
        if (win.length === 76) featBuf.push(...await embed([win]));
      }
      acc = 0;
      if (featBuf.length > FEAT_KEEP) featBuf = featBuf.slice(featBuf.length - FEAT_KEEP);
    }
    const x = features();
    const out = await wwS.run({ [wwIn]: new ort.Tensor('float32', x, [1, nFeat, 96]) });
    count++;
    return count <= 5 ? 0 : out[wwS.outputNames[0]].data[0]; // the first few chunks aren't reliable
  }
  // The last 1.3 seconds of sound, as the model sees it (16 x 96 numbers). Used to learn your voice.
  function features() { const x = new Float32Array(nFeat * 96); featBuf.slice(-nFeat).forEach((r, i) => x.set(r, i * 96)); return x; }
  return { feed, reset, features };
}

// Learning your voice: a small yes/no check trained on you saying "Hey Jarvis" (yes) and you talking
// normally plus room sound (no). It's the "custom verifier" idea from openWakeWord. With it, Jarvis can
// listen for a fainter match from the main model, because this check confirms it's really you saying the name.
export function trainVoice(pos, neg, { epochs = 400, rate = 0.05, l2 = 0.02 } = {}) {
  if (!pos.length || !neg.length) throw new Error('need examples of both');
  const dim = pos[0].length, all = [...pos, ...neg], y = [...pos.map(() => 1), ...neg.map(() => 0)];
  const mean = new Float32Array(dim), std = new Float32Array(dim);
  for (const x of all) for (let d = 0; d < dim; d++) mean[d] += x[d] / all.length;
  for (const x of all) for (let d = 0; d < dim; d++) std[d] += (x[d] - mean[d]) ** 2 / all.length;
  for (let d = 0; d < dim; d++) std[d] = Math.sqrt(std[d]) + 1e-3;
  const X = all.map(x => { const z = new Float32Array(dim); for (let d = 0; d < dim; d++) z[d] = (x[d] - mean[d]) / std[d]; return z; });
  const wPos = neg.length / pos.length; // the few "Hey Jarvis" examples count as much as all the others together
  const w = new Float32Array(dim); let b = 0;
  for (let e = 0; e < epochs; e++) {
    const g = new Float32Array(dim); let gb = 0, tot = 0;
    for (let i = 0; i < X.length; i++) {
      let z = b; const xi = X[i]; for (let d = 0; d < dim; d++) z += w[d] * xi[d];
      const p = 1 / (1 + Math.exp(-z)), k = y[i] ? wPos : 1, err = (p - y[i]) * k;
      for (let d = 0; d < dim; d++) g[d] += err * xi[d];
      gb += err; tot += k;
    }
    for (let d = 0; d < dim; d++) w[d] -= rate * (g[d] / tot + l2 * w[d]);
    b -= rate * gb / tot;
  }
  return { v: 1, mean: Array.from(mean), std: Array.from(std), w: Array.from(w), b };
}
export function voiceScore(m, x) {
  let z = m.b; for (let d = 0; d < m.w.length; d++) z += m.w[d] * (x[d] - m.mean[d]) / m.std[d];
  return 1 / (1 + Math.exp(-z));
}
