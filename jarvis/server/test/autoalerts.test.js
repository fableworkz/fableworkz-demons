import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStock } from '../autoalerts.js';
import { Engine } from '../engine.js';

const MIN = 60000, now = new Date(2026, 11, 22, 11, 0).getTime();
const flat = Array.from({ length: 30 }, (_, i) => 100 + (i % 3)); // 100..102, average about 101

test('automatic alerts: fast moves, big days in 5% steps, month highs and lows, crossing the 20-day average', () => {
  const base = { sym: 'ANT', name: 'Anthropic', closes: flat, daily: 2, now };
  assert.equal(checkStock({ ...base, price: 101, open: 101, trail: [{ t: now - 40 * MIN, p: 101 }] }), null, 'a quiet day says nothing');
  const fast = checkStock({ ...base, price: 96.5, open: 101, trail: [{ t: now - 40 * MIN, p: 101 }] });
  assert.equal(fast.kind, 'fast'); assert.match(fast.text, /^Anthropic dropped 4\.5% in the last hour, to \$96\.50\. That's more than it usually moves in a whole day\./);
  assert.equal(checkStock({ ...base, price: 96.5, open: 101, trail: [{ t: now - 40 * MIN, p: 101 }], told: { fast: now - 30 * MIN, low: true, day: { step: 0 } } }).kind, 'cross', 'no second fast alert so soon');
  const day = checkStock({ ...base, price: 112, open: 100, trail: [] });
  assert.equal(day.kind, 'day'); assert.match(day.text, /^Anthropic is up 12\.0% today, at \$112\.00\./); assert.deepEqual(day.value, { step: 10, sign: 1 });
  assert.notEqual((checkStock({ ...base, price: 112, open: 100, trail: [], told: { day: { step: 10, sign: 1 } } }) || {}).kind, 'day', 'that step was already told');
  assert.equal(checkStock({ ...base, price: 116, open: 100, trail: [], told: { day: { step: 10, sign: 1 }, high: true } }).kind, 'day', 'the next step is news');
  assert.match(checkStock({ ...base, price: 103, open: 102, trail: [] }).text, /highest price in a month, \$103\.00/);
  const cross = checkStock({ sym: 'ANT', name: 'Anthropic', closes: [...Array(19).fill(110), 112], daily: 2, now, price: 108.5, open: 108.6, trail: [], told: { low: true } });
  assert.equal(cross.kind, 'cross'); assert.match(cross.text, /fell below its 20-day average \(\$110\.10\).*often the first sign a run up is turning, though not always/);
});

test('the engine sends them as heads-ups between 8 AM and 10 PM, at most one per stock every 30 minutes', () => {
  let t = now; const saved = [];
  const state = { prices: { ANT: 101.5 }, day: { open: { ANT: 101.5 } }, watchlist: [], updates: [], log: [] };
  const analysts = { view: () => ({ name: 'Anthropic', closes: flat, risk: { daily: 2 } }) };
  const eng = new Engine({ broker: {}, cfg: { symbols: ['ANT'] }, state, now: () => t, analysts, save: s => saved.push(s) });
  assert.deepEqual(eng.autoAlerts(t), []);
  t += 20 * MIN; state.prices.ANT = 96.4; let a = eng.autoAlerts(t);
  assert.equal(a.length, 1); assert.equal(state.updates.at(-1).kind, 'pricealert'); assert.match(state.updates.at(-1).text, /dropped 5\.0% in the last hour.*it's not a sign to buy or sell\.$/);
  t += 10 * MIN; state.prices.ANT = 89; assert.deepEqual(eng.autoAlerts(t), [], 'waits 30 minutes per stock');
  t += 25 * MIN; assert.equal(eng.autoAlerts(t).length, 1);
  t = new Date(2026, 11, 22, 23, 0).getTime(); state.prices.ANT = 70; assert.deepEqual(eng.autoAlerts(t), [], 'quiet at night');
  t = new Date(2026, 11, 23, 10, 0).getTime();
  assert.match(eng.setAutoAlerts(false), /^Automatic price alerts are off/); state.prices.ANT = 60; assert.deepEqual(eng.autoAlerts(t), []);
  assert.match(eng.setAutoAlerts(true), /^Automatic price alerts are on/);
});

test('the daily recap: what each stock did from the open, the news behind it, and the S&P 500', () => {
  const t = new Date(2026, 11, 22, 15, 5).getTime();
  const state = { prices: { ANT: 420, NVDA: 180, SPY: 600 }, day: { key: new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), open: { ANT: 400, NVDA: 185, SPY: 594 } }, watchlist: [], updates: [], log: [],
    autoTold: {} };
  state.autoTold.ANT = { d: state.day.key, high: true };
  const views = { ANT: { name: 'Anthropic', news: [{ headline: 'Goldman upgrades Anthropic to Buy', source: 'Benzinga', at: t - 3600000 }] }, NVDA: { name: 'NVIDIA', news: [{ headline: 'old news', at: t - 5 * 86400000 }] } };
  const eng = new Engine({ broker: {}, cfg: { symbols: ['ANT', 'NVDA'] }, state, now: () => t, analysts: { view: s => views[s] } });
  assert.equal(eng.recap(), 'Today\'s recap. Anthropic closed at $420.00, up 5.0% from the open. The news today: "Goldman upgrades Anthropic to Buy" (Benzinga). It hit a one-month high. NVIDIA closed at $180.00, down 2.7% from the open. I didn\'t see news on it today, so I can\'t say for sure why. The S&P 500 was up 1.0%. Not financial advice.');
});
