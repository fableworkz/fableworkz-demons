// Keeps a population of strategy variants. Periodically keeps the best half
// and replaces the rest with small tweaks of the winners.
import { newPortfolio, returnPct } from './paper.js';

let counter = 0;
const newId = () => `v${Date.now().toString(36)}${(counter++).toString(36)}`;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export function seedVariants() {
  const seeds = [
    { kind: 'momentum', fast: 5, slow: 20, threshold: 0.001 },
    { kind: 'momentum', fast: 10, slow: 30, threshold: 0.002 },
    { kind: 'momentum', fast: 3, slow: 15, threshold: 0.0005 },
    { kind: 'momentum', fast: 15, slow: 60, threshold: 0.003 },
    { kind: 'meanrev', fast: 1, slow: 20, threshold: 2.0 },
    { kind: 'meanrev', fast: 1, slow: 30, threshold: 1.5 },
    { kind: 'meanrev', fast: 1, slow: 45, threshold: 2.5 },
    { kind: 'meanrev', fast: 1, slow: 60, threshold: 2.0 },
  ];
  return seeds.map(s => ({ id: newId(), generation: 0, ...s }));
}

export function mutate(parent, rand = Math.random) {
  const j = (x, pct) => x * (1 + (rand() * 2 - 1) * pct);
  // Offspring inherit the parent's lessons, so a mistake the parent learned from is not repeated.
  const child = { ...parent, id: newId(), generation: parent.generation + 1, parent: parent.id,
    lessons: JSON.parse(JSON.stringify(parent.lessons || {})) };
  child.slow = Math.round(clamp(j(parent.slow, 0.3), 8, 90));
  if (child.kind === 'momentum') {
    child.fast = Math.round(clamp(j(parent.fast, 0.3), 2, child.slow - 2));
    child.threshold = clamp(j(parent.threshold, 0.4), 0.0001, 0.02);
  } else {
    child.threshold = clamp(j(parent.threshold, 0.25), 0.5, 4);
  }
  return child;
}

// Variants younger than minAgeMs have too little history to judge fairly.
export function rank(variants, portfolios, prices, now, minAgeMs, minTrades = 0) {
  return variants
    .map(v => ({
      v,
      ret: returnPct(portfolios[v.id], prices),
      // A strategy must have traded to be judged: one that never trades sits at 0% and would beat any that paid costs.
      eligible: now - portfolios[v.id].startedAt >= minAgeMs && portfolios[v.id].trades >= minTrades,
    }))
    .sort((a, b) => b.ret - a.ret);
}

export function champion(variants, portfolios, prices, now, minAgeMs, minTrades = 0) {
  const best = rank(variants, portfolios, prices, now, minAgeMs, minTrades).find(r => r.eligible);
  return best ? best.v : null;
}

// Replaces the worse half of the eligible variants with mutations of the better half.
export function evolve(state, prices, now, cfg, rand = Math.random) {
  const ranked = rank(state.variants, state.portfolios, prices, now, cfg.minAgeMs, cfg.minTrades ?? 0).filter(r => r.eligible);
  if (ranked.length < 4) return [];
  const keep = Math.ceil(ranked.length / 2);
  const losers = ranked.slice(keep);
  const born = [];
  for (let i = 0; i < losers.length; i++) {
    const parent = ranked[i % keep].v;
    const child = mutate(parent, rand);
    born.push(child);
    delete state.portfolios[losers[i].v.id];
  }
  const loserIds = new Set(losers.map(l => l.v.id));
  state.variants = state.variants.filter(v => !loserIds.has(v.id)).concat(born);
  for (const c of born) state.portfolios[c.id] = newPortfolio(cfg.paperCash, now);
  return born;
}
