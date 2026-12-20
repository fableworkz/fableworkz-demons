// Trading signals from a list of recent closing prices (oldest first).
// A variant is { id, kind, fast, slow, threshold, stop?, take? }. Kinds:
//   momentum: the fast average pulls clearly above the slow one (trend up), or below (trend down).
//   meanrev: the price stretches far from its average and is expected to snap back.
//   rsi: the Relative Strength Index says the stock was sold too hard (buy) or bought too hard (sell).
//   breakout: the price breaks above its recent high (buy), and gives up when it drops below a shorter recent low.
//   macd: the gap between a fast and a slow moving average crosses its own average.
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

// Returns 'buy', 'sell' or 'hold'.
export function signal(variant, closes) {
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

const risk = v => (v.stop || v.take) ? `${v.stop ? `, stop-loss ${(v.stop * 100).toFixed(1)}%` : ''}${v.take ? `, take profit at ${(v.take * 100).toFixed(1)}%` : ''}` : '';
export function describe(variant) {
  const v = variant;
  const base = v.kind === 'momentum' ? `momentum ${v.fast}/${v.slow} bars, ${(v.threshold * 100).toFixed(2)}% gap`
    : v.kind === 'meanrev' ? `mean-reversion ${v.slow} bars, ${v.threshold.toFixed(2)} std devs`
    : v.kind === 'rsi' ? `RSI ${v.slow} bars, buys under ${Math.round(50 - v.threshold)}, sells over ${Math.round(50 + v.threshold)}`
    : v.kind === 'breakout' ? `breakout above the ${v.slow}-bar high, out below the ${v.fast}-bar low`
    : v.kind === 'macd' ? `MACD ${v.fast}/${v.slow} bars, ${(v.threshold * 100).toFixed(3)}% edge`
    : v.kind || 'strategy';
  return base + risk(v);
}
// The kind in a couple of plain words, for the trading screen.
export const KIND_NAMES = { momentum: 'Trend', meanrev: 'Bounce', rsi: 'RSI', breakout: 'Breakout', macd: 'MACD', committee: 'Committee' };
