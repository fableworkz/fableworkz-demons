// Trading signals from a list of recent closing prices (oldest first).
// A variant is { id, kind, fast, slow, threshold, stop?, take? }. Kinds:
//   momentum: the fast average pulls clearly above the slow one (trend up), or below (trend down).
//   meanrev: the price stretches far from its average and is expected to snap back.
//   rsi: the Relative Strength Index says the stock was sold too hard (buy) or bought too hard (sell).
//   breakout: the price breaks above its recent high (buy), and gives up when it drops below a shorter recent low.
//   macd: the gap between a fast and a slow moving average crosses its own average.
//   orb: opening range breakout, from Zarattini, Barbon and Aziz, "Can Day Trading Really Be Profitable?" (2023):
//        watch the first `fast` minutes; if they closed up, buy (mode 'candle': right away, as in the paper;
//        mode 'break': when the price clears that range's high). Out below the range's low, and before the close.
//        Long only, one entry a day per stock.
//   rsi2: Larry Connors' 2-period RSI pullback ("Short Term Trading Strategies That Work", 2008), on minute bars:
//        in an uptrend (above the `slow`-bar average), buy when the 2-bar RSI drops under `threshold`; sell once
//        the price is back above the `fast`-bar average. Out before the close.
// The intraday kinds (orb, rsi2) carry eod: true, so learn.js sells them in the last 5 minutes of the day.
// Two options any kind can carry:
//   tf: minutes per bar (5 means it looks at 5-minute prices, so it reacts to real moves, not every wiggle), or
//       'day' for rsi2: Connors' rule on daily closes, as he wrote it, deciding in the last 20 minutes of the day and
//       holding for days (ctx.daily has the earlier days' closes).
//   filter: 'daily': it only buys while the stock is above its 20-day average (trade with the bigger trend).
// stop and take (fractions, like 0.02 for 2%) are each bot's own stop-loss and take-profit, used in learn.js.

export function sma(values, n) {
  if (values.length < n) return null;
  let sum = 0;
  for (let i = values.length - n; i < values.length; i++) sum += values[i];
  return sum / n;
}

export function stdev(values, n) {
  const mean = sma(values, n);
  if (mean === null) return null;
  let sq = 0;
  for (let i = values.length - n; i < values.length; i++) sq += (values[i] - mean) ** 2;
  return Math.sqrt(sq / n);
}

// Exponential moving average of the last values (newer prices count more).
export function ema(values, n) {
  if (values.length < n) return null;
  const k = 2 / (n + 1);
  let e = sma(values.slice(0, n), n);
  for (let i = n; i < values.length; i++) e = values[i] * k + e * (1 - k);
  return e;
}
// The same, for every bar at once (null until there are n values): one pass, so it stays quick.
export function emaSeries(values, n) {
  const out = new Array(values.length).fill(null);
  if (values.length < n) return out;
  const k = 2 / (n + 1);
  let e = 0; for (let i = 0; i < n; i++) e += values[i]; e /= n; out[n - 1] = e;
  for (let i = n; i < values.length; i++) { e = values[i] * k + e * (1 - k); out[i] = e; }
  return out;
}
// Relative Strength Index over n bars, from 0 to 100 (simple averages of gains and losses).
export function rsi(values, n) {
  if (values.length < n + 1) return null;
  let up = 0, down = 0;
  for (let i = values.length - n; i < values.length; i++) { const d = values[i] - values[i - 1]; if (d > 0) up += d; else down -= d; }
  if (!down) return up ? 100 : 50;
  return 100 - 100 / (1 + up / down);
}

// Minutes since 9:30 New York time, from a timestamp (negative before the open, 390 at the close).
// (Making the time-zone formatter is slow, so it's made once, and each minute is worked out only once.)
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
const minuteCache = new Map();
function nyParts(t) {
  const key = Math.floor(t / 60000);
  let m = minuteCache.get(key);
  if (m === undefined) {
    const p = Object.fromEntries(NY.formatToParts(new Date(key * 60000)).map(x => [x.type, x.value]));
    m = { min: Number(p.hour) * 60 + Number(p.minute) - 570, day: `${p.year}-${p.month}-${p.day}` };
    if (minuteCache.size > 20000) minuteCache.clear();
    minuteCache.set(key, m);
  }
  return m;
}
export const minutesIntoSession = t => nyParts(t).min;
// The New York date only changes on the hour (time zones move in whole hours), so it's worked out once per hour.
// A year of minute prices needs about 1,700 of these instead of 100,000.
const dayCache = new Map();
export const nyDay = t => {
  const key = Math.floor(t / 3600000);
  let d = dayCache.get(key);
  if (d === undefined) { d = nyParts(key * 3600000).day; if (dayCache.size > 30000) dayCache.clear(); dayCache.set(key, d); }
  return d;
};

// Returns 'buy', 'sell' or 'hold'. ctx: { t, sym } (the time and the stock), needed by the intraday kinds.
// Every tf-th price counting back from the newest: minute prices become tf-minute prices.
export function resample(closes, tf) {
  if (!(tf > 1)) return closes;
  const out = []; for (let i = closes.length - 1; i >= 0; i -= tf) out.push(closes[i]);
  return out.reverse();
}
// Above its 20-day average (from the earlier days' closes and today's price)? Unknown counts as no.
export function aboveDailyAvg(ctx, price, n = 20) {
  const d = ctx && ctx.daily; if (!d || d.length < n - 1) return false;
  return price > sma([...d.slice(-(n - 1)), price], n);
}

export function signal(variant, closes, ctx = {}) {
  const sig = rawSignal(variant, closes, ctx);
  if (sig === 'buy' && variant.filter === 'daily' && !aboveDailyAvg(ctx, closes[closes.length - 1])) return 'hold';
  return sig;
}

function rawSignal(variant, closes, ctx) {
  if (variant.kind === 'orb') return orbSignal(variant, closes, ctx);
  if (variant.kind === 'rsi2' && variant.tf === 'day') return rsi2Daily(variant, closes, ctx);
  if (variant.tf > 1) closes = resample(closes, variant.tf);
  const slow = sma(closes, variant.slow);
  if (slow === null) return 'hold';
  const last = closes[closes.length - 1];

  if (variant.kind === 'momentum') {
    // Fast average clearly above slow average: trend up. Clearly below: trend down.
    const fast = sma(closes, variant.fast);
    if (fast > slow * (1 + variant.threshold)) return 'buy';
    if (fast < slow * (1 - variant.threshold)) return 'sell';
    return 'hold';
  }

  if (variant.kind === 'meanrev') {
    // Price stretched far below its average: expect a bounce. Far above: expect a pullback.
    const sd = stdev(closes, variant.slow);
    if (!sd) return 'hold';
    const z = (last - slow) / sd;
    if (z < -variant.threshold) return 'buy';
    if (z > variant.threshold) return 'sell';
    return 'hold';
  }

  if (variant.kind === 'rsi') {
    // threshold is how far from the middle (50) counts as overdone: 20 means buy under 30, sell over 70.
    const r = rsi(closes, variant.slow);
    if (r === null) return 'hold';
    if (r < 50 - variant.threshold) return 'buy';
    if (r > 50 + variant.threshold) return 'sell';
    return 'hold';
  }

  if (variant.kind === 'breakout') {
    // Buy when the price clears the highest close of the last `slow` bars by threshold; sell under the lowest of the last `fast`.
    if (closes.length < variant.slow + 1) return 'hold';
    const prev = closes.slice(-variant.slow - 1, -1), exit = closes.slice(-variant.fast - 1, -1);
    if (last > Math.max(...prev) * (1 + variant.threshold)) return 'buy';
    if (last < Math.min(...exit)) return 'sell';
    return 'hold';
  }

  if (variant.kind === 'rsi2') {
    // Uptrend (above the slow average) and a sharp 2-bar dip: buy. Back above the short average: sell.
    const r = rsi(closes, 2), exit = sma(closes, variant.fast);
    if (ctx.t && minutesIntoSession(ctx.t) >= 385) return 'sell';
    if (last > slow && r !== null && r < variant.threshold && !(ctx.t && minutesIntoSession(ctx.t) >= 375)) return 'buy';
    if (exit !== null && last > exit) return 'sell';
    return 'hold';
  }

  if (variant.kind === 'macd') {
    // The gap between a fast and a slow average, compared with its own 9-bar average, as a share of the price.
    if (closes.length < variant.slow + 10) return 'hold';
    const win = closes.length > variant.slow * 4 + 11 ? closes.slice(-(variant.slow * 4 + 11)) : closes; // older prices barely count, so a window is enough
    const f = emaSeries(win, variant.fast), sl = emaSeries(win, variant.slow), gaps = [];
    for (let i = win.length - 11; i < win.length; i++) gaps.push(f[i] - sl[i]);
    const line = gaps[gaps.length - 1], sig = ema(gaps, 9);
    if (sig === null) return 'hold';
    const edge = variant.threshold * last;
    if (line - sig > edge) return 'buy';
    if (line - sig < -edge) return 'sell';
    return 'hold';
  }

  return 'hold';
}

// Connors' RSI(2) on daily closes: today's price stands in for today's close, and it acts only near the close.
function rsi2Daily(v, closes, ctx) {
  const d = ctx.daily, last = closes[closes.length - 1];
  if (!d || d.length < v.slow || !(last > 0)) return 'hold';
  const m = ctx.t ? minutesIntoSession(ctx.t) : -1;
  if (m < 370 || m >= 390) return 'hold';
  const series = [...d, last], trend = sma(series, v.slow), r = rsi(series, 2), exit = sma(series, v.fast);
  if (last > trend && r !== null && r < v.threshold) return 'buy';
  if (exit !== null && last > exit) return 'sell';
  return 'hold';
}

// Opening range breakout. Builds today's opening range from the prices it sees in the first minutes (so it works
// whether Jarvis gets every minute or one price a minute), then follows the rule above.
function orbSignal(v, closes, ctx) {
  if (!ctx.t || !ctx.sym || !closes.length) return 'hold';
  const { min: m, day } = nyParts(ctx.t), last = closes[closes.length - 1], N = v.fast || 5;
  if (m < 0 || m >= 390) return 'hold';
  if (m >= 385) return 'sell'; // flat before the close
  const all = (v.orb ||= {});
  let r = all[ctx.sym];
  if (!r || r.day !== day) r = all[ctx.sym] = { day, open: null, close: null, hi: -Infinity, lo: Infinity, late: m >= N, entered: false };
  if (m < N) { if (r.open == null) r.open = last; r.close = last; r.hi = Math.max(r.hi, last); r.lo = Math.min(r.lo, last); return 'hold'; }
  if (r.late || r.open == null) return 'hold'; // started after the opening minutes: no range to go by today
  if (last < r.lo) return 'sell';             // the stop: back under the opening range
  if (r.entered || !(r.close > r.open)) return 'hold';
  if (m > (v.slow || 90)) return 'hold';      // too late in the day for a fresh entry
  if ((v.mode || 'break') === 'candle' || last > r.hi * (1 + (v.threshold || 0))) { r.entered = true; return 'buy'; }
  return 'hold';
}

const risk = v => (v.stop || v.take) ? `${v.stop ? `, stop-loss ${(v.stop * 100).toFixed(1)}%` : ''}${v.take ? `, take profit at ${(v.take * 100).toFixed(1)}%` : ''}` : '';
export function describe(variant) {
  const v = variant;
  const bars = v.tf > 1 ? `${v.tf}-minute` : '';
  const base = v.kind === 'momentum' ? `momentum ${v.fast}/${v.slow}${bars ? ' ' + bars : ''} bars, ${(v.threshold * 100).toFixed(2)}% gap`
    : v.kind === 'meanrev' ? `mean-reversion ${v.slow} bars, ${v.threshold.toFixed(2)} std devs`
    : v.kind === 'rsi' ? `RSI ${v.slow} bars, buys under ${Math.round(50 - v.threshold)}, sells over ${Math.round(50 + v.threshold)}`
    : v.kind === 'breakout' ? `breakout above the ${v.slow}-bar high, out below the ${v.fast}-bar low`
    : v.kind === 'macd' ? `MACD ${v.fast}/${v.slow} bars, ${(v.threshold * 100).toFixed(3)}% edge`
    : v.kind === 'orb' ? `opening range breakout, first ${v.fast} minutes, ${v.mode === 'candle' ? 'buys right after an up start' : 'buys above the range high'}, out below the range low or at the close`
    : v.kind === 'rsi2' && v.tf === 'day' ? `Connors RSI(2) on daily prices: above the ${v.slow}-day average, buys near the close when RSI(2) is under ${Math.round(v.threshold)}, sells above the ${v.fast}-day average`
    : v.kind === 'rsi2' ? `RSI(2) pullback in an uptrend: above the ${v.slow}-bar average, buys when RSI(2) is under ${Math.round(v.threshold)}, sells above the ${v.fast}-bar average`
    : v.kind || 'strategy';
  return base + (v.filter === 'daily' ? ', only above its 20-day average' : '') + risk(v);
}
// The kind in a couple of plain words, for the trading screen.
export const KIND_NAMES = { momentum: 'Trend', meanrev: 'Bounce', rsi: 'RSI', breakout: 'Breakout', macd: 'MACD', orb: 'Opening range', rsi2: 'RSI(2) dip', committee: 'Committee' };
