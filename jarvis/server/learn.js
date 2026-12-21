// Learning from mistakes. Every paper buy remembers the market conditions it was made in.
// When that position is sold, the result is filed under those conditions in the strategy's "lessons".
// Once a strategy has lost money, on average, in the same conditions at least LESSON_MIN times,
// it skips buys in those conditions from then on, and its offspring inherit the lesson.
// Lessons fade: a setup is skipped only while its losses are recent (LESSON_DAYS), and every PROBE_EVERY-th time
// a skipped setup comes up the bot tries it anyway, so it can find out the setup works again. (Before, lessons
// never faded and the hourly night practice kept adding more, until most bots skipped nearly every setup.)
// Daily evolution still replaces strategies that do badly overall.
import { step } from './paper.js';
import { stdev, minutesIntoSession, nyDay } from './strategy.js';

export const LESSON_MIN = 3;        // losses needed before a setup is avoided
export const LESSON_MAX_AVG = -0.0005; // average result at or below -0.05% counts as a losing setup
export const LESSON_DAYS = 7;        // a lesson counts while its latest loss is this recent
export const PROBE_EVERY = 4;        // every 4th time a skipped setup comes up, try it anyway
export const COOLDOWN_MIN = 15;      // minutes after a sell before the same bot buys that stock again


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

// t: when (leave it out for "is this lesson in force now", as the screens ask).
export function avoids(variant, key, t = Date.now()) {
  const l = variant.lessons && variant.lessons[key];
  return !!l && l.n >= LESSON_MIN && l.sum / l.n <= LESSON_MAX_AVG && l.t > 0 && t - l.t < LESSON_DAYS * 86400000;
}

// Why a bot did or didn't buy today, counted per bot: wanted (its rule said buy), bought, lesson (skipped a setup it
// learned loses), analysts (the news and analyst check said no), holding (already owns it), noMoney.
function note(pf, t, what) {
  const day = nyDay(t);
  if (!pf.why || pf.why.day !== day) pf.why = { day, wanted: 0, bought: 0, lesson: 0, analysts: 0, holding: 0, noMoney: 0, cooldown: 0 };
  pf.why[what]++;
}

// Same as paper.step, plus remembering and learning. Returns what happened: 'bought', 'sold', 'skipped' or 'none'.
export function trade(pf, variant, symbol, sig, price, closes, t, opts) {
  const held = pf.positions[symbol] || 0;
  // Each bot's own stop-loss and take-profit come first: they sell whatever the signal or the news say.
  let forced = false;
  const e0 = held > 0 && pf.entries && pf.entries[symbol];
  if (e0 && ((variant.stop && price <= e0.price * (1 - variant.stop)) || (variant.take && price >= e0.price * (1 + variant.take)))) { sig = 'sell'; forced = true; }
  if (held > 0 && variant.eod && minutesIntoSession(t) >= 385) { sig = 'sell'; forced = true; } // day-trading bots never hold overnight
  if (sig === 'buy' && held > 0) note(pf, t, 'holding');
  if (sig === 'buy' && held === 0) {
    const key = context(closes, t);
    note(pf, t, 'wanted');
    // A short wait after selling a stock before buying it back, so a bot doesn't flip in and out (each flip costs).
    const gap = (variant.cooldown ?? COOLDOWN_MIN) * 60000;
    if (gap && pf.soldAt && pf.soldAt[symbol] && t - pf.soldAt[symbol] < gap && t >= pf.soldAt[symbol]) { note(pf, t, 'cooldown'); return 'skipped'; }
    if (avoids(variant, key, t)) {
      const l = variant.lessons[key]; l.skips = (l.skips || 0) + 1;
      if (l.skips % PROBE_EVERY !== 0) { pf.skipped = (pf.skipped || 0) + 1; note(pf, t, 'lesson'); return 'skipped'; }
    }
    if (opts.gate && !opts.gate(symbol, 'buy', price, null)) { pf.skipped = (pf.skipped || 0) + 1; note(pf, t, 'analysts'); return 'skipped'; } // analysts and news say no
    step(pf, symbol, sig, price, opts);
    if (pf.positions[symbol]) { (pf.entries ||= {})[symbol] = { price, key }; note(pf, t, 'bought'); return 'bought'; }
    note(pf, t, 'noMoney');
    return 'none';
  }
  if (sig === 'sell' && held > 0) {
    if (!forced && opts.gate && !opts.gate(symbol, 'sell', price, pf.entries && pf.entries[symbol] ? pf.entries[symbol].price : null)) return 'held'; // analysts and news say keep it
    step(pf, symbol, sig, price, opts);
    (pf.soldAt ||= {})[symbol] = t;
    const entry = pf.entries && pf.entries[symbol];
    if (entry) {
      const c = opts.costBps / 10000;
      const result = (price * (1 - c)) / (entry.price * (1 + c)) - 1;
      pf.results = [...(pf.results || []), +result.toFixed(5)].slice(-500);
      const l = ((variant.lessons ||= {})[entry.key] ||= { n: 0, sum: 0 });
      l.n++; l.sum += result; l.t = t;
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
export function learned(variant, now = Date.now()) {
  return Object.entries(variant.lessons || {}).filter(([k]) => avoids(variant, k, now)).map(([k]) => k);
}
