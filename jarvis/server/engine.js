// Ties it together. Each tick (while the market is open):
//   1. pull recent prices
//   2. every variant trades its own simulated portfolio
//   3. the champion variant's signals become trade proposals for the account
//   4. every so often, evolve the population
// No order reaches the broker until approve() is called with a proposal id.
import { signal, describe } from './strategy.js';
import { newPortfolio, returnPct, value, track } from './paper.js';
import { seedVariants, evolve, champion, rank, addMissingKinds } from './evolve.js';
import { committeeVote, COMMITTEE } from './committee.js';
import { KIND_NAMES } from './strategy.js';
import { trade, avoids, context, learned, lessonText } from './learn.js';
import { startDay, buildReport, dayKey } from './report.js';
import { newInvest, investTick, investSummary } from './invest.js';
import { pickStocks } from './picker.js';
import { advise } from './analysts.js';
import { nightTrain, nightLine } from './night.js';

// Big, busy stocks the bots also practice on after hours, a different handful each session (practice only).
export const PRACTICE_POOL = ['AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AMD', 'NFLX', 'AVGO', 'JPM', 'V', 'KO', 'DIS', 'PLTR', 'UBER', 'INTC', 'COST', 'WMT', 'BAC', 'XOM', 'CRM', 'ORCL', 'SHOP', 'SNAP', 'RBLX', 'NKE', 'PYPL', 'SPY', 'QQQ', 'MU'];

// Share of closed practice trades that made money, or null before any.
export function winRate(pf) { const n = (pf.wins || 0) + (pf.losses || 0); return n ? Math.round(100 * (pf.wins || 0) / n) : null; }

export function initialState(cfg, now) {
  const variants = seedVariants();
  const portfolios = Object.fromEntries(variants.map(v => [v.id, newPortfolio(cfg.paperCash, now)]));
  return { variants, portfolios, proposals: [], prices: {}, ticks: 0, log: [], lastSignals: {}, invest: newInvest(cfg, now) };
}

export class Engine {
  constructor({ broker, cfg, state, save = () => {}, now = () => Date.now(), analysts = null }) {
    Object.assign(this, { broker, cfg, state, save, now, analysts });
    // Bots from before the newer kinds (RSI, breakout, MACD) existed get one of each, and the committee joins.
    if (state && state.variants) {
      const added = addMissingKinds(state, newPortfolio, cfg.paperCash, now());
      if (added.length) this.note(`New kinds of practice bots joined: ${added.map(v => describe(v)).join('; ')}.`);
      state.committee ||= { pf: newPortfolio(cfg.paperCash, now()), lessons: {}, votes: {} };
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
    if (!(await this.broker.isOpen())) {
      if (state.marketOpen === true) { this.closeDay(now); await this.train(now); await this.wrapUp(now); } // the market just closed: report, practice, wrap-up
      else await this.maybeTrainNight(now);
      state.marketOpen = false; this.save(state); return;
    }
    if (state.marketOpen === false) this.morningNote();
    state.marketOpen = true;
    if (this.analysts) { try { await this.analysts.maybeRefresh(state.prices); } catch (e) { this.note(`Couldn't check analyst news: ${e.message}`); } }

    const auto = this.autoPaper();
    const held = await this.broker.positions();
    await this.maybePick(now, held);
    const syms = this.universe(held);
    const closes = await this.broker.closes(syms);
    for (const sym of syms) {
      const c = closes[sym];
      if (c && c.length) state.prices[sym] = c[c.length - 1];
    }
    if (!state.day || state.day.key !== dayKey(now)) startDay(state, now);
    state.day.open = state.day.open || {};
    for (const sym of cfg.symbols) if (state.day.open[sym] == null && state.prices[sym] != null) state.day.open[sym] = state.prices[sym];

    // Long-term practice investing: its own pretend pot, bought and held for weeks or months.
    state.invest ||= newInvest(cfg, now);
    const bought = investTick(state.invest, state.prices, cfg.symbols, now, cfg.costBps);
    if (bought.includes('lump')) this.note(`Long-term practice: put the whole $${state.invest.pot.toLocaleString('en-US')} in, split across ${cfg.symbols.join(' and ')}, to hold.`);
    if (bought.includes('steady')) this.note(`Long-term practice: put $${state.invest.amount} in, split across ${cfg.symbols.join(' and ')}. Next one in ${state.invest.everyDays} days.`);

    // Background paper trading: every variant acts on its own simulated money.
    // With many stocks to choose from, each buy still uses a fair slice of the money (at most 5 slices).
    const slices = Math.max(cfg.symbols.length, Math.min(syms.length, 5));
    for (const v of state.variants) {
      for (const sym of syms) {
        const c = closes[sym];
        if (!c || !c.length || !(state.prices[sym] >= (this.mine(sym, held) ? 0 : 5))) continue;
        trade(state.portfolios[v.id], v, sym, signal(v, c), state.prices[sym], c, now, { symbols: slices, costBps: cfg.costBps, gate: (s, side, p, e) => this.gate(s, side, p, e) });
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
      const vote = committeeVote(panel, c);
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
        const sig = signal(champ, c);
        state.lastSignals[sym] = sig;
        // The leader's lessons apply to you too: no buy in a setup it has learned loses money.
        if (sig === 'buy' && !held[sym]) {
          if (avoids(champ, context(c, now)) || !this.gate(sym, 'buy', state.prices[sym], null) || (!this.mine(sym, held) && !(state.prices[sym] >= 5))) state.day.skippedProposals++;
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

  // Practice orders on their own happen only on the paper account. With a live account, this is always false.
  autoPaper() { return this.cfg.autoPaper === true && this.broker.live === false; }

  mine(sym, held = {}) {
    return this.cfg.symbols.includes(sym) || held[sym] > 0 || this.state.variants.some(v => (this.state.portfolios[v.id].positions || {})[sym] > 0);
  }

  // Today's stocks: your own list, plus what's held, plus the bots' picks.
  universe(held = {}) {
    const { state, cfg } = this;
    const keep = [...Object.keys(held), ...state.variants.flatMap(v => Object.keys(state.portfolios[v.id].positions || {}))];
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
  update(kind, text) {
    const { state } = this;
    const t = this.now();
    (state.updates ||= []).push({ id: `u${t.toString(36)}${state.updates.length}`, t, kind, text });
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
  // mix of stocks and a different stretch of past weeks, up to 16 sessions before the market opens again.
  async maybeTrainNight(now) {
    const n = this.state.night, every = (this.cfg.trainEveryMin || 60) * 60000;
    if (n && !n.reported) { if (n.sessions >= 16 || now - (n.lastAt || 0) < every) return; }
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
    this.update('wrap', `Today's wrap-up: ${did}${acct}${learnt} Practice money only, not financial advice.`);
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

  summary() {
    const { state, cfg } = this;
    const now = this.now();
    return {
      live: !!this.broker.live,
      marketOpen: state.marketOpen ?? null,
      symbols: cfg.symbols,
      watching: state.universe && state.universe.day === dayKey(now) ? state.universe.picked : [],
      autoPaper: this.autoPaper(),
      updates: (state.updates || []).slice(-15),
      prices: state.prices,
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
      analysts: this.analysts ? Object.fromEntries(cfg.symbols.map(s => [s, this.analysts.view(s)]).filter(([, v]) => v).map(([s, v]) => [s, { lean: v.lean, score: v.score, reasons: v.reasons, confidence: v.confidence, risk: v.risk, change: v.change, closes: v.closes, say: advise(v) }])) : {},
    };
  }
}
