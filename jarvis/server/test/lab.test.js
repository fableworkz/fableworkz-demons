import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runLab, labSay, labLineup } from '../lab.js';
import { signal } from '../strategy.js';
import { LAB_SEEDS, NEW_SEEDS } from '../evolve.js';

const open = (d) => Date.UTC(2026, 11, d, 14, 30); // 9:30 New York in December
const day = (d, f) => Array.from({ length: 390 }, (_, m) => ({ t: open(d) + m * 60000, c: f(m) }));

test('opening range breakout: buys when an up start breaks its range high, sells by the close, one entry a day', () => {
  const orb = { id: 'o', kind: 'orb', mode: 'break', fast: 15, slow: 90, threshold: 0, eod: true };
  // day 1: rises for 15 minutes (100 to 101.4), breaks out, ends the day at 104. day 2: starts down, so no trade.
  const up = day(15, m => m < 15 ? 100 + m * 0.1 : Math.min(104, 101.4 + (m - 14) * 0.05));
  const down = day(16, m => m < 15 ? 100 - m * 0.1 : 99 + (m % 7) * 0.3);
  const r = runLab({ ANT: [...up, ...down] }, [orb], { costBps: 5 });
  const x = r.rows[0];
  assert.equal(x.roundTrips, 1, 'one trade, and none on the down-start day'); assert.equal(x.winRate, 100);
  assert.ok(x.returnPct > 2, `made money: ${x.returnPct}`);
  assert.equal(r.days, 2);
  // without the time it does nothing (it needs the day's opening minutes)
  assert.equal(signal(orb, [1, 2, 3]), 'hold');
});

test('the stop: back under the opening range sells', () => {
  const orb = { id: 'o', kind: 'orb', mode: 'candle', fast: 5, slow: 30, threshold: 0, eod: true };
  const h = day(15, m => m < 5 ? 100 + m * 0.2 : m < 20 ? 101 : 99);
  const x = runLab({ ANT: h }, [orb]).rows[0];
  assert.equal(x.roundTrips, 1); assert.equal(x.winRate, 0); assert.ok(x.returnPct < 0);
});

test('RSI(2) pullback: buys a sharp dip in an uptrend and sells the bounce', () => {
  const v = { id: 'r', kind: 'rsi2', fast: 5, slow: 50, threshold: 10, eod: true, stop: 0.02 };
  // a steady climb, a three-minute dip, then the climb again
  const h = day(15, m => 100 + m * 0.02 - (m >= 200 && m < 203 ? (m - 199) * 0.3 : 0));
  const x = runLab({ ANT: h }, [v]).rows[0];
  assert.ok(x.roundTrips >= 1); assert.equal(x.winRate, 100);
});

test('the lab: same money and costs for each, buy-and-hold to beat, honest summary', () => {
  const flat = day(15, m => 100 + (m % 2) * 0.01);
  const r = runLab({ ANT: flat }, LAB_SEEDS.map((s, i) => ({ ...s, id: 'x' + i, published: true })));
  assert.equal(r.rows.length, LAB_SEEDS.length);
  assert.ok(Math.abs(r.hold.returnPct) < 0.2, 'holding a flat stock is about even, after costs');
  for (const x of r.rows) { assert.ok('maxDD' in x && 'fees' in x && 'vsHold' in x && 'profitFactor' in x); assert.equal(x.vsHold, +(x.returnPct - r.hold.returnPct).toFixed(2)); }
  assert.match(labSay({ ...r, rows: r.rows.map(x => ({ ...x, vsHold: -1 })) }), /None of them beat simply holding/);
  assert.match(labSay({ days: 0, rows: [] }), /couldn't get past prices/);
  // the line-up: the published approaches plus the best bots
  const lu = labLineup({ variants: [{ id: 'a', kind: 'momentum', fast: 5, slow: 20, threshold: 0.001 }], portfolios: { a: { startCash: 1, cash: 1, positions: {}, trades: 3, startedAt: 0 } }, prices: {} });
  assert.equal(lu.length, LAB_SEEDS.length + 1); assert.ok(lu.slice(0, -1).every(v => v.published));
  // and the live bots get one of each published kind
  assert.ok(NEW_SEEDS.some(s => s.kind === 'orb') && NEW_SEEDS.some(s => s.kind === 'rsi2'));
});
