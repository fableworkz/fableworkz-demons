// Automatic price alerts: Jarvis watches your stocks and your watchlist while the market is open and tells you on its
// own when something worth knowing happens, without you setting a price:
//   a fast move: up or down more than usual within the last hour
//   a big day: up or down 5%, 10%, 15%... since the open (each step once a day)
//   a new 30-day high or low
//   crossing its 20-day average (the usual sign a run up or down may be turning)
// At most one alert per stock every 30 minutes, none from 10 PM to 8 AM. It only tells you; it never trades.
const MIN = 60000;
export const QUIET = { from: 22, to: 8 };

// trail: [{ t, p }] recent prices, oldest first. closes: last ~30 daily closes. told: what this stock was told about today.
export function checkStock({ sym, name, price, open, trail = [], closes = [], daily = null, told = {}, now }) {
  if (!(price > 0)) return null;
  const pct = (a, b) => (a / b - 1) * 100, out = [];
  const usual = daily && daily > 0 ? daily : 2;
  // Fast move in the last hour
  const hourAgo = trail.find(x => x.t >= now - 60 * MIN);
  if (hourAgo && now - hourAgo.t >= 15 * MIN) {
    const m = pct(price, hourAgo.p), need = Math.max(3, usual * 1.2);
    if (Math.abs(m) >= need && !(told.fast && now - told.fast < 2 * 60 * MIN)) out.push({ kind: 'fast', key: 'fast', value: now, text: `${name} ${m > 0 ? 'jumped' : 'dropped'} ${Math.abs(m).toFixed(1)}% in the last hour, to $${price.toFixed(2)}. That's more than it usually moves in a whole day.` });
  }
  // Big day, in 5% steps
  if (open > 0) {
    const d = pct(price, open), step = Math.floor(Math.abs(d) / 5) * 5;
    if (step >= 5 && (!told.day || told.day.sign !== Math.sign(d) || told.day.step < step))
      out.push({ kind: 'day', key: 'day', value: { step, sign: Math.sign(d) }, text: `${name} is ${d > 0 ? 'up' : 'down'} ${Math.abs(d).toFixed(1)}% today, at $${price.toFixed(2)}.` });
  }
  // New 30-day high or low (from daily closes before today)
  const past = closes.slice(0, -1);
  if (past.length >= 15) {
    const hi = Math.max(...past), lo = Math.min(...past);
    if (price > hi && !told.high) out.push({ kind: 'high', key: 'high', value: true, text: `${name} just hit its highest price in a month, $${price.toFixed(2)}.` });
    if (price < lo && !told.low) out.push({ kind: 'low', key: 'low', value: true, text: `${name} just hit its lowest price in a month, $${price.toFixed(2)}.` });
  }
  // Crossing the 20-day average
  if (closes.length >= 20) {
    const avg = closes.slice(-20).reduce((a, b) => a + b, 0) / 20, prev = closes[closes.length - 1];
    const was = prev >= avg ? 'above' : 'below', now2 = price >= avg ? 'above' : 'below';
    if (was !== now2 && Math.abs(pct(price, avg)) >= 0.5 && told.cross !== now2) out.push({ kind: 'cross', key: 'cross', value: now2, text: `${name} just ${now2 === 'below' ? 'fell below' : 'climbed above'} its 20-day average ($${avg.toFixed(2)}), at $${price.toFixed(2)}. That's often the first sign a ${now2 === 'below' ? 'run up' : 'slide'} is turning, though not always.` });
  }
  if (!out.length) return null;
  // One alert at a time per stock: the most important first.
  const order = { fast: 0, day: 1, low: 2, high: 3, cross: 4 };
  return out.sort((a, b) => order[a.kind] - order[b.kind])[0];
}
