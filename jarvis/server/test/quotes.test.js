import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alpaca } from '../broker.js';
import { Engine } from '../engine.js';
import { answer } from '../ask.js';

const realFetch = globalThis.fetch;
const reply = body => async url => { reply.url = String(url); return { ok: true, status: 200, text: async () => JSON.stringify(body) }; };

test('snapshots: latest trade with its time, real open, last close (pre-market uses the last session close)', async () => {
  globalThis.fetch = reply({
    ANT: { latestTrade: { p: 431.5, t: '2026-12-21T13:20:00Z' }, dailyBar: { t: '2026-12-18T05:00:00Z', o: 410, c: 420 }, prevDailyBar: { t: '2026-12-17T05:00:00Z', c: 400 } },
    SPY: { latestTrade: { p: 601, t: '2026-12-21T15:00:00Z' }, dailyBar: { t: '2026-12-21T05:00:00Z', o: 598, c: 601 }, prevDailyBar: { t: '2026-12-18T05:00:00Z', c: 595 } },
  });
  try {
    const s = await alpaca({ keyId: 'k', secret: 's' }).snapshots(['ANT', 'SPY']);
    assert.match(reply.url, /\/v2\/stocks\/snapshots\?symbols=ANT%2CSPY&feed=iex/);
    assert.deepEqual(s.ANT, { price: 431.5, at: Date.parse('2026-12-21T13:20:00Z'), open: 410, openDay: '2026-12-18', prevClose: 420 });
    assert.deepEqual(s.SPY, { price: 601, at: Date.parse('2026-12-21T15:00:00Z'), open: 598, openDay: '2026-12-21', prevClose: 595 });
  } finally { globalThis.fetch = realFetch; }
});

test('closed market: prices still refresh (every 10 minutes), with their time and last close', async () => {
  const mon = Date.parse('2026-12-21T13:20:00Z'); // 7:20 AM Chicago, before the open
  let t = mon, calls = 0;
  const broker = { isOpen: async () => false, snapshots: async syms => { calls++; return Object.fromEntries(syms.map(x => [x, { price: x === 'ANT' ? 431.5 : 600, at: t - 60000, open: 410, openDay: '2026-12-18', prevClose: 420 }])); } };
  const state = { prices: { ANT: 300 }, watchlist: [], log: [], updates: [], proposals: [], variants: [], portfolios: {}, marketOpen: false };
  const e = new Engine({ broker, cfg: { symbols: ['ANT'] }, state, now: () => t });
  e.maybeTrainNight = async () => {}; e.benchRefresh = async () => {};
  await e.tick();
  assert.equal(state.prices.ANT, 431.5, 'not the old price from the last time Jarvis ran');
  assert.equal(state.priceAt.ANT, mon - 60000); assert.equal(state.prevClose.ANT, 420);
  t += 5 * 60000; await e.tick(); assert.equal(calls, 1, 'no more than every 10 minutes while closed');
  t += 6 * 60000; await e.tick(); assert.equal(calls, 2);
});

test('an old price says when it is from, and the move is from the last close before the open', () => {
  const at = Date.now() - 3 * 86400000;
  const s = { symbols: ['ANT'], prices: { ANT: 441 }, dayOpen: {}, prevClose: { ANT: 420 }, priceAt: { ANT: at }, marketOpen: false, leaderboard: [], log: [] };
  const a = answer('what is ANT at', s);
  assert.match(a, /ANT is at \$441\.00 \(last trade \w+day/);
  assert.match(a, /up 5\.0 percent from the last close/);
  const live = answer('what is ANT at', { ...s, priceAt: { ANT: Date.now() - 60000 }, dayOpen: { ANT: 430 } });
  assert.doesNotMatch(live, /last trade/); assert.match(live, /since this morning/);
});
