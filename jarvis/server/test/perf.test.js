import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { perfMode } from '../perf.js';

test('performance mode is remembered and tells the parts that change', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-')), seen = [];
  const p = perfMode({ root, onChange: on => seen.push(on) });
  assert.equal(p.on(), false);
  p.set(true); assert.deepEqual(seen, [true]);
  assert.equal(perfMode({ root }).on(), true, 'remembered after a restart');
  p.set(false); assert.equal(perfMode({ root }).on(), false);
});
