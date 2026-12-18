# Jarvis

A voice assistant with a HUD that watches ANT (Anthropic) and NVDA, paper-trades strategies in the background, and asks you before every real trade.

## Run it

Needs Node 18 or newer. There are no packages to install.

1. Make a free account at https://alpaca.markets and create **Paper Trading** API keys.
2. In this folder: `cp .env.example .env`, then paste your keys into `.env`. Never commit `.env`. It is in `.gitignore`.
3. `npm start`
4. Open http://127.0.0.1:8787 in Chrome or Edge. The mic needs one of those browsers.

Keep the terminal running. Background paper trading only runs while the server is on.

## How it works

- **Practice first.** On its very first start, the server downloads the last 10 trading days of minute prices and replays them through the same paper trading and evolution. So day one starts with strategies that have already been tested. This takes about a minute. Change the number of days with `WARMUP_DAYS` in `.env`, or set it to `0` to skip. For more practice any time, stop the server and run `npm run practice -- 30` (any number of trading days up to 250). It starts the strategies over, replays those days with simulated money, prints how each strategy did, and saves the result for `npm start` to carry on from.
- **Background paper trading.** Every minute while the market is open, 8 strategy variants each trade their own $10,000 of simulated money on live prices. The variants are momentum strategies and mean-reversion strategies.
- **Improving.** Once a trading day, the worse half of the variants is replaced by small tweaks of the better half. A variant needs 6 hours of history and 2 trades before it is judged.
- **Champion.** The best eligible variant is the champion. Only the champion's signals become real proposals.
- **Your approval.** A proposal shows up as a card and Jarvis says it out loud. Nothing is sent to Alpaca until you click APPROVE. Buys and sells both need approval. Proposals expire after 5 minutes. Voice cannot approve, so a misheard word can't place an order.
- **Limits.** Each buy is capped at `MAX_ORDER_USD`, $500 by default. There are at most `MAX_PROPOSALS_PER_DAY` proposals, 6 by default. Both are in `.env`.
- **Real money.** Approved orders go to your Alpaca **paper** account until you set `ALPACA_LIVE=true` and use live keys. In live mode the page asks you to confirm again.

Paper results are not a promise. Strategies that do well on recent minutes often stop working, and real fills differ from simulated ones. Run it on paper for a few weeks before you turn on live mode. Nothing here is financial advice.

## On your iPhone

`phone.html` is the phone version, published as the Jarvis page in Claude. Open it in the Claude app. It answers questions out loud and can look up prices and news, but it never trades.

- **Talking:** tap the text box, then the microphone key on the keyboard, and speak. When you stop for 2 seconds, Jarvis sends it by itself, closes the keyboard and answers out loud. Typing on the keys never auto-sends, so you can pause while typing. Turn this off with **Auto-send** at the top.
- **Sound:** if you hear nothing, check that the ringer switch is not on silent and the volume is up.

## Tests

`npm test`
