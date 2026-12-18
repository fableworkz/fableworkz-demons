// Everyday questions: "how's paper trading going", "what's NVDA at", "which bot is winning".
// Answers in plain, simple words from what Jarvis already knows. No AI service is needed.
// Speech is often misheard ("pay for training", "Halo House paper Trad"), so the words are tidied first.

const FIXES = [
  [/\b(pay(ing)? (for|per) (training|trading)|paper (training|trade\w*|trad|trader)|pepper (trading|trade\w*)|paper train\w*)\b/g, 'paper trading'],
  [/\b(halo|hollow|hello|hallo|hell) (house|how's|hows|is)\b/g, 'how is'],
  [/\b(how's|hows|how was)\b/g, 'how is'],
  [/\b(what's|whats|wats|wuts)\b/g, 'what is'],
  [/\b(in video|n video|envidia|nvidia|invidia|and video)\b/g, 'nvda'],
  [/\b(anthropic|anthropics|and throw pick|anthro pick)\b/g, 'ant'],
  [/\btrad\b/g, 'trading'],
];

export function tidy(text) {
  let t = ` ${String(text).toLowerCase().replace(/[^\w\s'$%.]/g, ' ')} `;
  t = t.replace(/^\s*(hey|hi|hello|okay|ok|yo)?\s*jarvis\b/, ' ').replace(/\b(please|um+|uh+|like)\b/g, ' ');
  for (const [re, to] of FIXES) t = t.replace(re, to);
  return t.replace(/\s+/g, ' ').trim();
}

const money = n => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = n => Math.abs(n) < 0.05 ? 'about even' : `${n >= 0 ? 'up' : 'down'} ${Math.abs(n).toFixed(1)} percent`;
const kindWord = r => r.kind === 'momentum' ? 'a trend follower, which buys when a price keeps rising' : 'a bargain hunter, which buys after a price drops';
const has = (t, re) => re.test(t);

function holdingWords(h = {}) {
  const parts = Object.entries(h).filter(([, q]) => q > 0).map(([sym, q]) => `${q} ${q === 1 ? 'share' : 'shares'} of ${sym}`);
  return parts.length ? parts.join(' and ') : 'nothing right now, it is waiting';
}

export const HELP = 'You can ask me things like: how is paper trading going, what is NVDA at, which bot is winning, what are the bots holding, ' +
  'how much money did they make, or read today\'s report. I can also do the lights, like "make my room blue".';

// Returns a reply, or null when the question is not about trading or stocks.
export function answer(text, s) {
  const t = tidy(text);
  if (!t) return null;
  if (has(t, /\b(what can you (do|say)|help me|help|what do i say|what can i (ask|say))\b/)) return HELP;
  if (has(t, /\bwhat (is|does) (a |the )?(paper trading|practice money|practice bots?)\b|\bpaper trading mean\b/))
    return 'Paper trading means practice. I have 8 practice bots. Each one gets $10,000 of pretend money and buys and sells on real prices, ' +
      'so we can see what works without risking anything. No real money moves unless you click yes on a trade idea.';

  const about = has(t, /\b(paper|practice|pretend|trading|trade|trades|bots?|strateg\w*|stocks?|market|portfolio|account|invest\w*|money|profit|winning|losing|holding|shares|ant|nvda|price|worth)\b/);
  if (!about) return null;
  if (!s) return "The trading part of me isn't running. Open the black window in the jarvis folder and type npm start.";

  const board = s.leaderboard || [];
  const top = board.find(r => r.id === s.championId) || null;
  const best = board[0] || null, worst = board[board.length - 1] || null;
  const syms = s.symbols || [];
  const named = syms.filter(sym => new RegExp(`\\b${sym.toLowerCase()}\\b`).test(t));
  const closedNote = s.marketOpen === false ? ' The market is closed right now, so the bots are resting until it opens.' : '';

  const priceOf = sym => {
    const p = s.prices && s.prices[sym], o = s.dayOpen && s.dayOpen[sym];
    if (p == null) return `I don't have a price for ${sym} yet.`;
    const ch = o ? (p / o - 1) * 100 : null;
    return `${sym} is at ${money(p)}` + (ch == null ? '.' : Math.abs(ch) < 0.05 ? ', about the same as this morning.' : `, ${pct(ch)} since this morning.`);
  };

  // A stock's price
  if (named.length && !has(t, /\b(hold|holding|own|bought|bots?)\b/)) {
    return named.map(priceOf).join(' ') + closedNote;
  }
  if (has(t, /\b(price|prices|stocks? (at|doing)|what is (the )?stock)\b/)) return syms.map(priceOf).join(' ') + closedNote;

  // What they hold
  if (has(t, /\b(hold|holding|holdings|own|bought|positions?|shares|have)\b/)) {
    if (!best) return 'My practice bots have not started yet.';
    const holders = board.filter(r => Object.values(r.holding || {}).some(q => q > 0)).length;
    return `My top bot is holding ${holdingWords((top || best).holding)}. Right now ${holders} of my ${board.length} bots own some stock.`;
  }

  // Which bot is winning
  if (has(t, /\b(winning|best|top|leader|leading|champion|losing|worst|which bot|which one)\b/)) {
    if (!best) return 'My practice bots have not started yet.';
    let r = `The best one so far is ${kindWord(best)}. It is ${pct(best.returnPct)}.`;
    if (worst && worst !== best) r += ` The worst one is ${pct(worst.returnPct)}.`;
    if (!top) r += ' None of them has a long enough track record yet, so I am not suggesting real trades.';
    return r;
  }

  // Money
  if (has(t, /\b(how much|money|worth|value|made|make|lost|lose|profit|balance|account|up or down)\b/)) {
    if (!best) return 'My practice bots have not started yet.';
    const total = board.reduce((a, r) => a + (r.value ?? 0), 0), start = board.reduce((a, r) => a + (r.startCash ?? 10000), 0);
    return `Each bot started with ${money(best.startCash ?? 10000)} of pretend money. The best one has ${money(best.value ?? 0)} now. ` +
      `All ${board.length} together are ${pct((total / start - 1) * 100)}. This is practice money, not real money.`;
  }

  // Overview: how is it going
  if (!best) return s.marketOpen ? 'My practice bots are just getting started. Ask me again in a few minutes.' : 'Paper trading has not started yet. My bots start once the market opens.';
  const up = board.filter(r => r.returnPct > 0).length, down = board.filter(r => r.returnPct < 0).length;
  let r = `Paper trading is going ${best.returnPct > 0 && up >= down ? 'okay' : down > up ? 'a bit slow' : 'steady'}. `;
  r += `${up} of my ${board.length} practice bots ${up === 1 ? 'is' : 'are'} making money and ${down} ${down === 1 ? 'is' : 'are'} losing a little. `;
  r += `The best one is ${pct(best.returnPct)}. `;
  r += top ? `I follow that top bot when I suggest trades. ` : `They're still warming up, so I'm not suggesting real trades yet. `;
  const pending = (s.proposals || []).filter(p => p.status === 'pending').length;
  if (pending) r += `${pending} trade ${pending > 1 ? 'ideas are' : 'idea is'} waiting for you to say yes or no. `;
  return (r + 'It is all practice money.' + closedNote).trim();
}
