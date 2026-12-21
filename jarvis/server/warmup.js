// Warm-up practice: replays past minute bars through the same paper trading and evolution
// the live loop uses, so the first live day starts with strategies that have been tested.
// Touches only simulated portfolios. It never proposes or places a trade.
import { signal, describe } from './strategy.js';
import { returnPct } from './paper.js';
import { trade } from './learn.js';
import { evolve, champion } from './evolve.js';

const LOOKBACK = 260; // closes kept per symbol; the longest strategy (RSI(2) trend filter) uses up to 240

// history: { SYMBOL: [{ t, c }, ...] } oldest first.
export function warmup(state, cfg, history) {
  const byTime = new Map();
  for (const [sym, bars] of Object.entries(history)) {
    if (!cfg.symbols.includes(sym)) continue;
    for (const b of bars) {
      if (!byTime.has(b.t)) byTime.set(b.t, {});
      byTime.get(b.t)[sym] = b.c;
    }
  }
  const times = [...byTime.keys()].sort((a, b) => a - b);
  if (!times.length) return { days: 0, minutes: 0, champion: null };

  for (const pf of Object.values(state.portfolios)) pf.startedAt = times[0];
  const closes = Object.fromEntries(cfg.symbols.map(s => [s, []]));
  const prices = {};
  let day = null, days = 0;

  for (const t of times) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (day !== null && d !== day) {
      evolve(state, prices, t, cfg); // end of a trading day: same rule as live
      days++;
    }
    day = d;
    for (const [sym, c] of Object.entries(byTime.get(t))) {
      closes[sym].push(c);
      if (closes[sym].length > LOOKBACK) closes[sym].shift();
      prices[sym] = c;
      for (const v of state.variants) {
        trade(state.portfolios[v.id], v, sym, signal(v, closes[sym], { t, sym }), c, closes[sym], t, { symbols: cfg.symbols.length, costBps: cfg.costBps });
      }
    }
  }
  days++;

  state.prices = { ...prices };
  const last = times[times.length - 1];
  const champ = champion(state.variants, state.portfolios, prices, last, cfg.minAgeMs, cfg.minTrades ?? 0);
  const result = {
    days, minutes: times.length,
    champion: champ ? `${describe(champ)}, ${returnPct(state.portfolios[champ.id], prices).toFixed(2)}%` : null,
  };
  state.warmedUp = { ...result, at: Date.now() };
  return result;
}
