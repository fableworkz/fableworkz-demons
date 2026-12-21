// The big test: is the winner really the best, or did it get lucky on 22 days and two stocks?
//   1. A longer history: about a year of minute prices (up, down and flat stretches).
//   2. More stocks: about 20 well-known, heavily traded ones, each tested on its own.
//   3. An untouched test period: each family of strategies picks its best setting on the older two thirds of the
//      year only, and that choice is then scored on the most recent third, which it never saw.
// Everything is compared with simply buying and holding the same stock over the same days, after the same costs.
// One stock at a time, so the computer's memory stays free. Practice money only: nothing here can place an order.
import { runLabAsync } from './lab.js';
import { describe, KIND_NAMES } from './strategy.js';

export const BIG_STOCKS = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AMD', 'NFLX', 'AVGO', 'JPM', 'V', 'COST', 'WMT', 'KO', 'PLTR', 'UBER', 'CRM', 'ORCL', 'DIS'];
const etDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// The settings each family can choose from. Fixed, common values, not fitted to any one run.
export function bigGrid(liveBest = []) {
  const g = [];
  const add = (family, v) => g.push({ ...v, id: `g${g.length}`, family });
  for (const fast of [5, 15, 30]) for (const filter of [undefined, 'daily']) add('Opening range', { kind: 'orb', mode: 'break', fast, slow: fast === 30 ? 120 : 90, threshold: 0, eod: true, ...(filter ? { filter } : {}) });
  add('Opening range', { kind: 'orb', mode: 'candle', fast: 5, slow: 30, threshold: 0, eod: true, filter: 'daily' });
  for (const threshold of [5, 10]) add('RSI(2) daily', { kind: 'rsi2', tf: 'day', fast: 5, slow: 200, threshold });
  add('Trend', { kind: 'momentum', tf: 5, fast: 6, slow: 24, threshold: 0.003, eod: true, filter: 'daily' });
  add('Trend', { kind: 'momentum', tf: 15, fast: 4, slow: 16, threshold: 0.004, eod: true, filter: 'daily' });
  liveBest.slice(0, 3).forEach((v, i) => { const { lessons, orb, id, ...rest } = v; add(`Your bot ${i + 1}`, rest); });
  return g;
}

function sumUp(rows) {
  const n = rows.length; if (!n) return null;
  const avg = k => rows.reduce((a, r) => a + (r[k] || 0), 0) / n;
  const trips = rows.reduce((a, r) => a + r.roundTrips, 0), wins = rows.reduce((a, r) => a + Math.round((r.winRate || 0) * r.roundTrips / 100), 0);
  return { stocks: n, avgReturn: +avg('returnPct').toFixed(2), avgHold: +avg('hold').toFixed(2), avgVsHold: +avg('vsHold').toFixed(2), beatShare: Math.round(rows.filter(r => r.vsHold > 0).length / n * 100),
    trades: trips, winRate: trips ? Math.round(wins / trips * 100) : null, avgMaxDD: +avg('maxDD').toFixed(2), fees: Math.round(rows.reduce((a, r) => a + r.fees, 0)) };
}

// broker: history([sym], tradingDays) and dailyBars(sym, days). Returns everything the report and screen need.
export async function runBig({ broker, symbols = BIG_STOCKS, days = 252, testShare = 1 / 3, cash = 10000, costBps = 5, liveBest = [], onProgress = () => {}, pause = () => new Promise(r => setImmediate(r)) } = {}) {
  const grid = bigGrid(liveBest), pick = {}, test = {}, used = [], skipped = [];
  let from = null, cut = null, to = null;
  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i]; onProgress(i, symbols.length, sym);
    let bars, daily;
    try { bars = ((await broker.history([sym], days)) || {})[sym] || []; daily = broker.dailyBars ? await broker.dailyBars(sym, Math.round(days * 1.45) + 300) : []; } catch { skipped.push(sym); continue; }
    const dayList = [...new Set(bars.map(b => etDay(b.t)))].sort();
    if (dayList.length < 60) { skipped.push(sym); continue; } // under about 3 months of history (a new stock, or the data didn't come)
    const cutDay = dayList[Math.floor(dayList.length * (1 - testShare))];
    const older = bars.filter(b => etDay(b.t) < cutDay), recent = bars.filter(b => etDay(b.t) >= cutDay);
    const opts = { cash, costBps, daily: { [sym]: daily } };
    for (const [part, hist, out] of [['pick', older, pick], ['test', recent, test]]) {
      const r = await runLabAsync({ [sym]: hist }, grid, opts, pause);
      for (const row of r.rows) (out[row.variant.id] ||= []).push({ ...row, hold: r.hold.returnPct, variant: undefined });
      if (part === 'test') await pause();
    }
    used.push(sym);
    from = !from || dayList[0] < from ? dayList[0] : from; to = !to || dayList[dayList.length - 1] > to ? dayList[dayList.length - 1] : to; cut = cutDay;
    bars = null; await pause();
  }
  const rows = grid.map(v => ({ id: v.id, family: v.family, name: describe(v), type: KIND_NAMES[v.kind] || v.kind, pick: sumUp(pick[v.id] || []), test: sumUp(test[v.id] || []) }))
    .filter(r => r.test).sort((a, b) => b.test.avgVsHold - a.test.avgVsHold);
  // Each family's choice, made on the older data only, then judged on the recent months.
  const chosen = [];
  for (const fam of [...new Set(grid.map(v => v.family))]) {
    const mem = rows.filter(r => r.family === fam && r.pick); if (!mem.length) continue;
    const best = mem.slice().sort((a, b) => (b.pick.avgVsHold - 0.5 * b.pick.avgMaxDD) - (a.pick.avgVsHold - 0.5 * a.pick.avgMaxDD))[0];
    chosen.push({ family: fam, name: best.name, pick: best.pick, test: best.test });
  }
  chosen.sort((a, b) => b.test.avgVsHold - a.test.avgVsHold);
  const orb15 = rows.find(r => /first 15 minutes/.test(r.name) && !/20-day/.test(r.name));
  return { at: Date.now(), symbols: used, skipped, from, cut, to, days, rows, chosen, orb15: orb15 || null };
}

export function bigSay(r) {
  if (!r || !r.rows || !r.rows.length) return "The big test couldn't get enough past prices. Check the trading keys and the internet, then try again.";
  const p = n => `${n >= 0 ? 'up' : 'down'} ${Math.abs(n).toFixed(1)}%`;
  const vs = n => `${n >= 0 ? 'ahead of' : 'behind'} holding by ${Math.abs(n).toFixed(1)} points`;
  const top = r.chosen[0], good = r.chosen.filter(c => c.test.avgVsHold > 0 && c.test.beatShare >= 50);
  let s = `Big test done: ${r.symbols.length} stock${r.symbols.length === 1 ? "" : "s"}, ${r.from} to ${r.to}. Each family picked its best setting on the data before ${r.cut}, then I scored that pick on the months after, which it never saw. `;
  s += `On those unseen months, the best was ${top.family} (${top.name}): ${p(top.test.avgReturn)} on average per stock, ${vs(top.test.avgVsHold)}, beating holding on ${top.test.beatShare}% of stocks, with ${top.test.trades} trades. `;
  if (r.orb15) s += `The 15-minute opening range from your first lab was ${vs(r.orb15.test.avgVsHold)} on the unseen months, beating holding on ${r.orb15.test.beatShare}% of stocks. `;
  s += good.length ? `${good.length === 1 ? 'Only that one' : good.length + ' families'} beat holding on average and on at least half the stocks. ` : 'No family beat simply holding on the unseen months, so holding is the honest winner here. ';
  s += 'Past results don\'t promise future ones, and this is practice money only.';
  return s;
}
