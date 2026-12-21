// The strategy lab from the command line: npm run lab -- 30
// Tests the published approaches and your best practice bots on the last N trading days, same money and costs for each.
import { alpaca } from './broker.js';
import { runLab, labLineup, labSay } from './lab.js';
import { loadEnv, makeCfg, loadState } from './config.js';
import { initialState } from './engine.js';

const env = loadEnv(), cfg = makeCfg(env);
const days = Math.max(2, Math.min(120, Number(process.argv[2] || 20)));
const state = loadState(() => null) || initialState(cfg, Date.now());
const broker = alpaca({ keyId: env.ALPACA_KEY_ID, secret: env.ALPACA_SECRET, live: false });
console.log(`Testing strategies on the last ${days} trading days of ${cfg.symbols.join(', ')} (practice money only)...\n`);
const r = runLab(await broker.history(cfg.symbols, days), labLineup(state), { cash: cfg.paperCash, costBps: cfg.costBps });
console.log('Return  vs hold  Wins  Trades  Worst drop  Strategy');
for (const x of r.rows) console.log(`${x.returnPct.toFixed(2).padStart(6)}% ${x.vsHold.toFixed(2).padStart(7)}% ${String(x.winRate ?? '--').padStart(4)}% ${String(x.roundTrips).padStart(6)} ${x.maxDD.toFixed(2).padStart(9)}%  ${x.published ? '[published] ' : ''}${x.name}`);
console.log(`\nJust buying and holding: ${r.hold ? r.hold.returnPct + '%' : '--'}\n`);
console.log(labSay(r));
