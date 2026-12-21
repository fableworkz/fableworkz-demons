// Simulated portfolio for one strategy variant. No broker involved.

export function newPortfolio(startCash, startedAt) {
  return { startCash, cash: startCash, positions: {}, trades: 0, startedAt };
}

// Acts on a signal at the given price. Each symbol gets an equal slice of the
// starting cash; a buy fills that slice, a sell closes the whole position.
// costBps models spread and fees on every fill.
export function step(pf, symbol, sig, price, { symbols, costBps }) {
  const held = pf.positions[symbol] || 0;
  const cost = costBps / 10000;
  if (sig === 'buy' && held === 0) {
    const budget = Math.min(pf.cash, pf.startCash / symbols);
    const qty = Math.floor(budget / (price * (1 + cost)));
    if (qty > 0) {
      pf.cash -= qty * price * (1 + cost); pf.fees = (pf.fees || 0) + qty * price * cost;
      pf.positions[symbol] = qty;
      pf.trades++;
    }
  } else if (sig === 'sell' && held > 0) {
    pf.cash += held * price * (1 - cost); pf.fees = (pf.fees || 0) + held * price * cost;
    delete pf.positions[symbol];
    pf.trades++;
  }
}

export function value(pf, prices) {
  let v = pf.cash;
  for (const [sym, qty] of Object.entries(pf.positions)) v += qty * (prices[sym] ?? 0);
  return v;
}

// The worst drop from a high so far (0.05 = it once fell 5% from its best), updated as prices move.
export function track(pf, prices) {
  const v = value(pf, prices);
  if (!(v > 0)) return;
  pf.peak = Math.max(pf.peak || pf.startCash, v);
  pf.maxDD = Math.max(pf.maxDD || 0, (pf.peak - v) / pf.peak);
}

export function returnPct(pf, prices) {
  return (value(pf, prices) / pf.startCash - 1) * 100;
}
