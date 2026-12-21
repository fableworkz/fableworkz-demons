// The committee: a practice bot with its own pretend money that doesn't have a strategy of its own. Each moment it
// asks the best few bots (ranked by steady results) what they'd do with each stock, and acts only when most of
// them agree, with the better bots' votes counting more. Like the others it has a stop-loss and a take-profit, and
// it's practice only: it never places an order with a broker.
import { signal } from './strategy.js';

export const COMMITTEE = { id: 'committee', kind: 'committee', stop: 0.02, take: 0.04 };

// ranked: best first. Returns { sig, buy, sell, hold } with the weighted votes.
export function committeeVote(ranked, closes, { size = 5, agree = 0.5, ctx = {} } = {}) {
  const panel = ranked.slice(0, size);
  let buy = 0, sell = 0, hold = 0, total = 0;
  panel.forEach((v, i) => {
    const w = panel.length - i; total += w;
    const s = signal(v, closes, ctx);
    if (s === 'buy') buy += w; else if (s === 'sell') sell += w; else hold += w;
  });
  if (!total) return { sig: 'hold', buy, sell, hold };
  const sig = buy - sell >= agree * total ? 'buy' : sell - buy >= agree * total ? 'sell' : 'hold';
  return { sig, buy, sell, hold };
}
