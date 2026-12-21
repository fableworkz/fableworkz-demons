import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { jarvisOwn } from '../app.js';
import { desktopControl, SCRIPT } from '../desktop.js';

test("Jarvis's own trading commands are never read as opening a file", () => {
  for (const q of ['run the big test', 'Run the big test now', 'big test results', 'run the strategy lab', 'test the trading bots', "why aren't the bots buying"]) assert.ok(jarvisOwn(q), q);
  for (const q of ['open discord', 'run roblox', 'open my roblox project', 'play some music']) assert.ok(!jarvisOwn(q), q);
});

test('"run the big test" skips the desktop control even when it would take it', async () => {
  const { createApp } = await import('../app.js');
  let asked = 0;
  const computer = { handle: async () => (asked++, { say: 'Opening biglab.test.js.' }), confirm: async () => ({ say: 'ok' }) };
  const server = createApp({ engine: { summary: () => ({}) }, root: '.', computer }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = text => fetch(base + '/api/computer', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ text }) }).then(r => r.json());
  assert.deepEqual(await post('run the big test'), { notComputer: true });
  assert.deepEqual(await post('run the strategy lab'), { notComputer: true });
  assert.equal(asked, 0);
  assert.deepEqual(await post('open roblox'), { say: 'Opening biglab.test.js.' });
  server.close();
});

const fakeFs = tree => {
  const at = p => p.split(path.sep).filter(Boolean).reduce((n, k) => n && n[k], tree);
  return {
    readdir: async p => { const n = at(p); if (!n || typeof n !== 'object') throw new Error('no'); return Object.entries(n).map(([k, v]) => ({ name: k, isDirectory: () => typeof v === 'object' })); },
    stat: async () => ({ mtimeMs: 1 }),
  };
};

test('scripts are never opened, only shown in their folder', async () => {
  assert.ok(SCRIPT.test('biglab.test.js') && SCRIPT.test('setup.BAT') && SCRIPT.test('x.vbs') && SCRIPT.test('run.ps1'));
  assert.ok(!SCRIPT.test('resume.pdf') && !SCRIPT.test('Roblox.lnk') && !SCRIPT.test('song.mp3'));
  const home = path.join(path.sep, 'home');
  const calls = [];
  const d = desktopControl({ platform: 'win32', home, env: {}, exec: async (cmd, args) => (calls.push([cmd, ...args]), { code: 0, out: '' }),
    ...fakeFs({ home: { Downloads: { jarvis: { server: { test: { 'biglab.test.js': 1 } } } }, Documents: { 'tax form.pdf': 1 } } }) });
  const r = await d.handle('run the big test');
  assert.match(r.say, /script/);
  assert.ok(!calls.some(c => c[0] === 'explorer.exe'), 'nothing was opened');
  // Tapping it shows it in its folder instead of running it.
  const id = r.results.items[0].id;
  const o = await d.open(id);
  assert.match(o.say, /showed it in its folder/);
  assert.ok(calls.some(c => c[0] === 'explorer.exe' && /^\/select,/.test(c[1])));
  assert.ok(!calls.some(c => c[0] === 'explorer.exe' && /biglab\.test\.js$/.test(c[1]) && !/^\/select,/.test(c[1])));
  // Ordinary files still open.
  calls.length = 0;
  const p = await d.handle('open my tax form');
  assert.match(p.say, /^Opening tax form\.pdf/);
  assert.ok(calls.some(c => c[0] === 'explorer.exe' && /tax form\.pdf$/.test(c[1])));
});
