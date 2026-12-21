// The daily trade report: how every paper strategy did today and overall, written to be read aloud.
import { value } from './paper.js';
import { learned } from './learn.js';

export const dayKey = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// Called on the first open-market tick of a day: remembers where every strategy started.
export function startDay(state, now) {
  state.day = {
    key: dayKey(now),
    start: Object.fromEntries(state.variants.map(v => [v.id, value(state.portfolios[v.id], state.prices)])),
    replaced: 0, skippedProposals: 0,
    open: { ...state.prices }, // first price of the day, for heads-ups on big moves
  };
}

// Short names that sound right out loud.
export function spokenName(v) {
  return v.kind === 'momentum' ? `momentum ${v.fast} over ${v.slow}` : v.kind === 'meanrev' ? `mean reversion ${v.slow}` : v.kind === 'rsi' ? `RSI ${v.slow}` : v.kind === 'breakout' ? `breakout ${v.slow}` : v.kind === 'macd' ? `MACD ${v.fast} over ${v.slow}` : String(v.kind);
}

const pct = x => Math.abs(x) < 0.005 ? 'flat' : `${x > 0 ? 'up' : 'down'} ${Math.abs(x).toFixed(2)} percent`;
const cap = s => s[0].toUpperCase() + s.slice(1);
// What each kind of bot does, in everyday words.
const plainKind = r => ({
  momentum: 'trend follower, which buys when a price keeps rising',
  meanrev: 'bargain hunter, which buys after a price drops',
  rsi: 'RSI bot, which buys when a stock has been sold too hard and sells when it has been bought too hard',
  breakout: 'breakout bot, which buys when a price breaks above its recent high',
  macd: 'MACD bot, which buys when a price starts turning up',
  orb: 'opening range bot, which buys when a stock breaks above its first minutes of the day and sells by the close',
  rsi2: 'dip buyer, which buys a short dip in a rising stock and sells when it bounces',
}[r.kind] || 'practice bot');

export function buildReport(state, cfg, now, { final = false } = {}) {
  const day = state.day && state.day.key === dayKey(now) ? state.day : null;
  const rows = state.variants.map(v => {
    const pf = state.portfolios[v.id];
    const val = value(pf, state.prices);
    const start = day && day.start[v.id] != null ? day.start[v.id] : null;
    return {
      id: v.id, name: spokenName(v), kind: v.kind, generation: v.generation,
      todayPct: start == null ? null : (val / start - 1) * 100, // null: no trading today yet
      totalPct: (val / pf.startCash - 1) * 100,
      trades: pf.trades, avoids: learned(v).length,
      champion: v.id === state.championId,
    };
  }).sort((a, b) => (day ? b.todayPct - a.todayPct : b.totalPct - a.totalPct));

  const key = day ? day.key : dayKey(now);
  const todays = state.proposals.filter(p => dayKey(p.createdAt) === key);
  const approved = todays.filter(p => p.status === 'approved').length;
  const winners = rows.filter(r => r.todayPct > 0).length;
  const champ = rows.find(r => r.champion);
  const date = new Date(now).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' });

  // Said in plain words: no strategy names or numbers the user would have to look up.
  const pp = x => Math.abs(x) < 0.005 ? 'even' : `${x > 0 ? 'up' : 'down'} ${Math.abs(x).toFixed(1)} percent`;
  const lines = [];
  lines.push(final ? `Here's your report for ${date}.` : day ? `Here's how today is going, ${date}.` : `Here's where things stand, ${date}.`);
  lines.push('This is all practice money, not real money.');
  if (!rows.length) lines.push('I have no practice bots yet.');
  else {
    const best = rows[0], worst = rows[rows.length - 1];
    if (day) {
      lines.push(`${winners} of my ${rows.length} practice bots made money today.`);
      lines.push(`The best one is ${pp(best.todayPct)} today, and the worst one is ${pp(worst.todayPct)}.`);
    } else {
      lines.push(`The market hasn't opened yet today.`);
      lines.push(`Overall, my best practice bot is ${pp(best.totalPct)} and my worst is ${pp(worst.totalPct)}.`);
    }
    lines.push(champ ? `I follow my top bot, a ${plainKind(champ)}, when I suggest trades. It's ${pp(champ.totalPct)} since it started.`
      : `None of my bots has a long enough track record yet, so I'm not suggesting any trades.`);
  }
  if (state.committee && state.committee.pf && state.committee.pf.trades) {
    const c = state.committee.pf, cp = (value(c, state.prices) / c.startCash - 1) * 100;
    lines.push(`The committee, which only trades when most of my best bots agree, is ${pp(cp)} since it started.`);
  }
  const learnedTotal = rows.reduce((n, r) => n + r.avoids, 0);
  if (learnedTotal) lines.push(`They've learned to skip ${learnedTotal} ${learnedTotal === 1 ? 'kind' : 'kinds'} of trades that lost money before.`);
  if (day && day.replaced) lines.push(`I swapped out ${day.replaced} bots that were doing badly for copies of the best ones.`);
  if (day) lines.push(todays.length ? `I suggested ${todays.length} real trades today, and you said yes to ${approved}.` : `I didn't suggest any real trades today.`);
  lines.push('This is not financial advice.');

  return { date: key, final, at: now, rows, proposals: todays.length, approved, text: lines.join(' ') };
}
