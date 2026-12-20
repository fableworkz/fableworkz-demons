import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../app.js';

test('a beat sent with no fade lands at once instead of a slow 0.9 second fade', async () => {
  const got = [];
  const lights = { music: async b => { got.push(b); return { ok: true }; }, musicStop: async () => ({ ok: true }) };
  const app = createApp({ engine: { summary: () => ({ symbols: [] }) }, root: '.', lights });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  const post = body => fetch(`http://127.0.0.1:${port}/api/lights/music`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify(body) }).then(r => r.json());
  await post({ rgb: [255, 0, 0], brightness: 100, fadeMs: 0 });
  await post({ rgb: [255, 0, 0], brightness: 59, fadeMs: 160 });
  await post({ rgb: [255, 0, 0], brightness: 80 });
  server.close();
  assert.deepEqual(got.map(g => g.fadeMs), [0, 160, 900]);
});
