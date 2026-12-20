import test from 'node:test';
import assert from 'node:assert/strict';
import { createVad, voiceState } from '../../vad.js';

test('the voice detector feeds 512-sample frames with the 64 samples before them, and keeps the rest for next time', async () => {
  const runs = [];
  class Tensor { constructor(type, data, dims) { this.type = type; this.data = data; this.dims = dims; } }
  const ort = { Tensor, InferenceSession: { create: async () => ({ run: async inp => { runs.push(inp); return { output: { data: [runs.length % 2 ? 0.9 : 0.1] }, stateN: inp.state }; } }) } };
  const vad = await createVad(ort, new Uint8Array(1));
  const c = new Float32Array(1280).map((_, i) => i);
  await vad.feed(c); // 1280 = two frames and 256 left over
  assert.equal(runs.length, 2);
  assert.deepEqual(runs[0].input.dims, [1, 576]);
  assert.equal(runs[1].input.data[0], 448 / 32768); // the second frame starts with the end of the first
  await vad.feed(c); // 256 + 1280 = three frames
  assert.equal(runs.length, 5);
  vad.reset();
});

test('talking and quiet have a little stickiness', () => {
  const v = voiceState();
  assert.equal(v.quietFor(0), Infinity);
  v.push(0.8, 1000); assert.equal(v.talking(), true);
  v.push(0.4, 1100); assert.equal(v.talking(), true); assert.equal(v.quietFor(1100), 0); // a breath in the middle
  v.push(0.1, 1200); assert.equal(v.talking(), false); assert.equal(v.quietFor(1500), 400);
});
