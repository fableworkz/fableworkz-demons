import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, initialState, adviceNudge, parseWatch } from '../engine.js';

const cfg = { symbols: ['ANT'], paperCash: 1000 };
const noon = new Date(2026, 11, 21, 12, 0).getTime();
function make(view) {
  let v = view;
  const analysts = { view: () => v, setSymbols(l) { this.set = l; } };
  const state = initialState(cfg, noon);
  state.prices = { ANT: 100 };
  const e = new Engine({ broker: {}, cfg, state, analysts, now: () => noon });
  e.note = () => {};
  return { e, state, analysts, setView: x => { v = x; } };
}
const view = (lean, confidence, extra = {}) => ({ name: 'Anthropic', lean, confidence, reasons: ['analysts lean positive'], risk: { level: 'high', why: 'a new stock that swings a lot' }, latest: null, ...extra });

test('first clear read nudges once, then waits 6 hours', () => {
  const { e, state, setView } = make(view('buy', 60));
  const out = e.adviceCheck(noon);
  assert.equal(out.length, 1);
  assert.equal(out[0].why, 'read');
  assert.match(out[0].text, /leaning buy, medium confidence \(60%\)/);
  assert.match(out[0].text, /guess, not a sure thing/);
  assert.match(out[0].text, /can't trade your shares/);
  assert.equal(state.updates.at(-1).kind, 'advice');
  assert.equal(state.updates.at(-1).sym, 'ANT');
  setView(view('sell', 70));
  assert.equal(e.adviceCheck(noon + 3600000).length, 0); // too soon
  const later = e.adviceCheck(noon + 7 * 3600000);
  assert.equal(later.length, 1);
  assert.match(later[0].text, /changed from buy to leaning sell/);
});

test('a hold read stays quiet; a change of lean later nudges', () => {
  const { e, setView } = make(view('hold', 80));
  assert.equal(e.adviceCheck(noon).length, 0);
  setView(view('sell', 50));
  const out = e.adviceCheck(noon + 60000);
  assert.equal(out.length, 1);
  assert.match(out[0].text, /from hold to leaning sell/);
});

test('quiet between 10pm and 8am', () => {
  const { e } = make(view('buy', 90));
  assert.equal(e.adviceCheck(new Date(2026, 11, 21, 23, 0).getTime()).length, 0);
  assert.equal(e.adviceCheck(new Date(2026, 11, 21, 6, 0).getTime()).length, 0);
});

test('an analyst upgrade or a 5% day move nudges', () => {
  const { e, state, setView } = make(view('hold', 50));
  e.adviceCheck(noon);
  setView(view('hold', 50, { latest: { headline: 'Big bank upgrades Anthropic to buy' } }));
  const a = e.adviceCheck(noon + 60000);
  assert.equal(a[0].why, 'analyst');
  assert.match(a[0].text, /New analyst move on Anthropic: Big bank upgrades/);
  state.day = { open: { ANT: 100 } }; state.prices.ANT = 93; state.autoAlertsOff = true; // with automatic price alerts on, those tell you about big moves instead
  const m = e.adviceCheck(noon + 7 * 3600000);
  assert.equal(m[0].why, 'move');
  assert.match(m[0].text, /down 7\.0% today/);
});

test('adviceNudge reads low confidence plainly', () => {
  assert.match(adviceNudge(view('sell', 30), { why: 'read' }), /low confidence \(30%\)/);
});

test('watchlist: parse and add or remove', () => {
  assert.deepEqual(parseWatch('add Apple to my watchlist'), { sym: 'AAPL', on: true });
  assert.deepEqual(parseWatch('Keep an eye on Tesla stock'), { sym: 'TSLA', on: true });
  assert.deepEqual(parseWatch('remove AAPL from my watch list'), { sym: 'AAPL', on: false });
  assert.deepEqual(parseWatch("what's on my watchlist?"), { list: true });
  assert.equal(parseWatch('watch a movie tonight'), null);
  assert.equal(parseWatch('watch netflix'), null);
  assert.equal(parseWatch('watch tv'), null);
  const { e, state, analysts } = make(view('hold', 50));
  assert.match(e.watch('AAPL', true).say, /Added AAPL/);
  assert.deepEqual(state.watchlist, ['AAPL']);
  assert.deepEqual(analysts.set, ['ANT', 'AAPL']);
  assert.ok(e.universe().includes('AAPL'));
  assert.match(e.watch('ANT', true).say, /already/);
  assert.match(e.watch('AAPL', false).say, /Took AAPL off/);
  assert.deepEqual(state.watchlist, []);
});
