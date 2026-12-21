// The honest scorecard: did each practice bot actually beat just buying the S&P 500 (SPY) and holding it, over the
// same days, after trading costs? Most bots don't, and that's normal. Practice money only; this never trades.
export const BENCH = 'SPY';
const DAY = 86400000;

// The S&P 500's return, in percent, from a bot's start until now. closes: [{ t, c }] daily, oldest first.
export function benchSince(closes, startedAt, nowPrice) {
  if (!Array.isArray(closes) || !closes.length || !(startedAt > 0)) return null;
  let base = null;
  for (const b of closes) { if (b.t <= startedAt) base = b.c; else break; }
  if (base == null) base = closes[0].c; // started before the history we have: compare from its first day
  const end = nowPrice > 0 ? nowPrice : closes[closes.length - 1].c;
  return base > 0 ? (end / base - 1) * 100 : null;
}

// One line per bot (from the leaderboard), plus what it all means in plain words.
export function scorecard({ leaderboard = [], committee = null, closes = [], spyNow = 0, now = Date.now(), costBps = 5, minDays = 5 }) {
  const rows = leaderboard.map(r => {
    const started = r.startedAt || 0, days = started ? Math.floor((now - started) / DAY) : 0;
    const bench = benchSince(closes, started, spyNow);
    const beat = bench == null ? null : +(r.returnPct - bench).toFixed(2);
    return { id: r.id, desc: r.desc, kindName: r.kindName, returnPct: r.returnPct, benchPct: bench == null ? null : +bench.toFixed(2), beat, days, trades: r.trades, early: days < minDays || (r.trades || 0) < 5 };
  });
  const judged = rows.filter(r => r.beat != null && !r.early);
  const winners = judged.filter(r => r.beat > 0).sort((a, b) => b.beat - a.beat);
  const cost = (costBps / 100).toFixed(2).replace(/0$/, '');
  let say;
  if (!closes.length) say = "I don't have the S&P 500's prices yet, so I can't compare the bots to it. I'll try again in a few hours.";
  else if (!judged.length) say = `The bots are too new to judge: each needs at least ${minDays} days and 5 trades before the comparison means anything.`;
  else {
    const best = winners[0];
    say = `${winners.length} of ${judged.length} practice bots beat just holding the S&P 500 since they started, counting ${cost}% in costs on every trade.` +
      (best ? ` The best, ${best.kindName || 'a bot'} (${best.desc}), is ${best.beat} points ahead.` : ' None of them did, so for now simply holding would have done better.') +
      ' Most trading bots lose to holding over time, and a few weeks of practice can be luck, so treat a win as a maybe, not proof.';
  }
  return { bench: 'S&P 500 (SPY)', costPct: costBps / 100, rows, beating: winners.length, judged: judged.length, say };
}

// The weekly scoreboard line. history: earlier weeks' { at, beats: { botId: points ahead } }. A bot is worth trusting
// once it has been ahead of holding 3 weeks in a row (this week included) with at least 20 trades.
export function weeklyBoard(sc, history = [], { now = Date.now() } = {}) {
  if (!sc || !sc.rows) return { say: "I can't make the scoreboard right now.", entry: null };
  const judged = sc.rows.filter(r => r.beat != null && !r.early);
  if (!judged.length) return { say: `Weekly bot scoreboard: ${sc.judged === 0 && sc.rows.length ? 'the bots are still too new to judge, each needs 5 days and 5 trades.' : "I don't have the S&P 500's prices yet, so I can't compare."}`, entry: null };
  const entry = { at: now, beats: Object.fromEntries(judged.map(r => [r.id, r.beat])) };
  const weeks = [...history, entry];
  const streak = id => { let n = 0; for (let i = weeks.length - 1; i >= 0; i--) { const b = weeks[i].beats && weeks[i].beats[id]; if (b > 0) n++; else break; } return n; };
  const ahead = judged.filter(r => r.beat > 0).sort((a, b) => b.beat - a.beat);
  const name = r => `${r.kindName || 'a bot'}${r.desc ? ` (${String(r.desc).split(/[:,;]/)[0].slice(0, 40)})` : ''}`;
  let say = `Weekly bot scoreboard: ${ahead.length} of ${judged.length} practice bots are ahead of just holding the S&P 500 since they started.`;
  if (ahead.length) say += ` Ahead: ${ahead.slice(0, 3).map(r => { const s = streak(r.id); return `${name(r)}, ${r.beat} points${s > 1 ? `, ${s} weeks running` : ''}`; }).join('; ')}.`;
  const trusted = ahead.filter(r => streak(r.id) >= 3 && (r.trades || 0) >= 20);
  say += trusted.length ? ` Worth trusting: ${trusted.map(name).join(' and ')}, ahead 3 weeks or more in a row with 20 or more trades.` : ' None is worth trusting yet: a bot needs to stay ahead 3 weeks in a row with at least 20 trades.';
  return { say: say + ' Practice money only.', entry };
}
