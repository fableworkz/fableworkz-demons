// Picks which stocks the practice bots watch today, instead of only the fixed list in .env.
// It takes the most traded stocks and the day's biggest movers from Alpaca's free screener,
// keeps your own tickers and anything already held, and skips odd symbols and tiny penny stocks.

const plain = s => /^[A-Z]{1,5}$/.test(s);

export async function pickStocks(broker, { base = [], keep = [], max = 15, minPrice = 5 } = {}) {
  let active = [], movers = { gainers: [], losers: [] };
  try { active = broker.mostActive ? await broker.mostActive(40) : []; } catch { active = []; }
  try { movers = broker.movers ? await broker.movers(20) : movers; } catch { movers = { gainers: [], losers: [] }; }
  const why = {};
  const picks = [];
  const add = (sym, reason) => { if (!plain(sym) || why[sym] || picks.length >= max) return; why[sym] = reason; picks.push(sym); };
  // Big movers first (but not wild ones, which are usually news spikes), then the busiest stocks.
  const moves = [...(movers.gainers || []), ...(movers.losers || [])]
    .filter(m => m.price >= minPrice && Math.abs(m.pct) >= 2 && Math.abs(m.pct) <= 25)
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
    .slice(0, Math.ceil(max / 3));
  for (const m of moves) add(m.symbol, `${m.pct > 0 ? 'up' : 'down'} ${Math.abs(m.pct).toFixed(1)}% today`);
  for (const a of active.sort((x, y) => (y.trades || 0) - (x.trades || 0))) add(a.symbol, 'one of the most traded stocks today');
  const symbols = [...new Set([...base, ...keep, ...picks])];
  return { symbols, picked: picks, why };
}
