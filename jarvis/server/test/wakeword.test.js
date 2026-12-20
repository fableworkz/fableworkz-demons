import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';
import { createWakeWord, CHUNK } from '../../wakeword.js';

const engine = { summary: () => ({ symbols: [], prices: {} }) };

test('wake word models download once, then come from data/models; other names are refused', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-'));
  fs.writeFileSync(path.join(root, 'wakeword.js'), '// x');
  const asked = [];
  const fetchFn = async u => { asked.push(u); return { ok: true, arrayBuffer: async () => new Uint8Array(200000).fill(7).buffer }; };
  const app = createApp({ engine, root, fetchFn });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const a = await fetch(`${base}/models/hey_jarvis_v0.1.onnx`); assert.equal(a.status, 200); assert.equal((await a.arrayBuffer()).byteLength, 200000);
    await fetch(`${base}/models/hey_jarvis_v0.1.onnx`);
    assert.equal(asked.length, 1, 'downloaded once');
    assert.match(asked[0], /^https:\/\/github\.com\/dscripka\/openWakeWord\/releases\/download\//);
    assert.ok(fs.existsSync(path.join(root, 'data', 'models', 'hey_jarvis_v0.1.onnx')));
    assert.equal((await fetch(`${base}/models/..%2F..%2Fsecret`)).status, 404);
    assert.equal((await fetch(`${base}/models/other.onnx`)).status, 404);
    assert.equal((await fetch(`${base}/wakeword.js`)).status, 200);
  } finally { server.close(); }
});

test('the voice detector model downloads from its pinned copy and is refused if it does not match the fingerprint', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jv-'));
  fs.writeFileSync(path.join(root, 'vad.js'), '// x');
  const body = new Uint8Array(200000).fill(3), asked = [];
  const fetchFn = async u => { asked.push(u); return { ok: true, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) }; };
  const app = createApp({ engine, root, fetchFn });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/models/silero_vad_v5.onnx`)).status, 502); // wrong file: not kept
    assert.match(asked[0], /^https:\/\/cdn\.jsdelivr\.net\/npm\/@ricky0123\/vad-web@0\.0\.31\/dist\/silero_vad_v5\.onnx$/);
    assert.ok(!fs.existsSync(path.join(root, 'data', 'models', 'silero_vad_v5.onnx')));
    assert.equal((await fetch(`${base}/vad.js`)).status, 200);
  } finally { server.close(); }
});

test('the detector runs the three models in order and scores each 80 ms chunk', async () => {
  // A stand-in for onnxruntime that checks the shapes Jarvis sends.
  const seen = { mel: [], emb: [], ww: [] };
  class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
  const sess = (name, inputs, run) => ({ inputNames: inputs, outputNames: ['out'], run: async feeds => ({ out: run(feeds[inputs[0]]) }) });
  const ort = { Tensor, InferenceSession: { create: async b => b } };
  const mel = sess('mel', ['input'], t => { seen.mel.push(t.dims); const f = Math.floor((t.dims[1] - 512) / 160) + 1; return new Tensor('float32', new Float32Array(f * 32), [1, 1, f, 32]); });
  const emb = sess('emb', ['input_1'], t => { seen.emb.push(t.dims); return new Tensor('float32', new Float32Array(t.dims[0] * 96), [t.dims[0], 1, 1, 96]); });
  let score = 0.9;
  const ww = sess('ww', ['x.1'], t => { seen.ww.push(t.dims); return new Tensor('float32', new Float32Array([score]), [1, 1]); });
  const d = await createWakeWord(ort, { mel, embedding: emb, model: ww });
  const scores = [];
  for (let i = 0; i < 8; i++) scores.push(await d.feed(new Float32Array(CHUNK)));
  assert.deepEqual(scores.slice(0, 5), [0, 0, 0, 0, 0], 'the first chunks are not trusted');
  assert.equal(scores[7].toFixed(1), '0.9');
  assert.deepEqual(seen.ww.at(-1), [1, 16, 96]);
  assert.deepEqual(seen.emb.at(-1), [1, 76, 32, 1]);
  assert.deepEqual(seen.mel.at(-1), [1, CHUNK + 480]);
});

test('learning your voice: says yes to your Hey Jarvis and no to your normal talk', async () => {
  const { trainVoice, voiceScore } = await import('../../wakeword.js');
  let seed = 3; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dim = 1536, base = Array.from({ length: dim }, () => r());
  const you = () => Float32Array.from(base, v => v + (r() - .5) * .3);
  const other = () => Float32Array.from({ length: dim }, () => r());
  const m = trainVoice([you(), you(), you(), you(), you()], Array.from({ length: 60 }, other), { l2: 1 });
  assert.ok(voiceScore(m, you()) > 0.8, 'a new Hey Jarvis of yours passes');
  assert.ok(voiceScore(m, other()) < 0.2, 'other sound does not');
  assert.equal(JSON.parse(JSON.stringify(m)).w.length, dim, 'saves as plain JSON');
});
