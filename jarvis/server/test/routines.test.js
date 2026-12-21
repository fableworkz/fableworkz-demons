import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { routines, parseTime, spoken } from '../routines.js';
import { lightController } from '../lights.js';
import { EventEmitter } from 'node:events';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jr-')), 'x.json');
const at = (h, m = 0) => new Date(2026, 11, 19, h, m, 0);
const fakeLights = () => { const calls = []; return { calls, fade: async a => { calls.push(a); return { ok: true }; } }; };
const fakeMusic = () => { const calls = []; return { calls, ready: () => true, act: async a => { calls.push(a); return 'ok'; } }; };
const weatherFetch = async url => {
  if (url.includes('geocoding')) return { ok: true, json: async () => ({ results: [{ name: 'Chicago', admin1: 'Illinois', country_code: 'US', latitude: 41.9, longitude: -87.6 }] }) };
  return { ok: true, json: async () => ({ current: { time: '2026-12-19T08:00', temperature_2m: 27.6, apparent_temperature: 20.1, wind_speed_10m: 9.4, weather_code: 3 }, hourly: { time: ['2026-12-19T07:00', '2026-12-19T08:00', '2026-12-19T09:00'], temperature_2m: [26, 27.6, 29], weather_code: [3, 3, 71] }, daily: { time: ['2026-12-19'], weather_code: [71], temperature_2m_max: [34.2], temperature_2m_min: [21.9], precipitation_probability_max: [60] } }) };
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
  assert.equal(lights.calls.at(-1).brightness, 55);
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
  const wd = await r.weatherData();
  assert.equal(wd.place, 'Chicago'); assert.equal(wd.now.temp, 28); assert.equal(wd.now.feels, 20); assert.equal(wd.days[0].hi, 34);
  assert.deepEqual(wd.hours.map(x => x.temp), [28, 29], 'the hours start now');
  assert.equal((await r.handle('wake me up at 6:30')).say, "Okay, I'll wake you at 6:30 AM. The lights start coming up 10 minutes before.");
  assert.equal((await r.handle('set bedtime to 10')).say, 'Okay, night mode starts at 10 PM.');
  assert.equal((await r.handle('lights out at 11:30')).say, 'Okay, lights out at 11:30 PM.');
  assert.equal((await r.handle('turn off wake up mode')).say, 'Wake-up mode is off.');
  assert.match((await r.handle('when do you wake me')).say, /^Wake-up mode is off\. Night mode starts at 10 PM, and lights out is at 11:30 PM\./);
  assert.equal((await r.handle('set my wake up playlist to Gym Hits')).say, "Okay, I'll play gym hits for waking up.");
  const b = (await r.handle('good morning')).say;
  assert.equal(b, "Good morning, sir. It's 8 AM on Saturday. It's 28 degrees and cloudy in Chicago, with a high of 34 and a 60 percent chance of rain or snow. ANT is at $100.00, up 2.0 percent today.");
  assert.equal((await r.handle('add the news to my morning brief')).say, 'Okay, the news is in your morning brief.');
  assert.equal((await r.handle('skip the weather')).say, "Okay, I'll leave the weather out of your morning brief.");
  const b2 = (await r.handle('brief me')).say;
  assert.ok(!/degrees/.test(b2)); assert.match(b2, /In the news: Anthropic does a thing \(Benzinga\)\.$/);
  assert.match((await r.handle("what's in my morning brief")).say, /^Your morning brief has your Anthropic stock.*the news\. Left out: the weather/);
  assert.equal(await r.handle('skip this song'), null);
  assert.equal(await r.handle('play some music'), null);
  // remembered after a restart
  const again = routines({ file, now });
  assert.equal(again.settings().wake.time, '06:30'); assert.equal(again.settings().wake.on, false);
  assert.equal(again.settings().place.name, 'Chicago'); assert.equal(again.settings().wakeMusic, 'gym hits');
});

test('routines: night mode, good night wind-down and lights out on request', async () => {
  const lights = fakeLights(), music = fakeMusic(), queue = [];
  const timers = { setTimeout: (f, ms) => { queue.push({ f, ms }); return queue.length; }, clearTimeout() {}, setInterval() {}, clearInterval() {} };
  const r = routines({ file: tmp(), lights, music, timers, now: () => at(23, 15) });
  assert.match((await r.handle('night mode')).say, /^It's 11:15 PM, sir\. Night mode is on/);
  assert.equal((await r.handle('good night jarvis')).say, "Good night, sir. The lights are down low and some quiet music is on. Everything turns off in 30 minutes. I'll wake you at 7 AM.");
  assert.equal(lights.calls.at(-1).brightness, 15); assert.equal(music.calls.at(-1).to, 15);
  assert.equal(queue.at(-1).ms, 30 * 60000); queue.at(-1).f();
  assert.equal(lights.calls.at(-1).off, true); assert.equal(music.calls.at(-1).act, 'pause');
  assert.equal((await r.handle('no music at night')).say, 'Okay, "good night" just dims the lights, no music.');
  assert.equal((await r.handle('turn everything off after 10 minutes at night')).say, 'Okay, after "good night" everything turns off in 10 minutes.');
  assert.match((await r.handle('good night')).say, /^Good night, sir\. The lights are down low\. Everything turns off in 10 minutes/);
  assert.equal((await r.handle('lights out')).say, 'Lights out. Good night, sir.');
  assert.ok(r.holdsLights()); r.release(); assert.ok(!r.holdsLights());
});

test('morning routine: lights come up, your music starts, and it runs by itself once when you sit down', async () => {
  const lights = fakeLights(), music = fakeMusic();
  let now = at(8, 30);
  const r = routines({ file: tmp(), lights, music, now: () => now, waiting: async () => ['Two money ideas are waiting for you.'] });
  assert.equal(r.morningDue(5 * 3600000), true);
  assert.equal(r.morningDue(20 * 60000), false, 'only after being away a few hours');
  assert.equal((await r.handle('set my morning music to my playlist')).say, "Okay, I'll play your playlist for waking up.");
  const say = await r.goodMorning();
  assert.match(say, /^Good morning, sir\. It's 8:30 AM on Saturday\. Tell me your city once.*Two money ideas are waiting for you\.$/);
  assert.equal(lights.calls.at(-1).brightness, 100); assert.equal(lights.calls.at(-1).ms, 90000);
  assert.ok(music.calls.some(c => c.act === 'mine')); assert.equal(music.calls.at(-1).to, 30);
  assert.equal(r.morningDue(5 * 3600000), false, 'once a day');
  now = new Date(2026, 11, 20, 13, 0); assert.equal(r.morningDue(5 * 3600000), false, 'mornings only');
  assert.equal((await r.handle("don't start the morning routine by itself")).say, 'Okay, the morning routine only runs when you say "good morning".');
  now = new Date(2026, 11, 21, 8, 0); assert.equal(r.morningDue(5 * 3600000), false);
  assert.equal((await r.handle('no music in the morning')).say, 'Okay, no music in the morning. Just the lights and the brief.');
  const n = music.calls.length; await r.handle('good morning'); assert.equal(music.calls.length, n, 'no music now');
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
  const before = queue.length;
  assert.equal((await r.handle('sleep timer 20 minutes')).say, 'Okay, the music stops in 20 minutes.');
  assert.equal(queue[before].ms, 20 * 60000);
  assert.equal((await r.handle('stop the music in an hour')).say, 'Okay, the music stops in 60 minutes.');
  assert.equal((await r.handle('how long is left on the sleep timer')).say, 'The music stops in 60 minutes.');
  queue.at(-1).f(); assert.ok(music.calls.at(-1).act === 'pause'); assert.match(r.latest().say, /^Sleep timer done/);
  assert.equal((await r.handle('cancel the sleep timer')).say, "There's no sleep timer on.");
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

test('room scenes drift through their colours and hold the lights; price alerts pulse the lights green or red', async () => {
  const lights = fakeLights(), music = fakeMusic(); let tick = null, n = 0;
  const timers = { setTimeout: (f) => { f(); return ++n; }, clearTimeout: () => {}, setInterval: f => { tick = f; return ++n; }, clearInterval: () => { tick = null; } };
  const r = routines({ file: tmp(), lights, music, timers, now: () => at(20) });
  assert.match((await r.handle('aurora')).say, /^Aurora\. Greens, teals and violets.*stop the scene/);
  assert.deepEqual(lights.calls.at(-1).rgb, [0, 255, 170]); assert.equal(r.holdsLights(), true, 'the music lights leave it alone');
  tick(); tick(); assert.deepEqual(lights.calls.at(-1).rgb, [120, 60, 255]); assert.equal(lights.calls.at(-1).ms, 7000, 'slow fades');
  assert.equal(music.calls.length, 0, 'no music unless you ask');
  assert.match((await r.handle('make my room look like a fireplace with music')).say, /^Fireplace\. A warm flicker\. Playing cozy jazz music/);
  assert.deepEqual(music.calls.at(-1), { act: 'play', type: 'playlist', q: 'cozy jazz' });
  assert.match((await r.handle('next scene')).say, /^Galaxy/);
  assert.match((await r.handle('make my room cooler')).say, /^(Aurora|Ocean|Sunset|Cyberpunk|Fireplace)\./);
  assert.match((await r.handle('what scenes do you have')).say, /aurora, ocean, sunset, cyberpunk, fireplace and galaxy/);
  assert.match((await r.handle('stop the scene')).say, /^Back to normal/); assert.equal(tick, null);
  // a stock alert: green pulse, then back to how the lights were
  lights.status = () => ({ on: true, rgb: [255, 255, 255], brightness: 100 }); const before = lights.calls.length;
  r.release(); assert.equal(await r.stockFlash(true), true);
  assert.deepEqual(lights.calls.slice(before).map(c => c.rgb), [[0, 255, 90], [255, 255, 255]]);
  await r.handle('aurora'); assert.equal(await r.stockFlash(false), false, 'not over a scene');
  r.release(); assert.match((await r.handle('stop flashing the lights for stocks')).say, /won't flash/); assert.equal(await r.stockFlash(true), false);
  const night = routines({ file: tmp(), lights, timers, now: () => at(23) }); assert.equal(await night.stockFlash(true), false, 'not at night');
});
