import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trade, avoids, context, learned, LESSON_MIN } from '../learn.js';
import { newPortfolio } from '../paper.js';
import { mutate, seedVariants } from '../evolve.js';
import { Engine, initialState } from '../engine.js';

const opts = { symbols: 1, costBps: 0 };
const t = Date.parse('2026-12-18T17:00:00Z'); // midday in New York
const flat = Array.from({ length: 80 }, (_, i) => 100 + (i % 2) * 0.01);

test('a setup that keeps losing is avoided after enough losses', () => {
  const v = { id: 'v', kind: 'momentum' };
  const pf = newPortfolio(10000, 0);
  const key = context(flat, t);
  const at = i => t + i * 20 * 60000; // 20 minutes apart, past the wait after a sell
  for (let i = 0; i < LESSON_MIN; i++) {
    assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, at(i), opts), 'bought');
    assert.equal(trade(pf, v, 'NVDA', 'sell', 98, flat, at(i), opts), 'sold');
  }
  const later = at(LESSON_MIN);
  assert.ok(avoids(v, key, later));
  assert.deepEqual(learned(v, later), [key]);
  assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, later, opts), 'skipped');
  assert.equal(pf.skipped, 1);
  assert.equal(pf.why.lesson, 1);
  // every 4th time it tries the setup anyway, so it can find out the setup works again
  trade(pf, v, 'NVDA', 'buy', 100, flat, later, opts); trade(pf, v, 'NVDA', 'buy', 100, flat, later, opts);
  assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, later, opts), 'bought');
  // and a lesson fades after a week
  assert.ok(!avoids(v, key, later + 8 * 86400000));
});

test('a short wait after a sell before buying the same stock back', () => {
  const v = { id: 'v', kind: 'momentum' }, pf = newPortfolio(10000, 0);
  trade(pf, v, 'NVDA', 'buy', 100, flat, t, opts); trade(pf, v, 'NVDA', 'sell', 101, flat, t + 60000, opts);
  assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, t + 5 * 60000, opts), 'skipped');
  assert.equal(pf.why.cooldown, 1);
  assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, t + 17 * 60000, opts), 'bought');
});

test('a setup that makes money is not avoided', () => {
  const v = { id: 'v', kind: 'momentum' };
  const pf = newPortfolio(10000, 0);
  for (let i = 0; i < 5; i++) { trade(pf, v, 'NVDA', 'buy', 100, flat, t + i * 1200000, opts); trade(pf, v, 'NVDA', 'sell', 102, flat, t + i * 1200000, opts); }
  assert.equal(learned(v, t).length, 0);
  assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, t + 6 * 1200000, opts), 'bought');
});

test('offspring inherit lessons without sharing them', () => {
  const p = { ...seedVariants()[0], lessons: { 'up/calm/open': { n: 4, sum: -0.04, t } } };
  const c = mutate(p);
  assert.ok(avoids(c, 'up/calm/open', t));
  c.lessons['up/calm/open'].n = 0;
  assert.equal(p.lessons['up/calm/open'].n, 4);
});

test('the leader does not propose a buy in a setup it learned to avoid', async () => {
  const rising = Array.from({ length: 80 }, (_, i) => 100 + i);
  const broker = { live: false, isOpen: async () => true, closes: async () => ({ NVDA: rising }), positions: async () => ({}), submit: async () => ({}) };
  const cfg = { symbols: ['NVDA'], paperCash: 10000, maxOrderUsd: 500, maxProposalsPerDay: 3, proposalTtlMs: 300000, minAgeMs: 0, evolveEveryTicks: 1000, costBps: 0 };
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const key = context(rising, t);
  for (const v of state.variants) v.lessons = { [key]: { n: 5, sum: -0.05, t } };
  state.retuned = 1; // keep the momentum-only line-up this test builds
  await new Engine({ broker, cfg, state, now: () => t }).tick();
  assert.equal(state.proposals.length, 0);
  assert.ok(state.day.skippedProposals > 0);
});
