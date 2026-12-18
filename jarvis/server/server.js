// Local Jarvis trading server. Run from the jarvis folder: node server/server.js
// Listens on 127.0.0.1 only: the approve endpoint places orders, so it must not be reachable from other machines.
import fs from 'node:fs';
import { createApp } from './app.js';
import { warmup } from './warmup.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alpaca } from './broker.js';
import { Engine, initialState } from './engine.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Minimal .env loader so there are no dependencies to install.
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const env = process.env;
if (!env.ALPACA_KEY_ID || !env.ALPACA_SECRET) {
  console.error('Missing ALPACA_KEY_ID / ALPACA_SECRET. Copy .env.example to .env and fill them in.');
  process.exit(1);
}

const cfg = {
  symbols: (env.TICKERS || 'ANT,NVDA').split(',').map(s => s.trim().toUpperCase()).filter(Boolean),
  paperCash: Number(env.PAPER_CASH || 10000),
  maxOrderUsd: Number(env.MAX_ORDER_USD || 500),
  maxProposalsPerDay: Number(env.MAX_PROPOSALS_PER_DAY || 6),
  proposalTtlMs: Number(env.PROPOSAL_TTL_MIN || 5) * 60000,
  minAgeMs: Number(env.MIN_AGE_HOURS || 6) * 3600000, // about one trading day of minute ticks
  evolveEveryTicks: Number(env.EVOLVE_EVERY_TICKS || 390), // about one trading day
  costBps: Number(env.COST_BPS || 5),
  minTrades: Number(env.MIN_TRADES || 2),
  tickMs: 60000,
};
const live = env.ALPACA_LIVE === 'true';

const dataDir = path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const stateFile = path.join(dataDir, 'state.json');
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : initialState(cfg, Date.now());
const save = s => fs.writeFileSync(stateFile + '.tmp', JSON.stringify(s)) || fs.renameSync(stateFile + '.tmp', stateFile);

const broker = alpaca({ keyId: env.ALPACA_KEY_ID, secret: env.ALPACA_SECRET, live });
const engine = new Engine({ broker, cfg, state, save });

// First start only: practice on recent history before trading live prices.
const warmupDays = Number(env.WARMUP_DAYS ?? 10);
if (!state.warmedUp && warmupDays > 0) {
  console.log(`Practicing on the last ${warmupDays} trading days of ${cfg.symbols.join(', ')}...`);
  try {
    const r = warmup(state, cfg, await broker.history(cfg.symbols, warmupDays));
    engine.note(`Practiced on ${r.days} past trading days (${r.minutes} minutes of prices). Best strategy: ${r.champion || 'none yet'}.`);
    console.log(`Practice done: ${r.days} days. Best strategy: ${r.champion || 'none yet'}.`);
    save(state);
  } catch (e) {
    console.error('Practice run failed, starting fresh instead:', e.message);
  }
}

let running = false;
async function loop() {
  if (running) return;
  running = true;
  try { await engine.tick(); } catch (e) { engine.note(`Tick error: ${e.message}`); console.error(e); }
  running = false;
}
loop();
setInterval(loop, cfg.tickMs);

const port = Number(env.PORT || 8787);
createApp({ engine, root }).listen(port, '127.0.0.1', () => {
  console.log(`Jarvis on http://127.0.0.1:${port}  (${live ? 'LIVE MONEY' : 'paper account'}, tracking ${cfg.symbols.join(', ')})`);
});
