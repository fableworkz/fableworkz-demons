import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { holdingsStore, parseHolding } from '../holdings.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hold-')), 'holdings.json');

test('reads buys, sells, what you have, and leaves other talk alone', () => {
  const k = ['ANT', 'NVDA'];
  assert.deepEqual(parseHolding('I bought $50 of Anthropic', k), { act: 'buy', sym: 'ANT', shares: null, dollars: 50, price: null });
  assert.deepEqual(parseHolding('I just bought 2 shares of Nvidia at $430', k), { act: 'buy', sym: 'NVDA', shares: 2, dollars: null, price: 430 });
  assert.deepEqual(parseHolding('I sold all my Nvidia', k), { act: 'sellAll', sym: 'NVDA' });
  assert.deepEqual(parseHolding('I have 3 shares of Anthropic', k), { act: 'set', sym: 'ANT', shares: 3, dollars: null, price: null });
  assert.equal(parseHolding('what do I own', k).act, 'list');
  assert.deepEqual(parseHolding('how much anthropic do i have', k), { act: 'list', sym: 'ANT' });
  for (const t of ['I got paid 25 dollars', 'I put 10 dollars in gas', 'should I buy $50 of anthropic', 'forget my last request', 'how much should I buy of anthropic'])
    assert.equal(parseHolding(t, k), null, t);
});

test('keeps count: buy in dollars, buy shares, sell, undo, list, and it is saved', () => {
  const file = tmp(), h = holdingsStore(file), prices = { ANT: 400, NVDA: 200 };
  let say = h.apply({ act: 'buy', sym: 'ANT', dollars: 100, shares: null, price: null }, prices, 1000);
  assert.match(say, /you bought \$100\.00 of Anthropic \(about 0\.25 shares at \$400\.00\)\. You now have 0\.25 shares of Anthropic, worth about \$100\.00/);
  h.apply({ act: 'buy', sym: 'ANT', shares: 0.25, dollars: null, price: 360 }, prices, 2000);
  assert.equal(h.get('ANT').shares, 0.5); assert.equal(h.get('ANT').invested, 190);
  say = h.apply({ act: 'list', sym: 'ANT' }, { ANT: 420 });
  assert.match(say, /0\.5 shares of Anthropic, worth about \$210\.00 \(you put in \$190\.00, up 10\.5%\)/);
  h.apply({ act: 'sell', sym: 'ANT', dollars: 100, shares: null, price: null }, prices, 3000);
  assert.equal(h.get('ANT').shares, 0.25); assert.equal(h.get('ANT').invested, 95);
  assert.match(h.apply({ act: 'undo' }, prices, 4000), /^Undone\./); assert.equal(h.get('ANT').shares, 0.5);
  h.apply({ act: 'set', sym: 'NVDA', shares: 2, dollars: null, price: null }, prices, 5000);
  assert.match(h.apply({ act: 'list' }, prices), /You own 0\.5 shares of Anthropic.*; 2 shares of NVIDIA, worth about \$400\.00\. That's about \$600\.00 in all\./, 'no made-up gain when you only said how many you have');
  assert.equal(h.worth('NVDA', prices), 400);
  assert.match(h.line(prices), /their own record, not a live account/);
  const again = holdingsStore(file); assert.equal(again.get('ANT').shares, 0.5, 'saved on this PC');
  assert.match(again.apply({ act: 'sellAll', sym: 'NVDA' }, prices, 6000), /sold all your NVIDIA/); assert.equal(again.get('NVDA'), null);
  assert.match(again.apply({ act: 'sell', sym: 'TSLA', dollars: 5 }, prices), /haven't told me you own any Tesla/);
  assert.match(again.apply({ act: 'clear' }, prices), /cleared/); assert.equal(again.symbols().length, 0);
});
