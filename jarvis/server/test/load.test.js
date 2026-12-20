import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadGuard } from '../load.js';

test('busy after a minute of high processor use or when memory runs low', () => {
  let idle = 0, total = 0, free = 50;
  const cpus = () => [{ times: { idle, user: total - idle } }];
  const g = loadGuard({ cpus, freemem: () => free, totalmem: () => 100 });
  g.sample();
  for (let i = 0; i < 2; i++) { total += 100; idle += 10; g.sample(); }
  assert.equal(g.busy(), false, 'two samples are not enough to call it busy');
  total += 100; idle += 10; g.sample();
  assert.equal(g.cpu(), 90); assert.equal(g.busy(), true);
  for (let i = 0; i < 6; i++) { total += 100; idle += 80; g.sample(); }
  assert.equal(g.busy(), false);
  free = 8; assert.equal(g.busy(), true, 'low memory');
});
