// The big test: is the winner really the best, or did it get lucky on 22 days and two stocks?
//   1. A longer history: about a year of minute prices (up, down and flat stretches).
//   2. More stocks: about 20 well-known, heavily traded ones, each tested on its own.
//   3. An untouched test period: each family of strategies picks its best setting on the older two thirds of the
//      year only, and that choice is then scored on the most recent third, which it never saw.
// Everything is compared with simply buying and holding the same stock over the same days, after the same costs.
// One stock at a time, so the computer's memory stays free. Practice money only: nothing here can place an order.
import { runLabOffThread } from './labpool.js';
import { describe, KIND_NAMES, nyDay } from './strategy.js';

export const BIG_STOCKS = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AMD', 'NFLX', 'AVGO', 'JPM', 'V', 'COST', 'WMT', 'KO', 'PLTR', 'UBER', 'CRM', 'ORCL', 'DIS'];
const etDay = nyDay; // the New York date (fast: worked out once per hour)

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
// The test itself runs on a second thread (labpool.js), so Jarvis keeps answering while it works.
// signal: an AbortSignal, to stop it ("stop the big test"). onSave(state) after each stock, and resume: that saved
// state, so a restart (an update, or the PC going to sleep) carries on from the next stock instead of starting over.
// A stock whose prices don't come within stockTimeoutMs is skipped, so one stuck download can't hold up the rest.
export async function runBig({ broker, symbols = BIG_STOCKS, days = 252, testShare = 1 / 3, cash = 10000, costBps = 5, liveBest = [], onProgress = () => {}, signal = null, resume = null, onSave = () => {}, stockTimeoutMs = 10 * 60000, runPart = null } = {}) {
  const st = resume && resume.v === 1 && Array.isArray(resume.grid) ? resume
    : { v: 1, startedAt: Date.now(), symbols, days, grid: bigGrid(liveBest), pick: {}, test: {}, used: [], skipped: [], from: null, cut: null, to: null, next: 0 };
  const { grid, pick, test, used, skipped } = st;
  const run = runPart || ((h, g, o) => runLabOffThread(h, g, o, { signal }));
  const stopped = () => { if (signal && signal.aborted) throw new Error('stopped'); };
  const inTime = (p, what) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} took too long`)), stockTimeoutMs);
    p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
  for (let i = st.next; i < st.symbols.length; i++) {
    stopped();
    const sym = st.symbols[i]; onProgress(i, st.symbols.length, sym);
    try {
      const bars = ((await inTime(broker.history([sym], st.days), 'the prices')) || {})[sym] || [];
      const daily = broker.dailyBars ? await inTime(broker.dailyBars(sym, Math.round(st.days * 1.45) + 300), 'the daily prices') : [];
      stopped();
      const dayList = [...new Set(bars.map(b => etDay(b.t)))].sort();
      if (dayList.length < 60) skipped.push(sym); // under about 3 months of history (a new stock, or the data didn't come)
      else {
        const cutDay = dayList[Math.floor(dayList.length * (1 - testShare))];
        const older = bars.filter(b => etDay(b.t) < cutDay), recent = bars.filter(b => etDay(b.t) >= cutDay);
        const opts = { cash, costBps, daily: { [sym]: daily } };
        for (const [hist, out] of [[older, pick], [recent, test]]) {
          const r = await inTime(run({ [sym]: hist }, grid, opts), 'the test');
          for (const row of r.rows) (out[row.variant.id] ||= []).push({ ...row, hold: r.hold.returnPct, variant: undefined });
        }
        used.push(sym);
        st.from = !st.from || dayList[0] < st.from ? dayList[0] : st.from; st.to = !st.to || dayList[dayList.length - 1] > st.to ? dayList[dayList.length - 1] : st.to; st.cut = cutDay;
      }
    } catch (e) {
      if (signal && signal.aborted) throw new Error('stopped');
      skipped.push(sym);
    }
    st.next = i + 1;
    try { await onSave(st); } catch {}
  }
  const { from, cut, to } = st;
  const rows = grid.map(v => { const { id, family, ...cfg } = v; return { id, family, cfg, name: describe(v), type: KIND_NAMES[v.kind] || v.kind, pick: sumUp(pick[v.id] || []), test: sumUp(test[v.id] || []) }; })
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
  return { at: Date.now(), symbols: used, skipped, from, cut, to, days: st.days, rows, chosen, orb15: orb15 || null };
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
