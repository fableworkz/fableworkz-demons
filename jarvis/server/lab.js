// The strategy lab: a fair head-to-head test. Every strategy (your best practice bots and the published approaches
// in LAB_SEEDS) starts with the same pretend money on the same past minute prices, pays the same costs on every buy
// and sell, and is judged on more than how often it wins: total return, against simply buying and holding, the worst
// drop, how many trades, what the costs ate, and how big the wins were next to the losses.
// Practice only: nothing here can place an order.
import { signal, describe, KIND_NAMES } from './strategy.js';
import { newPortfolio, value, track } from './paper.js';
import { trade } from './learn.js';
import { LAB_SEEDS, rank, mutate } from './evolve.js';

const LOOKBACK = 260;
const clone = v => ({ ...JSON.parse(JSON.stringify(v)), lessons: {}, orb: {} });

// history: { SYM: [{ t, c }] } oldest first. strategies: variants to test. Returns { days, rows, hold }.
const etDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// daily: { SYM: [{ t, c }] } daily closes (a year or so), for the strategies that look at the bigger trend.
export function runLab(history, strategies, opts = {}) {
  const g = labCore(history, strategies, opts); let x; while (!(x = g.next()).done); return x.value;
}
// The same, giving the computer a breather every couple of thousand minutes, so Jarvis stays quick during a long test.
export async function runLabAsync(history, strategies, opts = {}, pause = () => new Promise(r => setImmediate(r))) {
  const g = labCore(history, strategies, opts); let x; while (!(x = g.next()).done) await pause(); return x.value;
}
function* labCore(history, strategies, { cash = 10000, costBps = 5, daily = {} } = {}) {
  const before = {}; // closes of the days before a given day, worked out once per day
  const dailyBefore = (s, t) => { const d = etDay(t), k = s + d; if (!before[k]) before[k] = (daily[s] || []).filter(b => etDay(b.t) < d).map(b => b.c); return before[k]; };
  const syms = Object.keys(history).filter(s => (history[s] || []).length);
  const byTime = new Map();
  for (const s of syms) for (const b of history[s]) { if (!byTime.has(b.t)) byTime.set(b.t, {}); byTime.get(b.t)[s] = b.c; }
  const times = [...byTime.keys()].sort((a, b) => a - b);
  if (!times.length) return { days: 0, rows: [], hold: null, symbols: syms };
  const runs = strategies.map(v => ({ v: clone(v), pf: newPortfolio(cash, times[0]) }));
  const closes = Object.fromEntries(syms.map(s => [s, []])), prices = {}, first = {};
  const slices = Math.max(1, syms.length), days = new Set(); let tick = 0;
  for (const t of times) {
    days.add(new Date(t).toISOString().slice(0, 10));
    for (const [s, c] of Object.entries(byTime.get(t))) {
      closes[s].push(c); if (closes[s].length > LOOKBACK) closes[s].shift(); prices[s] = c; if (first[s] == null) first[s] = c;
      const ctx = { t, sym: s, daily: dailyBefore(s, t) };
      for (const r of runs) trade(r.pf, r.v, s, signal(r.v, closes[s], ctx), c, closes[s], t, { symbols: slices, costBps });
    }
    for (const r of runs) track(r.pf, prices);
    if (++tick % 2000 === 0) yield;
  }
  // Buying an equal slice of each stock at the start and holding it, with the same costs.
  const cost = costBps / 10000;
  const holdEnd = syms.reduce((a, s) => a + (cash / slices) / (first[s] * (1 + cost)) * prices[s] * (1 - cost), 0);
  const hold = { returnPct: +((holdEnd / cash - 1) * 100).toFixed(2) };
  const rows = runs.map(({ v, pf }) => {
    const res = pf.results || [], wins = res.filter(x => x > 0), losses = res.filter(x => x <= 0);
    const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length * 100 : null;
    const gw = wins.reduce((a, b) => a + b, 0), gl = -losses.reduce((a, b) => a + b, 0);
    const ret = (value(pf, prices) / cash - 1) * 100;
    return {
      name: describe(v), kind: v.kind, type: KIND_NAMES[v.kind] || v.kind, published: !!v.published, tuned: !!v.tuned,
      returnPct: +ret.toFixed(2), vsHold: +(ret - hold.returnPct).toFixed(2), maxDD: +((pf.maxDD || 0) * 100).toFixed(2),
      trades: pf.trades, roundTrips: res.length, winRate: res.length ? Math.round(wins.length / res.length * 100) : null,
      avgWin: avg(wins) != null ? +avg(wins).toFixed(2) : null, avgLoss: avg(losses) != null ? +avg(losses).toFixed(2) : null,
      profitFactor: gl > 0 ? +(gw / gl).toFixed(2) : wins.length ? null : null, fees: +(pf.fees || 0).toFixed(2),
      score: +(ret - 0.5 * (pf.maxDD || 0) * 100).toFixed(2),
      variant: { ...v, lessons: undefined, orb: undefined },
    };
  }).sort((a, b) => b.score - a.score);
  return { days: days.size, rows, hold, symbols: syms, minutes: times.length };
}

// The usual line-up: the published approaches plus your current best few bots.
// Each night the lab also tries two nearby settings of the last winner, so the bots keep improving without
// betting everything on one stretch of days.
export function labLineup(state, top = 5, rand = Math.random) {
  const near = state.lab && state.lab.best ? [0, 1].map(() => ({ ...mutate({ ...state.lab.best, id: 'b', generation: 0, lessons: {} }, rand), id: 'lab-near-' + Math.floor(rand() * 1e6), tuned: true, published: false })) : [];
  return [...baseLineup(state, top), ...near];
}
function baseLineup(state, top) {
  const best = state.portfolios ? rank(state.variants || [], state.portfolios, state.prices || {}, Date.now(), 0, 0).map(r => r.v) : [...(state.variants || [])];
  return [...LAB_SEEDS.map(s => ({ ...s, id: 'lab-' + s.kind + '-' + s.fast + '-' + (s.mode || s.slow), published: true })), ...best.slice(0, top)];
}

// In plain words, for Jarvis to say.
export function labSay(r) {
  if (!r || !r.rows || !r.rows.length) return "I couldn't get past prices to test the strategies on. Check the trading keys and the internet, then try again.";
  const best = r.rows[0], beat = r.rows.filter(x => x.vsHold > 0 && x.roundTrips >= 3);
  const pct = n => `${n >= 0 ? 'up' : 'down'} ${Math.abs(n).toFixed(1)}%`;
  const line = x => `${x.type}${x.published ? '' : x.tuned ? ' (a new setting)' : ' (one of your bots)'}: ${pct(x.returnPct)}, wins ${x.winRate ?? 0}% of ${x.roundTrips} trades, worst drop ${x.maxDD.toFixed(1)}%`;
  let s = `I tested ${r.rows.length} strategies on the last ${r.days} trading days of ${r.symbols.join(' and ')}, all with the same pretend $10,000 and the same costs. Just buying and holding was ${pct(r.hold.returnPct)}. `;
  s += `Best overall: ${line(best)}. `;
  s += beat.length ? `${beat.length} of them beat simply holding, led by ${beat[0].type}. ` : 'None of them beat simply holding over this stretch, which is common for day-trading rules once costs are counted. ';
  s += 'A high win rate alone doesn\'t mean much: what matters is return, the worst drop, and wins being bigger than losses. Past results don\'t promise future ones, and this is practice money only.';
  return s;
}
