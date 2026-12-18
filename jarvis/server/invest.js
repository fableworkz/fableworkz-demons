// Long-term practice investing: a separate pot of pretend money that buys and holds for weeks or months,
// next to the day-trading bots. Two simple plans run side by side so you can compare them:
//   steady: puts the same amount in every week, split evenly across the watched stocks
//   all at once: puts the whole pot in on the first day, split evenly, and just holds
// Practice only. Nothing here ever reaches the broker.
const DAY = 86400000;

const plan = pot => ({ cash: pot, putIn: 0, shares: {}, buys: 0, lastBuyAt: null });

export function newInvest(cfg = {}, now = Date.now()) {
  const pot = cfg.investCash ?? 10000;
  return {
    startedAt: now, pot, amount: cfg.investAmount ?? 500, everyDays: cfg.investEveryDays ?? 7,
    plans: { steady: plan(pot), lump: plan(pot) },
    history: [], // one point a day: { d, steady, lump } = what each plan is worth
  };
}

// Splits an amount evenly across the stocks that have a price. Fractional shares, small cost per buy.
function buy(p, amount, prices, symbols, costBps, now) {
  const syms = symbols.filter(s => prices[s] > 0);
  amount = Math.min(amount, p.cash);
  if (!syms.length || amount < 1) return false;
  const each = amount / syms.length;
  for (const s of syms) p.shares[s] = (p.shares[s] || 0) + each * (1 - costBps / 10000) / prices[s];
  p.cash -= amount; p.putIn += amount; p.buys++; p.lastBuyAt = now;
  return true;
}

export const holdingsWorth = (p, prices) => Object.entries(p.shares).reduce((a, [s, q]) => a + q * (prices[s] ?? 0), 0);
export const worth = (p, prices) => p.cash + holdingsWorth(p, prices);

// Called each minute while the market is open. Returns which plans bought something.
export function investTick(inv, prices, symbols, now, costBps = 5) {
  const did = [];
  const { steady, lump } = inv.plans;
  if (!lump.buys && buy(lump, lump.cash, prices, symbols, costBps, now)) did.push('lump');
  if ((steady.lastBuyAt == null || now - steady.lastBuyAt >= inv.everyDays * DAY) && buy(steady, inv.amount, prices, symbols, costBps, now)) did.push('steady');
  const d = new Date(now).toISOString().slice(0, 10);
  const point = { d, steady: +worth(steady, prices).toFixed(2), lump: +worth(lump, prices).toFixed(2) };
  const last = inv.history[inv.history.length - 1];
  if (last && last.d === d) Object.assign(last, point); else inv.history.push(point);
  if (inv.history.length > 400) inv.history.shift();
  return did;
}

// What the page and the voice answers use.
export function investSummary(inv, prices, now = Date.now()) {
  if (!inv) return null;
  const one = p => {
    const held = holdingsWorth(p, prices);
    return {
      putIn: +p.putIn.toFixed(2), worthNow: +held.toFixed(2), cashLeft: +p.cash.toFixed(2), buys: p.buys,
      gainPct: p.putIn ? +((held / p.putIn - 1) * 100).toFixed(2) : 0,
      shares: Object.fromEntries(Object.entries(p.shares).map(([s, q]) => [s, +q.toFixed(4)])),
      lastBuyAt: p.lastBuyAt,
    };
  };
  const st = inv.plans.steady;
  return {
    startedAt: inv.startedAt, pot: inv.pot, amount: inv.amount, everyDays: inv.everyDays,
    days: Math.max(0, Math.floor((now - inv.startedAt) / DAY)),
    nextBuyAt: st.cash >= 1 ? (st.lastBuyAt == null ? null : st.lastBuyAt + inv.everyDays * DAY) : null,
    steady: one(st), lump: one(inv.plans.lump),
    history: inv.history.slice(-180),
  };
}
