import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, initialState } from '../engine.js';
import { rebalance, mutate, evolve, KIND_CAP } from '../evolve.js';
import { labLineup } from '../lab.js';
import { newPortfolio } from '../paper.js';

const cfg = { symbols: ['ANT', 'NVDA'], paperCash: 10000, costBps: 5, minAgeMs: 0, minTrades: 0 };
const mom = (i, extra = {}) => ({ id: 'm' + i, kind: 'momentum', fast: 4, slow: 12, threshold: 0.0006, generation: 3, ...extra });

test('a line-up taken over by one kind is rebalanced, and momentum trades less often', () => {
  const state = { variants: Array.from({ length: 12 }, (_, i) => mom(i)), portfolios: {}, prices: {} };
  for (const v of state.variants) state.portfolios[v.id] = newPortfolio(10000, 0);
  const joined = rebalance(state, 10000, 1);
  const n = state.variants.filter(v => v.kind === 'momentum').length;
  assert.ok(n <= Math.floor(12 * KIND_CAP), `momentum now ${n}`); assert.equal(state.variants.length, 12); assert.equal(joined.length, 12 - n);
  assert.ok(state.variants.some(v => v.kind === 'orb'));
  for (const v of state.variants.filter(v => v.kind === 'momentum')) { assert.ok(v.threshold >= 0.001 && v.slow >= 20 && v.fast >= 3); }
  for (let i = 0; i < 50; i++) { const c = mutate(mom(0, { slow: 25, threshold: 0.002 })); assert.ok(c.threshold >= 0.001 && c.slow >= 20); }
});

test('evolution keeps any one kind under the cap', () => {
  const state = initialState(cfg, 0); state.variants = Array.from({ length: 12 }, (_, i) => mom(i, { slow: 30, threshold: 0.002 }));
  state.portfolios = Object.fromEntries(state.variants.map((v, i) => [v.id, { ...newPortfolio(1000, 0), cash: 1000 + i, trades: 3 }]));
  evolve(state, {}, 1, { ...cfg, paperCash: 1000 }, () => 0.5);
  const n = state.variants.filter(v => v.kind === 'momentum').length;
  assert.ok(n <= Math.max(Math.floor(12 * KIND_CAP), 6), `momentum after evolve ${n}`);
});

test('the lab winner joins the live bots, and the lab tries settings near it next time', async () => {
  const state = initialState(cfg, 0); state.retuned = 1;
  const e = new Engine({ broker: {}, cfg, state, now: () => 1000 });
  const before = state.variants.length;
  const win = { kind: 'orb', mode: 'break', fast: 15, slow: 90, threshold: 0, eod: true };
  const got = e.adopt({ rows: [{ published: true, roundTrips: 13, vsHold: 4.7, variant: { ...win, id: 'lab-x', published: true } }, { published: true, roundTrips: 3, vsHold: 9, variant: { kind: 'orb', fast: 5, slow: 30 } }] }, 1000);
  assert.equal(got.length, 0, 'already running those exact settings');
  const got2 = e.adopt({ rows: [{ published: true, roundTrips: 10, vsHold: 2, variant: { ...win, fast: 20, id: 'lab-y', published: true } }] }, 2000);
  assert.equal(got2.length, 1); assert.equal(state.variants.length, before, 'it takes the weakest bot\'s place');
  const v = state.variants.find(x => x.fromLab); assert.equal(v.fast, 20); assert.ok(!v.published && !('id' in { ...v, id: undefined } && v.id === 'lab-y'));
  state.lab = { best: { ...win, fast: 20 } };
  const lu = labLineup(state, 5, () => 0.6);
  assert.equal(lu.filter(x => x.tuned).length, 2, 'two nearby settings of the winner'); assert.ok(lu.filter(x => x.tuned).every(x => x.kind === 'orb'));
});

test('why the bots are not buying, in plain words', () => {
  const state = initialState(cfg, 0); state.retuned = 1; state.marketOpen = true;
  const now = Date.parse('2026-12-21T16:00:00Z');
  const e = new Engine({ broker: {}, cfg, state, now: () => now, analysts: { view: () => ({ score: -0.5 }) } });
  const [a, b] = state.variants;
  state.portfolios[a.id].why = { day: '2026-12-21', wanted: 3, bought: 0, lesson: 3, analysts: 0, holding: 0, noMoney: 0, cooldown: 0 };
  state.portfolios[b.id].why = { day: '2026-12-21', wanted: 2, bought: 0, lesson: 0, analysts: 2, holding: 0, noMoney: 0, cooldown: 0 };
  const say = e.whyNoBuys(now);
  assert.match(say, /^Of my \d+ practice bots today: /);
  assert.match(say, /1 wanted to buy but skipped setups they learned lose money/);
  assert.match(say, /1 wanted to buy but the news and analyst check said no/);
  assert.match(say, /haven't seen their buy signal yet/);
  assert.match(say, /blocks new buys of ANT and NVDA/);
  state.marketOpen = false; assert.match(e.whyNoBuys(now), /market is closed/);
});
