import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { parseLights, lightController } from '../lights.js';

test('plain words become light commands', () => {
  assert.equal(parseLights('what is nvidia at'), null);
  assert.deepEqual(parseLights('make my room blue').change, { on: true, rgb: [0, 0, 255], brightness: 100, effect: null });
  assert.equal(parseLights('make my room blue').say, 'Done. Your lights are blue.');
  assert.deepEqual(parseLights('turn the lights off').change, { on: false });
  assert.equal(parseLights('lights to 30 percent').change.brightness, 30);
  assert.equal(parseLights('dim the lights', { on: true, rgb: [1, 2, 3], brightness: 80 }).change.brightness, 55);
  assert.deepEqual(parseLights('dim the lights', { on: true, rgb: [1, 2, 3], brightness: 80 }).change.rgb, [1, 2, 3]);
  assert.equal(parseLights('put my lights on party mode').change.effect, 'rainbow');
  assert.deepEqual(parseLights('make the lights light blue').change.rgb, [80, 170, 255]);
  assert.equal(parseLights('lights on').change.on, true);
  assert.equal(parseLights('how are my lights').change, null);
});

function fakeSpawn(script) {
  const calls = [];
  const fn = (cmd, args) => {
    const p = new EventEmitter();
    p.stdout = new EventEmitter();
    p.stdin = new EventEmitter();
    calls.push(cmd);
    p.stdin.write = line => { setImmediate(() => script(cmd, JSON.parse(line), p)); return true; };
    p.kill = () => {};
    return p;
  };
  fn.calls = calls;
  return fn;
}

test('sends the command to the helper and answers in plain words', async () => {
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); p.stdout.emit('data', JSON.stringify({ ok: true, device: 'KS03~1' }) + '\n'); });
  const l = lightController({ root: '/j', env: {}, spawnFn });
  assert.deepEqual(await l.handle('make my room red'), { ok: true, say: 'Done. Your lights are red.' });
  assert.equal((await l.handle('dimmer lights')).ok, true);
  assert.deepEqual(sent[1].rgb, [255, 0, 0]); // remembers the color
  assert.equal(sent[1].brightness, 75);
  assert.equal(spawnFn.calls.length, 1); // one helper, kept open
  assert.equal(await l.handle('hello'), null);
});

test('missing Python or helper gives a plain answer, never a hang', async () => {
  const noPy = fakeSpawn(() => {});
  const real = noPy;
  const spawnFn = (cmd, args, o) => { const p = real(cmd, args, o); setImmediate(() => p.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' }))); return p; };
  const r = await lightController({ root: '/j', env: {}, spawnFn }).handle('lights blue');
  assert.equal(r.ok, false); assert.match(r.say, /Python/);
  const nb = fakeSpawn((cmd, c, p) => p.stdout.emit('data', '{"ok": false, "error": "bleak_missing"}\n'));
  assert.match((await lightController({ root: '/j', env: {}, spawnFn: nb }).handle('lights blue')).say, /pip install bleak/);
  const nf = fakeSpawn((cmd, c, p) => p.stdout.emit('data', '{"ok": false, "error": "not_found"}\n'));
  assert.match((await lightController({ root: '/j', env: {}, spawnFn: nf }).handle('lights blue')).say, /Keepsmile app/);
});
