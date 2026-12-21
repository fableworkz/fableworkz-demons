// The strategy lab from the command line: npm run lab -- 30
// Tests the published approaches and your best practice bots on the last N trading days, same money and costs for each.
import { alpaca } from './broker.js';
import { runLab, labLineup, labSay } from './lab.js';
import { loadEnv, makeCfg, loadState } from './config.js';
import { initialState } from './engine.js';

const env = loadEnv(), cfg = makeCfg(env);
const big = process.argv[2] === 'big';
const days = Math.max(2, Math.min(120, Number(process.argv[2] || 20)) || 20);
const state = loadState(() => null) || initialState(cfg, Date.now());
const broker = alpaca({ keyId: env.ALPACA_KEY_ID, secret: env.ALPACA_SECRET, live: false });
if (big) {
  const { runBig, bigSay } = await import('./biglab.js');
  const { rank } = await import('./evolve.js');
  const live = rank(state.variants || [], state.portfolios || {}, state.prices || {}, Date.now(), 0, 0).map(r => r.v);
  const b = alpaca({ keyId: env.ALPACA_KEY_ID, secret: env.ALPACA_SECRET, live: false });
  const r = await runBig({ broker: b, cash: cfg.paperCash, costBps: cfg.costBps, liveBest: live, onProgress: (i, n, s) => console.log(`(${i + 1}/${n}) ${s}`) });
  console.log('\nPicked on older data, scored on unseen months (points vs holding):');
  for (const c of r.chosen) console.log(`${String(c.family).padEnd(14)} older ${c.pick.avgVsHold.toFixed(1).padStart(6)}  unseen ${c.test.avgVsHold.toFixed(1).padStart(6)}  beat on ${String(c.test.beatShare).padStart(3)}% of stocks  ${c.name}`);
  console.log('\n' + bigSay(r)); process.exit(0);
}
console.log(`Testing strategies on the last ${days} trading days of ${cfg.symbols.join(', ')} (practice money only)...\n`);
const daily = {}; for (const s of cfg.symbols) { try { daily[s] = await broker.dailyBars(s, 420); } catch { daily[s] = []; } }
const r = runLab(await broker.history(cfg.symbols, days), labLineup(state), { cash: cfg.paperCash, costBps: cfg.costBps, daily });
console.log('Return  vs hold  Wins  Trades  Worst drop  Strategy');
for (const x of r.rows) console.log(`${x.returnPct.toFixed(2).padStart(6)}% ${x.vsHold.toFixed(2).padStart(7)}% ${String(x.winRate ?? '--').padStart(4)}% ${String(x.roundTrips).padStart(6)} ${x.maxDD.toFixed(2).padStart(9)}%  ${x.published ? '[published] ' : ''}${x.name}`);
console.log(`\nJust buying and holding: ${r.hold ? r.hold.returnPct + '%' : '--'}\n`);
console.log(labSay(r));
