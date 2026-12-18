// Trading signals from a list of recent closing prices (oldest first).
// A variant is { id, kind: 'momentum' | 'meanrev', fast, slow, threshold }.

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

  return 'hold';
}

export function describe(variant) {
  return variant.kind === 'momentum'
    ? `momentum ${variant.fast}/${variant.slow} bars, ${(variant.threshold * 100).toFixed(2)}% gap`
    : `mean-reversion ${variant.slow} bars, ${variant.threshold.toFixed(2)} std devs`;
}
