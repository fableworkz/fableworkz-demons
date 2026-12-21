// Keeps a population of strategy variants. Periodically keeps the best half
// and replaces the rest with small tweaks of the winners.
import { newPortfolio, returnPct } from './paper.js';

let counter = 0;
const newId = () => `v${Date.now().toString(36)}${(counter++).toString(36)}`;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// The newer kinds, each with its own stop-loss and take-profit. Added to an existing population once (see addMissingKinds).
export const NEW_SEEDS = [
  { kind: 'rsi', fast: 1, slow: 14, threshold: 20, stop: 0.02, take: 0.03 },
  { kind: 'rsi', fast: 1, slow: 28, threshold: 15, stop: 0.015, take: 0.02 },
  { kind: 'breakout', fast: 10, slow: 30, threshold: 0.001, stop: 0.015, take: 0.04 },
  { kind: 'macd', fast: 12, slow: 26, threshold: 0.0002, stop: 0.02, take: 0.03 },
  // Published approaches (see strategy.js): the opening range breakout and Connors' RSI(2) pullback.
  { kind: 'orb', mode: 'break', fast: 15, slow: 90, threshold: 0, eod: true },
  { kind: 'rsi2', tf: 'day', fast: 5, slow: 200, threshold: 10 },
];
export const KIND_CAP = 0.4;

// Once, for a population where one kind took over (all momentum, say): bots over the cap are swapped for one of each
// other kind, and momentum bots get the bigger gap and slower average. Returns the bots that joined.
export function rebalance(state, cash, now) {
  const cap = Math.max(2, Math.floor(state.variants.length * KIND_CAP)), count = {};
  for (const v of state.variants) count[v.kind] = (count[v.kind] || 0) + 1;
  for (const v of state.variants) if (v.kind === 'momentum') { v.threshold = Math.max(0.001, v.threshold); v.slow = Math.max(20, v.slow); v.fast = Math.min(Math.max(3, v.fast), v.slow - 4); }
  const pool = [...NEW_SEEDS.filter(x => x.kind === 'orb'), ...NEW_SEEDS.filter(x => x.kind !== 'orb'), { kind: 'meanrev', fast: 1, slow: 30, threshold: 2 }], joined = [];
  for (const [kind, n] of Object.entries(count)) {
    let extra = n - cap; if (extra <= 0) continue;
    const ranked = rank(state.variants.filter(v => v.kind === kind), state.portfolios, state.prices || {}, now, 0, 0).reverse(); // worst first
    for (const r of ranked) {
      if (extra-- <= 0) break;
      const others = pool.filter(s => s.kind !== kind), low = Math.min(...others.map(s => count[s.kind] || 0));
      const seed = others.find(s => (count[s.kind] || 0) === low) || pool[0]; // the kind with the fewest bots, the opening range first
      const v = { id: newId(), generation: 0, ...seed }; count[seed.kind] = (count[seed.kind] || 0) + 1; count[kind]--;
      state.variants = state.variants.filter(x => x.id !== r.v.id).concat(v); delete state.portfolios[r.v.id]; state.portfolios[v.id] = newPortfolio(cash, now); joined.push(v);
    }
  }
  return joined;
}

// For the strategy lab: every published approach, in its common settings.
// The 15-minute opening range won the first run as it was; the versions that lost were reworked with fixed, common
// settings (not fitted to one run): the opening range only with the 20-day trend, RSI(2) on daily prices as Connors
// wrote it, and trend bots on 5- and 15-minute prices with a gap well above what a round trip costs.
export const LAB_SEEDS = [
  { kind: 'orb', mode: 'break', fast: 15, slow: 90, threshold: 0, eod: true },
  { kind: 'orb', mode: 'break', fast: 15, slow: 90, threshold: 0, eod: true, filter: 'daily' },
  { kind: 'orb', mode: 'break', fast: 5, slow: 90, threshold: 0, eod: true, filter: 'daily' },
  { kind: 'orb', mode: 'candle', fast: 5, slow: 30, threshold: 0, eod: true, filter: 'daily' },
  { kind: 'orb', mode: 'break', fast: 30, slow: 120, threshold: 0, eod: true, filter: 'daily' },
  { kind: 'rsi2', tf: 'day', fast: 5, slow: 200, threshold: 10 },
  { kind: 'rsi2', tf: 'day', fast: 5, slow: 200, threshold: 5 },
  { kind: 'momentum', tf: 5, fast: 6, slow: 24, threshold: 0.003, eod: true, filter: 'daily' },
  { kind: 'momentum', tf: 15, fast: 4, slow: 16, threshold: 0.004, eod: true, filter: 'daily' },
];
// A population from before these kinds existed gets one of each, so they can prove themselves.
export function addMissingKinds(state, newPortfolio, cash, now) {
  const have = new Set(state.variants.map(v => v.kind)), added = [];
  for (const s of NEW_SEEDS) if (!have.has(s.kind)) { const v = { id: newId(), generation: 0, ...s }; have.add(s.kind); state.variants.push(v); state.portfolios[v.id] = newPortfolio(cash, now); added.push(v); }
  return added;
}
// A fresh random strategy of any kind: night practice tries a couple each time, so new ideas keep coming in.
export function explorer(rand = Math.random) {
  const pool = [...NEW_SEEDS, { kind: 'momentum', fast: 5, slow: 20, threshold: 0.001 }, { kind: 'meanrev', fast: 1, slow: 30, threshold: 2 }];
  const pick = pool[Math.floor(rand() * pool.length)];
  return mutate({ id: 'seed', generation: 0, ...pick, stop: pick.stop ?? 0.02, take: pick.take ?? 0.03 }, rand);
}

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
    ...NEW_SEEDS,
  ];
  return seeds.map(s => ({ id: newId(), generation: 0, ...s }));
}

export function mutate(parent, rand = Math.random) {
  const j = (x, pct) => x * (1 + (rand() * 2 - 1) * pct);
  // Offspring inherit the parent's lessons, so a mistake the parent learned from is not repeated.
  const child = { ...parent, id: newId(), generation: parent.generation + 1, parent: parent.id,
    lessons: JSON.parse(JSON.stringify(parent.lessons || {})) };
  child.slow = Math.round(clamp(j(parent.slow, 0.3), 8, 90));
  if (child.kind === 'orb') {
    child.orb = {};
    child.fast = Math.round(clamp(j(parent.fast, 0.3), 3, 45));
    child.slow = Math.round(clamp(j(parent.slow, 0.3), child.fast + 5, 180));
    child.threshold = clamp(j(parent.threshold || 0.0005, 0.5), 0, 0.005);
  } else if (child.kind === 'rsi2' && child.tf === 'day') {
    child.slow = Math.round(clamp(j(parent.slow, 0.2), 100, 250)); // days
    child.fast = Math.round(clamp(j(parent.fast, 0.3), 3, 10));
    child.threshold = clamp(j(parent.threshold, 0.3), 2, 20);
  } else if (child.kind === 'rsi2') {
    child.slow = Math.round(clamp(j(parent.slow, 0.3), 60, 240));
    child.fast = Math.round(clamp(j(parent.fast, 0.3), 3, 15));
    child.threshold = clamp(j(parent.threshold, 0.3), 3, 25);
  } else if (child.kind === 'momentum') {
    child.slow = Math.max(20, child.slow); // tiny averages flip back and forth all day, and costs eat every flip
    if (child.tf > 1) child.slow = Math.min(child.slow, Math.floor(250 / child.tf)); // it only sees about 4 hours of prices
    child.fast = Math.round(clamp(j(parent.fast, 0.3), 3, child.slow - 4));
    child.threshold = clamp(j(parent.threshold, 0.4), 0.001, 0.02);
  } else if (child.kind === 'rsi') {
    child.slow = Math.round(clamp(j(parent.slow, 0.3), 5, 40));
    child.threshold = clamp(j(parent.threshold, 0.25), 8, 35);
  } else if (child.kind === 'breakout') {
    child.fast = Math.round(clamp(j(parent.fast, 0.3), 3, child.slow - 2));
    child.threshold = clamp(j(parent.threshold, 0.5), 0, 0.01);
  } else if (child.kind === 'macd') {
    child.slow = Math.round(clamp(j(parent.slow, 0.3), 15, 60));
    child.fast = Math.round(clamp(j(parent.fast, 0.3), 4, child.slow - 4));
    child.threshold = clamp(j(parent.threshold, 0.5), 0.00002, 0.002);
  } else {
    child.threshold = clamp(j(parent.threshold, 0.25), 0.5, 4);
  }
  // Each bot's own safety limits evolve too: a stop-loss between 0.5% and 6%, a take-profit between 1% and 12%.
  if (parent.stop != null) child.stop = clamp(j(parent.stop, 0.3), 0.005, 0.06);
  if (parent.take != null) child.take = clamp(j(parent.take, 0.3), 0.01, 0.12);
  return child;
}

// Variants younger than minAgeMs have too little history to judge fairly.
// Ranked by return minus half the worst drop from a high, so a steady bot beats one that got lucky after a big fall.
export function score(ret, maxDD = 0) { return ret - 0.5 * maxDD * 100; }

export function rank(variants, portfolios, prices, now, minAgeMs, minTrades = 0) {
  return variants
    .map(v => ({
      v,
      ret: returnPct(portfolios[v.id], prices),
      score: score(returnPct(portfolios[v.id], prices), portfolios[v.id].maxDD || 0),
      // A strategy must have traded to be judged: one that never trades sits at 0% and would beat any that paid costs.
      eligible: now - portfolios[v.id].startedAt >= minAgeMs && portfolios[v.id].trades >= minTrades,
    }))
    .sort((a, b) => b.score - a.score);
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
  // No kind may take over: at most KIND_CAP of the bots share one kind, so the other approaches keep being tested.
  const cap = Math.max(2, Math.floor(state.variants.length * KIND_CAP));
  const count = {}; for (const r of ranked.slice(0, keep)) count[r.v.kind] = (count[r.v.kind] || 0) + 1;
  for (const v of state.variants) if (!ranked.some(r => r.v.id === v.id)) count[v.kind] = (count[v.kind] || 0) + 1; // the too-new ones stay too
  for (let i = 0; i < losers.length; i++) {
    let parent = ranked[i % keep].v;
    if ((count[parent.kind] || 0) >= cap) { const alt = ranked.slice(0, keep).map(r => r.v).find(v => (count[v.kind] || 0) < cap); parent = alt || { ...NEW_SEEDS[i % NEW_SEEDS.length], id: 'seed', generation: 0 }; }
    count[parent.kind] = (count[parent.kind] || 0) + 1;
    const child = mutate(parent, rand);
    born.push(child);
    delete state.portfolios[losers[i].v.id];
  }
  const loserIds = new Set(losers.map(l => l.v.id));
  state.variants = state.variants.filter(v => !loserIds.has(v.id)).concat(born);
  for (const c of born) state.portfolios[c.id] = newPortfolio(cfg.paperCash, now);
  return born;
}
