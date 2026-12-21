import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { routines } from '../routines.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jsu-')), 'r.json');
const fakeLights = () => { const calls = []; return { calls, fade: async a => { calls.push(a); return { ok: true }; } }; };
const fakeMusic = (playing = false) => { const calls = []; return { calls, ready: () => true, nowPlaying: async () => ({ playing }), act: async a => { calls.push(a); return 'ok'; } }; };

test('startup routine: lights up, your playlist, and what matters today, at most every 3 hours', async () => {
  let t = new Date(2026, 11, 22, 11, 0);
  const day = new Date(t); day.setHours(0, 0, 0, 0);
  const engine = {
    summary: () => ({ marketOpen: true, symbols: ['ANT', 'NVDA'], prices: { ANT: 420, NVDA: 180 }, dayOpen: { ANT: 400, NVDA: 185 },
      updates: [{ kind: 'pricealert', t: day.getTime() + 3600000, text: 'Anthropic jumped 4.2% in the last hour, to $418.00. Just so you know; it\'s not a sign to buy or sell.' }] }),
    state: {},
  };
  const analysts = { view: s => ({ ANT: { name: 'Anthropic' }, NVDA: { name: 'NVIDIA' } })[s] };
  const lights = fakeLights(), music = fakeMusic();
  const r = routines({ file: tmp(), lights, music, engine, analysts, now: () => t, waiting: async () => ['NVIDIA reports earnings on Thursday.', 'Gig money so far: $0 of your $100 goal.'] });
  assert.equal(r.startupDue(0, true), true, 'when Jarvis starts');
  const s1 = await r.startup({ starting: true });
  assert.equal(s1.say, 'Systems online. Welcome back, sir. Starting your playlist. Anthropic is up 5.0% today, NVIDIA is down 2.7% today. Alert today: Anthropic jumped 4.2% in the last hour, to $418.00. NVIDIA reports earnings on Thursday.');
  assert.deepEqual(music.calls[0], { act: 'mine', app: true }, 'your own playlist'); assert.equal(lights.calls[0].brightness, 100);
  assert.equal(r.startupDue(2 * 3600000), false, 'not again within 3 hours');
  t = new Date(2026, 11, 22, 14, 30);
  assert.equal(r.startupDue(30 * 60000), false, 'a short break is just a hello'); assert.equal(r.startupDue(90 * 60000), true, 'back after an hour or more');
  // quiet hours: the hello and the news, no lights or music
  t = new Date(2026, 11, 22, 23, 30); const l2 = fakeLights(), m2 = fakeMusic();
  const q = routines({ file: tmp(), lights: l2, music: m2, engine: { summary: () => ({ marketOpen: false, symbols: [], updates: [] }), state: {} }, now: () => t });
  assert.equal((await q.startup({ starting: true })).say, 'Welcome back, sir. Nothing needs you right now.'); assert.equal(l2.calls.length + m2.calls.length, 0);
  // music already playing is left alone; turning it off and on by voice
  t = new Date(2026, 11, 23, 12, 0); const m3 = fakeMusic(true);
  const r3 = routines({ file: tmp(), lights: fakeLights(), music: m3, engine: { summary: () => ({ marketOpen: false, symbols: [], updates: [] }), state: {} }, now: () => t });
  assert.doesNotMatch((await r3.startup({})).say, /Starting your playlist/); assert.equal(m3.calls.length, 0);
  assert.match((await r3.handle('turn off the startup routine')).say, /^Okay, no startup routine/); assert.equal(r3.startupDue(0, true), false);
  assert.match((await r3.handle('turn on the startup routine')).say, /^Okay\. When you start Jarvis/);
  assert.match((await r3.handle('no music on startup')).say, /won't start music/);
  assert.match((await r3.handle('run the startup routine')).say, /^Welcome back, sir/);
});
