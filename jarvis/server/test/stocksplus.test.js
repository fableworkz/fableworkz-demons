import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { benchSince, scorecard } from '../scorecard.js';
import { earningsDesk, parseDates, daysUntil } from '../earnings.js';
import { researchDesk, parseReport, stockFor } from '../research.js';

const DAY = 86400000, T0 = new Date(2026, 11, 1, 12).getTime();
const closes = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => ({ t: T0 + i * DAY, c: 100 + i })); // the S&P goes 100 -> 109

test('the scorecard compares each bot with just holding the S&P 500 over its own days', () => {
  assert.equal(benchSince(closes, T0 + 2 * DAY + 1000, 110), (110 / 102 - 1) * 100);
  assert.equal(+benchSince(closes, T0 - 5 * DAY, 0).toFixed(6), 9, 'older than the history: from its first day, to the last close');
  assert.equal(benchSince([], T0, 100), null);
  const lb = [{ id: 'a', desc: 'fast trend', kindName: 'Trend follower', returnPct: 15, trades: 12, startedAt: T0 },
    { id: 'b', desc: 'dip buyer', kindName: 'Bargain hunter', returnPct: 3, trades: 20, startedAt: T0 },
    { id: 'c', desc: 'new one', kindName: 'RSI bot', returnPct: 30, trades: 2, startedAt: T0 + 8 * DAY }];
  const sc = scorecard({ leaderboard: lb, closes, spyNow: 110, now: T0 + 9 * DAY, costBps: 5 });
  assert.equal(sc.rows[0].beat, 5); assert.equal(sc.rows[1].beat, -7); assert.equal(sc.rows[2].early, true, 'too new to judge, however good it looks');
  assert.match(sc.say, /^1 of 2 practice bots beat just holding the S&P 500 since they started, counting 0\.05% in costs on every trade\. The best, Trend follower \(fast trend\), is 5 points ahead\. Most trading bots lose to holding/);
  assert.match(scorecard({ leaderboard: lb.slice(1, 2), closes, spyNow: 110, now: T0 + 9 * DAY }).say, /None of them did, so for now simply holding would have done better/);
  assert.match(scorecard({ leaderboard: lb, closes: [] }).say, /don't have the S&P 500's prices yet/);
});

test('earnings: dates once a day, a heads-up 3 days before and on the day, never at night, no guessing which way', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'je-'));
  let t = new Date(2026, 11, 21, 9).getTime(); const asked = [];
  const claude = { off: () => false, limited: () => false, webThink: async (p, o) => { asked.push(o.model); return JSON.stringify([{ symbol: 'NVDA', date: '2026-12-24', when: 'after', confirmed: true }, { symbol: 'XYZ', date: '2026-12-22' }, { symbol: 'AAPL', date: '2027-06-01' }]); } };
  const e = earningsDesk({ root, claude, now: () => t, symbols: () => ['NVDA', 'AAPL', 'SPY'], nameOf: s => ({ NVDA: 'NVIDIA', AAPL: 'Apple' })[s] || s });
  assert.match(e.say(), /haven't checked/);
  assert.equal(await e.refresh(), true); assert.deepEqual(asked, ['haiku']);
  assert.equal(await e.refresh(), false, 'once a day');
  assert.deepEqual(e.upcoming().map(x => x.sym), ['NVDA'], 'only your stocks, only the next weeks');
  const n = e.nudges(); assert.equal(n.length, 1);
  assert.match(n[0].text, /^NVIDIA reports earnings on Thursday, after the market closes\. Prices often jump or drop 5% or more right after earnings.*not a guess about which way/);
  assert.equal(e.nudges().length, 0, 'once per stage');
  t += 3 * DAY; assert.match(e.nudges()[0].text, /reports earnings today/);
  t = new Date(2026, 11, 24, 23).getTime(); assert.equal(e.nudges().length, 0);
  assert.match(e.say(), /^Coming up: NVIDIA reports earnings today/);
  assert.equal(daysUntil('2026-12-24', new Date(2026, 11, 21, 23, 30).getTime()), 3);
  assert.deepEqual(parseDates('[{"symbol":"aapl","date":"2020-01-01"}]', ['AAPL'], t), {}, 'past dates dropped');
  // Finnhub when there's a key, without asking Claude
  const r2 = fs.mkdtempSync(path.join(os.tmpdir(), 'je-')); const asked2 = [];
  const e2 = earningsDesk({ root: r2, claude: { webThink: async () => { asked2.push(1); return '[]'; } }, env: { FINNHUB_API_KEY: 'k' }, now: () => new Date(2026, 11, 21, 9).getTime(), symbols: () => ['AAPL'],
    fetchFn: async () => ({ ok: true, json: async () => ({ earningsCalendar: [{ symbol: 'AAPL', date: '2026-12-29', hour: 'bmo' }, { symbol: 'MSFT', date: '2026-12-23' }] }) }) });
  await e2.refresh(); assert.equal(asked2.length, 0); assert.match(e2.say(), /AAPL reports earnings on Tuesday, December 29, before the market opens\. .*from Finnhub/);
});

test('research: only stocks, one at a time, a balanced report saved for the trading floor', async () => {
  assert.deepEqual(stockFor('Anthropic'), { sym: 'ANT', name: 'Anthropic' });
  assert.deepEqual(stockFor('nvidia stock'), { sym: 'NVDA', name: 'Nvidia' });
  assert.deepEqual(stockFor('$crwd'), { sym: 'CRWD', name: 'CRWD' });
  assert.equal(stockFor('the best laptops for roblox studio'), null);
  assert.equal(stockFor('cats'), null, 'a short word is not a ticker unless it is one of yours');
  assert.deepEqual(stockFor('hood', ['HOOD']), { sym: 'HOOD', name: 'HOOD' });
  assert.equal(parseReport('nope'), null);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jr-')), done = [];
  let answer; const claude = { off: () => false, limited: () => false, webThink: () => new Promise(r => { answer = r; }) };
  const rd = researchDesk({ root, claude, readOf: () => 'Leaning hold.', onDone: d => done.push(d) });
  assert.match(rd.start('ANT', 'Anthropic').say, /^Researching Anthropic now\. It takes a couple of minutes and uses some of your Claude plan/);
  assert.match(rd.start('NVDA', 'NVIDIA').say, /still researching Anthropic/);
  answer(JSON.stringify({ summary: 'Growing fast, priced high.', goodCase: ['Revenue up'], badCase: ['Expensive'], risks: ['Competition'], howSure: 'medium', sources: ['Reuters, Dec 19'] }));
  await new Promise(r => setTimeout(r, 20));
  assert.match(done[0].text, /^My research on Anthropic is ready\. Growing fast, priced high\. How sure the picture is: medium\..*not financial advice/);
  const r = rd.get('ant'); assert.equal(r.read, 'Leaning hold.'); assert.deepEqual(r.badCase, ['Expensive']);
  assert.equal(rd.list().length, 1);
  assert.match(researchDesk({ root, claude: { off: () => false, limited: () => 60000 } }).start('ANT').say, /limit is reached/);
});

test('what was just said on screen goes along to Claude, so "cheaper" and "that one" make sense', async () => {
  const { createApp } = await import('../app.js');
  let seen = null;
  const claude = { off: () => false, limited: () => false, ask: async (q, o) => { seen = o.recent; return 'The Shelly one is cheaper on Amazon right now.'; } };
  const engine = { summary: () => ({ symbols: ['ANT'], prices: {}, leaderboard: [] }) };
  const server = createApp({ engine, root: '.', claude }).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  try {
    const r = await (await fetch(`http://127.0.0.1:${port}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ text: 'is there a cheaper one', recent: [{ role: 'user', content: 'find something' }, { role: 'assistant', content: 'I found something: Shelly Plug US Gen4 smart plug, about $19.99.' }] }) })).json();
    assert.equal(r.say, 'The Shelly one is cheaper on Amazon right now.');
    assert.match(seen, /User: find something\nJarvis: I found something: Shelly Plug US Gen4 smart plug/);
  } finally { server.close(); }
});
