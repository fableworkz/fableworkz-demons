// Your first real big test (Dec 21, 2026): RSI(2) on daily prices beat holding on the unseen months; the opening
// range fell behind. The live practice bots lean on the winner and keep just one opening-range bot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../engine.js';
import { newPortfolio } from '../paper.js';
import { bigGrid } from '../biglab.js';

const cfg = { symbols: ['ANT', 'NVDA'], paperCash: 10000, costBps: 5, minAgeMs: 0, minTrades: 0 };
const line = (vsHold, beat = 50, trades = 60) => ({ stocks: 20, avgReturn: vsHold, avgHold: 0, avgVsHold: vsHold, beatShare: beat, trades, winRate: 55, avgMaxDD: 3, fees: 10 });
function bigResult() {
  // The rows as the big test saved them before it kept each setting (ids only): g0-g6 opening range, g7-g8 RSI(2), g9-g10 trend.
  const g = bigGrid([]);
  const test = { g0: -2.5, g1: -1.2, g2: -3, g3: -2, g4: -2.8, g5: -1.9, g6: -2.2, g7: 1.6, g8: 0.6, g9: -0.4, g10: -1.1 };
  const rows = g.map(v => ({ id: v.id, family: v.family, name: v.id, pick: line(0.5), test: line(test[v.id], test[v.id] > 0 ? 55 : 35) }));
  return { at: 5000, symbols: Array(20).fill('X'), rows, chosen: [
    { family: 'RSI(2) daily', name: 'Connors RSI(2) under 5', pick: line(1), test: line(1.6, 50, 128) },
    { family: 'Your bot 1', name: 'x', pick: line(0.2), test: line(0.3, 55) },
    { family: 'Trend', name: 'y', pick: line(0.1), test: line(-0.4, 45) },
    { family: 'Opening range', name: 'z', pick: line(0.3), test: line(-1.2, 40) },
  ] };
}
function population() {
  const v = [];
  for (let i = 0; i < 5; i++) v.push({ id: 'm' + i, kind: 'momentum', fast: 4, slow: 20 + i, threshold: 0.001 });
  v.push({ id: 't1', kind: 'momentum', tf: 5, fast: 6, slow: 24, threshold: 0.003, eod: true, filter: 'daily' });
  v.push({ id: 'r1', kind: 'rsi2', tf: 'day', fast: 5, slow: 200, threshold: 10 }, { id: 'r2', kind: 'rsi2', tf: 'day', fast: 5, slow: 200, threshold: 10 });
  v.push({ id: 'o1', kind: 'orb', mode: 'break', fast: 15, slow: 90, threshold: 0, eod: true }, { id: 'o2', kind: 'orb', mode: 'break', fast: 5, slow: 90, threshold: 0, eod: true, filter: 'daily' }, { id: 'o3', kind: 'orb', mode: 'candle', fast: 5, slow: 30, threshold: 0, eod: true, filter: 'daily' });
  v.push({ id: 'k1', kind: 'rsi', fast: 1, slow: 14, threshold: 20 }, { id: 'b1', kind: 'breakout', fast: 10, slow: 30, threshold: 0.001 }, { id: 'c1', kind: 'macd', fast: 12, slow: 26, threshold: 0.0002 });
  const portfolios = Object.fromEntries(v.map((x, i) => [x.id, { ...newPortfolio(10000, 0), cash: 10000 + (x.id === 'o2' ? 50 : i) }]));
  return { variants: v, portfolios, prices: {}, proposals: [], log: [], retuned: 1, retuned2: 1 };
}

test('the big test winner gets more bots, and the opening range keeps only its best one', () => {
  const state = population(), e = new Engine({ broker: {}, cfg, state, now: () => 10000 });
  const before = state.variants.length;
  const say = e.tuneFromBig(bigResult(), 10000);
  assert.equal(state.variants.length, before, 'same number of bots');
  const orb = state.variants.filter(v => v.kind === 'orb');
  assert.equal(orb.length, 1); assert.equal(orb[0].id, 'o2', 'the best live opening-range bot stays');
  const rsi2 = state.variants.filter(v => v.kind === 'rsi2');
  assert.ok(rsi2.some(v => v.threshold === 5 && v.tf === 'day'), 'the winning setting (under 5) joins');
  assert.ok(rsi2.length >= 3 && rsi2.length <= Math.floor(14 * 0.4));
  assert.ok(state.variants.some(v => v.id === 't1'), 'one trend bot stays to keep being watched');
  for (const v of state.variants) assert.ok(state.portfolios[v.id], 'every bot has its pretend money');
  assert.match(say, /^Tuned the practice bots from the big test: added \d bots? \(.*RSI\(2\).*\); cut opening range from 3 bots to 1/);
  assert.equal(state.bigTunedAt, 5000);
  // Only once per big test: starting again with the same results changes nothing.
  const n = JSON.stringify(state.variants.map(v => v.id));
  new Engine({ broker: {}, cfg, state, now: () => 20000 });
  assert.equal(JSON.stringify(state.variants.map(v => v.id)), n);
});

test('a big test from before this version is used once when Jarvis starts', () => {
  const state = population(); state.labBig = bigResult();
  new Engine({ broker: {}, cfg, state, now: () => 10000 });
  assert.equal(state.variants.filter(v => v.kind === 'orb').length, 1);
  assert.equal(state.bigTunedAt, 5000);
});
