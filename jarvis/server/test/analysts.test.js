import test from 'node:test';
import assert from 'node:assert/strict';
import { readHeadline, judge, advise, sizing, analystWatch } from '../analysts.js';
import { createApp } from '../app.js';

test('analysts: reads analyst actions out of headlines', () => {
  assert.equal(readHeadline('Morgan Stanley Upgrades Anthropic to Overweight, Raises Price Target to $310').kind, 'upgrade');
  assert.equal(readHeadline('Morgan Stanley Upgrades Anthropic to Overweight, Raises Price Target to $310').target, 310);
  assert.equal(readHeadline('Citi Downgrades NVIDIA to Neutral').kind, 'downgrade');
  assert.equal(readHeadline('Goldman Sachs Initiates Coverage On Anthropic With Buy Rating').kind, 'new-positive');
  assert.equal(readHeadline('Bernstein Maintains Underperform on NVIDIA, Lowers Price Target to $120').kind, 'target-down');
  assert.equal(readHeadline('Jefferies Lowers Price Target On Anthropic To $250').score, -1);
  assert.equal(readHeadline('Anthropic shares surge after record quarter').kind, 'good-news');
  assert.equal(readHeadline('NVIDIA faces probe over chip exports').kind, 'bad-news');
  assert.equal(readHeadline('What to watch this week'), null);
});

const day = 86400000, NOW = Date.UTC(2026, 11, 19);
const up = Array.from({ length: 22 }, (_, i) => 200 + i * 2); // a steady climb
test('analysts: one score and plain reasons, leaning buy, hold or sell', () => {
  const good = judge('ANT', { now: NOW, price: 242, daily: up, news: [
    { headline: 'Morgan Stanley Upgrades Anthropic to Overweight, Raises Price Target to $300', at: NOW - day, symbols: ['ANT'] },
    { headline: 'Goldman Sachs Initiates Coverage On Anthropic With Buy Rating, Price Target $280', at: NOW - 2 * day, symbols: ['ANT'] },
    { headline: 'Citi Downgrades NVIDIA to Neutral', at: NOW - day, symbols: ['NVDA'] },
  ] });
  assert.equal(good.lean, 'buy'); assert.ok(good.score > 0.3);
  assert.match(good.reasons.join('; '), /1 analyst upgrade lately/);
  assert.match(good.reasons.join('; '), /average new price target is about \$290, 20% above today's price/);
  assert.match(good.reasons.join('; '), /up 19\.8% over the last month/);
  const bad = judge('NVDA', { now: NOW, daily: up.slice().reverse(), news: [{ headline: 'Citi Downgrades NVIDIA to Sell, Lowers Price Target to $90', at: NOW - day, symbols: ['NVDA'] }, { headline: 'NVIDIA faces probe', at: NOW, symbols: ['NVDA'] }] });
  assert.equal(bad.lean, 'sell');
  const quiet = judge('ANT', { now: NOW, news: [] });
  assert.equal(quiet.lean, 'hold'); assert.match(quiet.reasons.join(), /no analyst actions/);
  const say = advise(good);
  assert.match(say, /^Leaning buy on Anthropic, and I'm fairly confident \(\d+%\)\. Why: /); assert.match(say, /Risk is (low|medium|high): /);
  assert.match(say, /What would change my mind: a downgrade/); assert.match(say, /for learning, not financial advice.*can't trade your real shares/);
  assert.ok(good.confidence > quiet.confidence, 'more evidence pointing the same way, more confidence');
  assert.equal(quiet.risk.level, 'unknown'); assert.ok(good.closes.length > 0);
  const fin = judge('ANT', { now: NOW, ratings: { strongBuy: 5, buy: 10, hold: 5, sell: 0, strongSell: 0 } });
  assert.match(fin.reasons.join(), /analyst ratings: 15 buy, 5 hold, 0 sell/);
});

test('analysts: watch refreshes at most every half hour, and the practice bots obey the view', async () => {
  let t = NOW, calls = 0;
  const broker = { news: async () => { calls++; return [{ headline: 'Citi Downgrades Anthropic to Sell', at: t, symbols: ['ANT'] }, { headline: 'UBS Downgrades Anthropic to Sell', at: t, symbols: ['ANT'] }]; }, daily: async () => up.slice().reverse() };
  const a = analystWatch({ broker, symbols: ['ANT'], now: () => t });
  await a.maybeRefresh({}); await a.maybeRefresh({});
  assert.equal(calls, 1); assert.equal(a.view('ANT').lean, 'sell');
  t += 31 * 60000; await a.maybeRefresh({}); assert.equal(calls, 2);
  const { Engine } = await import('../engine.js');
  const e = new Engine({ broker: {}, cfg: { symbols: ['ANT'] }, state: {}, analysts: a });
  assert.equal(e.gate('ANT', 'buy', 100, null), false, 'no buys when analysts turn against it');
  assert.equal(e.gate('ANT', 'sell', 100, 100), true);
  const fan = { view: () => ({ score: 0.6, lean: 'buy', reasons: ['2 analyst upgrades lately'] }) };
  const e2 = new Engine({ broker: {}, cfg: { symbols: ['ANT'] }, state: {}, analysts: fan });
  assert.equal(e2.gate('ANT', 'sell', 100, 99), false, 'keeps it when analysts like it');
  assert.equal(e2.gate('ANT', 'sell', 95, 100), true, 'but still cuts a loss of 3% or more');
  assert.match(e2.viewLine('ANT'), /Analysts and news lean buy: 2 analyst upgrades lately\./);
});

test('app: "should I hold Anthropic?" gets a read; lights questions do not', async () => {
  const view = { symbol: 'ANT', name: 'Anthropic', lean: 'hold', score: 0.1, reasons: ['no analyst actions in the news lately'] };
  const analysts = { maybeRefresh: async () => {}, view: s => s === 'ANT' ? view : null };
  const engine = { summary: () => ({ symbols: ['ANT', 'NVDA'], prices: {} }) };
  const server = createApp({ engine, root: '.', analysts }).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  const post = async (path, text) => (await fetch(`http://127.0.0.1:${port}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ text }) })).json();
  try {
    assert.match((await post('/api/advice', 'should I hold my Anthropic stock?')).say, /^Leaning hold on Anthropic/);
    assert.match((await post('/api/ask', 'buy, sell or hold ANT?')).say, /^Leaning hold on Anthropic/);
    assert.deepEqual(await post('/api/advice', 'should I keep the lights on'), { notAdvice: true });
    assert.match((await post('/api/ask', 'what do you think of nvidia stock')).say, /^Leaning hold on Anthropic|^Leaning|couldn't get analyst news/);
    assert.match((await post('/api/ask', 'how risky is ANT')).say, /^Leaning hold on Anthropic/);
    assert.deepEqual(await post('/api/advice', 'what do you think of the new song'), { notAdvice: true });
  } finally { server.close(); }
});

test('"how much": a dollar amount from a rule you can see, asking once for what you invest in total', () => {
  const v = { name: 'Anthropic', lean: 'buy', confidence: 82, stretch: 36, risk: { level: 'high', daily: 6.1 } };
  assert.deepEqual(sizing(v, { held: 30 }), { need: 'total', say: 'How much money do you have to invest in total, counting the $30 already in Anthropic? Then I\'ll give you a number.' });
  const a = sizing(v, { held: 0, total: 1000 }).say;
  assert.match(a, /^About \$50 more of Anthropic\. Rule: keep one high-risk stock to 10% of the money you invest, halved to 5% because it's 36% above its usual level\. 5% of your \$1,000 is \$50\. Risk is high: it usually moves about 6\.1% a day, so \$50 in it would swing about \$3\.05 on a normal day\. Leaning buy \(82% confident\)\./);
  assert.match(sizing(v, { held: 30, total: 1000 }).say, /^About \$20 more of Anthropic\..*and you have \$30 in it\./);
  assert.match(sizing(v, { held: 30, total: 300 }).say, /^Nothing more for now: your \$30 is already at or above the \$15 this rule allows/);
  assert.match(sizing({ ...v, stretch: 2, risk: { level: 'low', daily: 0.8 } }, { total: 500 }).say, /^About \$100 more.*low-risk stock to 20%/);
  assert.match(sizing({ ...v, lean: 'sell' }, { total: 500 }).say, /^Nothing more for now: my read on Anthropic leans sell/);
});

test('app: "how much should I buy" right after a read is about that stock, and uses the amount you said', async () => {
  const view = { symbol: 'ANT', name: 'Anthropic', lean: 'buy', score: 0.5, confidence: 50, reasons: ['2 analysts rating it a buy'], risk: { level: 'high', daily: 6.1, why: 'it usually moves about 6.1% a day' } };
  const nv = { ...view, symbol: 'NVDA', name: 'NVIDIA' };
  const analysts = { maybeRefresh: async () => {}, view: s => s === 'ANT' ? view : s === 'NVDA' ? nv : null };
  const engine = { summary: () => ({ symbols: ['ANT', 'NVDA'], prices: {} }) };
  const server = createApp({ engine, root: '.', analysts }).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  const post = async text => (await fetch(`http://127.0.0.1:${port}/api/advice`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ text }) })).json();
  try {
    assert.match((await post('how much anthropic should I buy')).say, /^How much money do you have to invest in total\? Then I'll give you a number\./);
    assert.match((await post('500')).say, /^About \$75 more of Anthropic\. Rule: keep one high-risk stock to 15%|^About \$\d+ more of Anthropic\. Rule:/, 'your answer gets a number');
    assert.match((await post('i have 30 dollars in anthropic right now how much should i buy')).say, /^About \$\d+ more of Anthropic\..*and you have \$30 in it/, 'remembers the $500 for this chat');
    const b = (await post('i have 30 dollars in it and 1000 dollars total, how much should i buy')).say;
    assert.match(b, /of your \$1,000 is/); assert.match(b, /you have \$30 in it/);
    assert.match((await post('i have 200 dollars to invest, how much nvidia should i buy')).say, /of your \$200 is/);
    assert.deepEqual(await post('how much is the pizza'), { notAdvice: true });
  } finally { server.close(); }
});
