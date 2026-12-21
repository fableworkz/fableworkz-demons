import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBig, bigSay, bigGrid, BIG_STOCKS } from '../biglab.js';
import { signal, resample, aboveDailyAvg } from '../strategy.js';
import { runLab } from '../lab.js';

const open = d => Date.UTC(2026, 11, d, 14, 30);

test('reworked strategies: 5-minute prices, the 20-day trend check, and Connors RSI(2) on daily closes', () => {
  assert.deepEqual(resample([1, 2, 3, 4, 5, 6, 7], 3), [1, 4, 7]);
  const up = Array.from({ length: 30 }, (_, i) => 100 + i), down = up.slice().reverse();
  assert.equal(aboveDailyAvg({ daily: up }, 140), true); assert.equal(aboveDailyAvg({ daily: down }, 80), false); assert.equal(aboveDailyAvg({}, 100), false);
  // a trend bot on 5-minute prices only buys above the 20-day average
  const v = { kind: 'momentum', tf: 5, fast: 3, slow: 8, threshold: 0.001, filter: 'daily' }, rising = Array.from({ length: 60 }, (_, i) => 100 + i * 0.2);
  assert.equal(signal(v, rising, { daily: up.map(x => x / 2) }), 'buy');
  assert.equal(signal(v, rising, { daily: up.map(x => x * 3) }), 'hold', 'below its 20-day average: no buy');
  // Connors: above the 200-day average, a 2-day RSI dip, and only in the last 20 minutes of the day
  const r2 = { kind: 'rsi2', tf: 'day', fast: 5, slow: 200, threshold: 10 };
  const daily = [...Array.from({ length: 210 }, (_, i) => 50 + i * 0.5), 154, 152];
  const nearClose = open(15) + 375 * 60000, morning = open(15) + 60 * 60000;
  assert.equal(signal(r2, [150], { t: nearClose, daily }), 'buy');
  assert.equal(signal(r2, [150], { t: morning, daily }), 'hold', 'it decides near the close, like Connors');
  assert.equal(signal(r2, [170], { t: nearClose, daily }), 'sell', 'back above the 5-day average');
  assert.equal(signal(r2, [150], { t: nearClose }), 'hold', 'no daily prices: no call');
});

test('the lab gives each strategy the earlier days, so the trend checks work there too', () => {
  const bars = Array.from({ length: 390 }, (_, m) => ({ t: open(15) + m * 60000, c: m < 15 ? 100 + m * 0.1 : 101.6 + m * 0.002 }));
  const orbF = { id: 'a', kind: 'orb', mode: 'break', fast: 15, slow: 90, threshold: 0, eod: true, filter: 'daily' };
  const hi = Array.from({ length: 30 }, (_, i) => ({ t: open(1) - (30 - i) * 86400000, c: 200 })), lo = hi.map(b => ({ ...b, c: 50 }));
  assert.equal(runLab({ ANT: bars }, [orbF], { daily: { ANT: lo } }).rows[0].roundTrips, 1, 'above its 20-day average: it trades');
  assert.equal(runLab({ ANT: bars }, [orbF], { daily: { ANT: hi } }).rows[0].roundTrips, 0, 'below it: it sits out');
});

test('the big test: a year, about 20 stocks, settings picked on older data and scored on the unseen recent part', async () => {
  assert.equal(BIG_STOCKS.length, 20);
  const g = bigGrid([{ kind: 'momentum', fast: 5, slow: 20, threshold: 0.001, lessons: { x: 1 } }]);
  assert.ok(g.some(v => v.family === 'Opening range') && g.some(v => v.family === 'RSI(2) daily') && g.some(v => v.family === 'Trend') && g.some(v => v.family === 'Your bot 1'));
  // 63 trading days of a stock that drifts up, and a brand-new stock with 10 days
  let p = 100, days = [], n = 0; const bars = [];
  for (let k = 0; n < 63; k++) { const t0 = Date.UTC(2026, 0, 5, 14, 30) + k * 86400000, wd = new Date(t0).getUTCDay(); if (wd === 0 || wd === 6) continue; n++; days.push(t0);
    for (let m = 0; m < 390; m += 5) { p *= 1.00004 * (1 + ((m * 7919 + n * 104729) % 13 - 6) * 0.0002); bars.push({ t: t0 + m * 60000, c: +p.toFixed(3) }); } }
  const fresh = bars.slice(-10 * 78);
  const seen = [];
  const broker = { history: async ([s]) => { seen.push(s); return { [s]: s === 'OLD' ? bars : fresh } }, dailyBars: async () => Array.from({ length: 300 }, (_, i) => ({ t: Date.UTC(2025, 0, 1) + i * 86400000, c: 80 + i * 0.05 })) };
  const prog = [];
  const r = await runBig({ broker, symbols: ['OLD', 'NEWCO'], days: 252, liveBest: [], onProgress: (i, n2, s) => prog.push(s) });
  assert.deepEqual(r.symbols, ['OLD']); assert.deepEqual(r.skipped, ['NEWCO'], 'under about 3 months of history is left out');
  assert.deepEqual(prog, ['OLD', 'NEWCO']);
  assert.ok(r.from < r.cut && r.cut <= r.to, 'the unseen part is the most recent');
  assert.ok(r.chosen.length >= 3); for (const c of r.chosen) assert.ok(c.pick && c.test && typeof c.test.avgVsHold === 'number' && c.test.beatShare >= 0);
  assert.ok(r.orb15, 'the 15-minute opening range is reported on its own');
  assert.match(bigSay(r), /^Big test done: 1 stock, .* picked its best setting on the data before .*, then I scored that pick on the months after, which it never saw\./);
  assert.match(bigSay({ rows: [] }), /couldn't get enough past prices/);
});
