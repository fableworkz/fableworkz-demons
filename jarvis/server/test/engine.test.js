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
    if (c.kind === "orb") assert.ok(c.fast >= 3 && c.fast <= 45 && c.slow > c.fast && c.slow <= 180); else if (c.kind === "rsi2") assert.ok(c.slow >= 60 && c.slow <= 240 && c.fast >= 3 && c.threshold >= 3 && c.threshold <= 25); else assert.ok(c.slow >= 8 && c.slow <= 90);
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
  assert.equal(born.length, 7);
  assert.equal(state.variants.length, 14);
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
  assert.equal(state.variants.length, 14);
});

test('warm-up with no history changes nothing', async () => {
  const { warmup } = await import('../warmup.js');
  const state = initialState(cfg, 0);
  assert.deepEqual(warmup(state, cfg, {}), { days: 0, minutes: 0, champion: null });
  assert.equal(state.warmedUp, undefined);
});

test('new kinds of bots give real signals, and each has its own stop-loss and take-profit', async () => {
  const { signal, rsi, ema, describe } = await import('../strategy.js');
  const up = Array.from({ length: 80 }, (_, i) => 100 + i), down = up.slice().reverse();
  assert.ok(rsi(up, 14) > 90 && rsi(down, 14) < 10);
  assert.ok(Math.abs(ema(Array(30).fill(5), 10) - 5) < 1e-9);
  assert.equal(signal({ kind: 'rsi', slow: 14, threshold: 20 }, down), 'buy', 'sold too hard');
  assert.equal(signal({ kind: 'rsi', slow: 14, threshold: 20 }, up), 'sell', 'bought too hard');
  const flatThenPop = [...Array(40).fill(100), 103];
  assert.equal(signal({ kind: 'breakout', fast: 10, slow: 30, threshold: 0.001 }, flatThenPop), 'buy');
  assert.equal(signal({ kind: 'breakout', fast: 10, slow: 30, threshold: 0.001 }, [...Array(40).fill(100), 97]), 'sell');
  const bend = [...Array.from({ length: 60 }, (_, i) => 100 - i * 0.2), ...Array.from({ length: 15 }, (_, i) => 88 + i * 0.8)];
  assert.equal(signal({ kind: 'macd', fast: 12, slow: 26, threshold: 0.0002 }, bend), 'buy', 'turning up');
  assert.match(describe({ kind: 'rsi', slow: 14, threshold: 20, stop: 0.02, take: 0.03 }), /RSI 14 bars, buys under 30, sells over 70, stop-loss 2\.0%, take profit at 3\.0%/);
  for (const k of ['rsi', 'breakout', 'macd']) { const s = seedVariants().find(v => v.kind === k); for (let i = 0; i < 30; i++) { const c = mutate(s); assert.ok(c.stop >= 0.005 && c.stop <= 0.06 && c.take >= 0.01 && c.take <= 0.12, k); } }
});

test('a stop-loss or take-profit sells even when the signal says hold, and wins and losses are counted', async () => {
  const { trade } = await import('../learn.js');
  const { newPortfolio } = await import('../paper.js');
  const v = { id: 'x', kind: 'rsi', stop: 0.02, take: 0.04, lessons: {} };
  const pf = newPortfolio(1000, 0), closes = Array(40).fill(100), opts = { symbols: 1, costBps: 0, gate: () => false };
  pf.positions.ANT = 5; pf.cash = 500; pf.entries = { ANT: { price: 100, key: 'flat/calm/midday' } };
  assert.equal(trade(pf, v, 'ANT', 'hold', 98.5, closes, 0, opts), 'none', 'down 1.5%: still in');
  assert.equal(trade(pf, v, 'ANT', 'hold', 97.9, closes, 0, opts), 'sold', 'down 2.1%: the stop-loss sells, even though the news says hold');
  assert.equal(pf.stops, 1); assert.equal(pf.losses, 1);
  pf.positions.ANT = 5; pf.entries = { ANT: { price: 100, key: 'k' } };
  assert.equal(trade(pf, v, 'ANT', 'hold', 104.5, closes, 0, opts), 'sold'); assert.equal(pf.takes, 1); assert.equal(pf.wins, 1);
});

test('ranked by steady results: a bot that fell hard ranks below a steadier one with a bit less return', async () => {
  const { score } = await import('../evolve.js');
  assert.ok(score(3, 0.01) > score(4, 0.06));
  const { track, newPortfolio } = await import('../paper.js');
  const pf = newPortfolio(1000, 0); pf.positions.A = 10; pf.cash = 0;
  track(pf, { A: 100 }); track(pf, { A: 80 }); track(pf, { A: 110 });
  assert.equal(Math.round(pf.maxDD * 100), 20); assert.equal(pf.peak, 1100);
});

test('the committee acts only when most of the best bots agree', async () => {
  const { committeeVote } = await import('../committee.js');
  const up = Array.from({ length: 80 }, (_, i) => 100 + i);
  const buyers = [{ kind: 'momentum', fast: 5, slow: 20, threshold: 0.001 }, { kind: 'momentum', fast: 3, slow: 15, threshold: 0.0005 }, { kind: 'momentum', fast: 10, slow: 30, threshold: 0.002 }];
  const sellers = [{ kind: 'rsi', slow: 14, threshold: 20 }, { kind: 'meanrev', slow: 20, threshold: 1 }];
  assert.equal(committeeVote([...buyers, ...sellers], up).sig, 'buy', 'the 3 best say buy');
  assert.equal(committeeVote([...sellers, ...buyers], up).sig, 'hold', 'split down the middle: no trade');
});

test('an old population gets the new kinds and the committee, and the committee trades on practice money only', async () => {
  const cfg = { symbols: ['ANT'], paperCash: 1000, minAgeMs: 0, minTrades: 0, costBps: 0, evolveEveryTicks: 999, proposalTtlMs: 1e9 };
  const old = initialState(cfg, 0);
  old.variants = old.variants.filter(v => ['momentum', 'meanrev'].includes(v.kind));
  const up = Array.from({ length: 80 }, (_, i) => 100 + i);
  const orders = [];
  const broker = { live: false, isOpen: async () => true, closes: async () => ({ ANT: up }), positions: async () => ({}), submit: async o => { orders.push(o); return {}; } };
  const eng = new Engine({ broker, cfg, state: old, now: () => 1000 });
  assert.ok(['rsi', 'breakout', 'macd'].every(k => old.variants.some(v => v.kind === k)));
  await eng.tick();
  const sum = eng.summary();
  assert.ok(sum.committee && sum.committee.votes.ANT);
  assert.ok(sum.leaderboard.every(r => 'winRate' in r && 'maxDD' in r && r.kindName));
  assert.equal(orders.length, 0, 'nothing reached a broker');
});

test('after hours, each practice session uses a different mix of stocks and a different stretch of past weeks', async () => {
  const cfg = { symbols: ['ANT', 'NVDA'], paperCash: 1000, minAgeMs: 0, costBps: 1, trainStocks: 8, trainDays: 2, trainEveryMin: 60 };
  const state = initialState(cfg, 0); state.prices = {};
  const asked = [];
  const day0 = Date.UTC(2026, 11, 14, 14, 30);
  const broker = { live: false, isOpen: async () => false, history: async (syms, days, opt) => { asked.push({ syms, backDays: opt.backDays }); return Object.fromEntries(syms.map(s => [s, Array.from({ length: 300 }, (_, m) => ({ t: day0 + m * 60000, c: 100 + Math.sin(m / 9) }))])); }, positions: async () => ({}) };
  let t = Date.UTC(2026, 11, 19, 23);
  const eng = new Engine({ broker, cfg, state, now: () => t });
  for (let i = 0; i < 3; i++) { await eng.maybeTrainNight(t); t += 61 * 60000; }
  assert.equal(asked.length, 3, 'about every hour while closed');
  assert.ok(asked.every(a => a.syms.length === 8 && a.syms.includes('ANT') && a.syms.includes('NVDA')));
  assert.notDeepEqual(asked[0].syms, asked[1].syms, 'a different mix each time');
  assert.notEqual(asked[0].backDays, asked[1].backDays, 'a different stretch of past weeks');
  assert.equal(eng.summary().practice.sessions, 3);
});

test('practice keeps going through a whole weekend, not just the first 16 hours', async () => {
  const cfg = { symbols: ['ANT'], paperCash: 1000, minAgeMs: 0, costBps: 1, trainStocks: 2, trainDays: 1, trainEveryMin: 60 };
  const state = initialState(cfg, 0); state.prices = {};
  let calls = 0;
  const day0 = Date.UTC(2026, 11, 14, 14, 30);
  const broker = { live: false, isOpen: async () => false, history: async syms => { calls++; return Object.fromEntries(syms.map(s => [s, Array.from({ length: 120 }, (_, m) => ({ t: day0 + m * 60000, c: 100 + Math.sin(m / 9) }))])); }, positions: async () => ({}) };
  let t = Date.UTC(2026, 11, 19, 22);
  const eng = new Engine({ broker, cfg, state, now: () => t });
  for (let i = 0; i < 30; i++) { await eng.maybeTrainNight(t); t += 61 * 60000; }
  assert.equal(calls, 30);
});
