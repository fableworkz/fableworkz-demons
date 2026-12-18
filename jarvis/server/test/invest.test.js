import test from 'node:test';
import assert from 'node:assert/strict';
import { newInvest, investTick, investSummary } from '../invest.js';
import { answer } from '../ask.js';

const DAY = 86400000, t0 = Date.parse('2026-12-01T15:00:00Z');

test('all at once buys the whole pot on day one, steady buys a set amount each week', () => {
  const inv = newInvest({ investCash: 10000, investAmount: 500, investEveryDays: 7 }, t0);
  const prices = { ANT: 100, NVDA: 200 };
  assert.deepEqual(investTick(inv, prices, ['ANT', 'NVDA'], t0, 0).sort(), ['lump', 'steady']);
  assert.equal(inv.plans.lump.cash, 0);
  assert.equal(inv.plans.lump.shares.ANT, 50);
  assert.equal(inv.plans.steady.putIn, 500);
  assert.deepEqual(investTick(inv, prices, ['ANT', 'NVDA'], t0 + 3 * DAY, 0), []); // not a week yet
  assert.deepEqual(investTick(inv, prices, ['ANT', 'NVDA'], t0 + 7 * DAY, 0), ['steady']);
  assert.equal(inv.plans.steady.putIn, 1000);
  assert.equal(inv.history.length, 3); // one point a day
});

test('gains are measured on what was put in, and the steady plan stops when the pot is used up', () => {
  const inv = newInvest({ investCash: 1000, investAmount: 600, investEveryDays: 1 }, t0);
  investTick(inv, { ANT: 100 }, ['ANT'], t0, 0);
  investTick(inv, { ANT: 100 }, ['ANT'], t0 + DAY, 0);
  assert.equal(inv.plans.steady.putIn, 1000);
  const s = investSummary(inv, { ANT: 110 }, t0 + 2 * DAY);
  assert.equal(s.steady.gainPct, 10);
  assert.equal(s.lump.worthNow, 1100);
  assert.equal(s.nextBuyAt, null);
});

test('voice answers about investing, kept apart from the day-trading bots', () => {
  const inv = newInvest({}, t0);
  investTick(inv, { ANT: 100, NVDA: 200 }, ['ANT', 'NVDA'], t0, 0);
  const st = { symbols: ['ANT', 'NVDA'], leaderboard: [], invest: investSummary(inv, { ANT: 105, NVDA: 210 }, t0 + DAY) };
  const say = answer('how are my investments doing', st);
  assert.match(say, /steady plan/);
  assert.match(say, /up 5\.0 percent/);
  assert.match(say, /not financial advice/);
  assert.match(answer('what is the investing part', st), /separate from the day-trading bots/);
  assert.match(answer('how is long term investing going', { symbols: [], leaderboard: [], invest: null }), /starts the next time the market is open/);
  assert.match(answer('how is paper trading going', st), /practice bots|getting started|not started/);
});
