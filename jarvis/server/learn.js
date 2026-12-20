// Learning from mistakes. Every paper buy remembers the market conditions it was made in.
// When that position is sold, the result is filed under those conditions in the strategy's "lessons".
// Once a strategy has lost money, on average, in the same conditions at least LESSON_MIN times,
// it skips buys in those conditions from then on, and its offspring inherit the lesson.
// Lessons come only from trades actually made, so a strategy never learns that a setup it now skips
// has started working again. Daily evolution still replaces strategies that do badly overall.
import { step } from './paper.js';
import { stdev } from './strategy.js';

export const LESSON_MIN = 3;        // losses needed before a setup is avoided
export const LESSON_MAX_AVG = -0.0005; // average result at or below -0.05% counts as a losing setup

// Minutes since 9:30 New York time, from a timestamp.
// (Making the time-zone formatter is slow, so it's made once, and each minute is worked out only once.)
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
const minuteCache = new Map();
function minutesIntoSession(t) {
  const key = Math.floor(t / 60000);
  let m = minuteCache.get(key);
  if (m === undefined) {
    const p = Object.fromEntries(NY.formatToParts(new Date(key * 60000)).map(x => [x.type, x.value]));
    m = Number(p.hour) * 60 + Number(p.minute) - 570;
    if (minuteCache.size > 20000) minuteCache.clear();
    minuteCache.set(key, m);
  }
  return m;
}

// Describes the market a decision is made in, in a few coarse buckets so lessons repeat.
export function context(closes, t) {
  const last = closes[closes.length - 1];
  const back = closes[Math.max(0, closes.length - 61)];
  const move = back ? last / back - 1 : 0;
  const trend = move > 0.002 ? 'up' : move < -0.002 ? 'down' : 'flat';
  const rets = [];
  for (let i = Math.max(1, closes.length - 30); i < closes.length; i++) rets.push(closes[i] / closes[i - 1] - 1);
  const vol = rets.length > 5 && stdev(rets, rets.length) > 0.001 ? 'wild' : 'calm';
  const m = minutesIntoSession(t);
  const session = m < 60 ? 'open' : m >= 330 ? 'close' : 'midday';
  return `${trend}/${vol}/${session}`;
}

export function avoids(variant, key) {
  const l = variant.lessons && variant.lessons[key];
  return !!l && l.n >= LESSON_MIN && l.sum / l.n <= LESSON_MAX_AVG;
}

// Same as paper.step, plus remembering and learning. Returns what happened: 'bought', 'sold', 'skipped' or 'none'.
export function trade(pf, variant, symbol, sig, price, closes, t, opts) {
  const held = pf.positions[symbol] || 0;
  // Each bot's own stop-loss and take-profit come first: they sell whatever the signal or the news say.
  let forced = false;
  const e0 = held > 0 && pf.entries && pf.entries[symbol];
  if (e0 && ((variant.stop && price <= e0.price * (1 - variant.stop)) || (variant.take && price >= e0.price * (1 + variant.take)))) { sig = 'sell'; forced = true; }
  if (sig === 'buy' && held === 0) {
    const key = context(closes, t);
    if (avoids(variant, key)) { pf.skipped = (pf.skipped || 0) + 1; return 'skipped'; }
    if (opts.gate && !opts.gate(symbol, 'buy', price, null)) { pf.skipped = (pf.skipped || 0) + 1; return 'skipped'; } // analysts and news say no
    step(pf, symbol, sig, price, opts);
    if (pf.positions[symbol]) { (pf.entries ||= {})[symbol] = { price, key }; return 'bought'; }
    return 'none';
  }
  if (sig === 'sell' && held > 0) {
    if (!forced && opts.gate && !opts.gate(symbol, 'sell', price, pf.entries && pf.entries[symbol] ? pf.entries[symbol].price : null)) return 'held'; // analysts and news say keep it
    step(pf, symbol, sig, price, opts);
    const entry = pf.entries && pf.entries[symbol];
    if (entry) {
      const c = opts.costBps / 10000;
      const result = (price * (1 - c)) / (entry.price * (1 + c)) - 1;
      const l = ((variant.lessons ||= {})[entry.key] ||= { n: 0, sum: 0 });
      l.n++; l.sum += result;
      if (result > 0) pf.wins = (pf.wins || 0) + 1; else pf.losses = (pf.losses || 0) + 1;
      if (forced) { if (result > 0) pf.takes = (pf.takes || 0) + 1; else pf.stops = (pf.stops || 0) + 1; }
      delete pf.entries[symbol];
    }
    return 'sold';
  }
  return 'none';
}

// A lesson in plain words: "up/wild/open" -> "buying in the first hour when the price was climbing and jumpy".
export function lessonText(key) {
  const [trend, vol, session] = String(key || '').split('/');
  const when = { open: 'in the first hour', midday: 'in the middle of the day', close: 'in the last hour' }[session] || '';
  const how = { up: 'the price was climbing', down: 'the price was falling', flat: 'the price was flat' }[trend] || 'the price did something';
  return `buying ${when ? when + ' ' : ''}when ${how}${vol === 'wild' ? ' and jumpy' : vol === 'calm' ? ' and calm' : ''}`;
}
// Setups a strategy has learned to stay out of, for the HUD and the report.
export function learned(variant) {
  return Object.entries(variant.lessons || {}).filter(([k]) => avoids(variant, k)).map(([k]) => k);
}
