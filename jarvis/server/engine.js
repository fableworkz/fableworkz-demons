// Ties it together. Each tick (while the market is open):
//   1. pull recent prices
//   2. every variant trades its own simulated portfolio
//   3. the champion variant's signals become trade proposals for the account
//   4. every so often, evolve the population
// No order reaches the broker until approve() is called with a proposal id.
import { signal, describe } from './strategy.js';
import { newPortfolio, returnPct, value, track } from './paper.js';
import { scorecard, BENCH } from './scorecard.js';
import { checkStock, QUIET } from './autoalerts.js';
import { seedVariants, evolve, champion, rank, addMissingKinds, KIND_CAP, NEW_SEEDS } from './evolve.js';
import { committeeVote, COMMITTEE } from './committee.js';
import { KIND_NAMES } from './strategy.js';
import { trade, avoids, context, learned, lessonText } from './learn.js';
import { startDay, buildReport, dayKey } from './report.js';
import { labLineup } from './lab.js';
import { runLabOffThread } from './labpool.js';
import { bigGrid } from './biglab.js';
import { rebalance } from './evolve.js';
import { newInvest, investTick, investSummary } from './invest.js';
import { pickStocks } from './picker.js';
import { advise } from './analysts.js';
import { nightTrain, nightLine } from './night.js';

// Your watchlist: "add Apple to my watchlist". Common names become tickers; a ticker you say works as is.
export const TICKERS = { apple: 'AAPL', microsoft: 'MSFT', amazon: 'AMZN', google: 'GOOGL', alphabet: 'GOOGL', meta: 'META', facebook: 'META', tesla: 'TSLA', nvidia: 'NVDA', amd: 'AMD', netflix: 'NFLX', intel: 'INTC', anthropic: 'ANT', roblox: 'RBLX', palantir: 'PLTR', uber: 'UBER', disney: 'DIS', 'coca cola': 'KO', coke: 'KO', nike: 'NKE', paypal: 'PYPL', spotify: 'SPOT', snapchat: 'SNAP', snap: 'SNAP', walmart: 'WMT', costco: 'COST', broadcom: 'AVGO', oracle: 'ORCL', salesforce: 'CRM', shopify: 'SHOP', 'jp morgan': 'JPM', jpmorgan: 'JPM', visa: 'V', 'the s&p': 'SPY', 's&p 500': 'SPY', 'the s and p': 'SPY', nasdaq: 'QQQ', micron: 'MU' };
export function parseWatch(text) {
  const t = String(text || '').toLowerCase().replace(/[?.!]+$/, '').trim();
  const m = t.match(/^(?:add|put) (.+?) (?:to|on) (?:my |the )?watch ?list$|^(?:watch|keep an eye on|track) (.+? (?:stock|shares)|\$[a-z]{1,5})(?: for me)?$/); // "watch Netflix" alone could mean the show, so a bare watch needs "stock"
  const r = t.match(/^(?:remove|take|drop) (.+?) (?:from|off) (?:my |the )?watch ?list$|^stop (?:watching|tracking) (.+?)(?: stock| shares)?$/);
  if (/^(?:what'?s|show|read) (?:on )?(?:my |the )?watch ?list$|^what am i watching$/.test(t)) return { list: true };
  const raw = (m && (m[1] || m[2])) || (r && (r[1] || r[2])); if (!raw) return null;
  const name = raw.replace(/\b(stock|stocks|shares)\b/g, '').trim();
  const sym = TICKERS[name] || (/^\$?[a-z]{1,5}$/.test(name) ? name.replace('$', '').toUpperCase() : null);
  if (!sym) return null;
  return { sym, on: !!m };
}

// A nudge in plain words: what changed, Jarvis's lean, how sure, how risky, and that the call is yours.
export function adviceNudge(v, { why, day = 0, from = null } = {}) {
  const lean = { buy: 'leaning buy', sell: 'leaning sell', hold: 'leaning hold' }[v.lean];
  const sure = v.confidence >= 65 ? `fairly confident (${v.confidence}%)` : v.confidence >= 40 ? `medium confidence (${v.confidence}%)` : `low confidence (${v.confidence}%)`;
  const lead = why === 'move' ? `${v.name} is ${day > 0 ? 'up' : 'down'} ${Math.abs(day).toFixed(1)}% today. My read is ${lean}`
    : why === 'analyst' ? `New analyst move on ${v.name}: ${v.latest ? v.latest.headline : 'a rating change'}. My read is ${lean}`
    : from ? `My read on ${v.name} changed from ${from} to ${lean}` : `My read on ${v.name} is ${lean}`;
  const reasons = (v.reasons || []).slice(0, 3).join('; ');
  const risk = v.risk && v.risk.level !== 'unknown' ? ` Risk is ${v.risk.level}: ${v.risk.why}.` : '';
  return `${lead}, ${sure}.${reasons ? ` Why: ${reasons}.` : ''}${risk} It's a guess, not a sure thing, and not financial advice. The call is yours; I can't trade your shares.`;
}

// Big, busy stocks the bots also practice on after hours, a different handful each session (practice only).
export const PRACTICE_POOL = ['AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AMD', 'NFLX', 'AVGO', 'JPM', 'V', 'KO', 'DIS', 'PLTR', 'UBER', 'INTC', 'COST', 'WMT', 'BAC', 'XOM', 'CRM', 'ORCL', 'SHOP', 'SNAP', 'RBLX', 'NKE', 'PYPL', 'SPY', 'QQQ', 'MU'];

// Share of closed practice trades that made money, or null before any.
export function winRate(pf) { const n = (pf.wins || 0) + (pf.losses || 0); return n ? Math.round(100 * (pf.wins || 0) / n) : null; }

export function initialState(cfg, now) {
  const variants = seedVariants();
  const portfolios = Object.fromEntries(variants.map(v => [v.id, newPortfolio(cfg.paperCash, now)]));
  return { variants, portfolios, proposals: [], prices: {}, ticks: 0, log: [], lastSignals: {}, invest: newInvest(cfg, now) };
}

const clean = v => { if (!v) return null; const { id, published, tuned, lessons, orb, fromLab, generation, parent, ...rest } = v; return rest; };

export class Engine {
  constructor({ broker, cfg, state, save = () => {}, now = () => Date.now(), analysts = null, busy = () => false }) {
    Object.assign(this, { broker, cfg, state, save, now, analysts, busy });
    // Bots from before the newer kinds (RSI, breakout, MACD) existed get one of each, and the committee joins.
    if (state && state.variants) {
      const added = addMissingKinds(state, newPortfolio, cfg.paperCash, now());
      if (added.length) this.note(`New kinds of practice bots joined: ${added.map(v => describe(v)).join('; ')}.`);
      state.committee ||= { pf: newPortfolio(cfg.paperCash, now()), lessons: {}, votes: {} };
      if (!state.retuned2) {
        for (const v of state.variants) if (v.kind === 'rsi2' && v.tf !== 'day') { Object.assign(v, { tf: 'day', fast: 5, slow: 200, threshold: 10, eod: false, stop: undefined, lessons: {} }); state.portfolios[v.id] = newPortfolio(cfg.paperCash, now()); }
        const moms = rank(state.variants.filter(v => v.kind === 'momentum' && !(v.tf > 1)), state.portfolios, state.prices || {}, now(), 0, 0);
        const w = moms.length ? moms[moms.length - 1].v : null;
        if (w) { Object.assign(w, { tf: 5, fast: 6, slow: 24, threshold: 0.003, eod: true, filter: 'daily', lessons: {} }); state.portfolios[w.id] = newPortfolio(cfg.paperCash, now()); }
        state.retuned2 = now();
      }
      if (state.labBig && state.labBig.at && !(state.bigTunedAt >= state.labBig.at)) { try { this.tuneFromBig(state.labBig, now()); } catch {} }
      if (!state.retuned) { // once: no kind takes over, momentum trades less often, old lessons fade
        const joined = rebalance(state, cfg.paperCash, now());
        for (const v of state.variants) for (const l of Object.values(v.lessons || {})) if (!l.t) l.t = 0;
        state.retuned = now();
        if (joined.length) this.note(`Rebalanced the practice bots: ${joined.length} of the bots of one kind made way for other approaches.`);
      }
      if (state.watchlist && state.watchlist.length && analysts && analysts.setSymbols) analysts.setSymbols([...cfg.symbols, ...state.watchlist]);
    }
  }

  // Before a buy or a sell, the bots check what analysts and the news say (see analysts.js).
  // No buy when the view is clearly bad; no sell when it's clearly good, unless the trade is already down 3% or more.
  gate(symbol, side, price, entryPrice) {
    const v = this.analysts ? this.analysts.view(symbol) : null;
    if (!v) return true;
    if (side === 'buy') return v.score > -0.3;
    if (side === 'sell') return !(v.score >= 0.45 && (entryPrice == null || price >= entryPrice * 0.97));
    return true;
  }

  note(msg) {
    this.state.log.push({ t: this.now(), msg });
    if (this.state.log.length > 200) this.state.log.shift();
  }

  async tick() {
    const { cfg, state } = this;
    const now = this.now();
    this.expireProposals(now);
    await this.benchRefresh(now);
    if (!(await this.broker.isOpen())) {
      // News and analyst moves happen after hours too, so your stocks still get a read and a nudge when it changes.
      if (this.analysts) { try { await this.analysts.maybeRefresh(state.prices); } catch {} this.adviceCheck(now); }
      if (state.marketOpen === true) { this.closeDay(now); await this.train(now); await this.wrapUp(now); } // the market just closed: report, practice, wrap-up
      else await this.maybeTrainNight(now);
      state.marketOpen = false;
      await this.refreshQuotes(now, [...new Set([...cfg.symbols, ...(state.watchlist || []), ...((state.universe && state.universe.picked) || []), BENCH])]);
      if (!this.busy() && (!state.lab || now - state.lab.at > 20 * 3600000)) { try { await this.lab(20, now); } catch (e) { this.note(`The strategy lab couldn't run: ${e.message}`); } } // once a day, after hours
      this.save(state); return;
    }
    if (state.marketOpen === false) this.morningNote();
    state.marketOpen = true;
    if (this.analysts) { try { await this.analysts.maybeRefresh(state.prices); } catch (e) { this.note(`Couldn't check analyst news: ${e.message}`); } }
    this.adviceCheck(now);

    const auto = this.autoPaper();
    const held = await this.broker.positions();
    await this.maybePick(now, held);
    const syms = this.universe(held);
    const closes = await this.broker.closes(syms.includes(BENCH) ? syms : [...syms, BENCH]); // the S&P 500 too, for the recap and scorecard
    this.lastBars = Math.min(...cfg.symbols.map(s => (closes[s] || []).length));
    for (const sym of [...syms, BENCH]) {
      const c = closes[sym];
      if (c && c.length) state.prices[sym] = c[c.length - 1];
    }
    if (!state.day || state.day.key !== dayKey(now)) startDay(state, now);
    state.day.open = state.day.open || {};
    for (const sym of cfg.symbols) if (state.day.open[sym] == null && state.prices[sym] != null) state.day.open[sym] = state.prices[sym];

    for (const sym of [...(state.watchlist || []), BENCH]) if (state.day.open[sym] == null && state.prices[sym] != null) state.day.open[sym] = state.prices[sym];
    await this.refreshQuotes(now, [...new Set([...syms, BENCH])]);
    this.autoAlerts(now);

    // Long-term practice investing: its own pretend pot, bought and held for weeks or months.
    state.invest ||= newInvest(cfg, now);
    const bought = investTick(state.invest, state.prices, cfg.symbols, now, cfg.costBps);
    if (bought.includes('lump')) this.note(`Long-term practice: put the whole $${state.invest.pot.toLocaleString('en-US')} in, split across ${cfg.symbols.join(' and ')}, to hold.`);
    if (bought.includes('steady')) this.note(`Long-term practice: put $${state.invest.amount} in, split across ${cfg.symbols.join(' and ')}. Next one in ${state.invest.everyDays} days.`);

    const daily = await this.dailyFor(syms, now);
    // Background paper trading: every variant acts on its own simulated money.
    // With many stocks to choose from, each buy still uses a fair slice of the money (at most 5 slices).
    const slices = Math.max(cfg.symbols.length, Math.min(syms.length, 5));
    for (const v of state.variants) {
      for (const sym of syms) {
        const c = closes[sym];
        if (!c || !c.length || !(state.prices[sym] >= (this.mine(sym, held) ? 0 : 5))) continue;
        trade(state.portfolios[v.id], v, sym, signal(v, c, { t: now, sym, daily: daily[sym] }), state.prices[sym], c, now, { symbols: slices, costBps: cfg.costBps, gate: (s, side, p, e) => this.gate(s, side, p, e) });
      }
      track(state.portfolios[v.id], state.prices);
    }

    // The committee: acts only when most of the best bots agree.
    state.committee ||= { pf: newPortfolio(cfg.paperCash, now), lessons: {}, votes: {} };
    const ranked = rank(state.variants, state.portfolios, state.prices, now, cfg.minAgeMs, cfg.minTrades ?? 0);
    const panel = (ranked.filter(r => r.eligible).length >= 3 ? ranked.filter(r => r.eligible) : ranked).map(r => r.v);
    const cv = { ...COMMITTEE, lessons: state.committee.lessons };
    for (const sym of syms) {
      const c = closes[sym];
      if (!c || !c.length || !(state.prices[sym] >= (this.mine(sym, held) ? 0 : 5))) continue;
      const vote = committeeVote(panel, c, { ctx: { t: now, sym, daily: daily[sym] } });
      state.committee.votes[sym] = vote;
      trade(state.committee.pf, cv, sym, vote.sig, state.prices[sym], c, now, { symbols: slices, costBps: cfg.costBps, gate: (s, side, p, e) => this.gate(s, side, p, e) });
    }
    state.committee.lessons = cv.lessons || {};
    track(state.committee.pf, state.prices);

    // The current champion proposes trades for the real account.
    const champ = champion(state.variants, state.portfolios, state.prices, now, cfg.minAgeMs, cfg.minTrades ?? 0);
    state.championId = champ ? champ.id : null;
    if (champ) {
      for (const sym of auto ? syms : cfg.symbols) {
        const c = closes[sym];
        if (!c || !c.length) continue;
        const sig = signal(champ, c, { t: now, sym, daily: daily[sym] });
        state.lastSignals[sym] = sig;
        // The leader's lessons apply to you too: no buy in a setup it has learned loses money.
        if (sig === 'buy' && !held[sym]) {
          if (avoids(champ, context(c, now), now) || !this.gate(sym, 'buy', state.prices[sym], null) || (!this.mine(sym, held) && !(state.prices[sym] >= 5))) state.day.skippedProposals++;
          else if (auto) await this.autoTrade(sym, 'buy', champ, now, held);
          else this.propose(sym, 'buy', champ, now);
        }
        if (sig === 'sell' && held[sym] > 0) {
          if (auto) await this.autoTrade(sym, 'sell', champ, now, held);
          else this.propose(sym, 'sell', champ, now, held[sym]);
        }
      }
    }

    state.ticks++;
    if (state.ticks % cfg.evolveEveryTicks === 0) {
      const born = evolve(state, state.prices, now, cfg);
      if (born.length) { state.day.replaced += born.length; this.note(`Swapped out ${born.length} practice bots that did badly for copies of the best ones.`); }
    }
    this.save(state);
  }

  // Adds or removes a stock on your watchlist: the trading screen shows it with Jarvis's read, the practice bots
  // trade it with pretend money, and Jarvis nudges you when its read changes. Your real account is never touched.
  watch(sym, on) {
    const { state, cfg } = this;
    state.watchlist ||= [];
    if (on) { if (cfg.symbols.includes(sym) || state.watchlist.includes(sym)) return { say: `${sym} is already on your watchlist.` }; state.watchlist = state.watchlist.concat(sym).slice(-15); }
    else { if (!state.watchlist.includes(sym)) return { say: `${sym} isn't on your watchlist.` }; state.watchlist = state.watchlist.filter(x => x !== sym); }
    if (this.analysts && this.analysts.setSymbols) this.analysts.setSymbols([...cfg.symbols, ...state.watchlist]);
    this.save(state);
    return { say: on ? `Added ${sym} to your watchlist. You'll see it on the trading screen with my read, the practice bots will trade it with pretend money, and I'll give you a heads up when my read on it changes.` : `Took ${sym} off your watchlist.`, watchlist: [...cfg.symbols, ...state.watchlist] };
  }

  // Nudges about your own stocks: when Jarvis's read on one changes (say from hold to leaning sell), when a big
  // analyst move comes out, or when the price moves 5% or more in a day. At most one per stock every 6 hours, never
  // between 10 at night and 8 in the morning. Advice only, in plain words: Jarvis can't buy or sell your shares.
  adviceCheck(now) {
    const { state, cfg } = this;
    if (!this.analysts || cfg.adviceNudges === false) return [];
    const h = new Date(now).getHours(); if (h >= 22 || h < 8) return [];
    state.advice ||= {};
    const out = [];
    for (const sym of cfg.adviceSymbols || [...cfg.symbols, ...(state.watchlist || [])]) {
      const v = this.analysts.view(sym); if (!v) continue;
      const last = state.advice[sym], p = state.prices[sym], o = state.day && state.day.open ? state.day.open[sym] : null;
      const day = p && o ? (p / o - 1) * 100 : 0;
      const head = v.latest ? v.latest.headline : '';
      let why = null;
      if (!last) { if (v.lean !== 'hold' && v.confidence >= 55) why = 'read'; }
      else if (v.lean !== last.lean && v.confidence >= 45) why = 'read';
      else if (head && head !== last.head && /upgrad|downgrad/i.test(head)) why = 'analyst';
      else if (state.autoAlertsOff && Math.abs(day) >= 5 && !(last.bigMoveDay === dayKey(now))) why = 'move'; // big moves come from the automatic price alerts when they're on
      if (!why || (last && now - last.at < 6 * 3600000)) { if (!last) state.advice[sym] = { lean: v.lean, head, at: 0 }; continue; }
      const text = adviceNudge(v, { why, day, from: last && last.lean });
      state.advice[sym] = { lean: v.lean, head, at: now, bigMoveDay: Math.abs(day) >= 5 ? dayKey(now) : (last && last.bigMoveDay) };
      this.update('advice', text, { sym, name: v.name, lean: v.lean, confidence: v.confidence });
      out.push({ sym, why, text });
    }
    return out;
  }

  setAutoAlerts(on) { this.state.autoAlertsOff = !on; this.save(this.state); return on ? "Automatic price alerts are on. I'll tell you when one of your stocks makes a big or fast move, hits a one-month high or low, or crosses its 20-day average, between 8 AM and 10 PM." : "Automatic price alerts are off. Your own alerts, like \"tell me when NVDA goes above 200\", still work."; }
  // Automatic price alerts on your stocks and watchlist (see autoalerts.js). Only tells you; never trades.
  autoAlerts(now) {
    const { state, cfg } = this;
    const syms = [...new Set([...cfg.symbols, ...(state.watchlist || [])])];
    state.trail ||= {};
    for (const sym of syms) { const p = state.prices[sym]; if (p > 0) state.trail[sym] = [...(state.trail[sym] || []).filter(x => now - x.t < 75 * 60000), { t: now, p }]; }
    if (state.autoAlertsOff) return [];
    const h = new Date(now).getHours(); if (h >= QUIET.from || h < QUIET.to) return [];
    const today = dayKey(now), out = [];
    state.autoTold ||= {};
    for (const sym of syms) {
      let told = state.autoTold[sym]; if (!told || told.d !== today) told = state.autoTold[sym] = { d: today };
      if (told.at && now - told.at < 30 * 60000) continue;
      const v = this.analysts ? this.analysts.view(sym) : null;
      const a = checkStock({ sym, name: (v && v.name) || sym, price: state.prices[sym], open: state.day && state.day.open ? state.day.open[sym] : null,
        trail: state.trail[sym], closes: (v && v.closes) || [], daily: v && v.risk ? v.risk.daily : null, told, now });
      if (!a) continue;
      told[a.key] = a.value; told.at = now;
      this.update('pricealert', `${a.text} Just so you know; it's not a sign to buy or sell.`, { sym, name: (v && v.name) || sym, alert: a.kind });
      if (this.onAlert) try { this.onAlert({ sym, up: /jumped|up |highest|climbed/.test(a.text) }); } catch {}
      out.push({ sym, ...a });
    }
    return out;
  }

  // Practice orders on their own happen only on the paper account. With a live account, this is always false.
  autoPaper() { return this.cfg.autoPaper === true && this.broker.live === false; }

  mine(sym, held = {}) {
    return this.cfg.symbols.includes(sym) || held[sym] > 0 || this.state.variants.some(v => (this.state.portfolios[v.id].positions || {})[sym] > 0);
  }

  // Today's stocks: your own list, plus what's held, plus the bots' picks.
  universe(held = {}) {
    const { state, cfg } = this;
    const keep = [...(state.watchlist || []), ...Object.keys(held), ...state.variants.flatMap(v => Object.keys(state.portfolios[v.id].positions || {}))];
    const picks = cfg.pickStocks && state.universe ? state.universe.picked : [];
    return [...new Set([...cfg.symbols, ...keep, ...picks])];
  }

  // Picks fresh stocks at the start of each day and once an hour after that.
  async maybePick(now, held = {}) {
    const { state, cfg } = this;
    if (!cfg.pickStocks || !this.broker.mostActive) return;
    const u = state.universe;
    if (u && u.day === dayKey(now) && now - u.at < 60 * 60000) return;
    const r = await pickStocks(this.broker, { base: cfg.symbols, keep: Object.keys(held), max: cfg.maxPicks || 15 });
    if (!r.picked.length) { if (u) u.at = now; return; }
    const before = new Set(u ? u.picked : []);
    const fresh = r.picked.filter(x => !before.has(x));
    state.universe = { day: dayKey(now), at: now, picked: r.picked, why: r.why };
    if (fresh.length) this.update('watch', `The practice bots are watching ${r.picked.length} stocks now, picked from today's most traded and biggest movers. New: ${fresh.slice(0, 6).map(x => `${x} (${r.why[x]})`).join(', ')}${fresh.length > 6 ? ` and ${fresh.length - 6} more` : ''}.`);
  }

  // One update for you, shown in Jarvis.
  update(kind, text, extra = null) {
    const { state } = this;
    const t = this.now();
    (state.updates ||= []).push({ id: `u${t.toString(36)}${state.updates.length}`, t, kind, text, ...(extra || {}) });
    if (state.updates.length > 60) state.updates.shift();
    this.note(text);
  }

  // Places a practice order on the paper account and says why. Only ever called when autoPaper() is true.
  async autoTrade(symbol, side, champ, now, held) {
    const { state, cfg } = this;
    if (!this.autoPaper()) return; // never on a real-money account
    const day = state.day;
    day.auto ||= [];
    if (day.auto.length >= (cfg.maxAutoTradesPerDay || 20)) return;
    const last = (state.autoLast ||= {})[symbol];
    if (last && now - last < 15 * 60000) return; // no flip-flopping on one stock
    const price = state.prices[symbol];
    let qty;
    if (side === 'buy') {
      if (Object.keys(held).filter(k => held[k] > 0).length >= (cfg.maxPositions || 8)) return;
      qty = Math.floor(cfg.maxOrderUsd / price);
    } else qty = held[symbol];
    if (!(qty >= 1)) return;
    state.autoLast[symbol] = now;
    const why = this.whyLine(symbol, side, champ);
    try {
      await this.broker.submit({ symbol, qty, side });
      held[symbol] = side === 'buy' ? qty : 0;
      day.auto.push({ symbol, side, qty, price, t: now });
      this.update('trade', `${side === 'buy' ? 'Bought' : 'Sold'} ${qty} ${symbol} at about $${price.toFixed(2)} on the practice account. ${why}`);
    } catch (e) {
      this.note(`A practice order for ${symbol} didn't go through: ${e.message}`);
    }
  }

  whyLine(symbol, side, champ) {
    const { state } = this;
    const pick = state.universe && state.universe.why && state.universe.why[symbol];
    const ret = returnPct(state.portfolios[champ.id], state.prices);
    return `Why: my top bot (${describe(champ)}, ${ret >= 0 ? 'up' : 'down'} ${Math.abs(ret).toFixed(1)}% so far) says ${side} now${pick && side === 'buy' ? `, and ${symbol} is ${pick}` : ''}.${this.viewLine(symbol)}`;
  }

  // Practice on past prices while the market is closed (see night.js). Pretend money only.
  async train(now) {
    const { state, cfg } = this;
    if (cfg.nightTrain === false || !this.broker.history) return null;
    // Each session uses your stocks, today's picks and a rotating mix of big, busy stocks, on a different stretch of the
    // last few weeks, so the bots learn from many stocks and many kinds of days instead of the same ten days over and over.
    const k = state.trainRound = (state.trainRound || 0) + 1;
    const pool = [...new Set([...(state.universe ? state.universe.picked : []), ...PRACTICE_POOL])].filter(x => !cfg.symbols.includes(x));
    const want = Math.max(cfg.symbols.length, cfg.trainStocks || 16) - cfg.symbols.length, offset = (k * want) % Math.max(1, pool.length);
    const syms = [...cfg.symbols, ...pool.slice(offset, offset + want), ...pool.slice(0, Math.max(0, offset + want - pool.length))].slice(0, cfg.trainStocks || 16);
    const backDays = [0, 7, 14, 21][k % 4];
    let hist; try { hist = await this.broker.history(syms, cfg.trainDays || 10, { backDays }); } catch (e) { this.note(`Couldn't get past prices to practice on: ${e.message}`); return null; }
    let r; try { r = nightTrain(state, cfg, hist, now); } catch (e) { this.note(`Practice run stopped: ${e.message}`); return null; }
    if (!r) return null;
    const n = state.night && !state.night.reported ? state.night : { sessions: 0, tested: 0, newLessons: 0, swapped: [], reported: false };
    n.sessions++; n.tested += r.tested; n.newLessons += r.newLessons; n.swapped = n.swapped.concat(r.swapped); n.best = r.best; n.last = r; n.lastAt = now;
    state.night = n;
    return r;
  }

  // While the market is closed (nights, weekends, holidays): a practice session about every hour, each on a different
  // mix of stocks and a different stretch of past weeks, up to 72 sessions (a whole weekend) before the market opens again.
  async maybeTrainNight(now) {
    if (this.busy()) return; // the PC is busy: practice waits for a quieter moment
    const n = this.state.night, every = (this.cfg.trainEveryMin || 60) * 60000 * (this.practiceEvery ? this.practiceEvery() : 1);
    if (n && !n.reported) { if (n.sessions >= (this.cfg.maxPracticeSessions || 72) || now - (n.lastAt || 0) < every) return; }
    else if (n && now - (n.lastAt || 0) < every) return;
    await this.train(now);
  }

  // When the market opens: what the bots practiced overnight.
  morningNote() {
    const n = this.state.night;
    if (!n || n.reported || n.sessions < 2) { if (n) n.reported = true; return; }
    n.reported = true;
    this.update('learn', `Overnight the practice bots ran ${n.sessions} practice sessions on past prices and tested ${n.tested} strategies. Best: ${n.best.desc} at ${n.best.ret >= 0 ? '+' : ''}${n.best.ret.toFixed(1)}%.${n.newLessons ? ` ${n.newLessons} new setups to stay out of.` : ''}${n.swapped.length ? ` ${n.swapped.length} better strategies swapped in.` : ''} Pretend money only.`);
  }

  // At the close: a short wrap-up of the day for you.
  async wrapUp(now) {
    const { state } = this;
    const day = state.day && state.day.key === dayKey(now) ? state.day : null;
    if (!day || day.wrapped) return;
    day.wrapped = true;
    const trades = day.auto || [];
    const bought = [...new Set(trades.filter(x => x.side === 'buy').map(x => x.symbol))];
    const sold = [...new Set(trades.filter(x => x.side === 'sell').map(x => x.symbol))];
    let acct = '';
    try {
      const a = this.broker.account ? await this.broker.account() : null;
      if (a && a.lastEquity > 0) { const d = a.equity - a.lastEquity; acct = ` The practice account ${d >= 0 ? 'is up' : 'is down'} $${Math.abs(d).toFixed(2)} (${(d / a.lastEquity * 100).toFixed(2)}%) today, now worth $${a.equity.toLocaleString('en-US', { maximumFractionDigits: 0 })}.`; }
    } catch {}
    const did = trades.length ? `The bots made ${trades.length} practice trade${trades.length === 1 ? '' : 's'}${bought.length ? `, buying ${bought.join(', ')}` : ''}${sold.length ? `${bought.length ? ' and' : ','} selling ${sold.join(', ')}` : ''}.` : 'The bots made no practice trades today.';
    const learnt = state.night && !state.night.reported && state.night.last ? ` After the close, ${nightLine(state.night.last).replace(/^They/, 'the bots')}` : '';
    const rc = this.recap(now); if (rc) { state.lastRecap = { at: now, text: rc }; this.update('recap', rc); }
    this.update('wrap', `Today's wrap-up: ${did}${acct}${learnt} Practice money only, not financial advice.`);
  }

  // The daily recap: what your stocks did today and why, in plain words. Free: prices and the news Jarvis already reads.
  recap(now = this.now()) {
    const { state, cfg } = this;
    const open = state.day && state.day.key === dayKey(now) ? state.day.open || {} : {};
    const pct = (a, b) => (a / b - 1) * 100, fmt = n => `${n >= 0 ? 'up' : 'down'} ${Math.abs(n).toFixed(1)}%`;
    const sod = new Date(now); sod.setHours(0, 0, 0, 0);
    const spy = state.prices[BENCH] && open[BENCH] ? pct(state.prices[BENCH], open[BENCH]) : null;
    const lines = [];
    for (const sym of [...new Set([...cfg.symbols, ...(state.watchlist || [])])].slice(0, 6)) {
      const p = state.prices[sym], o = open[sym]; if (!(p > 0 && o > 0)) continue;
      const v = this.analysts ? this.analysts.view(sym) : null, name = (v && v.name) || sym, d = pct(p, o);
      const today = ((v && v.news) || []).filter(n => n.at && n.at >= sod.getTime());
      const why = today.length ? ` The news today: "${today[0].headline}"${today[0].source ? ` (${today[0].source})` : ''}.`
        : Math.abs(d) >= 2 && spy != null && Math.sign(spy) === Math.sign(d) && Math.abs(spy) >= 0.7 ? ' I saw no news of its own, and the whole market moved the same way.'
        : Math.abs(d) >= 2 ? " I didn't see news on it today, so I can't say for sure why." : '';
      const told = state.autoTold && state.autoTold[sym] && state.autoTold[sym].d === dayKey(now) ? state.autoTold[sym] : null;
      const extra = told && told.high ? ' It hit a one-month high.' : told && told.low ? ' It hit a one-month low.' : '';
      lines.push(`${name} closed at $${p.toFixed(2)}, ${fmt(d)} from the open.${why}${extra}`);
    }
    if (!lines.length) return null;
    return `Today's recap. ${lines.join(' ')}${spy != null ? ` The S&P 500 was ${fmt(spy)}.` : ''} Not financial advice.`;
  }

  propose(symbol, side, champ, now, heldQty = 0) {
    const { state, cfg } = this;
    if (state.proposals.some(p => p.symbol === symbol && p.status === 'pending')) return;
    const today = new Date(now).toDateString();
    const todays = state.proposals.filter(p => new Date(p.createdAt).toDateString() === today).length;
    if (todays >= cfg.maxProposalsPerDay) return;

    const price = state.prices[symbol];
    const qty = side === 'sell' ? heldQty : Math.floor(cfg.maxOrderUsd / price);
    if (qty < 1) return;
    const p = {
      id: `p${now.toString(36)}${symbol}`,
      symbol, side, qty, price,
      reason: `My top practice bot would ${side} now. With practice money it is ${returnPct(state.portfolios[champ.id], state.prices).toFixed(1)}% so far.${this.viewLine(symbol)}`,
      status: 'pending', createdAt: now, expiresAt: now + cfg.proposalTtlMs,
    };
    state.proposals.push(p);
    if (state.proposals.length > 100) state.proposals.shift();
    this.note(`Trade idea: ${side} ${qty} ${symbol} at about $${price.toFixed(2)}. Waiting for your yes or no.`);
  }

  viewLine(symbol) {
    const v = this.analysts ? this.analysts.view(symbol) : null;
    if (!v) return '';
    return ` Analysts and news lean ${v.lean}${v.reasons.length ? `: ${v.reasons.slice(0, 2).join('; ')}` : ''}.`;
  }

  closeDay(now) {
    const r = buildReport(this.state, this.cfg, now, { final: true });
    (this.state.reports ||= []).push(r);
    if (this.state.reports.length > 30) this.state.reports.shift();
    this.note(`Your report for ${r.date} is ready.`);
  }

  // Today's report: the finished one after the close, or a so-far version during the day.
  report() {
    const now = this.now();
    const last = (this.state.reports || []).slice(-1)[0];
    if (last && last.date === dayKey(now)) return last;
    if (this.state.day && this.state.day.key === dayKey(now)) return buildReport(this.state, this.cfg, now);
    return last || buildReport(this.state, this.cfg, now);
  }

  expireProposals(now) {
    for (const p of this.state.proposals) if (p.status === 'pending' && now > p.expiresAt) p.status = 'expired';
  }

  // The only path to a real order.
  async approve(id) {
    const now = this.now();
    this.expireProposals(now);
    const p = this.state.proposals.find(x => x.id === id);
    if (!p) throw new Error('No such proposal.');
    if (p.status !== 'pending') throw new Error(`Proposal is ${p.status}, not pending.`);
    p.status = 'submitting';
    try {
      const order = await this.broker.submit({ symbol: p.symbol, qty: p.qty, side: p.side });
      p.status = 'approved';
      p.orderId = order && order.id;
      this.note(`You said yes: ${p.side} ${p.qty} ${p.symbol}, sent to your ${this.broker.live ? 'REAL MONEY' : 'practice'} account.`);
    } catch (e) {
      p.status = 'failed';
      p.error = e.message;
      this.note(`That trade didn't go through: ${e.message}`);
    }
    this.save(this.state);
    return p;
  }

  reject(id) {
    const p = this.state.proposals.find(x => x.id === id);
    if (!p || p.status !== 'pending') throw new Error('No pending proposal with that id.');
    p.status = 'rejected';
    this.note(`You said no: ${p.side} ${p.qty} ${p.symbol}.`);
    this.save(this.state);
    return p;
  }

  // The S&P 500's daily closes for the scorecard, at most every 6 hours (one small request).
  async benchRefresh(now) {
    const b = this.state.bench;
    if (!this.broker.dailyBars || (b && now - b.at < 6 * 3600000)) return;
    try { const closes = await this.broker.dailyBars(BENCH, 400); if (closes.length) this.state.bench = { at: now, closes: closes.slice(-300) }; }
    catch { this.state.bench = { ...(b || { closes: [] }), at: now - 5 * 3600000 }; } // try again in an hour
  }

  // "How are my bots really doing": each bot against just holding the S&P 500.
  scorecard(sum = this.summary()) {
    const { state, cfg } = this, now = this.now();
    const rows = sum.leaderboard.map(r => ({ ...r, startedAt: state.portfolios[r.id] && state.portfolios[r.id].startedAt }));
    if (state.committee && state.committee.pf) rows.push({ id: 'committee', desc: 'acts when most of the best bots agree', kindName: 'The committee', returnPct: sum.committee.returnPct, trades: sum.committee.trades, startedAt: state.committee.pf.startedAt });
    const closes = (state.bench && state.bench.closes) || [];
    return scorecard({ leaderboard: rows, closes, spyNow: state.prices[BENCH] || 0, now, costBps: cfg.costBps });
  }

  // The latest trade for each stock (with its time), today's real opening price and the last close. Every tick while the
  // market is open; every 10 minutes when it's closed (pre-market and after-hours trades count), so a price is never
  // left over from the last time Jarvis ran. If the quote service fails, the minute bars still give prices.
  async refreshQuotes(now, syms) {
    const { state } = this;
    if (!this.broker.snapshots || !syms.length) return;
    if (state.marketOpen !== true && state.quotesAt && now - state.quotesAt < 10 * 60000 && now >= state.quotesAt) return;
    let snap; try { snap = await this.broker.snapshots(syms); } catch {
      snap = {}; // one bad symbol can fail the whole request, so ask one by one
      for (const sym of syms.slice(0, 15)) { try { Object.assign(snap, await this.broker.snapshots([sym])); } catch {} }
      if (!Object.keys(snap).length) return;
    }
    state.quotesAt = now; state.priceAt ||= {}; state.prevClose ||= {};
    const today = dayKey(now);
    for (const [sym, q] of Object.entries(snap || {})) {
      if (!q || !(q.price > 0)) continue;
      state.prices[sym] = q.price; if (q.at) state.priceAt[sym] = q.at;
      if (q.prevClose > 0) state.prevClose[sym] = q.prevClose;
      if (q.open > 0 && q.openDay === today && state.day && state.day.key === today) { state.day.open = state.day.open || {}; state.day.open[sym] = q.open; } // the real open, not when Jarvis started
    }
  }

  // Earlier days' closes for each stock (for the 20-day trend check and Connors' daily RSI(2)), fetched once a day.
  async dailyFor(syms, now) {
    const day = dayKey(now); this.daily ||= {};
    for (const s of syms) {
      const c = this.daily[s];
      if (c && c.day === day && (c.closes.length || now - c.at < 30 * 60000)) continue;
      try { const bars = this.broker.dailyBars ? await this.broker.dailyBars(s, 420) : []; this.daily[s] = { day, at: now, closes: bars.filter(b => dayKey(b.t) < day).map(b => b.c) }; }
      catch { this.daily[s] = { day, at: now, closes: c ? c.closes : [] }; }
    }
    return Object.fromEntries(syms.map(s => [s, this.daily[s] ? this.daily[s].closes : null]));
  }

  // The strategy lab (lab.js): every published approach and the best bots, head to head on the same past days.
  async lab(days = 20, now = this.now()) {
    const { state, cfg } = this;
    if (!this.broker.history) throw new Error('no price history');
    const history = await this.broker.history(cfg.symbols, days);
    const daily = {}; for (const s of cfg.symbols) { try { daily[s] = this.broker.dailyBars ? await this.broker.dailyBars(s, 420) : []; } catch { daily[s] = []; } }
    const r = await runLabOffThread(history, labLineup(state), { cash: cfg.paperCash || 10000, costBps: cfg.costBps, daily }); // on a second thread, so Jarvis keeps answering
    const adopted = this.adopt(r, now);
    const bestKept = r.rows.find(x => (x.published || x.tuned) && x.roundTrips >= 5 && x.vsHold > 0) || null;
    state.lab = { at: now, days: r.days, symbols: r.symbols, hold: r.hold, adopted, best: bestKept ? clean(bestKept.variant) : (state.lab && state.lab.best) || null, rows: r.rows.slice(0, 16).map(x => ({ ...x, variant: undefined })) };
    if (r.rows.length) this.note(`Strategy lab: ${r.rows.length} strategies over ${r.days} trading days. Best: ${r.rows[0].name}, ${r.rows[0].returnPct}% (holding: ${r.hold.returnPct}%).`);
    this.save(state);
    return r;
  }

  // The big test's lessons go to work (once per big test). Judged only on the months each setting never saw:
  //  - a family that beat holding on average and on at least half the stocks (with 5+ trades) gets more bots: each of
  //    its settings that beat holding joins, up to the cap of bots per kind;
  //  - a family that lost to holding keeps only its best live bot, so it's still watched but stops taking room;
  //  - kinds the big test didn't cover are left alone (the nightly lab and the daily shuffle judge those).
  // Fresh pretend money for each bot that joins. Returns what changed, in plain words, or null if nothing did.
  tuneFromBig(big, now = this.now()) {
    const { state, cfg } = this;
    if (!big || !Array.isArray(big.rows) || !big.rows.length || !Array.isArray(big.chosen)) return null;
    state.bigTunedAt = big.at || now;
    const fixed = Object.fromEntries(bigGrid([]).map(v => { const { id, family, ...c } = v; return [id, c]; }));
    const cfgOf = r => r.cfg || fixed[r.id] || null;
    const FAMILY = { 'Opening range': v => v.kind === 'orb', 'RSI(2) daily': v => v.kind === 'rsi2' && v.tf === 'day', 'Trend': v => v.kind === 'momentum' && v.tf > 1 };
    const fam = c => c.family in FAMILY;
    const winners = big.chosen.filter(c => fam(c) && c.test && c.test.avgVsHold > 0 && c.test.beatShare >= 50 && c.test.trades >= 5).map(c => c.family);
    const losers = big.chosen.filter(c => fam(c) && c.test && c.test.avgVsHold < 0).map(c => c.family);
    if (!winners.length && !losers.length) return null;
    const same = (a, b) => a.kind === b.kind && a.fast === b.fast && a.slow === b.slow && (a.mode || '') === (b.mode || '') && (a.tf || 1) === (b.tf || 1) && (a.filter || '') === (b.filter || '') && Math.abs((a.threshold || 0) - (b.threshold || 0)) < 1e-9;
    const ranked = () => rank(state.variants, state.portfolios, state.prices || {}, now, 0, 0).map(x => x.v);
    const drop = v => { state.variants = state.variants.filter(x => x.id !== v.id); delete state.portfolios[v.id]; };
    const cut = [], joined = [];
    // Losers keep their best live bot only.
    for (const f of losers) {
      const mine = ranked().filter(FAMILY[f]);
      for (const v of mine.slice(1)) { drop(v); cut.push({ f, v }); }
    }
    // Winners: each of their settings that beat holding on the unseen months, best first, up to the cap per kind.
    const cap = Math.max(2, Math.floor(Math.max(state.variants.length + cut.length, 12) * KIND_CAP));
    let room = cut.length;
    for (const f of winners) {
      const settings = big.rows.filter(r => r.family === f && r.test && r.test.avgVsHold > 0).sort((a, b) => b.test.avgVsHold - a.test.avgVsHold).map(cfgOf).filter(Boolean);
      for (const s of settings) {
        if (state.variants.some(v => same(v, s))) continue;
        if (state.variants.filter(v => v.kind === s.kind).length >= cap) break;
        if (room <= 0) { // no room left from the losers: the weakest bot of a kind the big test didn't favour makes way
          const count = {}; for (const v of state.variants) count[v.kind] = (count[v.kind] || 0) + 1;
          const w = ranked().reverse().find(v => !winners.some(g => FAMILY[g](v)) && count[v.kind] > 1);
          if (!w || joined.length >= 3) break;
          drop(w); cut.push({ f: null, v: w });
        } else room--;
        const v = { ...s, id: `v${now.toString(36)}${joined.length}b`, generation: 0, fromBig: now, lessons: {} };
        state.variants.push(v); state.portfolios[v.id] = newPortfolio(cfg.paperCash, now); joined.push(v);
      }
    }
    // Room left over (losers cut, no winner setting to add): the shuffle's usual seeds fill it, so the bot count stays.
    while (room-- > 0) { const s = NEW_SEEDS.find(x => !winners.length || winners.some(g => FAMILY[g](x))) || NEW_SEEDS[0]; const v = { ...s, id: `v${now.toString(36)}${joined.length}b`, generation: 0, fromBig: now, lessons: {} }; state.variants.push(v); state.portfolios[v.id] = newPortfolio(cfg.paperCash, now); joined.push(v); }
    const parts = [];
    if (joined.length) parts.push(`added ${joined.length} bot${joined.length === 1 ? '' : 's'} (${joined.map(v => describe(v)).join('; ')})`);
    for (const f of losers) { const n = cut.filter(c => c.f === f).length; if (n) parts.push(`cut ${f.toLowerCase()} from ${n + 1} bots to 1, because it fell behind holding on the unseen months`); }
    const other = cut.filter(c => !c.f).length; if (other) parts.push(`${other} weaker bot${other === 1 ? '' : 's'} made room`);
    const text = parts.length ? `Tuned the practice bots from the big test: ${parts.join('; ')}. Practice money only.` : null;
    if (text) this.note(text);
    this.save(state);
    return text;
  }

  // What the lab found goes to work: up to two approaches that beat simply holding (with at least 5 trades) join the
  // live practice bots, each taking the place of the weakest bot. Only if no live bot already uses those settings.
  adopt(r, now = this.now()) {
    const { state, cfg } = this, out = [];
    const wins = (r.rows || []).filter(x => (x.published || x.tuned) && x.roundTrips >= 5 && x.vsHold > 0).slice(0, 2);
    for (const w of wins) {
      const p = clean(w.variant), same = v => v.kind === p.kind && v.fast === p.fast && v.slow === p.slow && (v.mode || '') === (p.mode || '') && Math.abs((v.threshold || 0) - (p.threshold || 0)) < 1e-9;
      if (state.variants.some(same)) continue;
      const worst = rank(state.variants, state.portfolios, state.prices || {}, now, 0, 0).filter(x => !x.v.fromLab || x.v.kind !== p.kind).pop();
      const v = { ...p, id: `v${now.toString(36)}${out.length}l`, generation: 0, fromLab: now, lessons: {} };
      if (worst && state.variants.length >= 12) { state.variants = state.variants.filter(x => x.id !== worst.v.id); delete state.portfolios[worst.v.id]; }
      state.variants.push(v); state.portfolios[v.id] = newPortfolio(cfg.paperCash, now); out.push(describe(v));
    }
    if (out.length) this.note(`From the strategy lab, joined the practice bots: ${out.join('; ')}.`);
    return out;
  }

  // Why the bots are or aren't buying today, in plain words ("why aren't the bots buying").
  whyNoBuys(now = this.now()) {
    const { state, cfg } = this, day = dayKey(now), syms = [...new Set([...cfg.symbols, ...(state.watchlist || [])])];
    if (state.marketOpen === false) return "The market is closed, so the practice bots aren't trading right now. They start again when it opens.";
    const c = { quiet: [], lesson: [], analysts: [], holding: [], bought: [], late: [], warming: [] };
    for (const v of state.variants || []) {
      const pf = state.portfolios[v.id] || {}, w = pf.why && pf.why.day === day ? pf.why : null;
      const name = describe(v);
      if (w && w.bought) c.bought.push(name);
      else if (Object.keys(pf.positions || {}).length) c.holding.push(name);
      else if (v.kind === 'orb' && Object.values(v.orb || {}).some(r => r && r.day === day && r.late)) c.late.push(name);
      else if (w && w.lesson && w.lesson >= w.analysts) c.lesson.push(name);
      else if (w && w.analysts) c.analysts.push(name);
      else if (v.kind === 'rsi2' && syms.every(s => !(state.trail && state.trail[s]) || true) && (v.slow || 0) > 150 && (this.lastBars || 0) < v.slow) c.warming.push(name);
      else c.quiet.push(name);
    }
    const n = (state.variants || []).length, parts = [];
    if (c.bought.length) parts.push(`${c.bought.length} bought something today`);
    if (c.holding.length) parts.push(`${c.holding.length} already hold a stock and are waiting to sell`);
    if (c.quiet.length) parts.push(`${c.quiet.length} haven't seen their buy signal yet: their rules wait for a clear trend, a big stretch or a sharp dip, and on a calm morning that can take hours`);
    if (c.lesson.length) parts.push(`${c.lesson.length} wanted to buy but skipped setups they learned lose money (lessons now fade after a week, and they try a skipped setup every 4th time)`);
    if (c.analysts.length) parts.push(`${c.analysts.length} wanted to buy but the news and analyst check said no`);
    if (c.late.length) parts.push(`the opening range bot started after the first minutes, so it sits out today`);
    if (c.warming.length) parts.push(`the dip buyer needs ${c.warming.length > 1 ? 'their' : 'its'} long average first, about ${Math.max(...(state.variants || []).filter(v => v.kind === 'rsi2').map(v => v.slow))} minutes of prices`);
    const blocked = (cfg.symbols || []).filter(s => !this.gate(s, 'buy', state.prices[s], null));
    return `Of my ${n} practice bots today: ${parts.join('; ')}.` + (blocked.length ? ` Right now the news and analyst check blocks new buys of ${blocked.join(' and ')}.` : '');
  }

  summary() {
    const { state, cfg } = this;
    const now = this.now();
    return {
      live: !!this.broker.live,
      marketOpen: state.marketOpen ?? null,
      symbols: cfg.symbols, watchlist: state.watchlist || [],
      watching: state.universe && state.universe.day === dayKey(now) ? state.universe.picked : [],
      autoPaper: this.autoPaper(),
      updates: (state.updates || []).slice(-15),
      prices: state.prices,
      priceAt: state.priceAt || {}, prevClose: state.prevClose || {}, lab: state.lab || null, labBig: state.labBig || null,
      dayOpen: state.day && state.day.key === dayKey(now) ? state.day.open || {} : {},
      signals: state.lastSignals,
      championId: state.championId,
      leaderboard: rank(state.variants, state.portfolios, state.prices, now, cfg.minAgeMs, cfg.minTrades ?? 0).map(r => ({
        id: r.v.id, desc: describe(r.v), generation: r.v.generation,
        returnPct: +r.ret.toFixed(3), score: +r.score.toFixed(3), kindName: KIND_NAMES[r.v.kind] || r.v.kind,
        winRate: winRate(state.portfolios[r.v.id]), maxDD: +((state.portfolios[r.v.id].maxDD || 0) * 100).toFixed(2), stops: state.portfolios[r.v.id].stops || 0, takes: state.portfolios[r.v.id].takes || 0,
        trades: state.portfolios[r.v.id].trades, eligible: r.eligible, avoids: learned(r.v).length, lessons: learned(r.v).slice(0, 4).map(lessonText),
        kind: r.v.kind, value: +value(state.portfolios[r.v.id], state.prices).toFixed(2), startCash: state.portfolios[r.v.id].startCash,
        holding: { ...state.portfolios[r.v.id].positions },
      })),
      committee: state.committee ? { returnPct: +returnPct(state.committee.pf, state.prices).toFixed(3), trades: state.committee.pf.trades, winRate: winRate(state.committee.pf), maxDD: +((state.committee.pf.maxDD || 0) * 100).toFixed(2),
        holding: { ...state.committee.pf.positions }, votes: state.committee.votes || {}, value: +value(state.committee.pf, state.prices).toFixed(2) } : null,
      practice: state.night ? { sessions: state.night.sessions, tested: state.night.tested, lastAt: state.night.lastAt || null, stocks: state.night.last ? state.night.last.symbols : 0, days: state.night.last ? state.night.last.days : 0, best: state.night.best || null } : null,
      proposals: state.proposals.slice(-20).reverse(),
      log: state.log.slice(-20).reverse(),
      lastReport: (state.reports || []).slice(-1)[0] || null,
      invest: investSummary(state.invest, state.prices, now),
      analysts: this.analysts ? Object.fromEntries([...cfg.symbols, ...(state.watchlist || [])].map(s => [s, this.analysts.view(s)]).filter(([, v]) => v).map(([s, v]) => [s, { lean: v.lean, score: v.score, reasons: v.reasons, confidence: v.confidence, risk: v.risk, change: v.change, closes: v.closes, say: advise(v) }])) : {},
    };
  }
}
