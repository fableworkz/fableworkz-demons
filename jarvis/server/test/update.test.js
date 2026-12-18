import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { update, readVersion } from '../update.js';

const sha = s => crypto.createHash('sha1').update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest('hex');
function github(files, commit = 'a'.repeat(40)) {
  return async url => {
    if (url.includes('/commits?')) return { ok: true, json: async () => [{ sha: commit, commit: { tree: { sha: 't'.repeat(40) } } }] };
    if (url.includes('/git/trees/')) return { ok: true, json: async () => ({ tree: Object.entries(files).map(([p, c]) => ({ type: 'blob', path: p, sha: sha(c) })) }) };
    const p = Object.keys(files).find(k => url.endsWith('/' + k));
    return p ? { ok: true, arrayBuffer: async () => new TextEncoder().encode(files[p]).buffer } : { ok: false, status: 404 };
  };
}

test('downloads changed files, keeps .env and data, and remembers the version', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jv-'));
  fs.writeFileSync(path.join(root, '.env'), 'ALPACA_KEY_ID=mine');
  fs.writeFileSync(path.join(root, 'index.html'), 'old');
  fs.mkdirSync(path.join(root, 'server'));
  fs.writeFileSync(path.join(root, 'server', 'same.js'), 'same');
  const files = { 'jarvis/index.html': 'new', 'jarvis/server/same.js': 'same', 'jarvis/lights/keepsmile.py': 'py', 'jarvis/.env': 'EVIL=1', 'jarvis/data/state.json': '{}', 'other/x.txt': 'no' };
  const r = await update({ root, fetchFn: github(files) });
  assert.deepEqual(r.changed.sort(), ['index.html', 'lights/keepsmile.py']);
  assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'ALPACA_KEY_ID=mine');
  assert.ok(!fs.existsSync(path.join(root, 'data', 'state.json')));
  assert.ok(!fs.existsSync(path.join(root, 'x.txt')));
  assert.equal(readVersion(root), 'a'.repeat(40));
  const again = await update({ root, fetchFn: github(files) });
  assert.equal(again.updated, false);
});

test('a bad download changes nothing', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jv-'));
  fs.writeFileSync(path.join(root, 'index.html'), 'old');
  const f = github({ 'jarvis/index.html': 'new', 'jarvis/app.js': 'x' });
  const broken = async (url, o) => url.endsWith('/app.js') ? { ok: true, arrayBuffer: async () => new TextEncoder().encode('tampered').buffer } : f(url, o);
  await assert.rejects(update({ root, fetchFn: broken }), /did not match/);
  assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), 'old');
  assert.equal(readVersion(root), null);
});
