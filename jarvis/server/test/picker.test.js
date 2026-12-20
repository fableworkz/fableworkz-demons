import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickStocks } from '../picker.js';
import { Engine, initialState } from '../engine.js';

const rising = n => Array.from({ length: n }, (_, i) => 100 + i);
const falling = n => Array.from({ length: n }, (_, i) => 200 - i);

const screener = {
  mostActive: async () => [{ symbol: 'AAPL', trades: 900 }, { symbol: 'BRK.B', trades: 800 }, { symbol: 'TSLA', trades: 700 }, { symbol: 'NVDA', trades: 600 }],
  movers: async () => ({ gainers: [{ symbol: 'AMD', pct: 6.2, price: 160 }, { symbol: 'PENNY', pct: 40, price: 1.2 }, { symbol: 'WILD', pct: 80, price: 30 }], losers: [{ symbol: 'PLTR', pct: -4.1, price: 30 }] }),
};

test('picks movers and busy stocks, keeps your own list, skips odd and wild ones', async () => {
  const r = await pickStocks(screener, { base: ['ANT', 'NVDA'], keep: ['MSFT'], max: 5 });
  assert.deepEqual(r.picked, ['AMD', 'PLTR', 'AAPL', 'TSLA', 'NVDA']);
  assert.ok(r.symbols.includes('ANT') && r.symbols.includes('MSFT'));
  assert.ok(!r.symbols.includes('BRK.B') && !r.symbols.includes('PENNY') && !r.symbols.includes('WILD'));
  assert.match(r.why.AMD, /up 6\.2% today/);
});

test('a broken screener just means no picks', async () => {
  const r = await pickStocks({ mostActive: async () => { throw new Error('down'); }, movers: async () => { throw new Error('down'); } }, { base: ['ANT'] });
  assert.deepEqual(r.picked, []);
  assert.deepEqual(r.symbols, ['ANT']);
});

function broker({ live = false, closes, held = {} }) {
  const orders = [];
  return { orders, live, isOpen: async () => true, closes: async syms => Object.fromEntries(syms.map(s => [s, closes[s] || rising(80)])), positions: async () => ({ ...held }), submit: async o => { orders.push(o); return { id: 'o' }; }, account: async () => ({ equity: 100100, lastEquity: 100000 }), ...screener };
}
const cfg = { symbols: ['NVDA'], paperCash: 10000, maxOrderUsd: 500, maxProposalsPerDay: 3, proposalTtlMs: 300000, minAgeMs: 0, evolveEveryTicks: 1000, costBps: 0, pickStocks: true, maxPicks: 4, autoPaper: true, maxAutoTradesPerDay: 20, maxPositions: 8 };

test('on the paper account the top bot trades its picked stocks and says why', async () => {
  const b = broker({ closes: { NVDA: rising(80) } });
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const eng = new Engine({ broker: b, cfg, state, now: () => 1_000_000 });
  await eng.tick();
  const s = eng.summary();
  assert.deepEqual(s.watching, ['AMD', 'PLTR', 'AAPL', 'TSLA']);
  assert.equal(s.autoPaper, true);
  assert.ok(b.orders.length >= 2, 'expected practice orders');
  assert.ok(b.orders.some(o => o.symbol === 'AMD'), 'a picked stock was traded');
  assert.ok(b.orders.every(o => o.qty * 179 <= 500 + 179 * 5));
  assert.equal(state.proposals.length, 0);
  const trades = s.updates.filter(u => u.kind === 'trade');
  assert.ok(trades.length >= 2);
  assert.match(trades[0].text, /practice account\. Why: my top bot/);
  assert.ok(s.updates.some(u => u.kind === 'watch'));
});

test('a real-money account never trades on its own, even with auto turned on', async () => {
  const b = broker({ live: true, closes: { NVDA: rising(80) } });
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const eng = new Engine({ broker: b, cfg, state, now: () => 1_000_000 });
  await eng.tick();
  assert.equal(b.orders.length, 0);
  assert.equal(eng.summary().autoPaper, false);
  assert.ok(state.proposals.some(p => p.status === 'pending' && p.symbol === 'NVDA'));
  assert.ok(state.proposals.every(p => p.symbol === 'NVDA'), 'live proposals stay on your own list');
});

test('sells only what the account holds, and caps trades a day', async () => {
  const b = broker({ closes: { NVDA: falling(80), AMD: falling(80), PLTR: falling(80), AAPL: falling(80), TSLA: falling(80) }, held: { NVDA: 3 } });
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const eng = new Engine({ broker: b, cfg: { ...cfg, maxAutoTradesPerDay: 1 }, state, now: () => 1_000_000 });
  await eng.tick();
  assert.deepEqual(b.orders, [{ symbol: 'NVDA', qty: 3, side: 'sell' }]);
});

test('the close brings a wrap-up with the practice account change', async () => {
  let open = true, t = 1_000_000;
  const b = broker({ closes: { NVDA: rising(80) } }); b.isOpen = async () => open;
  const state = initialState(cfg, 0);
  state.variants = state.variants.filter(v => v.kind === 'momentum');
  const eng = new Engine({ broker: b, cfg, state, now: () => t });
  await eng.tick();
  open = false; t += 60000;
  await eng.tick();
  const w = eng.summary().updates.find(u => u.kind === 'wrap');
  assert.ok(w, 'expected a wrap-up');
  assert.match(w.text, /Today's wrap-up: The bots made \d+ practice trades?/);
  assert.match(w.text, /up \$100\.00 \(0\.10%\)/);
});
