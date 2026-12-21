// What you own: you tell Jarvis when you buy or sell ("I bought $50 of Anthropic", "I sold 2 shares of Nvidia",
// "I have 3 shares of Anthropic"), and it keeps count so its answers and "how much should I buy" know what you hold.
// Record-keeping only: Jarvis never connects to Cash App or any account and never trades. Kept in data/holdings.json
// on this PC (the data folder is never uploaded).
import fs from 'node:fs';
import path from 'node:path';
import { TICKERS } from './engine.js';

const NAMES = { ANT: 'Anthropic', NVDA: 'NVIDIA', AAPL: 'Apple', MSFT: 'Microsoft', AMZN: 'Amazon', GOOGL: 'Google', META: 'Meta', TSLA: 'Tesla', SPY: 'the S&P 500' };
const num = s => Number(String(s).replace(/,/g, ''));
const money = n => '$' + (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2));
const sharesTxt = n => { const r = n >= 10 ? +n.toFixed(2) : +n.toFixed(4); return `${r} share${r === 1 ? '' : 's'}`; };
export const nameOf = sym => NAMES[sym] || sym;

function stockIn(t, known = []) {
  for (const [k, v] of Object.entries(TICKERS).sort((a, b) => b[0].length - a[0].length)) if (new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) return v;
  for (const s of known) if (new RegExp(`\\b${s.toLowerCase()}\\b`).test(t)) return s;
  const m = /(?:^|\s)\$([a-z]{1,5})\b(?!\s*\d)/.exec(t) || /\b(?:of|in)\s+([a-z]{1,5})\s+(?:stock|shares?)\b/.exec(t); // "$ANT", "of RBLX stock"; a bare word could be anything
  if (m && !/^(it|that|them|this|my|the|stock|money)$/.test(m[1])) return m[1].toUpperCase();
  return null;
}

// Reads what you said. null when it isn't about your own stocks.
export function parseHolding(text, known = []) {
  const t = String(text || '').toLowerCase().replace(/[!?]+$/, '').replace(/\.$/, '').trim();
  if (!t || /\b(should i|how much should|how many should|what if|if i (bought|buy|sold|sell))\b/.test(t)) return null; // questions about buying go to the advice
  if (/^(undo that|undo my last (buy|sale|stock change)|that was wrong,? undo it)$/.test(t)) return { act: 'undo' };
  const fg = /^(?:forget|clear|delete|reset|remove|erase) (all (?:of )?)?my (.+)$/.exec(t);
  if (fg) {
    const rest = fg[2], sym = stockIn(rest, known), word = /\b(stocks|holdings|shares|portfolio|positions)\b/.test(rest);
    if (sym && !fg[1]) return { act: 'forget', sym };
    if (word && /^(stocks|holdings|shares|portfolio|positions|stock list)$/.test(rest)) return { act: 'clear' };
    return null;
  }
  if (/^(what (stocks |shares )?do i (own|have|hold)|what'?s in my portfolio|(show|read|list) my (stocks|holdings|portfolio|shares)|my (stocks|holdings|portfolio)|how (are|is) my (stocks|shares|holdings|portfolio)( doing)?|how much (are )?my (stocks|shares) worth)$/.test(t)) return { act: 'list' };
  const one = /^how (much|many shares of) (.+?) do i (have|own|hold)$|^how much is my (.+?) worth$/.exec(t);
  if (one) { const sym = stockIn(one[2] || one[4], known); return sym ? { act: 'list', sym } : null; }

  const buy = /\bi (just |also |finally )?(bought|purchased|picked up|got|put|invested|added)\b/.test(t);
  const sell = /\bi (just |also )?(sold|cashed out|took out)\b/.test(t);
  const set = /\bi (now |currently )?(have|own|hold)\b/.test(t) && !buy && !sell;
  if (!buy && !sell && !set) return null;
  const sym = stockIn(t, known);
  if (!sym) return null;
  if (sell && /\b(all|everything|all of)\b/.test(t) && !/\$\s?\d|\d\s*(dollars|bucks|shares?)/.test(t)) return { act: 'sellAll', sym };
  const sh = /(\d[\d,]*(?:\.\d+)?|half|one|a)\s+(?:a\s+)?shares?\b/.exec(t);
  const shares = sh ? (sh[1] === 'half' ? 0.5 : sh[1] === 'one' || sh[1] === 'a' ? 1 : num(sh[1])) : null;
  const each = /(?:\bat|\$\s?\d[\d,]*(?:\.\d+)?\s*(?:each|a share|per share))/.test(t) ? (/\bat\s+\$?\s?(\d[\d,]*(?:\.\d+)?)/.exec(t) || /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(?:each|a share|per share)/.exec(t)) : null;
  const price = each ? num(each[1]) : null;
  const dl = /\$\s?(\d[\d,]*(?:\.\d+)?)(?!\s*(?:each|a share|per share))/.exec(t.replace(/\bat\s+\$?\s?\d[\d,]*(?:\.\d+)?/, '')) || /(\d[\d,]*(?:\.\d+)?)\s*(?:dollars|bucks|usd)\b/.exec(t);
  let dollars = dl ? num(dl[1]) : null;
  if (shares != null && dollars != null && !/\bfor\b/.test(t)) dollars = null; // "2 shares at $430": the $ is the price
  if (shares == null && dollars == null) return null;
  if (!(shares > 0 || dollars > 0)) return null;
  return { act: sell ? 'sell' : set ? 'set' : 'buy', sym, shares, dollars, price };
}



// What to do with a stock you hold: Hold, Add, Trim or Look again, with the plain reason. Built from Jarvis's read
// (analyst moves, news, trend, how jumpy it is), how much of what you own it is, and how far up or down you are.
// A suggestion only: the call is yours, and Jarvis never trades.
export function holdAdvice(row, view, count = 1) {
  const n = row.name, lean = view && view.lean, conf = view ? view.confidence : 0, why0 = view && view.reasons && view.reasons[0] ? view.reasons[0].replace(/\.$/, '') : '';
  const big = count > 1 && row.alloc >= 60, g = row.gainPct;
  const read = view ? `My read leans ${lean} (${conf}% confident)${why0 ? `: ${why0}` : ''}.` : "I don't have a read on it yet.";
  if (lean === 'sell' && conf >= 50) return { action: 'Trim', why: `${read} Selling some would lower what you lose if it keeps sliding.` };
  if (g != null && g <= -20 && lean !== 'buy') return { action: 'Look again', why: `You're down ${Math.abs(g).toFixed(0)}% on ${n}. ${read} Decide whether the reason you bought still holds.` };
  if (big && (lean !== 'buy' || (g != null && g >= 25))) return { action: 'Trim', why: `${n} is ${row.alloc.toFixed(0)}% of what you own, so one bad day for it hits you hard. ${read}` };
  if (g != null && g >= 40 && lean !== 'buy') return { action: 'Trim', why: `You're up ${g.toFixed(0)}% on ${n}. Taking some off locks part of that in. ${read}` };
  if (lean === 'buy' && conf >= 55 && !big) return { action: 'Add', why: `${read} Ask "how much ${n} should I buy" for an amount that fits your risk.` };
  if (view && view.risk && view.risk.level === 'high') return { action: 'Hold', why: `${read} It's a jumpy stock (${view.risk.why}), so keep it a size you're fine seeing swing.` };
  return { action: 'Hold', why: `${read} Nothing strong enough to change course.` };
}

// ---- Analytics ----
const etDay = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// One change to what you own, replayed: shares and what you put in after it. p is that day's price.
function applyEntry(st, e, p) {
  const sh = e.shares != null ? e.shares : e.dollars && p ? e.dollars / p : 0, dol = e.dollars != null ? e.dollars : sh && p ? sh * p : 0;
  if (e.act === 'buy') { st.sh += sh; st.inv += dol; }
  else if (e.act === 'set') { st.sh = sh; st.inv = dol; }
  else if (e.act === 'sell') { const left = Math.max(0, st.sh - sh); st.inv = st.sh > 0 ? st.inv * left / st.sh : Math.max(0, st.inv - dol); st.sh = left; }
  else if (e.act === 'sellAll') { st.sh = 0; st.inv = 0; }
  return { sh, dol };
}
// Value over time from the day of your first buy: each day's closing prices times what you held that day.
// Also what the same money would be worth in the S&P 500, bought and sold on the same days.
// journal: [{ t, sym, act, shares, dollars, price }]; bars: { SYM: [{ t, c }] } (daily closes, SPY included); prices: today's.
export function buildHistory(journal, bars, prices = {}, now = Date.now()) {
  const js = [...journal].sort((a, b) => a.t - b.t);
  if (!js.length) return { points: [], spyWorth: null, spyFrom: null };
  const from = etDay(js[0].t), today = etDay(now);
  const closes = {}; for (const [sym, bs] of Object.entries(bars || {})) { closes[sym] = {}; for (const b of bs || []) closes[sym][etDay(b.t)] = b.c; }
  const dates = [...new Set(Object.values(closes).flatMap(m => Object.keys(m)).filter(d => d >= from && d < today).concat(today))].sort();
  const syms = [...new Set(js.map(e => e.sym))], st = {}, last = {}, spy = { per: {} };
  for (const s of syms) st[s] = { sh: 0, inv: 0 };
  let i = 0, spyLast = null; const points = [];
  for (const d of dates) {
    for (const s of [...syms, 'SPY']) { const c = d === today && prices[s] > 0 ? prices[s] : closes[s] && closes[s][d]; if (c > 0) last[s] = c; }
    if (last.SPY) spyLast = last.SPY;
    for (; i < js.length && etDay(js[i].t) <= d; i++) {
      const e = js[i], s = e.sym, before = st[s].sh, p = e.price || last[s] || null;
      const { dol } = applyEntry(st[s], e, p);
      if (spyLast) { // the same money in the S&P 500
        const k = spy.per[s] || 0;
        if (e.act === 'buy') spy.per[s] = k + dol / spyLast;
        else if (e.act === 'set') spy.per[s] = dol / spyLast;
        else if (e.act === 'sellAll') spy.per[s] = 0;
        else if (e.act === 'sell') spy.per[s] = before > 0 ? k * st[s].sh / before : 0;
      }
    }
    let worth = 0, invested = 0;
    for (const s of syms) { worth += last[s] ? st[s].sh * last[s] : st[s].inv; invested += st[s].inv; }
    points.push({ d, worth: +worth.toFixed(2), invested: +invested.toFixed(2) });
  }
  const spyNow = prices.SPY > 0 ? prices.SPY : spyLast;
  const spyWorth = spyNow && Object.keys(spy.per).length ? +Object.values(spy.per).reduce((a, b) => a + b * spyNow, 0).toFixed(2) : null;
  return { points: points.slice(-400), spyWorth, spyFrom: from };
}

export function holdingsStore(file) {
  let data = { stocks: {}, last: null, journal: [] };
  try { data = { stocks: {}, last: null, journal: [], ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const log = (e) => { data.journal = [...(data.journal || []), e].slice(-2000); };
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 1)); } catch {} };
  const worth = (h, p) => h.shares != null && p > 0 ? h.shares * p : h.invested;

  function lineFor(sym, prices) {
    const h = data.stocks[sym]; if (!h) return null;
    const p = prices[sym], w = worth(h, p);
    if (h.shares == null) return `${money(+h.invested || 0)} of ${nameOf(sym)}`; // bought when there was no price to count shares
    const gain = h.invested > 0 && p > 0 && !h.noBasis ? (w / h.invested - 1) * 100 : null; // "I have 3 shares" doesn't say what you paid
    return `${sharesTxt(h.shares)} of ${nameOf(sym)}, worth about ${money(w)}` + (gain == null ? '' : ` (you put in ${money(h.invested)}, ${gain >= 0 ? 'up' : 'down'} ${Math.abs(gain).toFixed(1)}%)`);
  }

  return {
    get: sym => data.stocks[sym] || null,
    journal: () => [...(data.journal || [])],
    // Everything for the analytics page. dayPct: { SYM: today's move in % }, bars: daily closes (SPY too).
    analytics(prices = {}, dayPct = {}, bars = {}, now = Date.now()) {
      const rows = Object.entries(data.stocks).map(([sym, h]) => {
        const w = +worth(h, prices[sym]) || 0, basis = !h.noBasis && h.shares != null && prices[sym] > 0 && h.invested > 0;
        const d = dayPct[sym];
        return { sym, name: nameOf(sym), shares: h.shares, price: prices[sym] || null, worth: +w.toFixed(2), invested: +(+h.invested || 0).toFixed(2),
          gain: basis ? +(w - h.invested).toFixed(2) : null, gainPct: basis ? +((w / h.invested - 1) * 100).toFixed(2) : null,
          todayPct: d != null ? +d.toFixed(2) : null, today: d != null ? +(w - w / (1 + d / 100)).toFixed(2) : null };
      }).sort((a, b) => b.worth - a.worth);
      const total = rows.reduce((a, r) => a + r.worth, 0);
      for (const r of rows) r.alloc = total > 0 ? +(r.worth / total * 100).toFixed(1) : 0;
      const known = rows.filter(r => r.gain != null), kw = known.reduce((a, r) => a + r.worth, 0), ki = known.reduce((a, r) => a + r.invested, 0);
      const td = rows.filter(r => r.today != null), today = td.reduce((a, r) => a + r.today, 0), tw = td.reduce((a, r) => a + r.worth, 0);
      const h = buildHistory(data.journal || [], bars, prices, now);
      const ranked = known.slice().sort((a, b) => b.gainPct - a.gainPct);
      return {
        total: { worth: +total.toFixed(2), invested: +ki.toFixed(2), gain: known.length ? +(kw - ki).toFixed(2) : null, gainPct: ki > 0 ? +((kw / ki - 1) * 100).toFixed(2) : null,
          today: td.length ? +today.toFixed(2) : null, todayPct: td.length && tw - today > 0 ? +(today / (tw - today) * 100).toFixed(2) : null },
        stocks: rows, history: h.points, spy: h.spyWorth != null ? { worth: h.spyWorth, since: h.spyFrom } : null,
        best: ranked[0] || null, worst: ranked.length > 1 ? ranked[ranked.length - 1] : null,
        activity: (data.journal || []).slice(-12).reverse().map(e => ({ ...e, name: nameOf(e.sym) })),
      };
    },
    symbols: () => Object.keys(data.stocks),
    worth(sym, prices = {}) { const h = data.stocks[sym]; return h ? worth(h, prices[sym]) : null; },
    // For the AI's facts and the dashboard.
    summary(prices = {}) {
      return Object.entries(data.stocks).map(([sym, h]) => ({ sym, name: nameOf(sym), shares: h.shares, invested: +(+h.invested || 0).toFixed(2), worth: +(+worth(h, prices[sym]) || 0).toFixed(2) }));
    },
    line(prices = {}) {
      const ls = Object.keys(data.stocks).map(s => lineFor(s, prices)).filter(Boolean);
      return ls.length ? `What they told Jarvis they own (their own record, not a live account): ${ls.join('; ')}.` : '';
    },
    // Does what you said and answers in plain words.
    apply(p, prices = {}, now = Date.now()) {
      const sym = p.sym, cur = prices[sym] > 0 ? prices[sym] : null;
      if (p.act === 'list') {
        if (p.sym) { const l = lineFor(sym, prices); return l ? `You have ${l}.` : `You haven't told me about any ${nameOf(sym)}. Say something like: I bought $50 of ${nameOf(sym)}.`; }
        const ls = Object.keys(data.stocks).map(s => lineFor(s, prices)).filter(Boolean);
        if (!ls.length) return "You haven't told me about any stocks yet. When you buy, say something like: I bought $50 of Anthropic, or I bought 2 shares of Nvidia.";
        const total = Object.entries(data.stocks).reduce((a, [s, h]) => a + (+worth(h, prices[s]) || 0), 0);
        return `You own ${ls.join('; ')}.` + (ls.length > 1 ? ` That's about ${money(total)} in all.` : '');
      }
      if (p.act === 'undo') {
        if (!data.last || now - data.last.at > 30 * 60000) return "There's nothing recent to undo.";
        const { sym: s, before } = data.last; if (before) data.stocks[s] = before; else delete data.stocks[s];
        if (data.journal && data.journal.length && data.journal[data.journal.length - 1].sym === s) data.journal.pop();
        data.last = null; save(); return `Undone. ${data.stocks[s] ? `You have ${lineFor(s, prices)}.` : `${nameOf(s)} is off your list.`}`;
      }
      if (p.act === 'clear') { data = { stocks: {}, last: null, journal: [] }; save(); return "Okay, I've cleared everything you told me you own."; }
      const before = data.stocks[sym] ? JSON.parse(JSON.stringify(data.stocks[sym])) : null;
      if (p.act === 'forget') { if (!before) return `You haven't told me about any ${nameOf(sym)}.`; delete data.stocks[sym]; data.journal = (data.journal || []).filter(e => e.sym !== sym); data.last = null; save(); return `Okay, ${nameOf(sym)} is off your list.`; }
      if (p.act === 'sellAll') {
        if (!before) return `You haven't told me about any ${nameOf(sym)}, so there's nothing to take off.`;
        delete data.stocks[sym]; data.last = { sym, before, at: now }; log({ t: now, sym, act: 'sellAll' }); save();
        return `Got it, you sold all your ${nameOf(sym)}. It's off your list. Say undo that if I got it wrong.`;
      }
      const price = p.price || (p.dollars && p.shares ? p.dollars / p.shares : null) || cur;
      const shares = p.shares != null ? p.shares : p.dollars && price ? p.dollars / price : null;
      const dollars = p.dollars != null ? p.dollars : p.shares && price ? p.shares * price : null;
      const h = before ? { ...before } : { shares: 0, invested: 0, lots: [] };
      if (p.act === 'set') {
        h.shares = shares; h.invested = dollars != null ? dollars : h.invested; h.noBasis = true;
      } else if (p.act === 'buy') {
        h.shares = h.shares != null && shares != null ? h.shares + shares : null; h.invested = (+h.invested || 0) + (dollars || 0);
      } else { // sell
        if (!before) return `You haven't told me you own any ${nameOf(sym)}. If you do, say how much first, like: I have 2 shares of ${nameOf(sym)}.`;
        if (h.shares != null && shares != null) {
          const left = Math.max(0, h.shares - shares); h.invested = h.shares > 0 ? h.invested * left / h.shares : 0; h.shares = left;
        } else h.invested = Math.max(0, (+h.invested || 0) - (dollars || 0));
      }
      if (h.shares != null) h.shares = +h.shares.toFixed(6);
      h.lots = [...(h.lots || []), { t: now, act: p.act, shares: shares != null ? +shares.toFixed(6) : null, dollars: dollars != null ? +dollars.toFixed(2) : null, price: price || null }].slice(-40);
      if (p.act === 'sell' && !(h.shares > 0) && !(h.invested > 0)) delete data.stocks[sym]; else data.stocks[sym] = h;
      data.last = { sym, before, at: now }; log({ t: now, sym, act: p.act, shares: shares != null ? +shares.toFixed(6) : null, dollars: dollars != null ? +dollars.toFixed(2) : null, price: price || null }); save();
      const what = p.act === 'set' ? 'Got it' : p.act === 'buy' ? `Got it, you bought ${dollars != null ? money(dollars) : sharesTxt(shares)} of ${nameOf(sym)}` : `Got it, you sold ${dollars != null ? money(dollars) : sharesTxt(shares)} of ${nameOf(sym)}`;
      const at = p.act !== 'set' && shares != null && dollars != null && price ? ` (about ${sharesTxt(shares)} at ${money(price)})` : '';
      const now2 = data.stocks[sym] ? ` You now have ${lineFor(sym, prices)}.` : ` That was all of it, so ${nameOf(sym)} is off your list.`;
      const noPrice = shares == null ? ` I don't have a price for ${sym} yet, so I'm counting it in dollars until I do.` : '';
      return `${what}${at}.${now2}${noPrice} Say undo that if I got it wrong.`;
    },
  };
}
