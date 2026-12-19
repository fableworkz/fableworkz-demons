import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { routines, parseTime, spoken } from '../routines.js';
import { phoneAccess, isIpHost } from '../phone.js';
import { createApp } from '../app.js';
import { lightController } from '../lights.js';
import { EventEmitter } from 'node:events';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jr-')), 'x.json');
const at = (h, m = 0) => new Date(2026, 11, 19, h, m, 0);
const fakeLights = () => { const calls = []; return { calls, fade: async a => { calls.push(a); return { ok: true }; } }; };
const fakeMusic = () => { const calls = []; return { calls, ready: () => true, act: async a => { calls.push(a); return 'ok'; } }; };
const weatherFetch = async url => {
  if (url.includes('geocoding')) return { ok: true, json: async () => ({ results: [{ name: 'Chicago', admin1: 'Illinois', country_code: 'US', latitude: 41.9, longitude: -87.6 }] }) };
  return { ok: true, json: async () => ({ current: { temperature_2m: 27.6, weather_code: 3 }, daily: { temperature_2m_max: [34.2], temperature_2m_min: [21.9], precipitation_probability_max: [60] } }) };
};

test('times: spoken and parsed', () => {
  assert.equal(spoken('07:00'), '7 AM');
  assert.equal(spoken('21:30'), '9:30 PM');
  assert.equal(parseTime('wake me up at 6:30'), '06:30');
  assert.equal(parseTime('set my alarm for 7 am'), '07:00');
  assert.equal(parseTime('bedtime at 10', true), '22:00');
  assert.equal(parseTime('night mode at 9:15 pm'), '21:15');
  assert.equal(parseTime('lights out at 12 am'), '00:00');
});

test('routines: schedule runs each step once, at the right time', async () => {
  let now = at(6, 50);
  const lights = fakeLights(), music = fakeMusic();
  const r = routines({ file: tmp(), lights, music, fetchFn: weatherFetch, now: () => now });
  await r.tick();
  assert.equal(lights.calls.length, 1, 'sunrise starts 10 minutes early');
  assert.equal(lights.calls[0].brightness, 100); assert.equal(lights.calls[0].startBrightness, 1);
  assert.ok(r.holdsLights());
  await r.tick(); assert.equal(lights.calls.length, 1, 'only once');
  now = at(7, 1); await r.tick();
  assert.ok(music.calls.some(c => c.act === 'play' && c.app && c.q === 'good morning'));
  assert.match(r.latest().say, /Good morning, sir\. It's 7:01 AM/);
  assert.match(r.latest().say, /Tell me your city/);
  now = at(22, 0); await r.tick();
  assert.match(r.latest().say, /Night mode is on.*skin routine.*Lights out at 1:30 AM/);
  assert.equal(lights.calls.at(-1).brightness, 25);
  now = new Date(2026, 11, 20, 1, 32); await r.tick();
  assert.equal(r.latest().say, 'Lights out. Good night, sir.');
  assert.equal(lights.calls.at(-1).off, true);
  assert.ok(music.calls.some(c => c.act === 'pause'));
  now = new Date(2026, 11, 20, 1, 39); const before = lights.calls.length; await r.tick(); assert.equal(lights.calls.length, before, 'too late to run again');
});

test('routines: voice settings, weather and briefing', async () => {
  const file = tmp(), now = () => at(8, 0);
  const engine = { summary: () => ({ symbols: ['ANT'], prices: { ANT: 100 }, dayOpen: { ANT: 98 } }) };
  const broker = { news: async () => [{ headline: 'Anthropic does a thing.', source: 'Benzinga' }] };
  const r = routines({ file, fetchFn: weatherFetch, engine, broker, symbols: ['ANT'], now });
  assert.equal((await r.handle("what's the weather")).say, 'Tell me your city first, for example: my city is Chicago.');
  assert.match((await r.handle('my city is Chicago')).say, /^Got it, Chicago, Illinois\. In Chicago it's 28 degrees and cloudy\. Today's high is 34 and the low is 22\. There's a 60 percent chance/);
  assert.equal((await r.handle('wake me up at 6:30')).say, "Okay, I'll wake you at 6:30 AM. The lights start coming up 10 minutes before.");
  assert.equal((await r.handle('set bedtime to 10')).say, 'Okay, night mode starts at 10 PM.');
  assert.equal((await r.handle('lights out at 11:30')).say, 'Okay, lights out at 11:30 PM.');
  assert.equal((await r.handle('turn off wake up mode')).say, 'Wake-up mode is off.');
  assert.match((await r.handle('when do you wake me')).say, /^Wake-up mode is off\. Night mode starts at 10 PM, and lights out is at 11:30 PM\./);
  assert.equal((await r.handle('set my wake up playlist to Gym Hits')).say, "Okay, I'll play gym hits for waking up.");
  const b = (await r.handle('good morning')).say;
  assert.match(b, /^Good morning, sir\. It's 8 AM on Saturday\. In Chicago/);
  assert.match(b, /In the news: Anthropic does a thing \(Benzinga\)\./);
  assert.equal(await r.handle('play some music'), null);
  // remembered after a restart
  const again = routines({ file, now });
  assert.equal(again.settings().wake.time, '06:30'); assert.equal(again.settings().wake.on, false);
  assert.equal(again.settings().place.name, 'Chicago'); assert.equal(again.settings().wakeMusic, 'gym hits');
});

test('routines: night mode and lights out on request', async () => {
  const lights = fakeLights(), music = fakeMusic();
  const r = routines({ file: tmp(), lights, music, now: () => at(23, 15) });
  assert.match((await r.handle('night mode')).say, /^It's 11:15 PM, sir\. Night mode is on/);
  assert.equal((await r.handle('good night jarvis')).say, 'Lights out. Good night, sir.');
  assert.ok(r.holdsLights()); r.release(); assert.ok(!r.holdsLights());
});

test('modes: focus with a break, party colours, movie, back to normal', async () => {
  const lights = fakeLights(), music = fakeMusic(), queue = [];
  const timers = { setTimeout: (f, ms) => { queue.push({ f, ms }); return queue.length; }, clearTimeout() {}, setInterval: (f, ms) => { queue.push({ f, ms, every: true }); return queue.length; }, clearInterval() {} };
  let now = at(15, 0);
  const r = routines({ file: tmp(), lights, music, timers, now: () => now });
  assert.equal((await r.handle('focus for 50 minutes')).say, "Focus mode for 50 minutes. Cool white light and deep focus music. I'll tell you when it's time for a break.");
  assert.ok(music.calls.some(c => c.act === 'play' && c.q === 'deep focus')); assert.ok(r.holdsLights());
  now = at(15, 20);
  assert.equal((await r.handle('how long is left')).say, '30 minutes of focus left, sir.');
  assert.equal(queue[0].ms, 50 * 60000); queue[0].f();
  assert.match(r.latest().say, /50 minutes of focus.*five-minute break/);
  assert.equal(queue[1].ms, 5 * 60000); queue[1].f(); assert.match(r.latest().say, /Break's over/);
  assert.match((await r.handle("let's study")).say, /^Focus mode for 25 minutes/);
  assert.match((await r.handle('lock in for an hour')).say, /^Focus mode for 60 minutes/);
  assert.match((await r.handle('party mode')).say, /^Party mode/);
  const every = queue.find(q => q.every); assert.equal(every.ms, 2500);
  const n = lights.calls.length; every.f(); assert.equal(lights.calls.length, n + 1);
  assert.match((await r.handle('movie mode')).say, /^Movie mode/); assert.equal(lights.calls.at(-1).brightness, 5);
  assert.match((await r.handle('gaming mode')).say, /^Gaming mode/);
  assert.equal((await r.handle('normal mode')).say, 'Back to normal, sir.'); assert.ok(!r.holdsLights());
  assert.equal((await r.handle("i'm home")).say, 'Welcome home, sir.');
  assert.equal((await r.handle('set my focus music to lofi beats')).say, "Okay, I'll play lofi beats for focus mode.");
  assert.equal(await r.handle('what should i focus on today'), null);
});

test('lights: slow fade steps, can end off, and a manual change stops it', async () => {
  const sent = [];
  const spawnFn = () => {
    const p = new EventEmitter(); p.stdout = new EventEmitter();
    p.stdin = { on() {}, write(line) { sent.push(JSON.parse(line)); setImmediate(() => p.stdout.emit('data', '{"ok":true}\n')); } };
    return p;
  };
  const l = lightController({ root: '/x', env: {}, spawnFn, sleep: async () => {} });
  await l.handle('lights off'); sent.length = 0;
  await l.fade({ startRgb: [255, 150, 70], startBrightness: 1, rgb: [255, 225, 180], brightness: 100, ms: 4000, everyMs: 1000 });
  assert.deepEqual(sent[0], { on: true, rgb: [255, 150, 70], brightness: 1, effect: null });
  assert.equal(sent.length, 5); assert.equal(sent.at(-1).brightness, 100); assert.ok(sent.slice(1).every(c => !('on' in c)));
  sent.length = 0;
  await l.fade({ rgb: [255, 110, 30], brightness: 1, ms: 2000, everyMs: 1000, off: true });
  assert.deepEqual(sent.at(-1), { on: false });
});

test('phone: code, lockout and home-network addresses', () => {
  let t = 0;
  const p = phoneAccess({ file: tmp(), env: {}, now: () => t, nets: () => ({ wifi: [{ family: 'IPv4', internal: false, address: '192.168.1.23' }, { family: 'IPv4', internal: false, address: '8.8.8.8' }], lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }] }) });
  assert.match(p.code(), /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.ok(!p.on()); p.setOn(true); assert.ok(p.on());
  assert.ok(p.check(p.code().toLowerCase().replace('-', ''), 'a').ok);
  for (let i = 0; i < 10; i++) p.check('WRONG', 'b');
  assert.ok(p.check(p.code(), 'b').locked, 'locked after ten wrong tries');
  t = 700000; assert.ok(p.check(p.code(), 'b').ok, 'unlocked after ten minutes');
  assert.deepEqual(p.urls(8787), ['http://192.168.1.23:8787/remote']);
  assert.ok(isIpHost('192.168.1.23:8787')); assert.ok(!isIpHost('evil.example:8787'));
});

function req(port, { method = 'GET', path: p, headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers }, res => {
      let d = ''; res.on('data', c => d += c); res.on('end', () => resolve({ status: res.statusCode, json: (() => { try { return JSON.parse(d); } catch { return d; } })() }));
    });
    r.on('error', reject); if (body) r.write(JSON.stringify(body)); r.end();
  });
}

test('app: phone remote only reaches the remote, with the code, and asks no yes-actions', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jr-'));
  fs.writeFileSync(path.join(root, 'remote.html'), '<p>remote</p>');
  const phone = phoneAccess({ file: path.join(root, 'p.json'), env: { PHONE: 'on' } });
  const music = { ready: () => true, act: async a => `music ${a.act}`, nowPlaying: async () => ({}) };
  const engine = { summary: () => ({ symbols: [] }), approve: async () => { throw new Error('must not approve'); } };
  let addr = '192.168.1.40';
  const server = createApp({ engine, root, phone, music, routines: routines({ file: path.join(root, 'r.json'), now: () => at(9) }), remoteAddr: () => addr });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port, host = `192.168.1.10:${port}`, origin = `http://${host}`;
  try {
    assert.equal((await req(port, { path: '/remote', headers: { host } })).status, 200);
    assert.equal((await req(port, { path: '/api/state', headers: { host } })).status, 403, 'nothing else from the network');
    assert.equal((await req(port, { path: '/', headers: { host } })).status, 302, 'the bare address goes to the remote');
    assert.equal((await req(port, { method: 'POST', path: '/api/proposals/x/approve', headers: { host, origin } })).status, 403);
    assert.equal((await req(port, { path: '/remote', headers: { host: `evil.example:${port}` } })).status, 403, 'names refused');
    const send = (text, code = phone.code(), o = origin) => req(port, { method: 'POST', path: '/api/remote', headers: { host, origin: o, 'x-jarvis-code': code, 'content-type': 'application/json' }, body: { text } });
    assert.equal((await send('pause', 'WRONG-CODE')).status, 401);
    assert.equal((await send('pause', phone.code(), 'http://evil.example')).status, 403);
    assert.equal((await send('pause')).json.say, 'music pause');
    assert.equal((await send('approve the trade')).json.say, 'Trades can only be approved on the computer, sir.');
    assert.match((await send('shut down my computer')).json.say, /only do that from the computer itself/);
    assert.match((await send('wake me up at 6')).json.say, /6 AM/);
    phone.setOn(false);
    assert.equal((await req(port, { path: '/remote', headers: { host } })).status, 403, 'off means off');
    // On this computer: the address and code, only for the Jarvis page.
    addr = '127.0.0.1';
    assert.equal((await req(port, { path: '/api/phone', headers: { host: `127.0.0.1:${port}` } })).status, 403);
    const p = await req(port, { path: '/api/phone', headers: { host: `127.0.0.1:${port}`, 'x-jarvis': '1' } });
    assert.equal(p.json.on, false); assert.equal(p.json.code, phone.code());
  } finally { server.close(); }
});
