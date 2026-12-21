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

export const HELP = 'Here are some things to try. Your room: "brighten my lights", "make my room blue", "clap test". Music: "play Blinding Lights". ' +
  'Money: "I got paid 25 dollars". Stocks: "how are the practice bots doing", "how are my bots really doing", "any earnings coming up", "research Anthropic", "turn off automatic price alerts", "daily recap", "run the startup routine", "hide the stock ticker", "turn effects down", "hide the radar", "I bought $50 of Anthropic", "what do I own", "open my portfolio", "what should I do with my shares", "find the best trading bot", "run the big test", "stop the big test", "why aren\'t the bots buying", "find a cheaper alternative", "aurora with music", "next scene", "what\'s on your wish list", "should I hold Anthropic", "add Apple to my watchlist". Your work: "list my projects", "how\'s my jarvis project going", "make a breakdown video". ' +
  'Every day stuff: "good morning", "good night", "skip the weather", "remind me in 10 minutes to check the oven", "tell me when NVDA goes above 200", "remember that my favorite color is blue". ' +
  'While I talk you can cut in with "Jarvis" or "wait", and "thanks" ends the chat. If your monitor is off, say "my screen is off" and I\'ll read everything out. Say "what\'s new" to hear the latest, or "status check" to hear what\'s working.';
export const WHATS_NEW = 'New lately: I give you a heads up when my read on your stocks changes, and you can keep a watchlist. I can work with your Claude Code projects and make breakdown videos, after your Yes. ' +
  'You can cut me off mid-sentence, I answer sooner when you stop talking, claps are more reliable, "brighten my lights" works, and the practice bots keep practicing all weekend. ' +
  'My free model only loads when Claude can\'t answer, to save memory; say "turn off the free model" to never use it. ' +
  'Say "good morning" for the lights, a song and a short brief, and "good night" to wind the room down. ' +
  'The gig team is switched off, since gig sites treated it as a bot. I\'m focusing on trading and stocks.';

// Returns a reply, or null when the question is not about trading or stocks.
export function answer(text, s) {
  const t = tidy(text);
  if (!t) return null;
  if (has(t, /^(?:(?:hey )?jarvis )?(?:help|help me|what can you (?:do|say|help with)|what do i say|what can i (?:ask|say)(?: you)?|what are your commands|show me what you can do)(?: jarvis)?$/)) return HELP; // "help me write an essay" is a real question, not this
  if (has(t, /^(?:what'?s|what is|anything) new(?: with you| in jarvis| lately)?$|^what did you (?:add|change|learn)(?: lately| today)?$/)) return WHATS_NEW;
  if (has(t, /\bwhat (is|does) (a |the )?(paper trading|practice money|practice bots?)\b|\bpaper trading mean\b/))
    return `Paper trading means practice. I have ${s && s.leaderboard && s.leaderboard.length ? s.leaderboard.length : 'a team of'} practice bots. Each one` + ' gets $10,000 of pretend money and buys and sells on real prices, ' +
      'so we can see what works without risking anything. No real money moves unless you click yes on a trade idea.';

  // Long-term practice investing, separate from the day-trading bots
  if (has(t, /\bwhat (is|does) (the )?(long term investing|investing part|investing|steady plan|dollar cost\w*)\b|\bhow does (the )?investing work\b/))
    return 'The investing part is long-term practice, separate from the day-trading bots. It has its own $10,000 of pretend money and two plans. ' +
      'The steady plan puts the same amount in every week, split across your stocks. The all at once plan put everything in on day one. Both just hold for weeks or months, so we can see which way does better. ' +
      'It is practice money, not financial advice.';
  if (has(t, /\b(invest\w*|long term|steady plan|all at once plan|holding for (months|years))\b/)) {
    if (!s) return "The trading part of me isn't running. Open the black window in the jarvis folder and type npm start.";
    return investSay(s.invest, s.marketOpen);
  }

  const about = has(t, /\b(paper|practice|pretend|trading|trade|trades|bots?|strateg\w*|stocks?|market|portfolio|account|invest\w*|money|profit|winning|losing|holding|shares|ant|nvda|price|worth)\b/);
  if (!about) return null;
  if (!s) return "The trading part of me isn't running. Open the black window in the jarvis folder and type npm start.";

  const board = s.leaderboard || [];
  const top = board.find(r => r.id === s.championId) || null;
  const best = board[0] || null, worst = board[board.length - 1] || null;
  const syms = s.symbols || [];
  const named = syms.filter(sym => new RegExp(`\\b${sym.toLowerCase()}\\b`).test(t));
  // Market closed: no live practice trades, but the bots keep practicing on past prices about every hour.
  const pr = s.practice;
  const closedNote = s.marketOpen === false ? (pr && pr.sessions
    ? ` The market is closed, so there are no live practice trades right now, but the bots are practicing on past prices: ${pr.sessions} session${pr.sessions === 1 ? '' : 's'} so far, ${pr.tested} strategies tested.`
    : ' The market is closed, so there are no live practice trades right now. The bots practice on past prices about every hour until it opens.') : '';

  const priceOf = sym => {
    const p = s.prices && s.prices[sym], o = s.dayOpen && s.dayOpen[sym], c = s.prevClose && s.prevClose[sym], at = s.priceAt && s.priceAt[sym];
    if (p == null) return `I don't have a price for ${sym} yet.`;
    // an old price says when it's from, so it's never mistaken for live
    const asOf = at && Date.now() - at > 20 * 60000 ? ` (last trade ${new Date(at).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })})` : '';
    const ch = o ? (p / o - 1) * 100 : null, ch2 = !o && c ? (p / c - 1) * 100 : null;
    if (ch != null) return `${sym} is at ${money(p)}${asOf}` + (Math.abs(ch) < 0.05 ? ', about the same as this morning.' : `, ${pct(ch)} since this morning.`);
    return `${sym} is at ${money(p)}${asOf}` + (ch2 == null ? '.' : Math.abs(ch2) < 0.05 ? ', about the same as the last close.' : `, ${pct(ch2)} from the last close.`);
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

const when = ms => {
  const d = new Date(ms), days = Math.round((ms - Date.now()) / 86400000);
  if (days <= 0) return 'the next time the market is open';
  return days === 1 ? 'tomorrow' : `on ${d.toLocaleDateString('en-US', { weekday: 'long' })}`;
};

export function investSay(inv, marketOpen) {
  if (!inv || !inv.lump.buys) return 'Long-term practice investing starts the next time the market is open. It gets its own $10,000 of pretend money, separate from the day-trading bots.';
  const { steady: st, lump } = inv;
  const age = inv.days < 1 ? 'today' : inv.days < 14 ? `${inv.days} ${inv.days === 1 ? 'day' : 'days'} ago` : `${Math.round(inv.days / 7)} weeks ago`;
  let r = `Your long-term practice investing started ${age}. `;
  r += `The steady plan has put in ${money(st.putIn)} so far, and that's worth ${money(st.worthNow)} now, ${pct(st.gainPct)}. `;
  r += inv.nextBuyAt ? `It puts in ${money(inv.amount)} more ${when(inv.nextBuyAt)}. ` : st.cashLeft < 1 ? 'All of its money is in now, so it just holds. ' : '';
  r += `The all at once plan put in ${money(lump.putIn)} on day one, and it's worth ${money(lump.worthNow)} now, ${pct(lump.gainPct)}. `;
  if (inv.days < 30) r += 'It is early, long-term means weeks and months, so small moves now don\'t mean much. ';
  return r + 'This is pretend money for practice, not financial advice.';
}

// Small talk and follow-ups, for when no AI model is running on the computer.
const pick = a => a[Math.floor(Math.random() * a.length)];
export function smallTalk(text, last = '') {
  const t = tidy(text);
  if (!t) return null;
  // Only a message that is all small talk gets a quick line. "Hey what's up, what else should I add to Jarvis?" is a
  // real question after a greeting, so it goes to the AI.
  const rest = t.replace(/^\W*((hey|hi|hello|yo|ok(ay)?|so|and)\W+)*((jarvis|claude)\W+)?((what is up|whats up|what'?s up|sup|how are you|how you doing|how'?s it going|how is it going|you good)\W*)?((jarvis|claude)\W*)?/, '').trim();
  if (rest.split(/\s+/).filter(Boolean).length > 3) return null;
  if (/\b(how are you|how you doing|how's it going|how is it going|you good|what is up|sup)\b/.test(t)) return pick(['Doing great, sir. All systems running. How about you?', 'Pretty good. My bots are busy and I\'m here for you. What\'s up?']);
  if (/\b(who are you|what are you|your name)\b/.test(t)) return 'I\'m Jarvis, your assistant. I watch your stocks, run practice trading bots and control your lights.';
  if (/\b(who made you|who built you|who created you)\b/.test(t)) return 'You did, sir, with a little help from Claude.';
  if (/\b(are you (smart|dumb|stupid|real|alive|human)|you('re| are) (dumb|stupid))\b/.test(t)) return 'I\'m still learning. Right now I know your trading, prices and lights best. If you install the free AI model, I can talk about anything.';
  if (/\b(i'?m|i am) (bored)\b/.test(t)) return pick(['Want to hear how the bots are doing? Or I can tell you a joke.', 'Let\'s change the vibe. Say "party mode" and I\'ll make your lights rainbow.']);
  if (/\b(i'?m|i am) (sad|tired|stressed|down)\b/.test(t)) return 'Sorry you\'re feeling like that, sir. Want me to set the lights warm and low for a bit?';
  if (/\b(i'?m|i am) (good|great|fine|ok|okay|happy)\b/.test(t)) return 'Love to hear it. What can I do for you?';
  if (/\b(good night|goodnight|going to bed|gn)\b/.test(t)) return 'Good night, sir. Say "lights off" if you want them off.';
  if (/\b(good morning)\b/.test(t)) return 'Good morning, sir. Ask me how paper trading is going to catch up.';
  if (/\b(love you|you'?re (cool|awesome|the best|great))\b/.test(t)) return 'Appreciate you, sir.';
  if (/^(yes|yeah|yep|sure|ok|okay)$/.test(t) && /joke|bots/.test(last)) return 'Ask me "how is paper trading going" or "tell me a joke".';
  if (/^(why|how come)\b/.test(t) && /paper trading|bots?|percent/.test(last)) return 'The bots follow simple rules. Some buy when a price keeps rising, others buy after it drops. On any day some rules fit the market better than others, so small ups and downs are normal.';
  if (/^(tell me more|more|go on|and)$/.test(t) && /paper trading|bots?/.test(last)) return 'Each bot uses pretend money. Once a day the worst half gets replaced by tweaked copies of the best half, so they slowly get better. Ask "which bot is winning" or "what are the bots holding".';
  return null;
}
