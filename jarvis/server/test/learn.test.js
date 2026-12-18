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
  for (let i = 0; i < LESSON_MIN; i++) {
    assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, t, opts), 'bought');
    assert.equal(trade(pf, v, 'NVDA', 'sell', 98, flat, t, opts), 'sold');
  }
  assert.ok(avoids(v, key));
  assert.deepEqual(learned(v), [key]);
  assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, t, opts), 'skipped');
  assert.equal(pf.skipped, 1);
});

test('a setup that makes money is not avoided', () => {
  const v = { id: 'v', kind: 'momentum' };
  const pf = newPortfolio(10000, 0);
  for (let i = 0; i < 5; i++) { trade(pf, v, 'NVDA', 'buy', 100, flat, t, opts); trade(pf, v, 'NVDA', 'sell', 102, flat, t, opts); }
  assert.equal(learned(v).length, 0);
  assert.equal(trade(pf, v, 'NVDA', 'buy', 100, flat, t, opts), 'bought');
});

test('offspring inherit lessons without sharing them', () => {
  const p = { ...seedVariants()[0], lessons: { 'up/calm/open': { n: 4, sum: -0.04 } } };
  const c = mutate(p);
  assert.ok(avoids(c, 'up/calm/open'));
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
  for (const v of state.variants) v.lessons = { [key]: { n: 5, sum: -0.05 } };
  await new Engine({ broker, cfg, state, now: () => t }).tick();
  assert.equal(state.proposals.length, 0);
  assert.ok(state.day.skippedProposals > 0);
});
