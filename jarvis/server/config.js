// Reads .env and builds the settings shared by the server and the practice command.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Minimal .env loader so there are no dependencies to install.
export function loadEnv() {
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
    process.exit(2); // 2 = a setup problem, so start.js won't keep restarting
  }
  return env;
}

export function makeCfg(env) {
  return {
    symbols: (env.TICKERS || 'ANT,NVDA').split(',').map(s => s.trim().toUpperCase()).filter(Boolean),
    paperCash: Number(env.PAPER_CASH || 10000),
    maxOrderUsd: Number(env.MAX_ORDER_USD || 500),
    maxProposalsPerDay: Number(env.MAX_PROPOSALS_PER_DAY || 6),
    proposalTtlMs: Number(env.PROPOSAL_TTL_MIN || 5) * 60000,
    minAgeMs: Number(env.MIN_AGE_HOURS || 6) * 3600000, // about one trading day of minute ticks
    evolveEveryTicks: Number(env.EVOLVE_EVERY_TICKS || 390), // about one trading day
    costBps: Number(env.COST_BPS || 5),
    minTrades: Number(env.MIN_TRADES || 2),
    investCash: Number(env.INVEST_CASH || 10000), // long-term practice pot
    investAmount: Number(env.INVEST_AMOUNT || 500), // put in this much each time
    investEveryDays: Number(env.INVEST_EVERY_DAYS || 7),
    tickMs: 60000,
    // The practice bots pick their own stocks each day (most traded and biggest movers), on top of TICKERS.
    pickStocks: env.PICK_STOCKS !== 'off',
    maxPicks: Number(env.MAX_PICKS || 25),
    // On the paper (practice) account only, the top bot places its own practice orders and tells you why.
    // With ALPACA_LIVE=true this never happens: every real-money trade still waits for your yes in the app.
    autoPaper: env.AUTO_PAPER !== 'off',
    maxAutoTradesPerDay: Number(env.MAX_AUTO_TRADES_PER_DAY || 20),
    maxPositions: Number(env.MAX_POSITIONS || 8),
    // While the market is closed, the bots practice on the last couple of weeks of prices (pretend money).
    nightTrain: env.NIGHT_TRAIN !== 'off',
    trainDays: Number(env.TRAIN_DAYS || 10),
    trainStocks: Number(env.TRAIN_STOCKS || 16), // how many stocks each after-hours practice session uses
    trainEveryMin: Number(env.TRAIN_EVERY_MIN || 60), // how often the bots practice while the market is closed
  };
}

export const stateFile = path.join(root, 'data', 'state.json');

export function loadState(fallback) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  return fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : fallback();
}

export function saveState(s) {
  fs.writeFileSync(stateFile + '.tmp', JSON.stringify(s));
  fs.renameSync(stateFile + '.tmp', stateFile);
}
