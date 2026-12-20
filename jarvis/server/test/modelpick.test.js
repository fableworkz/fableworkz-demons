import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hardware, recommend, adviceText } from '../modelpick.js';

test('reads memory and the graphics card, and never fails without one', async () => {
  const gb = 2 ** 30;
  assert.deepEqual(await hardware({ totalmem: () => 32 * gb, run: (c, a, o, cb) => cb(null, '12288\n') }), { ramGB: 32, vramGB: 12 });
  assert.deepEqual(await hardware({ totalmem: () => 16 * gb, run: (c, a, o, cb) => cb(new Error('not found')) }), { ramGB: 16, vramGB: 0 });
});

test('picks the strongest official model that fits, and a longer memory with a bigger card', () => {
  assert.equal(recommend({ ramGB: 32, vramGB: 24 }).model, 'gemma3:27b');
  assert.equal(recommend({ ramGB: 32, vramGB: 12 }).model, 'gemma3:12b');
  assert.equal(recommend({ ramGB: 16, vramGB: 8 }).model, 'llama3.1:8b');
  assert.equal(recommend({ ramGB: 16, vramGB: 0 }).model, 'llama3.1:8b');
  assert.equal(recommend({ ramGB: 8, vramGB: 0 }).model, 'llama3.2:3b');
  assert.equal(recommend({ ramGB: 4, vramGB: 0 }).model, 'llama3.2:1b');
  assert.equal(recommend({ ramGB: 32, vramGB: 12 }).ctx, 32768);
  assert.equal(recommend({ ramGB: 8, vramGB: 0 }).ctx, 4096);
  for (const v of [0, 4, 8, 12, 24, 48]) assert.doesNotMatch(recommend({ ramGB: 64, vramGB: v }).model, /heretic|abliterated|uncensored/);
});

test('says the one command to run, or that it is already in use', () => {
  const rec = recommend({ ramGB: 32, vramGB: 12 });
  assert.match(adviceText({ ramGB: 32, vramGB: 12 }, rec, []), /ollama pull gemma3:12b/);
  assert.match(adviceText({ ramGB: 32, vramGB: 12 }, rec, ['gemma3:12b']), /already have it/);
});
