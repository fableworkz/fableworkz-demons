// Ties it together. Each tick (while the market is open):
//   1. pull recent prices
//   2. every variant trades its own simulated portfolio
//   3. the champion variant's signals become trade proposals for the account
//   4. every so often, evolve the population
// No order reaches the broker until approve() is called with a proposal id.
import { signal, describe } from './strategy.js';
import { newPortfolio, returnPct, value } from './paper.js';
import { seedVariants, evolve, champion, rank } from './evolve.js';
import { trade, avoids, context, learned } from './learn.js';
import { startDay, buildReport, dayKey } from './report.js';
import { newInvest, investTick, investSummary } from './invest.js';

export function initialState(cfg, now) {
  const variants = seedVariants();
  const portfolios = Object.fromEntries(variants.map(v => [v.id, newPortfolio(cfg.paperCash, now)]));
  return { variants, portfolios, proposals: [], prices: {}, ticks: 0, log: [], lastSignals: {}, invest: newInvest(cfg, now) };
}

export class Engine {
  constructor({ broker, cfg, state, save = () => {}, now = () => Date.now(), analysts = null }) {
    Object.assign(this, { broker, cfg, state, save, now, analysts });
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
      if (state.marketOpen === true) this.closeDay(now); // the market just closed: write the day's report
      state.marketOpen = false; this.save(state); return;
    }
    state.marketOpen = true;
    if (this.analysts) { try { await this.analysts.maybeRefresh(state.prices); } catch (e) { this.note(`Couldn't check analyst news: ${e.message}`); } }

    const closes = await this.broker.closes(cfg.symbols);
    for (const sym of cfg.symbols) {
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
    for (const v of state.variants) {
      for (const sym of cfg.symbols) {
        const c = closes[sym];
        if (!c || !c.length) continue;
        trade(state.portfolios[v.id], v, sym, signal(v, c), state.prices[sym], c, now, { symbols: cfg.symbols.length, costBps: cfg.costBps, gate: (s, side, p, e) => this.gate(s, side, p, e) });
      }
    }

    // The current champion proposes trades for the real account.
    const champ = champion(state.variants, state.portfolios, state.prices, now, cfg.minAgeMs, cfg.minTrades ?? 0);
    state.championId = champ ? champ.id : null;
    if (champ) {
      const held = await this.broker.positions();
      for (const sym of cfg.symbols) {
        const c = closes[sym];
        if (!c || !c.length) continue;
        const sig = signal(champ, c);
        state.lastSignals[sym] = sig;
        // The leader's lessons apply to you too: no buy proposal in a setup it has learned loses money.
        if (sig === 'buy' && !held[sym]) {
          if (avoids(champ, context(c, now)) || !this.gate(sym, 'buy', state.prices[sym], null)) state.day.skippedProposals++;
          else this.propose(sym, 'buy', champ, now);
        }
        if (sig === 'sell' && held[sym] > 0) this.propose(sym, 'sell', champ, now, held[sym]);
      }
    }

    state.ticks++;
    if (state.ticks % cfg.evolveEveryTicks === 0) {
      const born = evolve(state, state.prices, now, cfg);
      if (born.length) { state.day.replaced += born.length; this.note(`Swapped out ${born.length} practice bots that did badly for copies of the best ones.`); }
    }
    this.save(state);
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
      prices: state.prices,
      dayOpen: state.day && state.day.key === dayKey(now) ? state.day.open || {} : {},
      signals: state.lastSignals,
      championId: state.championId,
      leaderboard: rank(state.variants, state.portfolios, state.prices, now, cfg.minAgeMs, cfg.minTrades ?? 0).map(r => ({
        id: r.v.id, desc: describe(r.v), generation: r.v.generation,
        returnPct: +r.ret.toFixed(3), trades: state.portfolios[r.v.id].trades, eligible: r.eligible, avoids: learned(r.v).length,
        kind: r.v.kind, value: +value(state.portfolios[r.v.id], state.prices).toFixed(2), startCash: state.portfolios[r.v.id].startCash,
        holding: { ...state.portfolios[r.v.id].positions },
      })),
      proposals: state.proposals.slice(-20).reverse(),
      log: state.log.slice(-20).reverse(),
      lastReport: (state.reports || []).slice(-1)[0] || null,
      invest: investSummary(state.invest, state.prices, now),
      analysts: this.analysts ? Object.fromEntries(cfg.symbols.map(s => [s, this.analysts.view(s)]).filter(([, v]) => v).map(([s, v]) => [s, { lean: v.lean, score: v.score, reasons: v.reasons }])) : {},
    };
  }
}
