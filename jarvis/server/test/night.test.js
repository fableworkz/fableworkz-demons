import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nightTrain, nightLine } from '../night.js';
import { Engine, initialState } from '../engine.js';

// Ten "days" of minute prices that zig-zag, so some strategies win and some lose.
function hist(syms, days = 10) {
  const out = {}; const day0 = Date.UTC(2026, 11, 1, 14, 30);
  for (const [k, s] of syms.entries()) {
    out[s] = [];
    for (let d = 0; d < days; d++) for (let m = 0; m < 390; m += 2) {
      const t = day0 + d * 86400000 + m * 60000;
      out[s].push({ t, c: 100 + k * 10 + 6 * Math.sin((d * 390 + m) / (40 + k * 7)) + d * 0.3 });
    }
  }
  return out;
}
const cfg = { symbols: ['NVDA'], paperCash: 10000, costBps: 5, minAgeMs: 0, minTrades: 0 };

test('practice on past prices leaves the live practice money alone and reports what it learned', () => {
  const state = initialState(cfg, 0);
  const ids = state.variants.map(v => v.id);
  for (const id of ids) state.portfolios[id].positions = { NVDA: 3 }; // live holdings
  let seed = 1; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const r = nightTrain(state, cfg, hist(['NVDA', 'AMD']), 1e12, { rand, margin: -100 });
  assert.equal(r.tested, ids.length + 6 + 2, "plus two fresh random strategies");
  assert.equal(r.days, 10); assert.equal(r.symbols, 2);
  assert.ok(r.swapped.length <= 2);
  assert.equal(state.variants.length, ids.length, 'same number of strategies');
  for (const v of state.variants) assert.ok(state.portfolios[v.id], 'every strategy has a portfolio');
  for (const id of ids) if (state.variants.some(v => v.id === id)) assert.deepEqual(state.portfolios[id].positions, { NVDA: 3 }, 'live holdings untouched');
  assert.match(nightLine(r), /replayed the last 10 trading days of 2 stocks and tested \d+ strategies/);
});

test('no copy is swapped in unless it clearly did better', () => {
  const state = initialState(cfg, 0);
  const r = nightTrain(state, cfg, hist(['NVDA']), 1e12, { margin: 1000 });
  assert.equal(r.swapped.length, 0);
});

test('after the close the wrap-up says what the bots practiced, and nothing is ordered', async () => {
  let open = true, t = 1_000_000; const orders = [];
  const prices = Array.from({ length: 80 }, (_, i) => 100 + i);
  const broker = { live: false, isOpen: async () => open, closes: async s => Object.fromEntries(s.map(x => [x, prices])), positions: async () => ({}), submit: async o => { orders.push(o); return {}; },
    history: async s => hist(s), account: async () => ({ equity: 100000, lastEquity: 100000 }) };
  const state = initialState(cfg, 0);
  const eng = new Engine({ broker, cfg: { ...cfg, maxProposalsPerDay: 3, proposalTtlMs: 300000, evolveEveryTicks: 1000, maxOrderUsd: 500 }, state, now: () => t });
  await eng.tick(); open = false; t += 60000; await eng.tick();
  const w = eng.summary().updates.find(u => u.kind === 'wrap');
  assert.match(w.text, /After the close, the bots replayed the last 10 trading days/);
  assert.equal(orders.length, 0);
  // more practice overnight, then a morning note at the open
  t += 2 * 3600000 + 1; await eng.tick();
  assert.equal(state.night.sessions, 2);
  open = true; t += 3600000; await eng.tick();
  assert.match(eng.summary().updates.at(-1).text, /Overnight the practice bots ran 2 practice sessions/);
});
