import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { holdingsStore, buildHistory, holdAdvice } from '../holdings.js';

const day = d => Date.parse(d + 'T15:00:00Z');
const bar = (d, c) => ({ t: Date.parse(d + 'T05:00:00Z'), c });

test('value over time, from your first buy, and the same money in the S&P 500', () => {
  const journal = [{ t: day('2026-12-15'), sym: 'ANT', act: 'buy', dollars: 100, shares: null, price: null }, { t: day('2026-12-17'), sym: 'ANT', act: 'buy', shares: 1, dollars: null, price: 120 }];
  const bars = { ANT: [bar('2026-12-12', 90), bar('2026-12-15', 100), bar('2026-12-16', 110), bar('2026-12-17', 120)], SPY: [bar('2026-12-15', 500), bar('2026-12-16', 505), bar('2026-12-17', 510)] };
  const h = buildHistory(journal, bars, { ANT: 132, SPY: 520 }, day('2026-12-18'));
  assert.deepEqual(h.points.map(p => p.d), ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'], 'starts on the first buy, today included');
  assert.deepEqual(h.points.map(p => p.worth), [100, 110, 240, 264]);
  assert.deepEqual(h.points.map(p => p.invested), [100, 100, 220, 220]);
  assert.equal(h.spyWorth, +(520 * (100 / 500 + 120 / 510)).toFixed(2));
  assert.deepEqual(buildHistory([], bars), { points: [], spyWorth: null, spyFrom: null });
});

test('what to do with each stock: trim on a sell read or a lopsided portfolio, add on a confident buy, else hold', () => {
  const v = (lean, confidence, extra = {}) => ({ lean, confidence, reasons: ['analysts raised the target'], risk: { level: 'medium', why: 'x' }, ...extra });
  assert.equal(holdAdvice({ name: 'Anthropic', alloc: 50, gainPct: 5 }, v('sell', 60), 2).action, 'Trim');
  assert.equal(holdAdvice({ name: 'Anthropic', alloc: 80, gainPct: 30 }, v('hold', 40), 2).action, 'Trim');
  const add = holdAdvice({ name: 'Anthropic', alloc: 40, gainPct: 2 }, v('buy', 70), 2);
  assert.equal(add.action, 'Add'); assert.match(add.why, /leans buy \(70% confident\): analysts raised the target\. Ask "how much Anthropic should I buy"/);
  assert.equal(holdAdvice({ name: 'NVIDIA', alloc: 30, gainPct: -25 }, v('hold', 40), 2).action, 'Look again');
  assert.equal(holdAdvice({ name: 'NVIDIA', alloc: 100, gainPct: 3 }, v('hold', 40), 1).action, 'Hold', 'one stock alone is not lopsided');
  assert.match(holdAdvice({ name: 'X', alloc: 10, gainPct: null }, null, 3).why, /don't have a read/);
});

test('the page data: totals, today, allocation, best and worst, recent changes', () => {
  const h = holdingsStore(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ana-')), 'h.json'));
  h.apply({ act: 'buy', sym: 'ANT', dollars: 300, shares: null, price: null }, { ANT: 300 }, day('2026-12-15'));
  h.apply({ act: 'buy', sym: 'NVDA', shares: 1, dollars: null, price: 100 }, { NVDA: 100 }, day('2026-12-16'));
  const a = h.analytics({ ANT: 330, NVDA: 90 }, { ANT: 10, NVDA: -10 }, {}, day('2026-12-18'));
  assert.equal(a.total.worth, 420); assert.equal(a.total.invested, 400); assert.equal(a.total.gain, 20); assert.equal(a.total.gainPct, 5);
  assert.equal(a.stocks[0].sym, 'ANT'); assert.equal(a.stocks[0].alloc, 78.6); assert.equal(a.stocks[0].gainPct, 10);
  assert.equal(a.best.sym, 'ANT'); assert.equal(a.worst.sym, 'NVDA');
  assert.equal(a.total.today, +(30 - 10).toFixed(2));
  assert.deepEqual(a.activity.map(e => e.sym), ['NVDA', 'ANT']);
  assert.match(h.apply({ act: 'undo' }, {}, day('2026-12-16') + 1000), /Undone/); assert.equal(h.journal().length, 1, 'undo drops it from the history too');
});
