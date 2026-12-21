import crypto from 'node:crypto';
// HTTP routes for the Jarvis page. Kept separate from server.js so tests can run it with a fake broker.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import { pickModel } from './claude.js';
import path from 'node:path';
import { readVersion } from './update.js';
import { advise, sizing } from './analysts.js';
import { holdingsStore, parseHolding, holdAdvice, nameOf } from './holdings.js';
import { labSay } from './lab.js';
import { runBig, bigSay, BIG_STOCKS } from './biglab.js';
import { rank } from './evolve.js';
import { parseWatch } from './engine.js';
import { stockFor } from './research.js';
import { chinaLine } from './wishlist.js';
import { quizRounds } from './quiz.js';
import { intentParser } from './intent.js';
import { adviceText } from './modelpick.js';
import { answer, smallTalk } from './ask.js';
import { weeklyBoard } from './scorecard.js';
import { parseMusic } from './spotify.js';
import { progress } from './progress.js';
import { parseFreeModel, freeModelSay } from './freemodel.js';

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const CLAUDE_SAY = {
  missing: "I can't find Claude Code on this computer, so I can't reach Claude. Install Claude Code, open a terminal, type claude and sign in once with your Claude account, then restart Jarvis.",
  off: 'Talking to Claude is turned off. Take the line CLAUDE_FALLBACK=off out of the .env file, then restart Jarvis.',
  slow: 'Claude took too long to answer. Try again, or pick a faster model like Haiku.',
  limit: "Your Claude plan's usage limit is reached for now, so I can't ask Claude until it resets. I'll keep using my own replies and the free AI model on this PC until then.",
  failed: "Claude didn't answer. If you're out of Claude usage for now, try again later. If it keeps happening, type claude in a terminal to check you're still signed in.",
};
// Jarvis's own trading commands ("run the big test", "run the strategy lab", "why aren't the bots buying"). The desktop
// control would read "run the big test" as "open a file called big test" and find biglab.test.js, so these skip it.
export const BIG_TEST = /\b(big (strategy )?test|walk[- ]?forward|out[- ]of[- ]sample|year[- ]long test|test (it|them|the bots|the strategies|everything) on (more|a year|20|twenty))\b/i;
export const LAB = /\b(strategy lab|test (the |all the |my )?(trading )?(strategies|bots)|find (me )?the best (trading )?(bot|strategy)|which (trading )?(bot|strategy) is (the )?best|best trading (bot|strategy)|backtest)\b/i;
export const WHY_NO_BUYS = /\bwhy (are|aren'?t|arent|is|isn'?t|do|don'?t)( most| all| the| my)*( practice| trading)? bots?( not)? (buying|trading|doing anything)\b|\bbots? (aren'?t|are not|not|never) (buying|trading)\b/i;
export const jarvisOwn = q => BIG_TEST.test(q) || LAB.test(q) || WHY_NO_BUYS.test(q);
const HEALTH = /\b(status check|system'?s? check|are you working|is everything working|what('?s| is) working|run a (check|diagnostic)|diagnostics?)\b/i;

const WAKE_MODEL_URL = 'https://github.com/dscripka/openWakeWord/releases/download/v0.5.1';
const WAKE_MODELS = ['melspectrogram.onnx', 'embedding_model.onnx', 'hey_jarvis_v0.1.onnx'];
// The voice detector (Silero VAD, github.com/snakers4/silero-vad, as packaged by github.com/ricky0123/vad): tells when you've
// stopped talking, so Jarvis answers sooner. About 2.3 MB, downloaded once, and checked against this fingerprint.
const VAD_MODEL = { name: 'silero_vad_v5.onnx', url: 'https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.31/dist/silero_vad_v5.onnx', sha256: '2623a2953f6ff3d2c1e61740c6cdb7168133479b267dfef114a4a3cc5bdd788f' };

// Questions that need the internet. Returns what to look up, or null. "look it up" right after a question looks up that question.
let lastAsked = '';
// A chat answer that offers to look something up, or says it can't see live information.
export const LOOKUP_OFFER = /\b(want me to|should i|shall i|i can|i could|would you like me to|let me know if you want me to)\s+(look|check|search|find|pull|google)\b|\bi (don'?t|can'?t|do not|cannot) (have|access|see|get|check|look up) (live|real-?time|current|today'?s|up-to-date|the latest|recent)\b|\bmy (knowledge|training|info(rmation)?) (only goes|cuts? off|stops|ends)\b/i;
export function needsWeb(q, _lastSay = '') {
  const t = String(q || '').toLowerCase().trim();
  if (/^(look (it|that) up|search (it|that)( up| online)?|google (it|that)|check online|find out)\W*$/.test(t)) return lastAsked || null;
  const m = t.match(/^(look up|search (the web|online|the internet) for|find out|research)\s+(.+)$/);
  if (m) return m[3];
  if (/^(show me|what does .+ look like)\b/.test(t) && !/\b(my|the) (bots?|stocks?|portfolio|chart|calendar|weather|lyrics|playlists?)\b/.test(t)) { lastAsked = t; return t; }
  if (/\bdid (the )?[a-z0-9 .'-]{2,30} win\b|\bhow did (the )?[a-z0-9 .'-]{2,30} do (last night|today|yesterday|this weekend|on (sunday|saturday|monday))\b|\bwho (plays|is playing|are the [a-z ]+ playing)\b|\bwhat time (is|does) (the )?[a-z0-9 .'-]{2,30} (game|match|fight|race|play)\b|\b(game|match|fight) (tonight|today|last night)\b|\blast night'?s (game|match|fight)\b|\b(nba|nfl|nhl|mlb|ufc|mls|premier league|champions league|f1|formula 1)\b|\bwhat'?s (going on|happening) (in the world|today|right now)\b/.test(t)
    && !/\b(my (bots?|portfolio|practice|investments?|stocks?)|paper trading|the bots)\b/.test(t)) { lastAsked = t; return t; }
  if (/\b(news|headlines|latest|this week|tonight|right now|currently|score|scores|who won|who is winning|standings|release date|come out|coming out|price of|how much (is|are|does|do) (a |an |the )?\w+|open (now|today|until)|hours (of|for|today)|near me|recipe for|stock price|box office|trending|just (came out|happened)|in the news)\b/.test(t)
    && !/\b(my (bots?|portfolio|practice|investments?)|paper trading|the bots)\b/.test(t)) { lastAsked = t; return t; }
  if (/\?$|^(what|who|when|where|why|how|is|are|does|do|did|can|will)\b/.test(t)) lastAsked = t;
  return null;
}

// A question that needs a long answer: explain, plan, write, compare, or simply a long question.
export function isLongChat(q) {
  const t = String(q || '').toLowerCase().trim();
  return t.split(/\s+/).length >= 16 || /^(explain|describe|write|plan|compare|summari[sz]e|help me (with|write|plan|figure|understand)|teach me|walk me through|break down|give me (a|some) (plan|list|ideas|tips|breakdown))\b|\b(step by step|in detail|pros and cons|what do you think about|tell me (all )?about|how does .+ work|why (does|do|is|are|did) )/.test(t);
}

export function createApp({ engine, root, hw = null, rec = null, fetchFn = globalThis.fetch, lights = null, brain = null, claude = null, notes = null, music = null, computer = null, lyrics = null, onUpdate = null, routines = null, youtube = null, analysts = null, chess = null, calendar = null, gmail = null, desktop = null, wish = null, jbrowser = null, opps = null, inb = null, agent = null, money = null, ambient = null, projects = null, breakdowns = null, displays = null, load = null, perf = null, free = null, gigs = null, earnings = null, research = null }) {
  const intentFull = intentParser({ env: process.env, fetchFn, brain, claude });
  // Claude first: on a PC like this one (12 GB of memory or less, or a local model that writes slowly), everyday chat goes
  // to Claude's quick model, which starts talking in a second or two, and the free local model is only the backup
  // (when Claude isn't set up or your plan's limit is reached). CHAT_BRAIN=local in .env keeps the old way.
  const claudeFirst = () => !/^local$/i.test(process.env.CHAT_BRAIN || '') && !!claude && !(claude.off && claude.off()) && !(claude.limited && claude.limited())
    && (/^claude$/i.test(process.env.CHAT_BRAIN || '') || !!(free && free.mode() !== 'on') || !!(perf && perf.on()) || os.totalmem() <= 12 * 1024 ** 3 || !!(brain && brain.speed && brain.speed() > 0 && brain.speed() < Number(process.env.LOCAL_FAST_TPS || 12)));
  // In that mode the extra "what did they mean" step is skipped (Claude's answer does it), so nothing waits on it.
  const intent = async text => claudeFirst() ? { action: 'none', arg: '' } : intentFull(text);
  // Your note about yourself, kept short so every chat stays light on your Claude plan.
  const aboutMe = () => { try { return fs.readFileSync(path.join(root, 'data', 'about-me.md'), 'utf8').replace(/^#.*$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000); } catch { return ''; } };
  async function readJson(req) {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 2000) throw new Error('Too long.'); }
    return JSON.parse(body || '{}');
  }
  let lastSay = '', lastFrom = '', lastAgent = null, lastWeb = null;
  // "How long did that take": what the last slow thing was and where the time went.
  const secs = ms => ms < 1000 ? 'under a second' : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} seconds`;
  function took() {
    const run = agent && agent.lastRun && agent.lastRun(), t = inb && inb.timings ? inb.timings() : null;
    const items = [];
    if (run && run.at) items.push({ at: run.at, say: `My last browser job took ${secs(run.ms)}: ${run.steps} step${run.steps === 1 ? '' : 's'}, and ${secs(run.thinkMs)} of that was me thinking about what to do next.` });
    if (lastWeb) items.push({ at: lastWeb.at, say: `Looking that up online took ${secs(lastWeb.ms)}.` });
    if (t && t.loadAt) items.push({ at: t.loadAt, say: `The last page took ${secs(t.load)} to load${t.start ? `, and my browser took ${secs(t.start)} to start` : ''}.` });
    if (!items.length) return "I haven't timed anything yet. Ask me again after I open a page or look something up.";
    items.sort((a, b) => b.at - a.at);
    return items[0].say;
  }
  // The dashboard: practice trading, money projects, the money hunt, what Jarvis is doing, and the PC, at a glance.
  async function dash() {
    const st = engine.summary(), lb = st.leaderboard || [];
    const best = lb[0] || null, avg = lb.length ? lb.reduce((a, r) => a + (r.returnPct || 0), 0) / lb.length : 0;
    const prices = Object.fromEntries((st.symbols || []).map(sym => { const p = st.prices && st.prices[sym], o = st.dayOpen && st.dayOpen[sym]; const c = st.prevClose && st.prevClose[sym], d = p && o ? p / o : p && c ? p / c : null; return [sym, { price: p ?? null, dayPct: d ? +((d - 1) * 100).toFixed(2) : null, at: (st.priceAt && st.priceAt[sym]) || null }]; }));
    const projects = money ? money.list() : [];
    const waiting = opps ? opps.open() : [];
    let pc = {}; try { pc = desktop && desktop.stats ? await desktop.stats() : {}; } catch {}
    return {
      trading: { paper: !st.live, marketOpen: st.marketOpen, bots: lb.length, best: best && { desc: best.desc, returnPct: best.returnPct }, avgPct: +avg.toFixed(2), prices, lastTrade: (st.log || [])[0] || null },
      money: { projects: projects.length, working: projects.filter(p => p.status === 'researching').length, ready: projects.filter(p => p.status === 'ready').length, earned: money ? money.total() : 0,
        latest: projects.slice(-3).reverse().map(p => ({ title: p.title, status: p.status, next: (p.steps || []).find(x => !x.done)?.text || '' })) },
      hunt: { on: !!(opps && opps.hunting && opps.hunting()), waiting: waiting.length, say: opps ? opps.summary() : 'Money ideas are off.' },
      jobs: progress.list(),
      claudeLimitMin: claude && claude.limited ? Math.ceil(claude.limited() / 60000) : 0,
      pc,
    };
  }
  const TOOK = /\b(how long did (that|it|this) take|how long (was|did) (that|it)|why (is|was) (it|that|this|the browser|your browser) (so )?slow|time (that|it))\b/i;
  // "Why are you so laggy": how busy the PC is, and what Jarvis itself is doing right now.
  const LAG = /\b(why (is|are) (you|it|jarvis|my (pc|computer|laptop)|everything) (so )?(laggy|slow|lagging)|(you'?re|it'?s|jarvis is|my (pc|computer) is) (so |really |super )?(laggy|lagging|slow)( again)?|what'?s (using|slowing( down)?) my (pc|computer))\b/i;
  // "How much Claude have I used": what Jarvis asked Claude for today. Jarvis can't see your plan's own meter.
  const USAGE = /\b(how much (of my )?claude (have i|did i|did you|has jarvis) (used?|use)|my claude usage|claude usage|how much usage (have i|did i|did you) use|am i (close to|near) (my|the) (claude )?limit)\b/i;
  function usageReport() {
    if (!claude || !claude.usage) return "Claude isn't set up in Jarvis.";
    const u = claude.usage(), n = (u.chat || 0) + (u.web || 0) + (u.background || 0);
    const bits = [u.chat ? `${u.chat} chat${u.chat === 1 ? '' : 's'}` : '', u.web ? `${u.web} web lookup${u.web === 1 ? '' : 's'}` : '', u.background ? `${u.background} for background work like money ideas` : ''].filter(Boolean);
    return `${n ? `Today I asked Claude ${n} time${n === 1 ? '' : 's'}: ${bits.join(', ')}.` : "I haven't asked Claude anything today."} ${u.limitedMin ? `Your plan's limit is reached for now, so for about ${u.limitedMin} more minutes I'm ${free && free.mode() === 'off' ? 'using my own short replies' : 'using my free model'}.` : "Quick chats use Claude's smallest model, so they're light."} I can't see your plan's own meter; the Claude app shows it in Settings, under Usage.`;
  }
  function lagReport() {
    const parts = [];
    if (load) parts.push(`Your processor is at about ${load.cpu()}% and ${100 - load.memFree()}% of memory is in use.`);
    const doing = [];
    if (breakdowns && breakdowns.busy()) doing.push(`Claude Code is making the ${breakdowns.busy().name} breakdown video, which is heavy`);
    if (projects && projects.jobs().length) doing.push(`Claude Code is working in ${projects.jobs().map(j => j.name).join(' and ')}`);
    if (agent && agent.busy && agent.busy()) doing.push('my browser is working on something');
    if (brain && brain.loaded && brain.loaded()) doing.push('my free AI model is loaded in memory');
    parts.push(doing.length ? `Right now ${doing.join(', and ')}.` : "Nothing heavy is running in my background, so it's most likely Chrome: my animated screen, my own browser, or other tabs.");
    if (load && load.busy()) parts.push("While it's this busy, my background work, like practice runs and money idea hunts, waits, and the visuals go lighter.");
    parts.push('Say "performance mode" for lighter visuals all the time, or "stop looking for money ideas" to pause the hunt.');
    return parts.join(' ');
  }
  // "Work on my roblox game": opens what that project's page says (its folder, Claude Code there, an app like Roblox Studio).
  async function launchProject(id) {
    const o = projects && projects.opensFor ? projects.opensFor(id) : null;
    if (!o) return "I couldn't find that project.";
    const did = [];
    if (o.opens.folder && projects.openFolder(id)) did.push('its folder');
    if (o.opens.claude && projects.openClaude(id)) did.push('Claude Code there');
    if (o.opens.app && computer) { try { const r = await computer.handle(`open ${o.opens.app}`); if (r && r.say && !/couldn't|can't|only works/i.test(r.say)) did.push(o.opens.app); } catch {} }
    return did.length ? `Opening ${o.p.name}: ${did.join(', ').replace(/, ([^,]*)$/, ' and $1')}. Its page is up too.` : `Here's ${o.p.name}. Pick what "work on it" should open on its page.`;
  }
  // The self-check: voice, Spotify, lights and stock prices, in one line. The page adds whether a voice is installed.
  function selfCheck({ voice = true } = {}) {
    const bad = [], ok = [];
    if (voice) ok.push('voice'); else bad.push("no speaking voice is installed in this browser, so I can only type");
    if (music && music.ready && music.ready()) { const w = music.statusSay ? music.statusSay() : null; if (w) bad.push(w.replace(/^Spotify asked Jarvis/, 'Spotify asked me').replace(/ Until then.*$| Your music keeps.*$/, '')); else ok.push('Spotify'); }
    else if (music && music.setupSay) bad.push("Spotify isn't connected yet");
    const lh = lights && lights.health ? lights.health() : null;
    const LIGHTS_BAD = { no_python: 'the lights need Python set up on this PC', bleak_missing: 'the lights need their Bluetooth helper (in the black window: py -m pip install bleak)', not_found: "I can't find the lights (check they're plugged in, Bluetooth is on and the Keepsmile app on your phone is closed)" };
    if (lh && !lh.ok) bad.push(LIGHTS_BAD[lh.error] || "the lights didn't answer last time");
    else if (lh) ok.push('lights');
    if (engine.offline) bad.push("the trading side isn't running, so there are no stock prices");
    else {
      const st = engine.summary(), ts = Object.values(st.priceAt || {}).filter(t => t > 0), newest = ts.length ? Math.max(...ts) : 0;
      if (!newest) bad.push("I don't have any stock prices yet");
      else if (st.marketOpen && Date.now() - newest > 15 * 60000) bad.push(`stock prices are ${Math.round((Date.now() - newest) / 60000)} minutes old`);
      else ok.push('prices');
    }
    for (let i = 0; i < bad.length; i++) bad[i] = bad[i].replace(/[.\s]+$/, '');
    const say = bad.length ? `Self-check: ${ok.length ? `${ok.join(', ').replace(/, ([^,]*)$/, ' and $1')} ${ok.length === 1 ? 'works' : 'work'}, but ` : ''}${bad.join('; ')}.` : `Self-check: ${ok.join(', ').replace(/, ([^,]*)$/, ' and $1')} all work.`;
    return { ok: !bad.length, problems: bad, say: say.charAt(0).toUpperCase() + say.slice(1) };
  }
  // The weekly bot scoreboard, Friday after the close: which practice bots are ahead of just holding the S&P 500,
  // and whether any has stayed ahead long enough to be worth trusting (3 weeks in a row, 20 trades or more).
  const etNow = () => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value])); return { day: p.weekday, hour: Number(p.hour), date: `${p.year}-${p.month}-${p.day}` }; };
  function scoreboardNow(save = false) {
    if (!engine.scorecard) return "The trading side isn't running right now.";
    const st = engine.state, b = weeklyBoard(engine.scorecard(), st.scoreWeeks || []);
    if (save && b.entry) { st.scoreWeeks = [...(st.scoreWeeks || []), b.entry].slice(-12); engine.save(st); }
    return b.say;
  }
  setInterval(() => {
    try {
      const t = etNow(), st = engine.state; if (!st || engine.offline) return;
      if (t.day !== 'Fri' || t.hour < 16 || st.scoreWeek === t.date) return;
      st.scoreWeek = t.date; const say = scoreboardNow(true); engine.update('scoreboard', say);
    } catch {}
  }, 15 * 60000).unref();
  async function health(st) {
    const bots = (st.leaderboard || []).length, open = st.market && st.market.open;
    const parts = [bots ? `Practice trading is running with ${bots} bots, and the market is ${open ? 'open' : 'closed'}.` : `Practice trading is running, and the market is ${open ? 'open' : 'closed'}.`];
    const local = brain && await brain.available(), fmode = free ? free.mode() : 'on';
    parts.push(fmode === 'off' ? 'My free AI model is turned off to save memory.' : !local ? "The free AI model isn't installed, so when Claude can't answer I use my own replies."
      : fmode === 'backup' ? "My free AI model is only the backup, for when Claude can't answer, so it isn't taking memory now." : 'My free AI model is on, so I can chat about anything.');
    if (claude && !claude.off()) parts.push(await claude.check() ? 'Claude is ready as my last-resort backup.' : "I can't find Claude Code on this computer, so I can't ask Claude for help.");
    else parts.push('Asking Claude is turned off.');
    return `All good, sir. ${parts.join(' ')}`;
  }
  // "Should I hold Anthropic?": a read of analysts, news and the price trend. Advice only; Jarvis can't touch your real shares.
  const ADVICE = /\bwhat do you think (of|about)\b|\bwhat('?s| is) your (read|take|view|opinion) on\b|\bhow risky is\b|\bis (it|\w+) a good (buy|stock|investment)\b|\b(should i|do i|would you|is it (a )?good (time|idea) to|worth|time to)\b.*\b(buy|sell|hold|keep|get rid|get more|add)\b|\b(buy|sell|hold),? (or|and) (buy|sell|hold)\b|\bwhat do (the )?analysts (say|think)\b|\banalysts?'? (rating|opinion|view|take)s?\b/i;
  // "How much should I buy": sizing, not a verdict. A follow-up within a few minutes ("how much should I buy") is about
  // the stock you just asked about.
  const HOW_MUCH = /\bhow (much|many)\b.*\b(buy|sell|invest|put in|get|add)\b|\bhow (much|many)( (money|dollars|shares))? should i\b/i;
  const AMT = /\$\s?(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s?(?:dollars|bucks|usd)\b|^\W*(?:like |about |around |maybe )?(\d[\d,]*(?:\.\d{1,2})?)\W*$/gi;
  // Dollar amounts you said: what's already in the stock, and what you invest in total. Kept only for this exchange.
  function amounts(q, waitingForTotal) {
    let held = null, total = null; const n = m => Number(String(m[1] || m[2] || m[3]).replace(/,/g, ''));
    for (const m of q.matchAll(AMT)) {
      const after = q.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase().replace(/^\s*(dollars|bucks|usd)\b/, '');
      const before = q.slice(Math.max(0, m.index - 30), m.index).toLowerCase();
      if (/^\W*(total|in total|in all|altogether|all together|overall|to (invest|spend|put in)|saved|in savings)\b/.test(after) || /\b(total|budget|in all|overall)\W*(is|of)?\W*$/.test(before)) total = n(m);
      else if (/^\W*(in|of|into|worth)\b/.test(after) || /\balready\b/.test(after + before)) held = n(m);
      else if (waitingForTotal) total = n(m);
      else held = n(m);
    }
    if (held == null && total == null && waitingForTotal) { const m = /(\d[\d,]*(?:\.\d{1,2})?)/.exec(q); if (m) total = Number(m[1].replace(/,/g, '')); } // "what if I had 2000 total"
    return { held, total };
  }
  let lastAdvice = { sym: '', at: 0, held: null, total: null, waiting: false };
  // What you own, as you tell Jarvis ("I bought $50 of Anthropic"). Kept on this PC only; no account is ever touched.
  const mine = holdingsStore(path.join(root, 'data', 'holdings.json'));
  // Daily closes for the analytics chart, an hour at a time.
  const barCache = {};
  async function barsFor(syms) {
    const out = {};
    for (const s of syms) {
      const c = barCache[s];
      if (c && Date.now() - c.at < 3600000) { out[s] = c.bars; continue; }
      try { if (engine.broker && engine.broker.dailyBars) { out[s] = await engine.broker.dailyBars(s, 400); barCache[s] = { at: Date.now(), bars: out[s] }; } } catch { if (c) out[s] = c.bars; }
    }
    return out;
  }
  async function analytics() {
    const st = engine.summary(), prices = st.prices || {}, dayPct = {};
    for (const s of mine.symbols()) { const p = prices[s], o = st.dayOpen && st.dayOpen[s], c = st.prevClose && st.prevClose[s]; if (p > 0 && (o || c)) dayPct[s] = (p / (o || c) - 1) * 100; }
    const syms = [...new Set([...mine.journal().map(e => e.sym), 'SPY'])];
    const out = mine.analytics(prices, dayPct, await barsFor(syms));
    try { await analysts.maybeRefresh(prices); } catch {}
    for (const r of out.stocks) r.advice = holdAdvice(r, analysts ? analysts.view(r.sym) : null, out.stocks.length);
    const ts = Object.values(st.priceAt || {}).filter(t => t > 0);
    return { ...out, asOf: ts.length ? Math.max(...ts) : null };
  }
  // The big test runs on a second thread and saves where it is after each stock (data/biglab-progress.json), so a
  // restart carries on from the next stock. While it runs, data/busy.json tells the updater (start.js) to wait.
  let bigRun = null, bigStop = null;
  const bigFile = path.join(root, 'data', 'biglab-progress.json'), busyFile = path.join(root, 'data', 'busy.json');
  const writeJson = (f, v) => { try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); } catch {} };
  const dropFile = f => { try { fs.unlinkSync(f); } catch {} };
  const savedBig = () => { try { const j = JSON.parse(fs.readFileSync(bigFile, 'utf8')); return j && j.v === 1 && Date.now() - (j.savedAt || 0) < 3 * 86400000 && j.next < j.symbols.length ? j : null; } catch { return null; } };
  let busyTimer = null;
  const markBusy = on => {
    clearInterval(busyTimer); busyTimer = null;
    if (!on) return dropFile(busyFile);
    const write = () => writeJson(busyFile, { what: 'the big strategy test', at: Date.now(), pid: process.pid });
    write(); busyTimer = setInterval(write, 60000); busyTimer.unref && busyTimer.unref();
  };
  function startBig(resume = null) {
    if (bigRun) return `The big test is still running: stock ${bigRun.i + 1} of ${bigRun.n}${bigRun.sym ? ` (${bigRun.sym})` : ''}. I'll tell you when it's done.`;
    const st = engine.state;
    resume = resume || savedBig();
    const symbols = resume ? resume.symbols : BIG_STOCKS;
    bigRun = { i: resume ? resume.next : 0, n: symbols.length, sym: '' };
    bigStop = new AbortController();
    const liveBest = rank(st.variants || [], st.portfolios || {}, st.prices || {}, Date.now(), 0, 0).map(r => r.v);
    progress.set('biglab', { label: 'Big strategy test', done: bigRun.i, total: symbols.length, what: resume ? 'carrying on where it stopped' : 'a year of prices, one stock at a time' });
    markBusy(true);
    runBig({ broker: engine.broker, symbols, days: 252, cash: engine.cfg.paperCash || 10000, costBps: engine.cfg.costBps, liveBest, resume, signal: bigStop.signal,
      onSave: s => writeJson(bigFile, { ...s, savedAt: Date.now() }),
      onProgress: (i, n, sym) => { bigRun = { i, n, sym }; progress.set('biglab', { label: 'Big strategy test', done: i, total: n, what: sym }); } })
      .then(r => { dropFile(bigFile); st.labBig = { ...r, rows: r.rows.slice(0, 24) }; let tuned = null; try { tuned = engine.tuneFromBig ? engine.tuneFromBig(st.labBig) : null; } catch {} engine.save(st); engine.update('lab', bigSay(r) + (tuned ? ' ' + tuned : '')); progress.end('biglab', 'Done'); })
      .catch(e => {
        if (/stopped/.test(e.message)) { dropFile(bigFile); progress.end('biglab', 'Stopped'); return; }
        engine.update('lab', `The big test stopped: ${e.message}. Say "run the big test" to carry on from where it got to.`); progress.end('biglab', 'Stopped');
      })
      .finally(() => { bigRun = null; bigStop = null; markBusy(false); });
    return resume
      ? `Carrying on with the big test from stock ${resume.next + 1} of ${symbols.length}, where it stopped. I'll tell you when it's done.`
      : `Started the big test: about a year of prices for ${symbols.length} stocks, one at a time. Each kind of strategy picks its best setting on the older two thirds, then I score it on the recent months it never saw, against simply holding. It runs in the background, so you can keep talking to me, and it should take a few minutes. I'll tell you when it's done.`;
  }
  function stopBig() {
    if (!bigRun || !bigStop) return "The big test isn't running.";
    const at = bigRun; bigStop.abort();
    return `Stopped the big test at stock ${at.i + 1} of ${at.n}. Say "run the big test" to start it again.`;
  }
  // A big test that was cut off by a restart carries on by itself a minute after Jarvis starts.
  { const t = setTimeout(() => { try { if (!bigRun && savedBig() && engine.broker && engine.broker.history) { const say = startBig(); if (/^Carrying on/.test(say)) engine.update('lab', say); } } catch {} }, 60000); t.unref && t.unref(); }
  // Once a week, after the market closes and while the PC isn't busy, the big test runs by itself, so fresh results
  // are waiting on the trading floor.
  setInterval(() => {
    try {
      const st = engine.state; if (!st || bigRun || st.marketOpen !== false || !engine.broker || !engine.broker.history) return;
      if ((load && load.busy && load.busy()) || (perf && perf.on && perf.on())) return;
      if (st.labBig && Date.now() - st.labBig.at < 7 * 86400000) return;
      startBig();
    } catch {}
  }, 10 * 60000).unref();
  async function holdingsReply(q) {
    const wd = /\bwhat should i do with (?:all )?(?:my )?(.+?)(?: shares| stocks?| stock)?\s*[?.!]*$/i.exec(q);
    if (wd && mine.symbols().length) {
      const a = await analytics(), want = a.stocks.filter(r => /^(shares|stocks?|portfolio|holdings|investments?|money|them|it|everything)$/i.test(wd[1].trim()) || new RegExp(`\\b(${r.sym}|${r.name.replace(/[^\w ]/g, '')})\\b`, 'i').test(wd[1]));
      if (want.length) return want.map(r => `${r.name}: ${r.advice.action}. ${r.advice.why}`).join(' ') + " These are suggestions, not financial advice. The call is yours, and I never buy or sell anything.";
    }
    const st = engine.summary(), known = [...new Set([...(st.symbols || []), ...(st.watchlist || []), ...mine.symbols()])];
    const p = parseHolding(q, known); if (!p) return null;
    if (p.act === 'list' && !p.sym && !mine.symbols().length && !/\b(own|have|hold)\b/i.test(q)) return null; // "how are my stocks doing" with nothing recorded: the usual stock answer
    const prices = { ...(st.prices || {}) };
    if (p.sym && !(prices[p.sym] > 0) && engine.broker && engine.broker.snapshots) { try { const s = await engine.broker.snapshots([p.sym]); if (s[p.sym] && s[p.sym].price > 0) prices[p.sym] = s[p.sym].price; } catch {} }
    const say = mine.apply(p, prices);
    // a stock you own goes on your watchlist, so its price stays fresh
    if (p.sym && (p.act === 'buy' || p.act === 'set') && !known.includes(p.sym) && engine.watch) { try { engine.watch(p.sym, true); } catch {} }
    return say;
  }
  async function advice(q) {
    const syms = engine.summary().symbols || [];
    const recent = lastAdvice.sym && Date.now() - lastAdvice.at < 5 * 60000;
    const answeringTotal = recent && /\d/.test(q) && (lastAdvice.waiting || /\b(what if|if i (had|have)|total|to invest|instead)\b/i.test(q)) && !/\b(timer|minutes?|seconds?|hours?|remind|volume|percent|degrees)\b/i.test(q);
    const follow = recent && (HOW_MUCH.test(q) || answeringTotal || /^\W*(should i|so should i|what about|and)\b.*\b(buy|sell|hold|more)\b/i.test(q));
    if (!analysts || !(ADVICE.test(q) || HOW_MUCH.test(q) || follow)) return null;
    const named = /\b(stocks?|shares?|position|anthropic|nvidia|analysts?)\b/i.test(q) || syms.some(s => new RegExp(`\\b${s}\\b`, 'i').test(q));
    if (!named && !follow) return null; // "should I keep the lights on" isn't about stocks
    const sym = /\b(nvidia|nvda)\b/i.test(q) && syms.includes('NVDA') ? 'NVDA' : /\banthropic\b/i.test(q) && syms.includes('ANT') ? 'ANT' : syms.find(s => new RegExp(`\\b${s}\\b`, 'i').test(q)) || (follow ? lastAdvice.sym : syms.includes('ANT') ? 'ANT' : syms[0]);
    try { await analysts.maybeRefresh(engine.summary().prices || {}); } catch {}
    const v = analysts.view(sym);
    if (!v) return "I couldn't get analyst news just now, so I can't give you a read. Try again in a bit.";
    const sameStock = recent && lastAdvice.sym === sym;
    if (HOW_MUCH.test(q) || answeringTotal || /\bi (have|own|got|put) \$?\d/i.test(q)) {
      const a = amounts(q, answeringTotal);
      const held = a.held ?? (sameStock ? lastAdvice.held : null) ?? mine.worth(sym, engine.summary().prices || {}), total = a.total ?? (sameStock ? lastAdvice.total : null);
      const r = sizing(v, { held: held || 0, total: answeringTotal && a.total == null && a.held != null && !/\b(in it|already)\b/i.test(q) ? a.held : total });
      lastAdvice = { sym, at: Date.now(), held, total, waiting: r.need === 'total' };
      return r.say;
    }
    lastAdvice = { sym, at: Date.now(), held: null, total: null, waiting: false };
    return advise(v);
  }
  // Everyday questions: Jarvis's own replies first, then a free AI model on this computer, and Claude only as the last resort.
  async function ask(q, onPart = null, recentTurns = []) {
    // What was just said on screen, whoever answered it (a wish list find, a stock read, a scene), so "that one" and "cheaper" make sense.
    const recent = (Array.isArray(recentTurns) ? recentTurns : []).slice(-8).map(m => `${m.role === 'user' ? 'User' : 'Jarvis'}: ${String(m.content || '').replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
    const st = engine.summary();
    const noted = notes ? notes.handle(q) : null;
    if (noted) { lastSay = noted; return { say: noted, from: 'jarvis' }; }
    if (HEALTH.test(q)) { const sc = selfCheck(), h = await health(st); return { say: sc.ok ? h : `${sc.say} ${h.replace(/^All good, sir\. /, '')}`, from: 'jarvis' }; }
    if (/\b(bot )?scoreboard\b|\bwhich (practice )?bots? (can i|should i|are worth|is worth) trust|\bbots? worth trusting\b/i.test(q)) { const t = scoreboardNow(false); lastSay = t; return { say: t, from: 'jarvis' }; }
    const fm = free ? parseFreeModel(q) : null;
    if (fm) { free.set(fm); if (fm !== 'on' && brain) brain.unload(true).catch(() => {}); const t = freeModelSay(fm); lastSay = t; return { say: t, from: 'jarvis' }; }
    if (LAG.test(q)) { const t = lagReport(); lastSay = t; return { say: t, from: 'jarvis' }; }
    if (USAGE.test(q)) { const t = usageReport(); lastSay = t; return { say: t, from: 'jarvis' }; }
    if (TOOK.test(q)) { const t = took(); lastSay = t; return { say: t, from: 'jarvis' }; }
    if (WHY_NO_BUYS.test(q) && engine.whyNoBuys) { const t = engine.whyNoBuys(); lastSay = t; return { say: t, from: 'jarvis' }; }
    // The big test: a year, about 20 stocks, settings picked on older data and scored on recent months it never saw.
    if (BIG_TEST.test(q) && /\b(stop|cancel|end|quit|kill|abort)\b/i.test(q)) { const t = stopBig(); lastSay = t; return { say: t, from: 'jarvis' }; }
    if (BIG_TEST.test(q) && engine.broker && engine.broker.history) {
      if (/\b(results?|how did|what did)\b/i.test(q) && engine.state.labBig && !bigRun) { const t = bigSay(engine.state.labBig); lastSay = t; return { say: t, from: 'jarvis' }; }
      const t = startBig(); lastSay = t; return { say: t, from: 'jarvis' };
    }
    // The strategy lab: "find the best trading bot", "test the trading strategies", "strategy lab results".
    if (LAB.test(q) && engine.lab) {
      const fresh = st.lab && Date.now() - st.lab.at < 12 * 3600000 && !/\b(run|test|again|now|redo|rerun)\b/i.test(q);
      if (fresh) { const t = labSay({ ...st.lab }); lastSay = t; return { say: t, from: 'jarvis' }; }
      progress.set('lab', { label: 'Testing trading strategies', done: 0, total: 1, what: 'the last 20 trading days' });
      let t; try { const r = await engine.lab(20); t = labSay(r) + (r.rows && r.rows.length ? ' The full table is on the trading floor.' : ''); } catch { t = "I couldn't get past prices to test the strategies on. Check the trading keys and the internet, then try again."; } finally { progress.end('lab'); }
      lastSay = t; return { say: t, from: 'jarvis' };
    }
    const own = await holdingsReply(q);
    if (own) { lastSay = own; return { say: own, from: 'jarvis' }; }
    const adv = await advice(q);
    if (adv) { lastSay = adv; return { say: adv, from: 'jarvis' }; }
    // Trading facts come from Jarvis itself, so the numbers are always right.
    const exact = answer(q, st);
    if (exact) { lastSay = exact; if (brain) brain.note(q, exact); return { say: exact, from: 'jarvis' }; }
    const facts = [answer('how is paper trading going', st), answer('prices', st), mine.line(st.prices || {})].filter(Boolean).join(' ');
    let say = smallTalk(q, lastSay), from = 'jarvis';
    const known = notes ? notes.forTheAI() : '';
    // Anything current (news, scores, prices, opening hours) or "look it up": Claude searches the web and reads pages.
    if (!say && claude && claude.webAsk && needsWeb(q, lastSay)) { const look = needsWeb(q, lastSay); const w0 = Date.now(); progress.set('web', { label: 'Looking it up online', done: 0, total: 1, what: String(look).slice(0, 70) }); say = await claude.webAsk(look, { model: pickModel(look, { env: process.env }) === 'haiku' ? (process.env.WEB_MODEL || 'haiku') : 'sonnet' }); lastWeb = { at: Date.now(), ms: Date.now() - w0 }; progress.end('web', say ? 'Found it' : 'Nothing found'); if (say) from = 'web'; }
    const cm = pickModel(q, { env: process.env });
    // Claude first (see claudeFirst): one quick answer that can also carry room commands, which Jarvis then runs.
    if (!say && claudeFirst()) {
      const acts = [];
      const part = onPart ? p => { const [spoken, ...rest] = String(p).split(/ACTION:/i); if (rest.length) acts.push(...rest.map(x => x.trim()).filter(Boolean)); if (spoken.trim()) onPart(spoken.trim()); } : null;
      let r = await claude.ask(q, { facts, notes: known, about: aboutMe(), history: brain ? brain.history() : [], onPart: part, model: cm, recent });
      if (r) {
        for (const m of String(r).matchAll(/ACTION:\s*(.{2,120})$/gim)) if (!acts.includes(m[1].trim())) acts.push(m[1].trim());
        r = String(r).replace(/ACTION:.*$/gim, '').trim();
        const done = []; for (const a of acts.slice(0, 3)) { const d = await roomAction(a.split('\n')[0]); if (d) done.push(d); }
        say = r || done.join(' ') || 'Done.'; from = 'claude';
        if (done.length && onPart && !r) onPart(say);
      }
    }
    // Short questions go to the free model on this PC. Long, open questions go to Claude first when this PC's model
    // writes slowly (a CPU-only PC writes about 5 words a second), so you aren't kept waiting. LONG_CHAT=local keeps it all on your PC.
    const slowPc = brain && brain.speed && brain.speed() > 0 && brain.speed() < Number(process.env.LOCAL_FAST_TPS || 12);
    const longOne = !!(!say && slowPc && claude && !(claude.off && claude.off()) && !/^local$/i.test(process.env.LONG_CHAT || '') && isLongChat(q));
    if (longOne) { say = await claude.ask(q, { facts, notes: known, about: aboutMe(), history: brain ? brain.history() : [], onPart, model: cm, recent }); if (say) from = 'claude'; }
    if (!say && brain) { say = await brain.reply(q, facts, known, onPart); from = 'local'; }
    if (!say && claude && !longOne) { say = await claude.ask(q, { facts, notes: known, about: aboutMe(), history: brain ? brain.history() : [], onPart, model: cm, recent }); from = 'claude'; }
    // "Want me to check?" or "I can't see live scores": look it up now instead of asking you twice.
    if (say && from !== 'web' && claude && claude.webAsk && !(claude.off && claude.off()) && !(claude.limited && claude.limited()) && LOOKUP_OFFER.test(say) && !/\b(my|the) (bots?|lights?|music|room)\b/.test(q)) {
      if (onPart) onPart('Looking it up now.');
      progress.set('web', { label: 'Looking it up online', done: 0, total: 1, what: String(q).slice(0, 70) });
      const w = await claude.webAsk(recent ? `${q}\n\n(What was just said, for context: ${recent.slice(-1200)})` : q, { model: process.env.WEB_MODEL || 'haiku' }).catch(() => null);
      progress.end('web', w ? 'Found it' : 'Nothing found');
      if (w) { if (onPart) onPart(w); say = w; from = 'web'; }
    }
    if (say && brain && from !== 'local') brain.note(q, say);
    lastSay = say || lastSay; if (say) lastFrom = from;
    return { say, from };
  }
  // What Claude gets to know inside Jarvis: what Jarvis is and can do, what you wrote about yourself, and what's going on right now.
  async function claudeContext() {
    const read = f => { try { return fs.readFileSync(path.join(root, f), 'utf8').slice(0, 6000).trim(); } catch { return ''; } };
    const parts = [read('claude-context.md')];
    const about = read(path.join('data', 'about-me.md')).replace(/^#.*$/gm, '').trim();
    if (about) parts.push(`What the user wrote about themselves for you:\n${about}`);
    const now = [];
    now.push(`It is ${new Date().toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', month: 'long', day: 'numeric' })} on their computer.`);
    try {
      if (music && music.ready && music.ready()) {
        const n = await music.nowPlaying();
        if (n && n.item) now.push(`Music: ${n.playing ? 'playing' : 'paused on'} ${n.item.name} by ${n.item.artists}${n.device ? ` on ${n.device}` : ''}.`);
      }
    } catch {}
    if (routines) {
      const st = routines.settings();
      now.push(routines.describe());
      if (st.place) now.push(`Their city for the weather: ${st.place.name}.`);
    }
    const st = engine.summary();
    const facts = [answer('how is paper trading going', st), answer('prices', st)].filter(Boolean).join(' ');
    if (facts) now.push(`Practice trading: ${facts}`);
    { const own = mine.line(st.prices || {}); if (own) now.push(own); }
    for (const [sym, v] of Object.entries(st.analysts || {})) now.push(`Analysts and news on ${sym}: leaning ${v.lean} (${v.reasons.slice(0, 3).join('; ')}). Present this as a read of the data, never as certain or as financial advice.`);
    parts.push(`Right now:\n${now.join('\n')}`);
    return parts.filter(Boolean).join('\n\n');
  }
  // A room command from Claude. Anything that isn't music, lights, a mode or a routine is ignored.
  async function roomAction(text) {
    if (routines) { const r = await routines.handle(text); if (r) return r.say; }
    const m = parseMusic(text);
    if (m && music) return music.act(m);
    if (lights) { const r = await lights.handle(text); if (r) return r.say; }
    return null;
  }
  const version = readVersion(root); // the page reloads itself when this changes after an update
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      // Approving places orders, so only this page may POST. Browsers always send Origin on POST;
      // a request from another website open in your browser carries that site's origin and is refused.
      // Only this computer's own address: stops a website from reaching Jarvis through a made-up name.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Refused.' });
      if (req.method === 'POST' && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin || '')) {
        return send(res, 403, { error: 'Request refused: not from the Jarvis page.' });
      }
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return send(res, 200, fs.readFileSync(path.join(root, 'index.html')), 'text/html; charset=utf-8');
      }
      // The Chess app and its engine (Jarvis's own code, nothing downloaded).
      if (req.method === 'GET' && (url.pathname === '/chess-app.js' || url.pathname === '/chess-engine.js' || url.pathname === '/wakeword.js' || url.pathname === '/vad.js')) {
        return send(res, 200, fs.readFileSync(path.join(root, url.pathname.slice(1))), 'text/javascript; charset=utf-8');
      }
      // A YouTube video's picture, so the page can read its colors for the lights (the browser won't let it read YouTube's copy directly).
      if (req.method === 'GET' && url.pathname === '/api/ytthumb') {
        const id = url.searchParams.get('v') || '';
        if (!/^[\w-]{11}$/.test(id)) return send(res, 400, { error: 'Bad video.' });
        try {
          const r = await fetchFn(`https://i.ytimg.com/vi/${id}/mqdefault.jpg`, { signal: AbortSignal.timeout(8000) });
          if (!r.ok) return send(res, 404, { error: 'No picture.' });
          const buf = Buffer.from(await r.arrayBuffer());
          return send(res, 200, buf.length < 2_000_000 ? buf : Buffer.alloc(0), 'image/jpeg');
        } catch { return send(res, 502, { error: 'No picture.' }); }
      }
      // The "Hey Jarvis" detector's three small model files (about 3.7 MB), from the openWakeWord project.
      // Downloaded once on first use into data/models, then served from there.
      if (req.method === 'GET' && url.pathname.startsWith('/models/')) {
        const name = url.pathname.slice('/models/'.length);
        if (!WAKE_MODELS.includes(name) && name !== VAD_MODEL.name) return send(res, 404, { error: 'Not found.' });
        const file = path.join(root, 'data', 'models', name);
        if (!fs.existsSync(file)) {
          try {
            const r = await fetchFn(name === VAD_MODEL.name ? VAD_MODEL.url : `${WAKE_MODEL_URL}/${name}`, { signal: AbortSignal.timeout(60000) });
            if (!r.ok) throw new Error(String(r.status));
            const buf = Buffer.from(await r.arrayBuffer());
            if (buf.length < 100000) throw new Error('too small');
            if (name === VAD_MODEL.name && crypto.createHash('sha256').update(buf).digest('hex') !== VAD_MODEL.sha256) throw new Error("the file didn't match");
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file + '.part', buf); fs.renameSync(file + '.part', file);
          } catch (e) { return send(res, 502, { error: `Couldn't download the wake word model (${e.message}).` }); }
        }
        return send(res, 200, fs.readFileSync(file), 'application/octet-stream');
      }
      if (req.method === 'GET' && url.pathname === '/api/analytics') return send(res, 200, await analytics()); // the portfolio page
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const sum = engine.summary();
        const room = lights && lights.status ? (() => { try { const r = lights.status(); return { on: !!r.on, rgb: r.rgb, brightness: r.brightness, scene: routines && routines.scene ? routines.scene() : '' }; } catch { return null; } })() : null;
        return send(res, 200, { ...sum, room, scorecard: engine.scorecard ? engine.scorecard(sum) : null, earnings: earnings ? earnings.upcoming(14) : [], research: research ? research.list() : [], researching: research ? research.working() : '',
          tradingOffline: !!engine.offline, version, routine: routines ? routines.latest() : null, mine: mine.summary(sum.prices || {}) });
      }
      // The honest scorecard, earnings dates and research reports (scorecard.js, earnings.js, research.js).
      if (req.method === 'GET' && url.pathname === '/api/recap') { const st = engine.state || {}, r = engine.recap ? engine.recap() : null; return send(res, 200, { say: r || (st.lastRecap ? st.lastRecap.text : "I don't have today's prices yet. The recap comes after the market closes.") }); }
      if (req.method === 'POST' && url.pathname === '/api/autoalerts') { const b = await readJson(req); return send(res, 200, { say: engine.setAutoAlerts ? engine.setAutoAlerts(!!b.on) : "Price alerts aren't running right now." }); }
      if (req.method === 'GET' && url.pathname === '/api/scorecard') return send(res, 200, engine.scorecard ? engine.scorecard() : { say: "The trading side isn't running right now." });
      if (req.method === 'GET' && url.pathname === '/api/earnings') return send(res, 200, earnings ? { say: earnings.say(), upcoming: earnings.upcoming(14) } : { say: "Earnings warnings aren't running right now.", upcoming: [] });
      if (req.method === 'POST' && url.pathname === '/api/research') {
        const b = await readJson(req), st = engine.summary(), hit = stockFor(String(b.name || ''), [...(st.symbols || []), ...(st.watchlist || [])]);
        if (!hit) return send(res, 200, { notStock: true });
        return send(res, 200, research ? research.start(hit.sym, hit.name) : { say: 'Research reports need Claude.' });
      }
      // "Upgrade your brain": the strongest free model this PC can run, and the one command to get it.
      if (req.method === 'GET' && url.pathname === '/api/brain') {
        if (!hw || !rec) return send(res, 200, { say: "I can't check this computer right now." });
        return send(res, 200, { say: adviceText(hw, rec, brain && brain.installed ? await brain.installed() : [], brain && brain.available && await brain.available() ? { model: brain.model(), tuned: brain.tuned && brain.tuned(), skippedMyAi: brain.skippedMyAi && brain.skippedMyAi(), speed: brain.speed ? brain.speed() : 0 } : {}), model: (brain && brain.model && brain.model()) || rec.model, ctx: rec.ctx, hw });
      }
      // Voice first: what Jarvis's own matching missed, turned into one safe action (open, close, music, lights...).
      if (req.method === 'GET' && url.pathname === '/api/brain/mode') return send(res, 200, { claudeFirst: claudeFirst() });
      if (req.method === 'POST' && url.pathname === '/api/intent') {
        const b = await readJson(req);
        return send(res, 200, await intent(String(b.text || '')));
      }
      // Song guessing game: a few random songs from playlists you made.
      if (req.method === 'GET' && url.pathname === '/api/music/quiz') return send(res, 200, await quizRounds(music).catch(() => ({ error: 'failed', rounds: [] })));
      // Chess.com, Calendar and Gmail apps.
      if (url.pathname === '/api/chess') {
        if (!chess) return send(res, 200, { user: null });
        try {
          if (req.method === 'POST') { const { user } = await readJson(req); return send(res, 200, await chess.setUser(user)); }
          return send(res, 200, await chess.overview());
        } catch { return send(res, 200, { error: "I couldn't reach Chess.com just now." }); }
      }
      if (url.pathname === '/api/calendar') {
        if (!calendar) return send(res, 200, { linked: false, events: [] });
        try {
          if (req.method === 'POST') { const { url: link, unlink } = await readJson(req); if (unlink) { calendar.unlink(); return send(res, 200, { ok: true }); } return send(res, 200, await calendar.setLink(link)); }
          return send(res, 200, await calendar.upcoming(7));
        } catch { return send(res, 200, { linked: true, error: "I couldn't load your calendar just now.", events: [] }); }
      }
      if (req.method === 'GET' && url.pathname === '/api/gmail') {
        if (!gmail) return send(res, 200, { connected: false, setup: false, messages: [] });
        try { return send(res, 200, await gmail.inbox(20)); } catch { return send(res, 200, { connected: true, error: "I couldn't reach Gmail just now.", messages: [] }); }
      }
      if (req.method === 'GET' && url.pathname === '/api/gmail/message') {
        const m = gmail ? await gmail.message(url.searchParams.get('id') || '').catch(() => null) : null;
        return send(res, 200, m || { error: "I couldn't open that email." });
      }
      if (req.method === 'POST' && url.pathname === '/api/gmail/disconnect') { if (gmail) gmail.disconnect(); return send(res, 200, { ok: true }); }
      if (req.method === 'GET' && url.pathname === '/google/login') {
        if (!gmail || !gmail.configured()) return send(res, 200, 'Put GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the .env file first. The README, under Gmail, has the steps.', 'text/plain; charset=utf-8');
        res.writeHead(302, { Location: gmail.loginUrl(), 'Cache-Control': 'no-store' }); return res.end();
      }
      if (req.method === 'GET' && url.pathname === '/google/callback') {
        try {
          if (!gmail || !url.searchParams.get('code')) throw new Error(url.searchParams.get('error') === 'access_denied' ? 'You said no on the Google page, so nothing was connected.' : 'Google did not send a sign-in code.');
          await gmail.finish(url.searchParams.get('code'), url.searchParams.get('state'));
          res.writeHead(302, { Location: '/?gmail=connected', 'Cache-Control': 'no-store' }); return res.end();
        } catch (e) { return send(res, 200, `${e.message} Go back to Jarvis at http://127.0.0.1:${(req.headers.host || '').split(':')[1] || 8787}/`, 'text/plain; charset=utf-8'); }
      }
      // "What's on my calendar", "any new emails", "what's my chess rating".
      if (req.method === 'POST' && url.pathname === '/api/info') {
        const { text } = await readJson(req);
        for (const src of [calendar, gmail, chess]) {
          if (!src) continue;
          try { const say = await src.say(String(text || '')); if (say) return send(res, 200, { say }); } catch { return send(res, 200, { say: "I couldn't get that just now." }); }
        }
        return send(res, 200, { notInfo: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/weather') { // the Weather screen
        if (!routines) return send(res, 200, { place: null });
        try { return send(res, 200, await routines.weatherData()); } catch { return send(res, 200, { error: 'failed' }); }
      }
      if (req.method === 'POST' && url.pathname === '/api/advice') { // hold, buy or sell read, whoever you're talking to
        const { text } = await readJson(req);
        const say = await advice(String(text || ''));
        return send(res, 200, say ? { say } : { notAdvice: true });
      }
      // Wake-up mode, night mode, the weather and the morning briefing, by voice or typing.
      if (req.method === 'POST' && url.pathname === '/api/routines') {
        const { text } = await readJson(req);
        const r = routines ? await routines.handle(String(text || '')) : null;
        return send(res, 200, r || { notRoutine: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/report') return send(res, 200, engine.report());
      // Music: what's playing, and the player's buttons.
      if (req.method === 'GET' && url.pathname === '/api/music') return send(res, 200, music ? await music.nowPlaying() : { connected: false, setup: false });
      if (req.method === 'GET' && url.pathname === '/api/music/devices') return send(res, 200, music && music.ready() ? await music.devices() : []);
      if (req.method === 'GET' && url.pathname === '/api/music/winart') {
        const f = music && music.winArt ? music.winArt() : null;
        let buf = null; try { buf = f ? fs.readFileSync(f) : null; } catch {}
        if (!buf || !buf.length) return send(res, 404, { error: 'No cover.' });
        const type = buf[0] === 0x89 ? 'image/png' : 'image/jpeg';
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); return res.end(buf);
      }
      if (req.method === 'GET' && url.pathname === '/api/selfcheck') return send(res, 200, selfCheck({ voice: url.searchParams.get('voice') !== '0' }));
      if (req.method === 'GET' && url.pathname === '/api/music/status') return send(res, 200, { say: music && music.statusSay ? music.statusSay() : null });
      if (req.method === 'GET' && url.pathname === '/api/music/playlists') return send(res, 200, music && music.ready() ? await music.playlists() : []);
      if (req.method === 'GET' && url.pathname === '/api/music/playlist') {
        const id = url.searchParams.get('id') || '';
        if (!/^[A-Za-z0-9]+$/.test(id)) return send(res, 400, { error: 'Bad playlist.' });
        return send(res, 200, music && music.ready() ? await music.playlistTracks(id) : { canList: false, tracks: [] });
      }
      if (req.method === 'GET' && url.pathname === '/api/music/token') { // for the Spotify player inside the page
        // Only the Jarvis page: the custom header can't be sent by other websites, and the host must be this computer.
        if (req.headers['x-jarvis'] !== '1' || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Refused.' });
        const token = music ? await music.playerToken() : null;
        return send(res, 200, { token, streaming: !!token });
      }
      if (req.method === 'GET' && url.pathname === '/api/youtube') { // video search for the player inside Jarvis
        if (!youtube) return send(res, 200, { error: 'off', results: [] });
        try { return send(res, 200, { results: await youtube.search(url.searchParams.get('q') || '') }); }
        catch { return send(res, 200, { error: 'failed', results: [] }); }
      }
      if (req.method === 'GET' && url.pathname === '/api/music/queue') return send(res, 200, music && music.ready() ? await music.queue() : []);
      if (req.method === 'GET' && url.pathname === '/api/music/lyrics') { // lyrics for the song playing now
        const n = music && music.ready() ? await music.nowPlaying() : null;
        if (!n || !n.item || !lyrics) return send(res, 200, { kind: 'none', lines: [] });
        return send(res, 200, { ...(await lyrics({ ...n.item, durationMs: n.durationMs })), id: n.item.id });
      }
      if (req.method === 'POST' && url.pathname === '/api/music') {
        const { act, id, ms, on, mode, to, uri, offset, shuffle } = await readJson(req);
        if (!music || !['pause', 'resume', 'next', 'previous', 'device', 'seek', 'shuffle', 'repeat', 'volume', 'playctx'].includes(act)) return send(res, 400, { error: 'Unknown music action.' });
        const a = act === 'device' ? { act, id: String(id || ''), name: '' } : act === 'seek' ? { act, ms } : act === 'shuffle' ? { act, on: !!on }
          : act === 'playctx' ? { act, uri: String(uri || ''), offset: offset ? String(offset) : null, shuffle: shuffle == null ? null : !!shuffle }
          : act === 'repeat' ? { act, mode: String(mode || 'off') } : act === 'volume' ? { act, to: Math.max(0, Math.min(100, Math.round(Number(to) || 0))) } : { act };
        return send(res, 200, { say: await music.act(a) });
      }
      // Spotify's one-time sign-in: off to Spotify, then back here with a code.
      if (req.method === 'GET' && url.pathname === '/spotify/login') {
        if (!music || !music.configured()) return send(res, 200, 'Put SPOTIFY_CLIENT_ID in the .env file first. The README has the steps.', 'text/plain; charset=utf-8');
        res.writeHead(302, { Location: music.loginUrl(), 'Cache-Control': 'no-store' }); return res.end();
      }
      if (req.method === 'GET' && url.pathname === '/spotify/callback') {
        try {
          if (!music || !url.searchParams.get('code')) throw new Error(url.searchParams.get('error') === 'access_denied' ? 'You said no on the Spotify page, so nothing was connected.' : 'Spotify did not send a sign-in code.');
          await music.finish(url.searchParams.get('code'), url.searchParams.get('state'));
          res.writeHead(302, { Location: '/?spotify=connected', 'Cache-Control': 'no-store' }); return res.end();
        } catch (e) { return send(res, 200, `${e.message} Go back to Jarvis at http://127.0.0.1:${url.port || 8787}/`, 'text/plain; charset=utf-8'); }
      }
      if (req.method === 'POST' && url.pathname === '/api/spotify/disconnect') { if (music) music.disconnect(); return send(res, 200, { ok: true }); }
      // Computer control and music by voice or typing. Things that could close unsaved work come back with a question first.
      // Your Claude Code projects: list, ask, open, and work after your Yes (see projects.js).
      if (req.method === 'GET' && url.pathname === '/api/displays') return send(res, 200, { count: displays ? await displays.count() : null }); // monitors plugged in, for screen-off mode
      if (req.method === 'GET' && url.pathname === '/api/projects') return send(res, 200, { projects: projects ? projects.summary() : [], jobs: projects ? projects.jobs() : [] });
      if (req.method === 'POST' && url.pathname === '/api/projects/voice') {
        const { text } = await readJson(req);
        const r = (breakdowns ? await breakdowns.voice(String(text || '')) : null) || (projects ? await projects.voice(String(text || '')) : null);
        if (r && r.launch) r.say = await launchProject(r.launch);
        return send(res, 200, r || { say: null });
      }
      if (url.pathname.startsWith('/api/projects/') && projects && projects.detail) {
        if (req.method === 'GET' && url.pathname === '/api/projects/detail') return send(res, 200, projects.detail(url.searchParams.get('id') || '') || { error: 'gone' });
        if (req.method === 'POST') {
          const b = await readJson(req), id = String(b.id || '');
          if (url.pathname === '/api/projects/chat') return send(res, 200, await projects.chat(id, b.text));
          if (url.pathname === '/api/projects/instructions') return send(res, 200, { ok: projects.setInstructions(id, b.text) });
          if (url.pathname === '/api/projects/opens') return send(res, 200, { ok: projects.setOpens(id, b) });
          if (url.pathname === '/api/projects/clear') return send(res, 200, { ok: projects.clearChat(id) });
          if (url.pathname === '/api/projects/agent') return send(res, 200, projects.ask(id, b.task));
          if (url.pathname === '/api/projects/stop') return send(res, 200, projects.stop(id));
          if (url.pathname === '/api/projects/launch') return send(res, 200, { say: await launchProject(id) });
        }
      }
      if (req.method === 'POST' && url.pathname === '/api/computer') {
        const { text, token, yes } = await readJson(req);
        if (token && projects && projects.owns(token)) return send(res, 200, projects.confirm(String(token), !!yes));
        if (token && breakdowns && breakdowns.owns(token)) return send(res, 200, breakdowns.confirm(String(token), !!yes));
        if (token) return send(res, 200, computer ? await computer.confirm(String(token), !!yes) : { say: 'That expired.' });
        const q = String(text || ''), m = parseMusic(q);
        if (jarvisOwn(q)) return send(res, 200, { notComputer: true }); // Jarvis answers these itself
        if (computer && computer.openNote && /^\W*(open|edit|show|change)( my| the)? about me( file| note)?\W*$/i.test(q)) return send(res, 200, await computer.openNote(path.join(root, 'data', 'about-me.md')));
        if (m && music) return send(res, 200, { say: await music.act(m) });
        const jb = jbrowser ? await jbrowser.handle(q) : null; // "open roblox.com in your browser", "sign in to discord in your browser"
        if (jb) return send(res, 200, jb);
        const r = computer ? await computer.handle(q) : null;
        return send(res, 200, r || { notComputer: true });
      }
      // Real processor, memory and disk numbers for the HUD.
      if (req.method === 'GET' && url.pathname === '/api/pcstats') return send(res, 200, { ...(desktop && desktop.stats ? await desktop.stats() : {}), busy: !!(load && load.busy()), perf: !!(perf && perf.on()) });
      if (req.method === 'POST' && url.pathname === '/api/perf') { const b = await readJson(req); return send(res, 200, { on: perf ? perf.set(!!b.on) : false }); }
      // Jarvis working on its own in its browser panel, and money projects.
      if (req.method === 'POST' && url.pathname === '/api/agent/run') {
        const { goal } = await readJson(req);
        if (!agent) return send(res, 200, { say: "I can't work in my browser right now." });
        const g = String(goal || '').slice(0, 400);
        if (!g) return send(res, 200, { say: 'Tell me what to do.' });
        agent.run({ goal: g, start: `https://html.duckduckgo.com/html/?q=${encodeURIComponent(g.slice(0, 120))}` }).then(r => { lastAgent = { at: Date.now(), say: r.say }; }).catch(() => {});
        return send(res, 200, { say: "On it. Watch my browser if you like; I'll tell you what I find.", working: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/agent/stop') { if (agent) agent.stop(); return send(res, 200, { say: 'Stopping.' }); }
      if (req.method === 'GET' && url.pathname === '/api/agent/result') { const since = Number(url.searchParams.get('since')) || 0, r = lastAgent && lastAgent.at > since ? lastAgent : null, c = agent && agent.lastCheck(); return send(res, 200, { result: r, busy: !!(agent && agent.busy()), check: c && c.at > since ? c : null }); }
      if (req.method === 'POST' && url.pathname === '/api/agent/continue') { if (agent) agent.resume(); return send(res, 200, { ok: true }); }
      if (url.pathname.startsWith('/api/money')) {
        if (!money) return send(res, 200, { say: 'Money projects are off.' });
        if (req.method === 'GET' && url.pathname === '/api/money') return send(res, 200, { projects: money.list(), total: money.total(), events: money.events(Number(url.searchParams.get('since')) || 0) });
        if (req.method === 'POST') {
          const b = await readJson(req);
          if (url.pathname === '/api/money/start') return send(res, 200, await money.start({ oppId: b.oppId, title: b.title, what: b.what }));
          if (url.pathname === '/api/money/setup') return send(res, 200, await money.setup(String(b.site || ''), { profile: !!b.profile, id: String(b.id || '') }));
          if (url.pathname === '/api/money/fill') return send(res, 200, await money.fill(String(b.id || ''), Number(b.draft) || 0));
          if (url.pathname === '/api/money/step') return send(res, 200, money.step(String(b.id || ''), Number(b.i), !!b.done));
          if (url.pathname === '/api/money/earned') { const p = b.name ? money.findByName(String(b.name)) : null; if (!p && !b.id && gigs) return send(res, 200, gigs.earned(b.amount, b.name || b.note)); return send(res, 200, money.earned(p ? p.id : b.id, b.amount, b.note)); } // not a money project: it's gig money
        }
        return send(res, 404, { error: 'Not found.' });
      }
      // The browser panel inside Jarvis: a live picture of the page, and your clicks and typing sent back to it.
      if (url.pathname.startsWith('/api/inb/')) {
        if (!inb) return send(res, 200, { ok: false, error: 'off' });
        if (req.method === 'GET' && url.pathname === '/api/inb/stream') {
          if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return send(res, 403, { error: 'Refused.' });
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          return inb.watch(res);
        }
        if (req.method === 'POST') {
          const b = await readJson(req);
          if (url.pathname === '/api/inb/open') return send(res, 200, await inb.open(String(b.url || '')));
          if (url.pathname === '/api/inb/nav') return send(res, 200, await inb.nav(String(b.action || ''), String(b.value || '')));
          if (url.pathname === '/api/inb/input') return send(res, 200, await inb.input(b).catch(() => ({ ok: false })));
          if (url.pathname === '/api/inb/resize') { await inb.resize(Number(b.w), Number(b.h)); return send(res, 200, { ok: true }); }
          if (url.pathname === '/api/inb/close') { await inb.close(); return send(res, 200, { ok: true, working: !!(inb.busy && inb.busy()) }); }
        }
        return send(res, 404, { error: 'Not found.' });
      }
      // "Show me": opens the page Jarvis just read online, in its own browser.
      if (req.method === 'POST' && url.pathname === '/api/jbrowser/source') {
        const src = lastFrom === 'web' && claude && claude.lastSource && claude.lastSource();
        if (!src) return send(res, 200, { say: "I haven't read a page to show you yet. Ask me to look something up first." });
        return send(res, 200, jbrowser ? await jbrowser.openUrl(src) : { say: 'My browser is off.' });
      }
      // Jarvis's own browser: new downloads, and opening one by its id (an installer only on your tap of Install).
      if (req.method === 'GET' && url.pathname === '/api/jbrowser/events') return send(res, 200, { events: jbrowser ? jbrowser.events(Number(url.searchParams.get('since')) || 0) : [] });
      if (req.method === 'POST' && url.pathname === '/api/jbrowser/open') { const { id, reveal } = await readJson(req); return send(res, 200, jbrowser ? await jbrowser.open(String(id || ''), !!reveal) : { say: 'My browser is off.' }); }
      // Money ideas Jarvis researched. Yes opens the page; signing up or sending anything stays with you.
      // The gig desk (see gigs.js): what the gig team found and wrote, and your progress to the goal.
      if (url.pathname.startsWith('/api/gigs')) {
        if (!gigs) return send(res, 200, { error: 'off' });
        if (req.method === 'GET' && url.pathname === '/api/gigs') return send(res, 200, { ...gigs.view(), say: gigs.say(), events: gigs.events(Number(url.searchParams.get('since')) || 0) });
        if (req.method === 'POST') {
          const b = await readJson(req);
          if (url.pathname === '/api/gigs/mark') return send(res, 200, gigs.mark(String(b.id || ''), String(b.status || '')));
          if (url.pathname === '/api/gigs/earned') return send(res, 200, gigs.earned(b.amount, b.note));
          if (url.pathname === '/api/gigs/goal') return send(res, 200, gigs.setGoal(b.goal));
          if (url.pathname === '/api/gigs/pause') return send(res, 200, gigs.pause(!!b.on));
          if (url.pathname === '/api/gigs/scout') return send(res, 200, gigs.go('scout')); // you asked: starts right away
          if (url.pathname === '/api/gigs/kit') return send(res, 200, gigs.go('kit'));
          if (url.pathname === '/api/gigs/go') return send(res, 200, gigs.go('auto'));
          // One click on the desk, for one item you can see: Jarvis does it on the site.
          if (url.pathname === '/api/gigs/send') return send(res, 200, await gigs.approveSend(String(b.id || '')));
          if (url.pathname === '/api/gigs/profile') return send(res, 200, await gigs.approveProfile(String(b.site || ''), String(b.url || '')));
          if (url.pathname === '/api/gigs/deliver') return send(res, 200, await gigs.deliver(String(b.id || ''), String(b.details || '')));
          if (url.pathname === '/api/gigs/deliver-send') return send(res, 200, await gigs.sendDelivery(String(b.id || '')));
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/opps') return send(res, 200, opps ? { items: opps.open(), say: opps.summary() } : { items: [], say: 'Money ideas are off.' });
      if (req.method === 'POST' && url.pathname === '/api/opps/answer') { const { id, answer } = await readJson(req); return send(res, 200, opps ? await opps.answer(String(id || ''), ['yes', 'no', 'later', 'started'].includes(answer) ? answer : 'no') : { say: 'Money ideas are off.' }); }
      if (req.method === 'GET' && url.pathname === '/api/progress') return send(res, 200, { jobs: progress.list() });
      if (req.method === 'GET' && url.pathname === '/api/dash') return send(res, 200, await dash());
      if (req.method === 'POST' && url.pathname === '/api/here') { let b = {}; try { b = await readJson(req); } catch {} if (opps && opps.seen) opps.seen(); if (ambient) ambient.seen({ music: !!b.music }); return send(res, 200, { ok: true }); }
      if (req.method === 'POST' && url.pathname === '/api/welcome') { const { awayMs } = await readJson(req); if (ambient) ambient.seen();
        // The first time you sit down in the morning: the whole morning routine instead of a plain hello.
        if (routines && routines.morningDue && routines.morningDue(Number(awayMs) || 0)) return send(res, 200, { say: await routines.goodMorning(), morning: true });
        // Back after an hour or more: the startup routine (lights, your playlist, what matters today).
        if (routines && routines.startupDue && routines.startupDue(Number(awayMs) || 0)) { const r = await routines.startup({ awayMs: Number(awayMs) || 0 }); return send(res, 200, { say: r.say, startup: true }); }
        return send(res, 200, ambient ? await ambient.welcome(Number(awayMs) || 0) : { say: 'Welcome back, sir.' }); }
      // Jarvis just started (the page opened): the startup routine, if it hasn't run in the last 3 hours.
      if (req.method === 'POST' && url.pathname === '/api/startup') {
        if (!routines || !routines.startupDue || !routines.startupDue(0, true)) return send(res, 200, { say: null });
        if (routines.morningDue && routines.morningDue(4 * 3600000)) return send(res, 200, { say: await routines.goodMorning(), morning: true });
        const r = await routines.startup({ starting: true }); return send(res, 200, { say: r.say, startup: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/ambient') { const { on } = await readJson(req); return send(res, 200, ambient ? ambient.set(!!on) : { say: "I can't change that right now." }); }
      if (req.method === 'POST' && url.pathname === '/api/opps/payout') { const { text } = await readJson(req); return send(res, 200, opps && opps.setPayout ? opps.setPayout(String(text || '')) : { say: 'Money ideas are off.' }); }
      if (req.method === 'POST' && url.pathname === '/api/opps/hunt') { const { on } = await readJson(req); return send(res, 200, opps && opps.hunt ? opps.hunt(!!on) : { say: 'Money ideas are off.' }); }
      if (req.method === 'POST' && url.pathname === '/api/opps/now') { const item = opps ? await opps.now() : null; return send(res, 200, item ? { item, say: `I found one: ${item.title}.` } : { say: "I couldn't find a good new one right now. I'll keep looking." }); }
      // The wish list: things Jarvis thinks would help. Yes only opens the store; you buy it yourself.
      if (req.method === 'GET' && url.pathname === '/api/wishlist') return send(res, 200, wish ? { items: wish.open().map(i => ({ ...i, chinaSay: chinaLine(i) })), say: wish.summary() } : { items: [], say: 'The wish list is off.' });
      if (req.method === 'POST' && url.pathname === '/api/wishlist/answer') { const { id, answer } = await readJson(req); return send(res, 200, wish ? await wish.answer(String(id || ''), ['yes', 'no', 'later'].includes(answer) ? answer : 'no') : { say: 'The wish list is off.' }); }
      if (req.method === 'POST' && url.pathname === '/api/wishlist/cheaper') { const { id } = await readJson(req); return send(res, 200, wish && wish.cheaper ? await wish.cheaper(String(id || '')) : { say: 'The wish list is off.' }); }
      if (req.method === 'POST' && url.pathname === '/api/wishlist/now') { const item = wish ? await wish.now() : null; return send(res, 200, item ? { item: { ...item, chinaSay: chinaLine(item) }, say: `I found something: ${item.title}, ${item.price || 'price unknown'}. ${item.why || ''} ${chinaLine(item)}`.replace(/\s+/g, ' ').trim() } : { say: "I couldn't find anything new right now. Try again in a bit." }); }
      // Files and screenshots Jarvis found: opened only by the id Jarvis gave them, never by a path the page sends.
      if (req.method === 'POST' && url.pathname === '/api/desktop/open') {
        const { id, reveal } = await readJson(req);
        return send(res, 200, desktop ? await desktop.open(String(id || ''), !!reveal) : { say: 'Desktop control is off.' });
      }
      if (req.method === 'GET' && url.pathname === '/api/desktop/image') {
        const f = desktop && desktop.imagePath(url.searchParams.get('id') || '');
        if (!f) return send(res, 404, { error: 'Not found.' });
        try { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(f)); } catch { return send(res, 404, { error: 'Not found.' }); }
      }
      // "Update yourself": the black window gets the newest version and starts again. The page reloads by itself after.
      if (req.method === 'POST' && url.pathname === '/api/update') {
        if (!onUpdate) return send(res, 200, { say: 'I can only update myself when I was started with npm start. Close the black window and run npm start.' });
        // Claude Code working on a video or a project would be stopped by the restart, so Jarvis checks first.
        let force = false; try { force = !!(await readJson(req)).force; } catch {}
        const working = [breakdowns && breakdowns.busy() && breakdowns.busy().name, ...(projects ? projects.jobs().map(j => j.name) : [])].filter(Boolean);
        if (working.length && !force) return send(res, 200, { say: `Claude Code is still working on ${working.join(' and ')}, and updating now would stop it. I'll tell you when it's done, or say "update anyway".` });
        send(res, 200, { say: bigRun ? `Getting the newest version. I'll be back in a few seconds, and the big test carries on from stock ${bigRun.i + 1} of ${bigRun.n}.` : "Getting the newest version. I'll be back in a few seconds." });
        setTimeout(onUpdate, 300); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/lights/music') { // the lights follow the song
        const { rgb, brightness, stop, fadeMs } = await readJson(req);
        if (!lights || !lights.music) return send(res, 200, { ok: false, error: 'no_lights' });
        if (routines && routines.holdsLights() && !stop) return send(res, 200, { ok: true, held: true }); // wake-up or night mode has the lights
        if (stop) return send(res, 200, await lights.musicStop());
        const c = Array.isArray(rgb) && rgb.length === 3 ? rgb.map(v => Math.max(0, Math.min(255, Math.round(Number(v) || 0)))) : null;
        if (!c) return send(res, 400, { error: 'Bad colour.' });
        return send(res, 200, await lights.music({ rgb: c, brightness: Math.max(1, Math.min(100, Math.round(Number(brightness) || 80))), fadeMs: Math.max(0, Math.min(5000, Math.round(fadeMs === undefined || fadeMs === null || isNaN(Number(fadeMs)) ? 900 : Number(fadeMs)))) }));
      }
      if (req.method === 'POST' && url.pathname === '/api/lights/idle') { // inactive mode dims the room, a double clap brings it back
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 200) throw new Error('Too long.'); }
        const { on, clap } = JSON.parse(body || '{}');
        if (!lights || !lights.idle) return send(res, 200, { ok: false, error: 'no_lights' });
        return send(res, 200, await lights.idle(!!on, { clap: !!clap }));
      }
      if (req.method === 'POST' && url.pathname === '/api/lights') {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 2000) throw new Error('Too long.'); }
        const { text } = JSON.parse(body || '{}');
        const r = lights ? await lights.handle(String(text || '')) : null;
        if (r && routines) routines.release(); // you changed the lights yourself, so the music may follow again
        return send(res, 200, r || { ok: false, notLights: true });
      }
      // Talking to Claude directly, with the model picked on the page.
      if (req.method === 'POST' && url.pathname === '/api/claude') {
        const { text, model, fresh } = await readJson(req);
        if (!claude || !claude.chat) return send(res, 200, { error: 'missing', say: CLAUDE_SAY.missing });
        if (fresh) { claude.newChat(); return send(res, 200, { say: 'Okay, new chat. Claude has forgotten this conversation.' }); }
        if (claude.off()) return send(res, 200, { error: 'off', say: CLAUDE_SAY.off });
        if (!(await claude.check())) return send(res, 200, { error: 'missing', say: CLAUDE_SAY.missing });
        const r = await claude.chat(String(text || '').slice(0, 1800), { model: String(model || 'sonnet'), notes: notes ? notes.forTheAI() : '', context: await claudeContext() });
        if (!r.say) return send(res, 200, { error: r.error, say: CLAUDE_SAY[r.error] || CLAUDE_SAY.failed });
        // Claude asked Jarvis to do something: only room things (music, lights, modes, routines), at most three.
        const acts = [...r.say.matchAll(/^\s*ACTION:\s*(.{2,120})$/gim)].map(m => m[1].trim()).slice(0, 3);
        const said = r.say.replace(/^\s*ACTION:.*$/gim, '').trim();
        const done = [];
        for (const a of acts) { const d = await roomAction(a); if (d) done.push(d); }
        return send(res, 200, { ...r, say: said || done.join(' ') || 'Done.', done, music: acts.length > 0 });
      }
      if (req.method === 'POST' && url.pathname === '/api/ask') { // everyday questions, answered from what Jarvis knows
        const { text, stream, recent } = await readJson(req);
        // With stream, each sentence from the AI is sent as soon as it's ready, so the page can start talking right away.
        let streaming = false;
        const onPart = stream ? part => {
          if (!streaming) { streaming = true; res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' }); }
          res.write(JSON.stringify({ part }) + '\n');
        } : null;
        const { say, from } = await ask(String(text || ''), onPart, Array.isArray(recent) ? recent.slice(-8) : []);
        if (streaming) { res.end(JSON.stringify({ done: true, say, from }) + '\n'); return; }
        return send(res, 200, { say, from: say ? from : null });
      }
      const m = url.pathname.match(/^\/api\/proposals\/([\w-]+)\/(approve|reject)$/);
      if (req.method === 'POST' && m) {
        const p = m[2] === 'approve' ? await engine.approve(m[1]) : engine.reject(m[1]);
        return send(res, 200, p);
      }
      send(res, 404, { error: 'Not found' });
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  });
}
