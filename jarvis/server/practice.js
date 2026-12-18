// More practice on demand: npm run practice -- 30
// Starts the strategies over from scratch, replays that many past trading days of minute prices
// (simulated money only), prints the leaderboard and saves it for the server to carry on from.
// Stop the server first, or it will overwrite this practice with its own state on its next tick.
import { alpaca } from './broker.js';
import { initialState } from './engine.js';
import { warmup } from './warmup.js';
import { rank } from './evolve.js';
import { describe } from './strategy.js';
import { loadEnv, makeCfg, loadState, saveState } from './config.js';

const env = loadEnv();
const cfg = makeCfg(env);
const days = Math.max(1, Math.min(250, Number(process.argv[2] || 20)));

const old = loadState(() => null);
const state = initialState(cfg, Date.now());
if (old) { state.proposals = old.proposals || []; state.log = old.log || []; } // keep your approval history

console.log(`Practicing on the last ${days} trading days of ${cfg.symbols.join(', ')} with simulated money...`);
const broker = alpaca({ keyId: env.ALPACA_KEY_ID, secret: env.ALPACA_SECRET, live: false });
const r = warmup(state, cfg, await broker.history(cfg.symbols, days));
if (!r.days) { console.error('No price history came back, so nothing changed.'); process.exit(1); }

const end = Date.now();
console.log(`\nPracticed ${r.days} trading days (${r.minutes} minutes of prices).\n`);
for (const x of rank(state.variants, state.portfolios, state.prices, end, cfg.minAgeMs, cfg.minTrades)) {
  const tag = x.eligible ? '' : '  (too new to judge)';
  console.log(`${x.ret.toFixed(2).padStart(7)}%  ${String(state.portfolios[x.v.id].trades).padStart(4)} trades  ${describe(x.v)}${tag}`);
}
console.log(`\nBest strategy: ${r.champion || 'none yet'}`);
console.log('Past results do not promise future ones. Saved. Start Jarvis with npm start.');
state.log.push({ t: Date.now(), msg: `Practiced on ${r.days} past trading days. Best strategy: ${r.champion || 'none yet'}.` });
saveState(state);
