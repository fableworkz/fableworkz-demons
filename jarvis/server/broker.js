// Thin Alpaca client: market clock, 1-minute bars, positions, and orders.
// Docs: https://docs.alpaca.markets/reference

export function alpaca({ keyId, secret, live }) {
  const trading = live ? 'https://api.alpaca.markets' : 'https://paper-api.alpaca.markets';
  const data = 'https://data.alpaca.markets';
  const headers = { 'APCA-API-KEY-ID': keyId, 'APCA-API-SECRET-KEY': secret };

  async function call(base, path, opts = {}) {
    const r = await fetch(base + path, {
      signal: AbortSignal.timeout(60000), // a download that never finishes can't hold Jarvis up forever
      ...opts,
      headers: { ...headers, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const text = await r.text();
    if (!r.ok) throw new Error(`Alpaca ${r.status} on ${path}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }

  return {
    live,
    async isOpen() {
      return (await call(trading, '/v2/clock')).is_open;
    },
    // Returns { SYMBOL: [close, close, ...] } for the last few hours, oldest first.
    async closes(symbols, lookbackMin = 300) { // enough minutes for the 240-bar trend filter, gaps included
      const start = new Date(Date.now() - lookbackMin * 60000).toISOString();
      const q = new URLSearchParams({ symbols: symbols.join(','), timeframe: '1Min', start, limit: '10000', feed: 'iex' });
      const out = Object.fromEntries(symbols.map(s => [s, []]));
      let token;
      do {
        if (token) q.set('page_token', token);
        const res = await call(data, `/v2/stocks/bars?${q}`);
        for (const [sym, bars] of Object.entries(res.bars || {})) (out[sym] ||= []).push(...bars.map(b => b.c));
        token = res.next_page_token;
      } while (token);
      return out;
    },
    // The latest trade for each stock, with its time, today's opening price and the close before the latest trade's day.
    // Works any time (pre-market, after hours, weekends), so prices are never left over from the last time Jarvis ran.
    // { SYMBOL: { price, at, open, openDay, prevClose } }, openDay as YYYY-MM-DD in New York time.
    async snapshots(symbols) {
      const q = new URLSearchParams({ symbols: symbols.join(','), feed: 'iex' });
      const res = await call(data, `/v2/stocks/snapshots?${q}`);
      const all = res && res.snapshots ? res.snapshots : res || {};
      const et = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
      const out = {};
      for (const [sym, s] of Object.entries(all)) {
        if (!s || typeof s !== 'object') continue;
        const tr = s.latestTrade, mb = s.minuteBar, db = s.dailyBar, pb = s.prevDailyBar;
        const price = tr && tr.p > 0 ? tr.p : mb && mb.c > 0 ? mb.c : db && db.c > 0 ? db.c : null;
        const at = Date.parse((tr && tr.t) || (mb && mb.t) || (db && db.t) || '') || null;
        const tDay = at ? et(at) : null, dDay = db && db.t ? et(db.t) : null;
        const prevClose = db && tDay && dDay && tDay > dDay ? db.c : pb && pb.c > 0 ? pb.c : null; // pre-market: the last session's close
        out[sym] = { price, at, open: db && db.o > 0 ? db.o : null, openDay: dDay, prevClose };
      }
      return out;
    },
    // Past 1-minute bars for warm-up practice: { SYMBOL: [{ t: ms, c: close }, ...] }, oldest first.
    // Asks for enough calendar days to cover the requested trading days, weekends included.
    // backDays: how many calendar days before today the stretch ends, so practice can use older weeks too.
    async history(symbols, tradingDays, { backDays = 0 } = {}) {
      const calendarDays = Math.ceil(tradingDays * 7 / 5) + 4, endAt = Date.now() - backDays * 86400000 - 16 * 60000; // free data is delayed 15 minutes
      const start = new Date(endAt - calendarDays * 86400000).toISOString();
      const end = new Date(endAt).toISOString();
      const q = new URLSearchParams({ symbols: symbols.join(','), timeframe: '1Min', start, end, limit: '10000', feed: 'iex' });
      const out = Object.fromEntries(symbols.map(s => [s, []]));
      let token;
      do {
        if (token) q.set('page_token', token);
        const res = await call(data, `/v2/stocks/bars?${q}`);
        for (const [sym, bars] of Object.entries(res.bars || {})) out[sym].push(...bars.map(b => ({ t: Date.parse(b.t), c: b.c })));
        token = res.next_page_token;
      } while (token);
      return out;
    },
    // The latest headlines about these stocks (Alpaca's free news feed, same keys): [{ headline, source, at }].
    async news(symbols, limit = 3, since = null) {
      const q = new URLSearchParams({ symbols: symbols.join(','), limit: String(Math.min(50, limit)), sort: 'desc' });
      if (since) q.set('start', new Date(since).toISOString());
      const res = await call(data, `/v1beta1/news?${q}`);
      return ((res && res.news) || []).map(n => ({ headline: String(n.headline || ''), source: String(n.source || ''), at: Date.parse(n.created_at) || 0, symbols: Array.isArray(n.symbols) ? n.symbols.map(String) : [] }));
    },
    // Daily closing prices for the last few weeks, oldest first: [close, ...].
    async daily(symbol, days = 40) {
      const start = new Date(Date.now() - days * 86400000).toISOString();
      const q = new URLSearchParams({ symbols: symbol, timeframe: '1Day', start, limit: '1000', feed: 'iex' });
      const res = await call(data, `/v2/stocks/bars?${q}`);
      return ((res.bars || {})[symbol] || []).map(b => b.c);
    },
    // Daily closes with their dates, for the scorecard's "just holding the S&P 500" line.
    async dailyBars(symbol, days = 400) {
      const start = new Date(Date.now() - days * 86400000).toISOString();
      const q = new URLSearchParams({ symbols: symbol, timeframe: '1Day', start, limit: '1000', feed: 'iex' });
      const res = await call(data, `/v2/stocks/bars?${q}`);
      return ((res.bars || {})[symbol] || []).map(b => ({ t: Date.parse(b.t), c: b.c })).filter(b => b.t > 0 && b.c > 0);
    },
    // Alpaca's free screener: the most traded stocks right now, and the day's biggest movers.
    async mostActive(top = 40) {
      const res = await call(data, `/v1beta1/screener/stocks/most-actives?by=trades&top=${Math.min(100, top)}`);
      return ((res && res.most_actives) || []).map(x => ({ symbol: String(x.symbol || ''), trades: Number(x.trade_count) || 0, volume: Number(x.volume) || 0 }));
    },
    async movers(top = 20) {
      const res = await call(data, `/v1beta1/screener/stocks/movers?top=${Math.min(50, top)}`);
      const m = x => ({ symbol: String(x.symbol || ''), pct: Number(x.percent_change) || 0, price: Number(x.price) || 0 });
      return { gainers: ((res && res.gainers) || []).map(m), losers: ((res && res.losers) || []).map(m) };
    },
    // Account value, for the daily wrap-up.
    async account() {
      const a = await call(trading, '/v2/account');
      return { equity: Number(a.equity) || 0, lastEquity: Number(a.last_equity) || 0, cash: Number(a.cash) || 0 };
    },
    // Returns { SYMBOL: qty } for shares held in the account.
    async positions() {
      const list = await call(trading, '/v2/positions');
      return Object.fromEntries(list.map(p => [p.symbol, Number(p.qty)]));
    },
    async submit({ symbol, qty, side }) {
      return call(trading, '/v2/orders', {
        method: 'POST',
        body: JSON.stringify({ symbol, qty: String(qty), side, type: 'market', time_in_force: 'day' }),
      });
    },
  };
}
