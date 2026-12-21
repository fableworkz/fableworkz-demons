// Jarvis stays quick and honest while it's busy: the big test on a second thread that can stop and carry on,
// Spotify's "slow down" respected without losing the song, and real questions not swallowed by small talk.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runBig, bigGrid } from '../biglab.js';
import { runLabOffThread } from '../labpool.js';
import { runLab } from '../lab.js';
import { spotify } from '../spotify.js';
import { smallTalk } from '../ask.js';
import { nyDay } from '../strategy.js';

const etDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
function stock(n = 63, seed = 1) {
  let p = 100, k = 0, d = 0; const bars = [];
  for (; d < n; k++) { const t0 = Date.UTC(2026, 0, 5, 14, 30) + k * 86400000, wd = new Date(t0).getUTCDay(); if (wd === 0 || wd === 6) continue; d++;
    for (let m = 0; m < 390; m += 5) { p *= 1.00004 * (1 + ((m * 7919 + d * 104729 * seed) % 13 - 6) * 0.0002); bars.push({ t: t0 + m * 60000, c: +p.toFixed(3) }); } }
  return bars;
}
const daily = async () => Array.from({ length: 300 }, (_, i) => ({ t: Date.UTC(2025, 0, 1) + i * 86400000, c: 80 + i * 0.05 }));

test('the New York date is worked out once per hour, and is the same as the slow way', () => {
  for (let t = Date.UTC(2025, 2, 8); t < Date.UTC(2025, 2, 11); t += 11 * 60000) assert.equal(nyDay(t), etDay(t));
  for (let t = Date.UTC(2025, 10, 1); t < Date.UTC(2025, 10, 4); t += 11 * 60000) assert.equal(nyDay(t), etDay(t));
});

test('a lab test on the second thread gives the same answer as on the main one', async () => {
  const bars = stock(5), grid = bigGrid([]).slice(0, 3);
  const a = runLab({ X: bars }, grid, { cash: 10000 }), b = await runLabOffThread({ X: bars }, grid, { cash: 10000 });
  assert.deepEqual(JSON.parse(JSON.stringify(b.rows.map(r => r.returnPct))), a.rows.map(r => r.returnPct));
  const ac = new AbortController(); ac.abort();
  await assert.rejects(runLabOffThread({ X: bars }, grid, {}, { signal: ac.signal }), /stopped/);
});

test('the big test saves after each stock, carries on after a restart, skips a stuck stock, and can be stopped', async () => {
  const bars = stock();
  const saves = [];
  const broker = { history: async ([s]) => s === 'STUCK' ? new Promise(() => {}) : { [s]: bars }, dailyBars: daily };
  const r1 = await runBig({ broker, symbols: ['AAA', 'STUCK', 'BBB'], stockTimeoutMs: 200, onSave: s => saves.push(JSON.parse(JSON.stringify(s))) });
  assert.deepEqual(r1.symbols, ['AAA', 'BBB']); assert.deepEqual(r1.skipped, ['STUCK'], 'a download that never comes is skipped, not waited on forever');
  assert.deepEqual(saves.map(s => s.next), [1, 2, 3]);
  // A restart after the first stock: it carries on with the second and doesn't redo the first.
  const asked = [];
  const broker2 = { history: async ([s]) => { asked.push(s); return { [s]: bars }; }, dailyBars: daily };
  const r2 = await runBig({ broker: broker2, resume: { ...saves[0], symbols: ['AAA', 'CCC'] }, onSave: () => {} });
  assert.deepEqual(asked, ['CCC']); assert.deepEqual(r2.symbols, ['AAA', 'CCC']);
  // Stopping it.
  const ac = new AbortController();
  const broker3 = { history: async ([s]) => { ac.abort(); return { [s]: bars }; }, dailyBars: daily };
  await assert.rejects(runBig({ broker: broker3, symbols: ['AAA', 'BBB'], signal: ac.signal }), /stopped/);
});

test('Spotify saying "slow down": Jarvis waits as long as asked, and the song still shows as playing', async () => {
  let t = 0, calls = 0, limit = false;
  const track = { is_playing: true, progress_ms: 10000, item: { id: 's1', name: 'Song', duration_ms: 200000, artists: [{ name: 'Artist' }], album: { name: 'A', images: [] } }, device: { name: 'PC' } };
  const fetchFn = async (url) => {
    if (/accounts\.spotify/.test(url)) return { ok: true, status: 200, json: async () => ({ access_token: 'x', refresh_token: 'r', expires_in: 3600 }) };
    calls++;
    if (limit) return { ok: false, status: 429, headers: { get: k => k === 'retry-after' ? '20' : null }, json: async () => ({}) };
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => track };
  };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => t, wait: async ms => { t += ms; } });
  const st = new URL(sp.loginUrl()).searchParams.get('state'); await sp.finish('code', st);
  const a = await sp.nowPlaying(); assert.equal(a.item.name, 'Song'); assert.ok(a.playing);
  t += 500; await sp.nowPlaying(); assert.equal(calls, 1, 'two looks within a few seconds share one request');
  limit = true; t += 5000;
  const b = await sp.nowPlaying();
  assert.ok(b.playing && b.item && b.item.name === 'Song', 'still playing, not "nothing playing"');
  assert.ok(b.progressMs > 10000, 'and the position moves on');
  const n = calls; t += 5000; await sp.nowPlaying(); assert.equal(calls, n, 'no new request while Spotify asked to wait');
  assert.match(await sp.act({ act: 'next' }), /wait \d+ seconds?/);
  assert.match(sp.statusSay(), /asked Jarvis to stop asking for \d+ seconds/);
  assert.match(await sp.act({ act: 'check' }), /stop asking/);
  limit = false; t += 20000; await sp.nowPlaying(); assert.ok(calls > n, 'asks again once the wait is over');
  assert.equal(sp.statusSay(), null);
  assert.match(await sp.act({ act: 'check' }), /^Spotify is working\. Playing Song on PC\./);
});

test('"check Spotify" is understood', async () => {
  const { parseMusic } = await import('../spotify.js');
  for (const q of ['check spotify', 'is spotify working', "why can't you see my playlists", 'check the music player']) assert.deepEqual(parseMusic(q), { act: 'check' }, q);
});

test('a real question after a greeting goes to the AI, not a canned line', () => {
  assert.equal(smallTalk('Hey whats up claude, what else should I add to my jarvis in your opinion?'), null);
  assert.ok(smallTalk('hey whats up'));
  assert.ok(smallTalk('how are you'));
});

test('while Spotify waits, Windows says what is playing and pause/skip go through Windows; reads stay under 40 a minute', async () => {
  let t = 0, calls = 0, limit = true;
  const fetchFn = async (url) => {
    if (/accounts\.spotify/.test(url)) return { ok: true, status: 200, json: async () => ({ access_token: 'x', refresh_token: 'r', expires_in: 3600 }) };
    calls++;
    if (limit) return { ok: false, status: 429, headers: { get: k => k === 'retry-after' ? '16320' : null }, json: async () => ({}) };
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ items: [] }) };
  };
  const did = [];
  const media = { now: async () => ({ connected: true, fromWindows: true, playing: true, progressMs: 5000, durationMs: 180000, at: t, device: 'Spotify app', item: { id: 'win:a', name: 'Windows Song', artists: 'Someone', art: null } }), act: async a => (did.push(a), true), artFile: () => null };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => t, wait: async ms => { t += ms; }, media });
  const st = new URL(sp.loginUrl()).searchParams.get('state'); await sp.finish('code', st);
  const a = await sp.nowPlaying();
  assert.equal(a.item.name, 'Windows Song'); assert.ok(a.viaWindows && a.limited > 16000);
  assert.equal(await sp.act({ act: 'next' }), 'Skipped.'); assert.deepEqual(did, ['next']);
  assert.match(sp.statusSay(), /about 5 hours.*reads the song from Windows/);
  // The budget: a burst of reads (the quiz, the screen, the lights) can't go past 40 in a minute.
  limit = false; t += 16320 * 1000 + 1;
  calls = 0; for (let i = 0; i < 60; i++) { await sp.playlists(); }
  assert.ok(calls <= 40, `${calls} reads in a minute`);
});

test('the self-check says in one line what is broken', async () => {
  const { createApp } = await import('../app.js');
  const engine = { summary: () => ({ leaderboard: [], prices: { ANT: 1 }, priceAt: { ANT: Date.now() - 40 * 60000 }, marketOpen: true }), state: {} };
  const music = { ready: () => true, statusSay: () => 'Spotify asked Jarvis to stop asking for about 4 hours, because it asked too often. Until then the player reads the song from Windows.' };
  const lights = { health: () => ({ ok: false, error: 'not_found' }) };
  const server = createApp({ engine, root: '.', music, lights }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const j = await (await fetch(`http://127.0.0.1:${server.address().port}/api/selfcheck?voice=1`)).json();
  server.close();
  assert.equal(j.ok, false);
  assert.match(j.say, /^Self-check: voice works, but Spotify asked me to stop asking for about 4 hours, because it asked too often; I can't find the lights \(check .*\); stock prices are 40 minutes old\.$/);
});

test('the weekly scoreboard: who is ahead of holding, and who is worth trusting', async () => {
  const { weeklyBoard } = await import('../scorecard.js');
  const sc = { judged: 3, rows: [
    { id: 'a', kindName: 'RSI(2) dip', desc: 'Connors RSI(2) on daily prices: above the 200-day average', beat: 2.1, trades: 24 },
    { id: 'b', kindName: 'Trend', desc: 'trend on 5-minute prices', beat: 0.4, trades: 30 },
    { id: 'c', kindName: 'Opening range', desc: 'first 15 minutes', beat: -1.5, trades: 12 },
    { id: 'd', kindName: 'MACD', desc: 'x', beat: null, trades: 1, early: true } ] };
  const hist = [{ beats: { a: 1, b: -0.2 } }, { beats: { a: 0.5, b: 0.1 } }];
  const r = weeklyBoard(sc, hist);
  assert.match(r.say, /^Weekly bot scoreboard: 2 of 3 practice bots are ahead of just holding the S&P 500 since they started\. Ahead: RSI\(2\) dip \(Connors RSI\(2\) on daily prices\), 2\.1 points, 3 weeks running; Trend \(trend on 5-minute prices\), 0\.4 points, 2 weeks running\. Worth trusting: RSI\(2\) dip/);
  assert.deepEqual(r.entry.beats, { a: 2.1, b: 0.4, c: -1.5 });
  assert.match(weeklyBoard(sc, []).say, /None is worth trusting yet/);
});
