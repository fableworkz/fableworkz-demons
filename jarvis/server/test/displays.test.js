import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayWatch } from '../displays.js';

test('counts monitors on Windows, at most once a minute, and says null when it cannot tell', async () => {
  let calls = 0, out = '1\r\n';
  const d = displayWatch({ platform: 'win32', exec: (cmd, args, opts, cb) => { calls++; assert.equal(cmd, 'powershell.exe'); setTimeout(() => cb(null, out), 1); } });
  assert.equal(await d.count(), 1);
  out = '0'; assert.equal(await d.count(), 1, 'cached');
  assert.equal(calls, 1);
  const d0 = displayWatch({ platform: 'win32', everyMs: 0, exec: (c, a, o, cb) => cb(null, '0\n') });
  assert.equal(await d0.count(), 0);
  const bad = displayWatch({ platform: 'win32', exec: (c, a, o, cb) => cb(new Error('no')) });
  assert.equal(await bad.count(), null);
  assert.equal(await displayWatch({ platform: 'linux' }).count(), null);
});
