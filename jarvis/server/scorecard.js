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
