import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freeModel, defaultMode, parseFreeModel, freeModelSay } from '../freemodel.js';
import { chatBrain } from '../chat.js';

const GB = 1024 ** 3;

test('the free model is only a backup on a PC with 12 GB or less, unless .env says otherwise', () => {
  assert.equal(defaultMode({ env: {}, total: 8 * GB }), 'backup');
  assert.equal(defaultMode({ env: {}, total: 32 * GB }), 'on');
  assert.equal(defaultMode({ env: { FREE_MODEL: 'off' }, total: 32 * GB }), 'off');
  assert.equal(defaultMode({ env: { AI: 'off' }, total: 32 * GB }), 'off');
  assert.equal(defaultMode({ env: { CHAT_BRAIN: 'local' }, total: 8 * GB }), 'on');
});

test('what you say about the free model is understood and remembered after a restart', () => {
  for (const [t, m] of [['turn off the free model', 'off'], ['free model off', 'off'], ['stop using the local model', 'off'], ['turn the free model off', 'off'],
    ['free model as backup', 'backup'], ['only use the free model as a backup', 'backup'], ['turn the free model back on', 'on'], ['turn on the free model', 'on']]) assert.equal(parseFreeModel(t), m, t);
  for (const t of ['turn off the lights', 'what is the free model', 'turn off performance mode']) assert.equal(parseFreeModel(t), null, t);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-'));
  const seen = [];
  const f = freeModel({ root, env: {}, total: 8 * GB, onChange: m => seen.push(m) });
  assert.equal(f.mode(), 'backup');
  f.set('off'); assert.deepEqual(seen, ['off']);
  assert.equal(freeModel({ root, env: {}, total: 8 * GB }).mode(), 'off');
  assert.equal(f.set('nonsense'), 'off');
  assert.match(freeModelSay('off'), /off for good/);
});

test('off never touches Ollama; backup lets go of the model seconds after answering', async () => {
  let called = false;
  const off = chatBrain({ fetchFn: async () => { called = true; }, mode: () => 'off' });
  assert.equal(await off.available(), false);
  assert.equal(await off.reply('hi', ''), null);
  assert.equal(called, false);
  const bodies = [];
  const fetchFn = async (u, o) => {
    if (o && o.body) bodies.push(JSON.parse(o.body));
    if (String(u).endsWith('/api/tags')) return { json: async () => ({ models: [{ name: 'llama3.2:1b' }] }) };
    if (String(u).endsWith('/api/generate')) return { json: async () => ({}) };
    const line = JSON.stringify({ message: { content: 'Hello there, sir.' }, done: true }) + '\n';
    return { body: [line] };
  };
  const b = chatBrain({ fetchFn, mode: () => 'backup' });
  assert.equal(b.keep(), '15s');
  assert.equal(await b.reply('hi', ''), 'Hello there, sir.');
  assert.equal(bodies[0].keep_alive, '15s');
  assert.equal(b.loaded(), true);
  assert.equal(await b.unload(), false); // used just now
  assert.equal(await b.unload(true), true); // let go now
  assert.equal(bodies.at(-1).keep_alive, 0);
  assert.equal(b.loaded(), false);
  assert.notEqual(chatBrain({ fetchFn, mode: () => 'on', env: {} }).keep(), '15s');
});
