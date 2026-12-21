// Practice while the market is closed. The bots replay the last couple of weeks of real minute prices
// (your stocks plus the ones they picked) on separate pretend money, so their live practice portfolios
// are untouched. Each one comes back with what it learned (setups that keep losing get added to its lessons),
// a few tweaked copies of the best ones are tested too, and a copy that clearly beats the weakest
// strategy takes its place. Pretend money only: nothing here talks to a broker or places an order.
import { signal, describe } from './strategy.js';
import { newPortfolio, returnPct } from './paper.js';
import { trade, learned } from './learn.js';
import { mutate, rank, explorer } from './evolve.js';

const LOOKBACK = 260;
const clone = v => JSON.parse(JSON.stringify(v));

// history: { SYMBOL: [{ t, c }, ...] } oldest first.
export function nightTrain(state, cfg, history, now, { rand = Math.random, extra = 6, explore = 2, maxSwaps = 2, margin = 0.25 } = {}) {
  const syms = Object.keys(history).filter(s => (history[s] || []).length);
  const byTime = new Map();
  for (const s of syms) for (const b of history[s]) { if (!byTime.has(b.t)) byTime.set(b.t, {}); byTime.get(b.t)[s] = b.c; }
  const times = [...byTime.keys()].sort((a, b) => a - b);
  if (!times.length || !state.variants.length) return null;

  // Everyone today, plus tweaked copies of the best few by their live practice results.
  const live = rank(state.variants, state.portfolios, state.prices || {}, now, 0, 0).map(r => r.v);
  const runs = state.variants.map(v => ({ v: clone(v), orig: v, isNew: false }));
  for (let i = 0; i < extra; i++) { const parent = live[i % Math.min(3, live.length)]; runs.push({ v: clone(mutate(parent, rand)), orig: null, isNew: true }); }
  // Plus a couple of brand-new random strategies of any kind, so fresh ideas keep getting a fair test.
  for (let i = 0; i < explore; i++) runs.push({ v: clone(explorer(rand)), orig: null, isNew: true });
  const before = new Map(runs.map(r => [r.v.id, learned(r.v).length]));
  for (const r of runs) r.pf = newPortfolio(cfg.paperCash, times[0]);

  const closes = Object.fromEntries(syms.map(s => [s, []])), prices = {};
  const slices = Math.max(1, Math.min(syms.length, 5));
  let day = null, days = 0;
  for (const t of times) {
    const d = new Date(t).toISOString().slice(0, 10); if (d !== day) { days++; day = d; }
    for (const [s, c] of Object.entries(byTime.get(t))) {
      closes[s].push(c); if (closes[s].length > LOOKBACK) closes[s].shift(); prices[s] = c;
      for (const r of runs) trade(r.pf, r.v, s, signal(r.v, closes[s], { t, sym: s }), c, closes[s], t, { symbols: slices, costBps: cfg.costBps });
    }
  }
  for (const r of runs) r.ret = returnPct(r.pf, prices);

  // Lessons from the replay go back to the live strategies.
  let newLessons = 0;
  for (const r of runs) if (!r.isNew) { newLessons += Math.max(0, learned(r.v).length - before.get(r.v.id)); r.orig.lessons = r.v.lessons; }

  // A tested copy replaces the weakest strategy only when it clearly did better on the same prices.
  const current = runs.filter(r => !r.isNew).sort((a, b) => a.ret - b.ret);
  const fresh = runs.filter(r => r.isNew && r.pf.trades >= 2).sort((a, b) => b.ret - a.ret);
  const swapped = [];
  for (let i = 0; i < Math.min(maxSwaps, fresh.length, Math.max(0, current.length - 4)); i++) {
    const out = current[i], inn = fresh[i];
    if (!(inn.ret > out.ret + margin)) break;
    state.variants = state.variants.filter(v => v.id !== out.orig.id).concat(inn.v);
    delete state.portfolios[out.orig.id];
    state.portfolios[inn.v.id] = newPortfolio(cfg.paperCash, now);
    swapped.push({ out: describe(out.orig), in: describe(inn.v), outRet: out.ret, inRet: inn.ret });
  }
  const best = runs.slice().sort((a, b) => b.ret - a.ret)[0];
  return { days, symbols: syms.length, minutes: times.length, tested: runs.length, newLessons, swapped, best: { desc: describe(best.v), ret: best.ret } };
}

const pct = n => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
export function nightLine(r) {
  if (!r) return '';
  let s = `They replayed the last ${r.days} trading days of ${r.symbols} stocks and tested ${r.tested} strategies. The best was ${r.best.desc} at ${pct(r.best.ret)}.`;
  if (r.newLessons) s += ` They learned ${r.newLessons} new setup${r.newLessons === 1 ? '' : 's'} to stay out of.`;
  if (r.swapped.length) s += ` ${r.swapped.length === 1 ? 'One tested copy did' : `${r.swapped.length} tested copies did`} clearly better than the weakest, so ${r.swapped.length === 1 ? 'it takes its place' : 'they take their places'}.`;
  return s;
}
