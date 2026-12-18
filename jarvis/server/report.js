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
  };
}

// Short names that sound right out loud.
export function spokenName(v) {
  return v.kind === 'momentum' ? `momentum ${v.fast} over ${v.slow}` : `mean reversion ${v.slow}`;
}

const pct = x => Math.abs(x) < 0.005 ? 'flat' : `${x > 0 ? 'up' : 'down'} ${Math.abs(x).toFixed(2)} percent`;
const cap = s => s[0].toUpperCase() + s.slice(1);

export function buildReport(state, cfg, now, { final = false } = {}) {
  const day = state.day && state.day.key === dayKey(now) ? state.day : null;
  const rows = state.variants.map(v => {
    const pf = state.portfolios[v.id];
    const val = value(pf, state.prices);
    const start = day && day.start[v.id] != null ? day.start[v.id] : null;
    return {
      id: v.id, name: spokenName(v), generation: v.generation,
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

  const lines = [];
  lines.push(final ? `Here is the trading report for ${date}.` : day ? `Here is how today is going so far, ${date}.` : `Here is where things stand on ${date}.`);
  if (!rows.length) lines.push('There are no strategies yet.');
  else {
    if (day) {
      lines.push(`${winners} of my ${rows.length} paper strategies made money today.`);
      for (const r of rows) lines.push(`${cap(r.name)}: ${pct(r.todayPct)} today, ${pct(r.totalPct)} overall, ${r.trades} trades.`);
    } else {
      lines.push(`The market has not been open yet today, so here is where my ${rows.length} paper strategies stand overall.`);
      for (const r of rows) lines.push(`${cap(r.name)}: ${pct(r.totalPct)} overall, ${r.trades} trades.`);
    }
    lines.push(champ ? `The leader, whose signals I bring to you, is ${champ.name}, ${pct(champ.totalPct)} overall.`
      : 'No strategy has enough history to lead yet, so I am not proposing trades.');
  }
  const learnedTotal = rows.reduce((n, r) => n + r.avoids, 0);
  if (learnedTotal) lines.push(`Between them, they have learned to avoid ${learnedTotal} losing setups.`);
  if (day && day.replaced) lines.push(`I replaced ${day.replaced} weak strategies with tweaks of the best ones.`);
  if (day) lines.push(todays.length ? `I proposed ${todays.length} real trades and you approved ${approved}.` : 'I proposed no real trades today.');
  lines.push('All strategy results are simulated money. Not financial advice.');

  return { date: key, final, at: now, rows, proposals: todays.length, approved, text: lines.join(' ') };
}
