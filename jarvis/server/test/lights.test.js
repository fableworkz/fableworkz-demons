import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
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
  const l = lightController({ root: '/j', env: { LIGHTS_GLIDE_MS: '0' }, spawnFn });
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

test('star projector: check it, then it follows the room lights; projector commands go to it alone', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-')); const file = path.join(dir, 'projector.json');
  const sent = []; let reply = { ok: true, device: 'RS-KLD10-APP', family: 'Triones style', services: [] };
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); p.stdout.emit('data', JSON.stringify(c.probe ? reply : { ok: true }) + '\n'); });
  const l = lightController({ root: dir, env: {}, spawnFn, projectorFile: file });
  await l.handle('make the lights red'); assert.equal(sent.at(-1).target, undefined, 'no projector yet: room only');
  const r = await l.handle('check my projector');
  assert.deepEqual(sent.at(-1), { probe: true, test: true }); assert.match(r.say, /RS-KLD10-APP/); assert.match(r.say, /red, then blue/);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).family, 'Triones style');
  await l.handle('make the lights blue'); assert.equal(sent.at(-1).target, 'all');
  const p = await l.handle('make the projector purple'); assert.equal(sent.at(-1).target, 'projector'); assert.deepEqual(sent.at(-1).rgb.length, 3); assert.match(p.say, /projector/);
  await l.handle('projector off'); assert.equal(sent.at(-1).on, false); assert.equal(sent.at(-1).target, 'projector');
  // A restart remembers it.
  const again = lightController({ root: dir, env: {}, spawnFn, projectorFile: file }); await again.handle('lights green'); assert.equal(sent.at(-1).target, 'all');
  // A projector that speaks something unknown: its details come back to send to Claude.
  reply = { ok: true, device: 'RS-KLD10-APP', family: null, services: [{ uuid: '0000ffe0', chars: [{ uuid: '0000ffe1', props: ['write', 'notify'] }] }] };
  const fresh = lightController({ root: dir, env: {}, spawnFn, projectorFile: path.join(dir, 'none.json') });
  const u = await fresh.handle('check my projector'); assert.match(u.say, /doesn't use any light commands I know/); assert.match(u.details, /0000ffe1 \(write, notify\)/);
});

test('star projector test: try each light language, then keep the one that worked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'projt-')); const file = path.join(dir, 'projector.json');
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); p.stdout.emit('data', JSON.stringify(c.try ? { ok: true, n: c.try, total: 11, name: 'ELK 7E 00', heard: ['aa01'] } : { ok: true }) + '\n'); });
  const l = lightController({ root: dir, env: {}, spawnFn, projectorFile: file });
  const t = await l.handle('projector test 2'); assert.deepEqual(sent.at(-1), { try: 2 }); assert.equal(t.test.total, 11); assert.deepEqual(t.test.heard, ['aa01']);
  const k = await l.handle('test 4 worked');
  assert.deepEqual(sent.at(-1), { on: true, rgb: [170, 0, 255], brightness: 100, target: 'projector', proto: 4 }); assert.match(k.say, /test 4/);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).proto, 4);
  await l.handle('make the lights red'); assert.equal(sent.at(-1).target, 'all'); assert.equal(sent.at(-1).proto, 4);
  await l.handle('projector off'); assert.equal(sent.at(-1).proto, 4);
  const n = await l.handle('none of them worked on the projector'); assert.match(n.say, /check my projector/);
  assert.match((await l.handle('it was test 7')).say, /test 7/);
});

test('inactive mode dims the room and a clap puts it back as it was', async () => {
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); setTimeout(() => p.stdout.emit('data', JSON.stringify({ ok: true }) + '\n'), 1); });
  const l = lightController({ root: '/j', env: {}, spawnFn, sleep: async () => {} });
  await l.handle('make my room blue at 70 percent');
  sent.length = 0;
  await l.idle(true);
  assert.ok(sent.length > 1, 'fades down in steps');
  assert.equal(sent.at(-1).brightness, 40, "a soft 40 percent while you are away, not dark");
  const n = sent.length; await l.idle(true); assert.equal(sent.length, n, 'dimming twice does nothing more');
  await l.idle(false);
  assert.equal(sent.at(-1).brightness, 70); assert.deepEqual(sent.at(-1).rgb, sent[0].rgb);
  await l.handle('lights off'); sent.length = 0;
  await l.idle(true); await l.idle(false); assert.equal(sent.length, 0, 'lights that are off stay off');
});

test('a clap after a restart brings stuck-dim lights back bright, and holds off the time-of-day lighting', async () => {
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); setTimeout(() => p.stdout.emit('data', JSON.stringify({ ok: true }) + '\n'), 1); });
  const l = lightController({ root: '/j', env: {}, spawnFn, sleep: async () => {} });
  await l.handle('make my room blue at 5 percent'); // looks like the away dim, with nothing saved (as after a restart)
  sent.length = 0;
  await l.idle(false, { clap: true });
  assert.equal(sent.at(-1).brightness, 100);
  assert.ok(Date.now() - l.status().manualAt < 1000);
});

test('"brighten my lights" turns them all the way up', async () => {
  const { parseLights } = await import('../lights.js');
  const now = { on: true, rgb: [255, 0, 0], brightness: 30 };
  for (const t of ['brighten my lights', 'brighten up the room', 'make the lights bright', 'light up the room']) assert.equal(parseLights(t, now).state.brightness, 100, t);
  assert.equal(parseLights('make the lights brighter', now).state.brightness, 55);
  assert.equal(parseLights('brighten my lights', { ...now, brightness: 100 }).state.brightness, 100);
});

test('when the music takes over, a slow fade (like the time-of-day lighting) stops at once', async () => {
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); p.stdout.emit('data', JSON.stringify({ ok: true }) + '\n'); });
  const l = lightController({ root: '/j', env: { LIGHTS_STEP_MS: '1' }, spawnFn, sleep: () => new Promise(r => setTimeout(r, 5)) });
  const fading = l.fade({ rgb: [255, 140, 40], brightness: 70, ms: 2000, everyMs: 20 }); // 100 small steps
  await new Promise(r => setTimeout(r, 30));
  await l.music({ rgb: [0, 0, 255], brightness: 100, fadeMs: 1 });
  const at = sent.length;
  assert.equal((await fading).stopped, true, 'the fade stopped itself');
  const after = sent.slice(at);
  assert.ok(after.every(c => !c.rgb || c.rgb[2] === 255 || c.rgb[0] < 255), 'no more orange steps once the music took over');
  assert.ok(l.status().musicAt > 0); assert.equal(l.status().music, true);
});

test('a new colour glides in over about half a second instead of cutting', async () => {
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); setTimeout(() => p.stdout.emit('data', JSON.stringify({ ok: true }) + '\n'), 1); });
  const l = lightController({ root: '/j', env: {}, spawnFn, sleep: async () => {} });
  await l.handle('make my room red'); sent.length = 0;
  assert.equal((await l.handle('make my room blue')).say, 'Done. Your lights are blue.');
  assert.ok(sent.length >= 4, 'several small steps');
  assert.deepEqual(sent.at(-1).rgb, [0, 0, 255]);
  assert.ok(sent[0].rgb[0] < 255 && sent[0].rgb[2] > 0, 'starts between red and blue');
});


test('"connect to my light again" drops the old Bluetooth link and finds the light now', async () => {
  const sent = [];
  const spawnFn = fakeSpawn((cmd, c, p) => { sent.push(c); p.stdout.emit('data', JSON.stringify({ ok: true, device: 'KS03~1' }) + '\n'); });
  const l = lightController({ root: '/j', env: { LIGHTS_GLIDE_MS: '0' }, spawnFn });
  const r = await l.handle('connect to my light again');
  assert.deepEqual(sent.at(-1), { reconnect: true });
  assert.match(r.say, /Reconnected/);
  const bad = lightController({ root: '/j', env: {}, spawnFn: fakeSpawn((cmd, c, p) => p.stdout.emit('data', JSON.stringify({ ok: false, error: 'not_found' }) + '\n')) });
  assert.match((await bad.handle("my lights aren't working")).say, /couldn't find your lights/);
  assert.equal((await l.handle('make my room blue')).say, 'Done. Your lights are blue.');
});
