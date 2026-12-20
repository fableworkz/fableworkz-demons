import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, initialState } from '../engine.js';

const cfg = { symbols: ['NVDA'], paperCash: 10000, maxOrderUsd: 500, maxProposalsPerDay: 3, proposalTtlMs: 300000, minAgeMs: 0, evolveEveryTicks: 1000, costBps: 0 };

test('the market closing writes a daily report covering every strategy', async () => {
  let open = true, i = 0;
  const series = Array.from({ length: 200 }, (_, k) => 100 + 5 * Math.sin(k / 9));
  const broker = { live: false, isOpen: async () => open, closes: async () => ({ NVDA: series.slice(0, 80 + i) }), positions: async () => ({}), submit: async () => ({}) };
  const state = initialState(cfg, 0);
  let t = Date.parse('2026-12-18T15:00:00Z');
  const eng = new Engine({ broker, cfg, state, now: () => t });
  for (; i < 60; i++) { await eng.tick(); t += 60000; }
  const sofar = eng.report();
  assert.equal(sofar.final, false);
  open = false; await eng.tick();
  const r = eng.report();
  assert.equal(r.final, true);
  assert.equal(r.date, '2026-12-18');
  assert.equal(r.rows.length, 12);
  assert.match(r.text, /^Here's your report for Friday, December 18\./);
  assert.match(r.text, /of my 12 practice bots made money today/);
  assert.match(r.text, /practice money, not real money/);
  assert.equal(state.reports.length, 1);
  await eng.tick(); // still closed: no second report
  assert.equal(state.reports.length, 1);
  assert.ok(eng.summary().lastReport);
});

test('before the market opens, the report gives overall results and no made-up daily numbers', async () => {
  const broker = { live: false, isOpen: async () => false, closes: async () => ({}), positions: async () => ({}), submit: async () => ({}) };
  const state = initialState(cfg, 0);
  const eng = new Engine({ broker, cfg, state, now: () => Date.parse('2026-12-19T15:00:00Z') });
  await eng.tick();
  const r = eng.report();
  assert.equal(r.final, false);
  assert.ok(r.rows.every(x => x.todayPct === null));
  assert.match(r.text, /market hasn't opened yet today/);
  assert.match(r.text, /^Here's where things stand, Saturday, December 19\./);
  assert.doesNotMatch(r.text, /(flat|percent) today/);
});
