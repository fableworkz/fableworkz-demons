import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signal, sma } from '../strategy.js';
import { newPortfolio, step, value } from '../paper.js';
import { evolve, mutate, seedVariants } from '../evolve.js';
import { Engine, initialState } from '../engine.js';

const rising = n => Array.from({ length: n }, (_, i) => 100 + i);
const falling = n => Array.from({ length: n }, (_, i) => 200 - i);

test('sma', () => {
  assert.equal(sma([1, 2, 3, 4], 2), 3.5);
  assert.equal(sma([1], 2), null);
});

test('momentum buys an uptrend and sells a downtrend', () => {
  const v = { kind: 'momentum', fast: 5, slow: 20, threshold: 0.001 };
  assert.equal(signal(v, rising(30)), 'buy');
  assert.equal(signal(v, falling(30)), 'sell');
  assert.equal(signal(v, rising(10)), 'hold'); // not enough history
});

test('mean reversion buys a sharp drop', () => {
  const v = { kind: 'meanrev', fast: 1, slow: 20, threshold: 2 };
  const flat = Array.from({ length: 25 }, (_, i) => 100 + (i % 2));
  assert.equal(signal(v, [...flat, 90]), 'buy');
  assert.equal(signal(v, [...flat, 110]), 'sell');
});

test('paper portfolio buys a slice and sells all, with costs', () => {
  const pf = newPortfolio(10000, 0);
  step(pf, 'NVDA', 'buy', 100, { symbols: 1, costBps: 0 });
  assert.equal(pf.positions.NVDA, 100);
  step(pf, 'NVDA', 'buy', 100, { symbols: 1, costBps: 0 }); // already holding: no-op
  assert.equal(pf.trades, 1);
  step(pf, 'NVDA', 'sell', 110, { symbols: 1, costBps: 0 });
  assert.equal(value(pf, {}), 11000);
  const pf2 = newPortfolio(10000, 0);
  step(pf2, 'NVDA', 'buy', 100, { symbols: 1, costBps: 50 });
  step(pf2, 'NVDA', 'sell', 100, { symbols: 1, costBps: 50 });
  assert.ok(value(pf2, {}) < 10000);
});

test('mutation stays in bounds', () => {
  for (const p of seedVariants()) for (let i = 0; i < 50; i++) {
    const c = mutate(p);
    assert.ok(c.slow >= 8 && c.slow <= 90);
    if (c.kind === 'momentum') assert.ok(c.fast >= 2 && c.fast < c.slow);
  }
});

test('evolve keeps the best and replaces the worst', () => {
  const cfg = { paperCash: 1000, minAgeMs: 0 };
  const state = initialState(cfg, 0);
  state.variants.forEach((v, i) => { state.portfolios[v.id].cash = 1000 + i * 10; });
  const best = state.variants[state.variants.length - 1].id;
  const worst = state.variants[0].id;
  const born = evolve(state, {}, 1, cfg);
  assert.equal(born.length, 4);
  assert.equal(state.variants.length, 8);
  assert.ok(state.variants.some(v => v.id === best));
  assert.ok(!state.variants.some(v => v.id === worst));
});

function fakeBroker({ open = true, closes, held = {} } = {}) {
  const orders = [];
  return {
    orders, live: false,
    isOpen: async () => open,
    closes: async () => closes,
    positions: async () => held,
    submit: async o => { orders.push(o); return { id: 'o1' }; },
  };
}

const cfg = { symbols: ['NVDA'], paperCash: 10000, maxOrderUsd: 500, maxProposalsPerDay: 3, proposalTtlMs: 300000, minAgeMs: 0, evolveEveryTicks: 1000, costBps: 0 };

test('a buy signal creates a proposal but places no order until approved', async () => {
  let t = 1_000_000;
  const broker = fakeBroker({ closes: { NVDA: rising(80) } });
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const eng = new Engine({ broker, cfg, state, now: () => t });
  await eng.tick();
  assert.equal(broker.orders.length, 0);
  const p = state.proposals.find(x => x.status === 'pending');
  assert.ok(p, 'expected a pending proposal');
  assert.equal(p.side, 'buy');
  assert.equal(p.qty, Math.floor(500 / 179));
  await eng.tick(); // no duplicate while one is pending
  assert.equal(state.proposals.filter(x => x.status === 'pending').length, 1);
  await eng.approve(p.id);
  assert.deepEqual(broker.orders, [{ symbol: 'NVDA', qty: p.qty, side: 'buy' }]);
  await assert.rejects(eng.approve(p.id)); // cannot approve twice
  assert.equal(broker.orders.length, 1);
});

test('expired and rejected proposals cannot be approved', async () => {
  let t = 1_000_000;
  const broker = fakeBroker({ closes: { NVDA: rising(80) } });
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const eng = new Engine({ broker, cfg, state, now: () => t });
  await eng.tick();
  const p = state.proposals[0];
  t += cfg.proposalTtlMs + 1;
  await assert.rejects(eng.approve(p.id), /expired/);
  t += 60000;
  await eng.tick();
  const p2 = state.proposals.find(x => x.status === 'pending');
  eng.reject(p2.id);
  await assert.rejects(eng.approve(p2.id), /rejected/);
  assert.equal(broker.orders.length, 0);
});

test('sell is proposed only for shares actually held', async () => {
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const none = fakeBroker({ closes: { NVDA: falling(80) } });
  await new Engine({ broker: none, cfg, state, now: () => 5 }).tick();
  assert.equal(state.proposals.length, 0);
  const some = fakeBroker({ closes: { NVDA: falling(80) }, held: { NVDA: 7 } });
  await new Engine({ broker: some, cfg, state, now: () => 6 }).tick();
  assert.equal(state.proposals[0].side, 'sell');
  assert.equal(state.proposals[0].qty, 7);
});

test('daily proposal cap is enforced', async () => {
  let t = 1_000_000;
  const broker = fakeBroker({ closes: { NVDA: rising(80) } });
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const eng = new Engine({ broker, cfg, state, now: () => t });
  for (let i = 0; i < 6; i++) {
    await eng.tick();
    const p = state.proposals.find(x => x.status === 'pending');
    if (p) eng.reject(p.id);
    t += 1000;
  }
  assert.equal(state.proposals.length, 3);
});

test('market closed: nothing happens', async () => {
  const broker = fakeBroker({ open: false, closes: { NVDA: rising(80) } });
  const state = initialState(cfg, 0);
  await new Engine({ broker, cfg, state, now: () => 1 }).tick();
  assert.equal(state.ticks, 0);
  assert.equal(state.proposals.length, 0);
});

test('a strategy that never trades cannot become champion', async () => {
  const { champion } = await import('../evolve.js');
  const { newPortfolio } = await import('../paper.js');
  const idle = { id: 'idle' }, active = { id: 'active' };
  const portfolios = { idle: newPortfolio(1000, 0), active: { ...newPortfolio(1000, 0), cash: 990, trades: 2 } };
  assert.equal(champion([idle, active], portfolios, {}, 1, 0, 2).id, 'active');
  assert.equal(champion([idle, active], portfolios, {}, 1, 0, 0).id, 'idle');
});

test('warm-up replays history, evolves, and never proposes trades', async () => {
  const { warmup } = await import('../warmup.js');
  const wcfg = { ...cfg, symbols: ['ANT', 'NVDA'], minAgeMs: 0, minTrades: 1 };
  const state = initialState(wcfg, Date.now());
  const history = { ANT: [], NVDA: [], OTHER: [{ t: 1, c: 5 }] };
  const day0 = Date.parse('2026-12-07T14:30:00Z');
  for (let d = 0; d < 3; d++) for (let m = 0; m < 390; m++) {
    const t = day0 + d * 86400000 + m * 60000, x = d * 390 + m;
    history.ANT.push({ t, c: 100 + 5 * Math.sin(x / 40) + x * 0.01 });
    history.NVDA.push({ t, c: 150 + 8 * Math.sin(x / 25) });
  }
  const r = warmup(state, wcfg, history);
  assert.equal(r.days, 3);
  assert.equal(r.minutes, 1170);
  assert.ok(state.variants.some(v => v.generation >= 1), 'expected evolved variants');
  assert.ok(Object.values(state.portfolios).some(p => p.trades > 0));
  assert.ok(r.champion, 'expected a champion after practice');
  assert.equal(state.proposals.length, 0);
  assert.ok(state.warmedUp && state.prices.ANT && state.prices.NVDA);
  assert.equal(state.variants.length, 8);
});

test('warm-up with no history changes nothing', async () => {
  const { warmup } = await import('../warmup.js');
  const state = initialState(cfg, 0);
  assert.deepEqual(warmup(state, cfg, {}), { days: 0, minutes: 0, champion: null });
  assert.equal(state.warmedUp, undefined);
});
