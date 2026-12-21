// What analysts and the news say about each stock, and the price trend, turned into one score from -1 (bad) to +1 (good).
// The practice bots check it before they buy or sell, and Jarvis uses it when you ask "should I hold Anthropic?".
// Analyst actions come from the headlines in Alpaca's free news feed (upgrades, downgrades, ratings, price targets).
// Optional: FINNHUB_API_KEY in .env adds Finnhub's free analyst rating counts. Nothing here ever places a real trade.

const NAMES = { ANT: 'Anthropic', NVDA: 'NVIDIA' };
const POS = /\b(buy|outperform|overweight|strong buy|positive|accumulate|add)\b/i;
const NEG = /\b(sell|underperform|underweight|reduce|negative|strong sell)\b/i;
const NEU = /\b(hold|neutral|equal[- ]weight|market perform|sector perform|in[- ]line)\b/i;
const GOOD = /\b(beats?|record|surges?|soars?|jumps?|rall(y|ies)|raises? (its )?(guidance|outlook|forecast)|tops estimates|wins?|partnership|deal with|expands?)\b/i;
const BAD = /\b(miss(es)?|falls?|plunges?|slumps?|drops?|tumbles?|lawsuit|sued|probe|investigation|cuts? (its )?(guidance|outlook|forecast)|layoffs?|recall|outage|delay(s|ed)?)\b/i;

// One headline: what kind of analyst action it is, if any, and how good or bad.
export function readHeadline(text) {
  const h = String(text || '');
  const target = (h.match(/price target[^$]{0,40}\$\s?(\d{1,5}(?:\.\d+)?)/i) || h.match(/\bPT\b[^$]{0,20}\$\s?(\d{1,5}(?:\.\d+)?)/i) || [])[1];
  const t = target ? Number(target) : null;
  if (/\bdowngrad/i.test(h)) return { kind: 'downgrade', score: -2, target: t };
  if (/\bupgrad/i.test(h)) return { kind: 'upgrade', score: 2, target: t };
  if (/\b(initiat|start|resum|launch)\w* (coverage|with)/i.test(h) || /\bcoverage\b/i.test(h)) {
    if (NEG.test(h)) return { kind: 'new-negative', score: -1.5, target: t };
    if (POS.test(h)) return { kind: 'new-positive', score: 1.5, target: t };
    if (NEU.test(h)) return { kind: 'new-neutral', score: 0, target: t };
  }
  if (/\b(raises?|boosts?|lifts?|ups|increases?|hikes?) [^.]{0,40}price target|price target (raised|boosted|lifted|increased)/i.test(h)) return { kind: 'target-up', score: 1, target: t };
  if (/\b(lowers?|cuts?|trims?|reduces?|slashes?) [^.]{0,40}price target|price target (cut|lowered|trimmed|reduced)/i.test(h)) return { kind: 'target-down', score: -1, target: t };
  if (/\b(maintains?|reiterates?|keeps?|affirms?)\b/i.test(h)) {
    if (NEG.test(h)) return { kind: 'keeps-negative', score: -1, target: t };
    if (POS.test(h)) return { kind: 'keeps-positive', score: 1, target: t };
    if (NEU.test(h)) return { kind: 'keeps-neutral', score: 0, target: t };
  }
  if (GOOD.test(h) && !BAD.test(h)) return { kind: 'good-news', score: 0.5, target: null };
  if (BAD.test(h) && !GOOD.test(h)) return { kind: 'bad-news', score: -0.5, target: null };
  return null;
}

const ANALYST = k => !/news$/.test(k);
const count = (list, kinds) => list.filter(x => kinds.includes(x.kind)).length;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// Puts it all together for one stock. news: [{ headline, source, at, symbols }], daily: closes oldest first.
export function judge(symbol, { news = [], daily = [], ratings = null, price = null, now = Date.now() } = {}) {
  const name = NAMES[symbol] || symbol;
  const items = news.filter(n => !n.symbols || !n.symbols.length || n.symbols.includes(symbol))
    .map(n => ({ ...n, ...(readHeadline(n.headline) || {}) })).filter(n => n.kind);
  // Newer counts more: full weight this week, half for older.
  const w = n => (now - (n.at || now) < 7 * 86400000 ? 1 : 0.5);
  const analyst = items.filter(n => ANALYST(n.kind)), plain = items.filter(n => !ANALYST(n.kind));
  const aScore = analyst.length ? Math.max(-1, Math.min(1, analyst.reduce((s, n) => s + n.score * w(n), 0) / Math.max(3, analyst.length * 1.2))) : null;
  const nScore = plain.length ? Math.max(-1, Math.min(1, plain.reduce((s, n) => s + n.score * w(n), 0) / Math.max(2, plain.length * 0.6))) : null;
  let rScore = null;
  if (ratings) { const { strongBuy = 0, buy = 0, hold = 0, sell = 0, strongSell = 0 } = ratings; const total = strongBuy + buy + hold + sell + strongSell; if (total) rScore = (2 * strongBuy + buy - sell - 2 * strongSell) / (2 * total); }
  let trend = null, tScore = null;
  if (daily.length >= 10) {
    const last = daily[daily.length - 1], base = daily[Math.max(0, daily.length - 21)];
    const avg = daily.slice(-20).reduce((a, b) => a + b, 0) / Math.min(20, daily.length);
    trend = { change: (last / base - 1) * 100, vsAvg: (last / avg - 1) * 100 };
    tScore = Math.max(-1, Math.min(1, trend.change / 15));
  }
  // Weights: analysts count most, then the trend, then other news.
  const parts = [[aScore, 0.45], [rScore, 0.25], [tScore, 0.2], [nScore, 0.1]].filter(([v]) => v != null);
  const wsum = parts.reduce((s, [, k]) => s + k, 0);
  const score = wsum ? parts.reduce((s, [v, k]) => s + v * k, 0) / wsum : 0;
  const lean = score >= 0.3 ? 'buy' : score <= -0.3 ? 'sell' : 'hold';

  const reasons = [];
  const ups = count(analyst, ['upgrade']), downs = count(analyst, ['downgrade']);
  const tUp = count(analyst, ['target-up']), tDown = count(analyst, ['target-down']);
  const pos = count(analyst, ['new-positive', 'keeps-positive']), neg = count(analyst, ['new-negative', 'keeps-negative']);
  if (ups || downs) reasons.push(`${ups ? plural(ups, 'analyst upgrade') : ''}${ups && downs ? ' and ' : ''}${downs ? plural(downs, 'downgrade') : ''} lately`);
  if (pos || neg) reasons.push(`${pos ? `${plural(pos, 'analyst')} rating it a buy` : ''}${pos && neg ? ', ' : ''}${neg ? `${plural(neg, 'analyst')} rating it a sell` : ''}`);
  if (tUp || tDown) reasons.push(`price targets ${tUp ? `raised ${plural(tUp, 'time')}` : ''}${tUp && tDown ? ' and ' : ''}${tDown ? `cut ${plural(tDown, 'time')}` : ''}`);
  const targets = analyst.map(n => n.target).filter(x => x > 0);
  if (targets.length) {
    const avgT = targets.reduce((a, b) => a + b, 0) / targets.length;
    reasons.push(`the average new price target is about $${Math.round(avgT)}${price ? `, ${avgT >= price ? `${Math.round((avgT / price - 1) * 100)}% above` : `${Math.round((1 - avgT / price) * 100)}% below`} today's price` : ''}`);
  }
  if (ratings && rScore != null) { const { strongBuy = 0, buy = 0, hold = 0, sell = 0, strongSell = 0 } = ratings; reasons.push(`analyst ratings: ${strongBuy + buy} buy, ${hold} hold, ${sell + strongSell} sell`); }
  if (trend) reasons.push(`the price is ${trend.change >= 0 ? 'up' : 'down'} ${Math.abs(trend.change).toFixed(1)}% over the last month`);
  const good = count(plain, ['good-news']), bad = count(plain, ['bad-news']);
  if (good || bad) reasons.push(`the news is ${good > bad ? 'mostly good' : bad > good ? 'mostly bad' : 'mixed'}`);
  if (!analyst.length && !ratings) reasons.push('no analyst actions in the news lately');
  const latest = analyst.sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  // How sure: more kinds of evidence, more analysts, and the evidence pointing the same way all raise it.
  const signs = parts.map(([v]) => Math.sign(Math.round(v * 10) / 10)).filter(Boolean);
  const agree = signs.length ? Math.abs(signs.reduce((a, b) => a + b, 0)) / signs.length : 0;
  const confidence = Math.round(Math.max(10, Math.min(90, 15 + parts.length * 12 + Math.min(analyst.length, 6) * 3 + agree * 20 + Math.abs(score) * 20)));
  // Risk: how much the price jumps around day to day, and how far it is from its usual level.
  let risk = { level: 'unknown', daily: null, why: 'not enough price history to tell' };
  if (daily.length >= 10) {
    const rets = []; for (let i = Math.max(1, daily.length - 20); i < daily.length; i++) rets.push(daily[i] / daily[i - 1] - 1);
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length) * 100;
    const far = trend ? Math.abs(trend.vsAvg) : 0;
    const level = sd >= 3 || far >= 12 ? 'high' : sd >= 1.5 || far >= 6 ? 'medium' : 'low';
    risk = { level, daily: +sd.toFixed(1), why: `it usually moves ${sd < 0.1 ? 'less than 0.1%' : `about ${sd.toFixed(1)}%`} a day${far >= 6 ? `, and it's ${trend.vsAvg > 0 ? 'stretched' : 'sunk'} ${far.toFixed(0)}% ${trend.vsAvg > 0 ? 'above' : 'below'} its 20-day average` : ''}` };
  }
  // What would flip the read.
  const change = lean === 'buy' ? 'a downgrade, a cut price target, or the price falling below its 20-day average'
    : lean === 'sell' ? 'an upgrade, a raised price target, or the price climbing back above its 20-day average'
    : 'a clear upgrade or downgrade, or the price breaking well away from its 20-day average';
  return { symbol, name, score: +score.toFixed(2), lean, reasons, confidence, risk, change, price: price || daily[daily.length - 1] || null, monthChange: trend ? +trend.change.toFixed(1) : null, stretch: trend ? +trend.vsAvg.toFixed(1) : null, closes: daily.slice(-30).map(x => +Number(x).toFixed(2)), latest: latest ? { headline: latest.headline, source: latest.source, at: latest.at || null } : null, news: items.slice().sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 3).map(n => ({ headline: n.headline, source: n.source, at: n.at || null })), analysts: analyst.length, at: now };
}

// Plain words for you, for "should I hold Anthropic?".
export function advise(v) {
  if (!v) return null;
  const lead = { buy: `Leaning buy on ${v.name}`, sell: `Leaning sell on ${v.name}`, hold: `Leaning hold on ${v.name}` }[v.lean];
  const sure = v.confidence == null ? '' : v.confidence >= 65 ? `, and I'm fairly confident (${v.confidence}%)` : v.confidence >= 40 ? `, with medium confidence (${v.confidence}%)` : `, but with low confidence (${v.confidence}%)`;
  const why = v.reasons.length ? ` Why: ${v.reasons.slice(0, 4).join('; ')}.` : '';
  const risk = v.risk && v.risk.level !== 'unknown' ? ` Risk is ${v.risk.level}: ${v.risk.why}.` : '';
  const flip = v.change ? ` What would change my mind: ${v.change}.` : '';
  return `${lead}${sure}.${why}${risk}${flip} This is for learning, not financial advice, and the call is yours. I can't trade your real shares.`;
}

// "How much should I buy?": a dollar amount from a simple sizing rule, shown so you can see why. Keep one stock to a
// set share of the money you invest (10% if it's jumpy, 15% if medium, 20% if calm), half that when it's far above its
// usual level, and nothing more when Jarvis leans sell. It needs how much you invest in total, and asks once.
// The amounts are only used for this answer; Jarvis doesn't keep them.
export function sizeRule(v) {
  const level = v.risk && v.risk.level, base = level === 'high' ? 10 : level === 'low' ? 20 : 15;
  const stretched = v.stretch != null && v.stretch >= 20;
  return { pct: stretched ? base / 2 : base, base, stretched, level: level && level !== 'unknown' ? level : 'medium' };
}
export function sizing(v, { held = 0, total = null } = {}) {
  if (!v) return null;
  const $ = n => `$${n < 10 && n % 1 ? n.toFixed(2) : Math.round(n).toLocaleString('en-US')}`;
  if (!(total > 0)) return { need: 'total', say: `How much money do you have to invest in total${held ? `, counting the ${$(held)} already in ${v.name}` : ''}? Then I'll give you a number.` };
  total = Math.max(total, held || 0);
  const r = sizeRule(v), target = total * r.pct / 100, d = v.risk && v.risk.daily;
  const round = n => n >= 20 ? Math.round(n / 5) * 5 : Math.round(n);
  const ruleLine = `Rule: keep one ${r.level}-risk stock to ${r.base}% of the money you invest${r.stretched ? `, halved to ${r.pct}% because it's ${Math.round(v.stretch)}% above its usual level` : ''}. ${r.pct}% of your ${$(total)} is ${$(target)}${held ? `, and you have ${$(held)} in it` : ''}.`;
  const read = `Leaning ${v.lean}${v.confidence != null ? ` (${v.confidence}% confident)` : ''}. It's a guess, not financial advice, and the call is yours.`;
  let lead;
  if (v.lean === 'sell') lead = `Nothing more for now: my read on ${v.name} leans sell.`;
  else {
    const more = round(target - (held || 0));
    lead = more >= 1 ? `About ${$(more)} more of ${v.name}.` : `Nothing more for now: your ${$(held)} is already at or above the ${$(round(target))} this rule allows for ${v.name}.`;
  }
  const after = Math.max(held || 0, target);
  const risk = d ? ` Risk is ${v.risk.level}: it usually moves about ${d}% a day, so ${$(after)} in it would swing about ${$(after * d / 100)} on a normal day.` : '';
  return { say: `${lead} ${ruleLine}${risk} ${read}` };
}

export function analystWatch({ broker, env = {}, symbols = [], fetchFn = fetch, now = () => Date.now(), everyMs = 30 * 60000 }) {
  const views = {};
  let last = 0, running = null;
  async function ratingsFor(sym) {
    if (!env.FINNHUB_API_KEY) return null;
    try {
      const r = await fetchFn(`https://finnhub.io/api/v1/stock/recommendation?symbol=${encodeURIComponent(sym)}&token=${encodeURIComponent(env.FINNHUB_API_KEY)}`);
      const list = r.ok ? await r.json() : [];
      return Array.isArray(list) && list[0] ? list[0] : null;
    } catch { return null; }
  }
  async function refresh(prices = {}) {
    if (running) return running;
    running = (async () => {
      const since = now() - 30 * 86400000;
      let news = [];
      try { news = broker && broker.news ? await broker.news(symbols, 50, since) : []; } catch { news = []; }
      for (const sym of symbols) {
        let daily = [];
        try { daily = broker && broker.daily ? await broker.daily(sym, 40) : []; } catch { daily = []; }
        views[sym] = judge(sym, { news, daily, ratings: await ratingsFor(sym), price: prices[sym] ?? daily[daily.length - 1] ?? null, now: now() });
      }
      last = now();
    })().finally(() => { running = null; });
    return running;
  }
  return {
    views,
    // Your watchlist adds stocks to read (the list is copied, so a refresh in progress isn't changed under it).
    setSymbols(list) { symbols = [...new Set(list)]; last = 0; },
    symbols: () => symbols.slice(),
    // Refreshes at most every half hour.
    async maybeRefresh(prices) { if (now() - last >= everyMs) await refresh(prices); },
    refresh,
    view: sym => views[sym] || null,
  };
}
