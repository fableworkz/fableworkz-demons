import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { parseLights, lightController, describeScan, SCAN_WORDS } from '../lights.js';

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

test('a Bluetooth scan only looks, and lists the closest first in plain words', async () => {
  for (const t of ['scan for bluetooth', 'find my mirror', 'what bluetooth devices are around', 'scan for devices', 'scan for lights', 'search for my light', 'find my projector']) assert.ok(SCAN_WORDS.test(t), t);
  assert.ok(!SCAN_WORDS.test('make my room blue'));
  const sent = [];
  const devices = [{ name: 'KS03~AB', address: 'AA:BB:CC:DD:EE:01', rssi: -55, keepsmile: true }, { name: '', address: 'AA:BB:CC:DD:3F:A1', rssi: -70, keepsmile: false }];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); p.stdout.emit('data', JSON.stringify({ ok: true, devices }) + '\n'); });
  const l = lightController({ root: '/j', env: {}, spawnFn });
  const r = await l.handle('scan for bluetooth');
  assert.deepEqual(sent, [{ scan: true }]);
  assert.match(r.say, /^I found 2 Bluetooth devices nearby\. Closest first: 1\. KS03~AB, very close, that is your Keepsmile lights\. 2\. a device with no name, address ending in 3F:A1, close\./);
  assert.match(r.say, /I didn't connect to anything\.$/);
  assert.match(describeScan([]), /didn't find any/);
  assert.match((await l.handle('make my mirror pink')).say, /can't change your mirror yet/);
  assert.equal(sent.length, 1);
});

test('brighter and dimmer always do something', () => {
  const full = { on: true, rgb: [0, 0, 255], brightness: 100 };
  assert.deepEqual(parseLights('make it brighter', full).change, { on: true, rgb: [0, 0, 255], brightness: 100, effect: null });
  assert.equal(parseLights('make it brighter', full).say, 'Done. Your lights are as bright as they go.');
  assert.equal(parseLights('make the lights brighter', { ...full, brightness: 50 }).change.brightness, 75);
  assert.equal(parseLights('dimmer', full).change.brightness, 75);
  assert.equal(parseLights('lights to 50%', full).change.brightness, 50);
  assert.equal(parseLights('lights to half', full).change.brightness, 50);
  assert.equal(parseLights('lowest brightness', full).change.brightness, 5);
  assert.equal(parseLights('max brightness', { ...full, brightness: 30 }).change.brightness, 100);
});

test('music sync fades smoothly in steps, a newer colour takes over mid-fade, and stopping fades back', async () => {
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); setTimeout(() => p.stdout.emit('data', JSON.stringify({ ok: true }) + '\n'), 1); });
  const l = lightController({ root: '/j', env: {}, spawnFn, stepMs: 100, sleep: async () => {} });
  await l.handle('make my room blue');
  sent.length = 0;
  await l.music({ rgb: [255, 0, 0], brightness: 100, fadeMs: 400 });
  assert.equal(sent.length, 4, 'four small steps, not one jump');
  assert.deepEqual(sent.at(-1).rgb, [255, 0, 0]);
  assert.ok(sent[0].rgb[0] > 100 && sent[0].rgb[0] < 255 && sent[0].rgb[2] > 0, 'the first step already moves a good part of the way, then settles');
  sent.length = 0;
  const a = l.music({ rgb: [0, 255, 0], brightness: 80, fadeMs: 1000 });
  l.music({ rgb: [0, 0, 255], brightness: 60, fadeMs: 200 });
  await a;
  assert.deepEqual(sent.at(-1).rgb, [0, 0, 255], 'ends on the newest colour');
  assert.ok(sent.length < 10 + 2, 'the older fade was cut short');
  await l.musicStop();
  assert.deepEqual(sent.at(-1), { rgb: [0, 0, 255], brightness: 100, effect: null }, 'back to blue at full brightness');
  assert.ok(sent.every(c => c.on === undefined), 'fade steps never re-send "on", which made the lights flick');
});
