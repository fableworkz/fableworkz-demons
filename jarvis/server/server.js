// Local Jarvis trading server. Run from the jarvis folder: node server/server.js
// Listens on 127.0.0.1 only: the approve endpoint places orders, so it must not be reachable from other machines.
import os from 'node:os';
import { createApp } from './app.js';
import { projectsManager } from './projects.js';
import { breakdownManager } from './breakdowns.js';
import { displayWatch } from './displays.js';
import { loadGuard } from './load.js';
import { perfMode } from './perf.js';
import { freeModel } from './freemodel.js';
import { gigDesk } from './gigs.js';
import { earningsDesk } from './earnings.js';
import { researchDesk } from './research.js';
import { advise } from './analysts.js';
import { progress } from './progress.js';
import { warmup } from './warmup.js';
import { alpaca } from './broker.js';
import { Engine, initialState } from './engine.js';
import { root, loadEnv, makeCfg, loadState, saveState as save } from './config.js';
import { lightController } from './lights.js';
import { hardware, recommend } from './modelpick.js';
import { chatBrain } from './chat.js';
import { claudeFallback } from './claude.js';
import { notesStore } from './memory.js';
import { spotify } from './spotify.js';
import { computerControl } from './computer.js';
import { desktopControl } from './desktop.js';
import { winMedia } from './winmedia.js';
import { wishList } from './wishlist.js';
import { jarvisBrowser } from './jbrowser.js';
import { opportunities } from './opportunities.js';
import { inBrowser } from './inbrowser.js';
import { agentRunner } from './agent.js';
import { moneyWork } from './moneywork.js';
import { parseMusic } from './spotify.js';
import { lyricsSource } from './lyrics.js';
import { youtube } from './youtube.js';
import { analystWatch } from './analysts.js';
import { chesscom } from './chesscom.js';
import { calendar as makeCalendar } from './calendar.js';
import { gmail as makeGmail } from './gmail.js';
import { routines as makeRoutines } from './routines.js';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { ambient as ambientLights } from './ambient.js';

const env = loadEnv();
// Only one Jarvis at a time: a second copy doubles the Bluetooth, the AI model and the music player, and slows the whole computer.
try {
  const r = await fetch(`http://127.0.0.1:${env.PORT || 8787}/api/state`, { signal: AbortSignal.timeout(1500) });
  if (r.ok) { console.log(`Jarvis is already running in another window (http://127.0.0.1:${env.PORT || 8787}). Close this window and use that one.`); process.exit(2); }
} catch { /* nothing is running: carry on */ }
const cfg = makeCfg(env);
const live = env.ALPACA_LIVE === 'true';
const state = loadState(() => initialState(cfg, Date.now()));

const broker = alpaca({ keyId: env.ALPACA_KEY_ID, secret: env.ALPACA_SECRET, live });
const analysts = analystWatch({ broker, env, symbols: cfg.symbols });
const load = loadGuard().start(); // background work waits while this PC is busy (see load.js)
let perf = null; // performance mode (see perf.js), set up below once the parts it touches exist
const engine = new Engine({ broker, cfg, state, save, analysts, busy: () => load.busy() });
engine.practiceEvery = () => (perf && perf.on() ? 3 : 1);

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

let running = false, tickErr = null;
async function loop() {
  if (running) return;
  running = true;
  try { await engine.tick(); engine.offline = false; if (tickErr) { console.log('Trading service: back online.'); tickErr = null; } }
  catch (e) {
    // When the internet or the trading service drops, say so once in plain words (and again every 10 minutes), not every few seconds.
    const offline = /fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|timeout/i.test(`${e.message} ${e.cause && e.cause.code || ''}`);
    engine.offline = offline;
    const msg = offline ? "Can't reach the trading service right now (is the internet down?). I'll keep trying." : `Trading hit a problem: ${e.message}`;
    if (!tickErr || tickErr.msg !== msg || Date.now() - tickErr.at > 10 * 60 * 1000) { engine.note(msg); console.error(msg); if (!offline) console.error(e); tickErr = { msg, at: Date.now() }; }
  }
  running = false;
}
loop();
setInterval(loop, cfg.tickMs);

const port = Number(env.PORT || 8787);
const hw = await hardware(), rec = recommend(hw);
// The free AI model only loads when it's allowed to (see freemodel.js): on a PC with 12 GB or less, only when Claude can't answer.
const free = freeModel({ root, env });
const brain = chatBrain({ env, prefer: rec.model, ctx: Number(env.OLLAMA_CTX) || rec.ctx, mode: free.mode }), claude = claudeFallback({ env, chatFile: path.join(root, 'data', 'claude-chat.json') });
// Opens the Spotify app quietly (minimised) when music is asked for and nothing is playing anywhere. Windows only.
function launchSpotify() {
  if (process.platform !== 'win32') return false;
  try {
    const exe = path.join(process.env.APPDATA || '', 'Spotify', 'Spotify.exe');
    const p = fs.existsSync(exe) ? spawn(exe, ['--minimized'], { detached: true, stdio: 'ignore', windowsHide: true })
      : spawn('explorer.exe', ['spotify:'], { detached: true, stdio: 'ignore' }); // the Microsoft Store version
    p.on('error', () => {}); p.unref();
    return true;
  } catch { return false; }
}
const music = spotify({ env, file: path.join(root, 'data', 'spotify.json'), port, launchApp: env.SPOTIFY_OPEN_APP === 'off' ? null : launchSpotify, media: winMedia({ root }) });
// A note you can write for Claude inside Jarvis (stays on this computer, never uploaded or changed by updates).
try {
  const about = path.join(root, 'data', 'about-me.md');
  if (!fs.existsSync(about)) { fs.mkdirSync(path.dirname(about), { recursive: true }); fs.writeFileSync(about, '# About me, for Claude inside Jarvis\n# Write anything you want Claude to know when you talk to it in Jarvis: your name, what you are working on,\n# how you like answers. Lines starting with # are ignored. This file stays on your computer.\n\n'); }
} catch {}
const lights = lightController({ root, env });
const calendar = makeCalendar({ file: path.join(root, 'data', 'calendar.json') });
// Gmail is off for now (Sahand chose to skip the setup). The code stays; JARVIS_GMAIL=1 in .env turns the server side back on.
const gmail = env.JARVIS_GMAIL === '1' ? makeGmail({ env, file: path.join(root, 'data', 'google.json'), port }) : null;
const routines = makeRoutines({ file: path.join(root, 'data', 'routines.json'), lights, music, engine, broker, symbols: cfg.symbols, analysts, calendar, gmail });
setInterval(() => routines.tick().catch(e => console.error('Routines:', e.message)), 20000);
const notes = notesStore({ file: path.join(root, 'data', 'notes.json') });
const desktop = desktopControl({ env, root });
const inb = /^window$/i.test(env.BROWSER_MODE || '') ? null : inBrowser({ root, env });
const jbrowser = jarvisBrowser({ root, env, focus: dir => desktop.focusProfile(dir), inapp: inb });
jbrowser.startWatch();
const opps = opportunities({ root, claude, jbrowser, env });
// Short on memory: let go of the free AI model and the kept-open Claude session while they're not in use. Both start
// again by themselves on the next question (a few seconds slower).
setInterval(() => { if (load.memFree() < 15) { brain.unload().catch(() => {}); if (!claude.off()) claude.stop(); } }, 60000).unref();
setInterval(() => { if (!load.busy() && !(perf && perf.on()) && !claude.chattedWithin(10 * 60000)) opps.tick() /* the money hunt gives way while you're chatting */.catch(e => console.error('Money ideas:', e.message)); }, 5 * 60000); // the hunt itself paces to about one idea every 30 minutes
setTimeout(() => opps.tick().catch(() => {}), 3 * 60000);
const agent = inb ? agentRunner({ inb, claude, env }) : null;
process.on('exit', () => { if (inb) inb.quit(); }); // don't leave Jarvis's browser running after Jarvis closes
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(0)); // Ctrl+C or closing the window: tidy up first
const money = moneyWork({ root, claude, agent, opps, env });
// The gig team (see gigs.js) is switched off: gig sites flagged it as a bot, so it doesn't run or use your Claude plan.
// GIGS=on in .env brings it back.
const gigs = !/^on$/i.test(env.GIGS || '') ? null : gigDesk({ root, claude, inb, agent, env, busy: () => load.busy() || (perf && perf.on()),
  about: () => { try { return fs.readFileSync(path.join(root, 'data', 'about-me.md'), 'utf8').replace(/^#.*$/gm, '').trim().slice(0, 2000); } catch { return ''; } } });
if (gigs) {
  setInterval(() => gigs.tick().catch(e => console.error('Gig team:', e.message)), 5 * 60000);
  setTimeout(() => gigs.tick().catch(() => {}), 4 * 60000);
}
engine.onAlert = a => { routines.stockFlash(a.up).catch(() => {}); }; // price alerts pulse the lights green or red for a second
// Earnings warnings (see earnings.js): dates once a day, and a heads-up a few days before and on the day.
const nameOf = sym => { const v = analysts.view(sym); return (v && v.name) || sym; };
const earnings = earningsDesk({ root, claude, env, symbols: () => [...cfg.symbols, ...(state.watchlist || [])], nameOf });
async function earningsTick() { try { await earnings.refresh(); for (const n of earnings.nudges()) engine.update('earnings', n.text, { sym: n.sym, name: n.name }); } catch {} }
setInterval(earningsTick, 30 * 60000); setTimeout(earningsTick, 2 * 60000);
// Research reports on demand (see research.js).
const research = researchDesk({ root, claude, env, readOf: sym => { const v = analysts.view(sym); return v ? advise(v) : ''; },
  earningsOf: sym => { const e = earnings.upcoming(45).find(x => x.sym === sym); return e ? `next report ${e.date}${e.when ? `, ${e.when}` : ''}` : ''; },
  onDone: r => engine.update('research', r.text, { sym: r.sym, name: r.name, ok: r.ok }) });
// The room follows the time of day, and Jarvis welcomes you back (see ambient.js).
const ambient = ambientLights({ root, lights, env, extras: async () => {
  const out = [], waiting = opps.open().length, ready = money.list().filter(p => p.status === 'ready').length;
  if (waiting) out.push(`${waiting === 1 ? 'One money idea is' : `${waiting} money ideas are`} waiting for you.`);
  if (ready) out.push(`${ready === 1 ? 'A money project plan is' : `${ready} money project plans are`} ready.`);
  const lb = engine.summary().leaderboard || [];
  if (lb.length) { const avg = lb.reduce((a, r) => a + (r.returnPct || 0), 0) / lb.length; out.push(Math.abs(avg) < 0.05 ? 'The practice bots are about even so far.' : `The practice bots are ${avg >= 0 ? 'up' : 'down'} ${Math.abs(avg).toFixed(1)} percent on average.`); }
  return out;
} });
setInterval(() => ambient.tick().catch(() => {}), 5 * 60000);
// What the morning brief says is waiting for you: money ideas, finished plans, and Claude Code work that finished since last night.
routines.setWaiting(async () => {
  const out = [], waiting = opps.open().length, ready = money.list().filter(p => p.status === 'ready').length;
  if (waiting) out.push(`${waiting === 1 ? 'One money idea is' : `${waiting} money ideas are`} waiting for you.`);
  if (ready) out.push(`${ready === 1 ? 'A money project plan is' : `${ready} money project plans are`} ready.`);
  const done = (engine.summary().updates || []).filter(u => u.kind === 'project' && Date.now() - u.t < 16 * 3600000).length;
  if (done) out.push(`${done === 1 ? 'One Claude Code job' : `${done} Claude Code jobs`} finished since last night.`);
  { const e = earnings.line(); if (e) out.push(e); }
  if (gigs) out.push(...gigs.waiting(), `Gig money so far: $${gigs.total()} of your $${gigs.view().goal} goal.`);
  return out;
});
desktop.music = async step => { const m = parseMusic(step); return m ? await music.act(m) : ''; }; // "play" steps in your modes
const wish = wishList({ root, claude, desktop, hw, env });
// Your Claude Code projects. When a task you said yes to finishes, it shows up (and is read out) like the other updates.
perf = perfMode({ root, onChange: on => { if (on) brain.unload().catch(() => {}); if (inb && inb.setLite) inb.setLite(on); } });
if (perf.on() && inb && inb.setLite) inb.setLite(true);
const breakdowns = breakdownManager({ env, progress, onDone: r => { engine.update('project', r.say, { project: r.project, ok: r.ok }); save(state); } });
const projects = projectsManager({ env, progress, root, onDone: r => { engine.update('project', r.say, { project: r.project, ok: r.ok }); save(state); } });
setInterval(() => { if (!(perf && perf.on())) wish.tick().catch(e => console.error('Wish list:', e.message)); }, 10 * 60000); // once a day; a busy PC no longer holds it up
setTimeout(() => wish.tick().catch(() => {}), 60000);
createApp({ engine, root, hw, rec, lights, routines, analysts, chess: null /* Chess.com app retired for the Chess app; chesscom.js stays for later */, calendar, gmail, youtube: youtube({ env }), brain, claude, notes, music, computer: computerControl({ desktop }), desktop, wish, jbrowser, opps, inb, agent, money, ambient, projects, breakdowns, displays: displayWatch(), load, perf, free, gigs, earnings, research, lyrics: lyricsSource(), onUpdate: env.JARVIS_SUPERVISED === '1' ? () => process.exit(3) : null }).on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`Something else is already using port ${port}, most likely another Jarvis window. Close the other one, then run npm start again.`); process.exit(2); }
  throw e;
}).listen(port, '127.0.0.1', async () => {
  console.log(`Jarvis on http://127.0.0.1:${port}  (${live ? 'LIVE MONEY' : 'paper account'}, tracking ${cfg.symbols.join(', ')})`);
  const smallPc = (free.mode() !== 'on' || perf.on()) && !/^local$/i.test(env.CHAT_BRAIN || '');
  if (free.mode() === 'off') console.log('Free AI model: off, so it takes no memory. Say "free model as backup" to use it when Claude can\'t answer.');
  else if (await brain.available() && smallPc && !claude.off()) { brain.unload(true).catch(() => {}); /* in case an older Jarvis left it loaded */ console.log(`Free AI model: backup only (${brain.model()}). It loads only when Claude can't answer and lets go of its memory right after. Say "turn off the free model" to never use it.`); }
  else if (await brain.available()) {
    console.log(`Free AI model: on (${brain.model()}), getting it ready...`);
    brain.warm().then(ok => console.log(ok ? 'Free AI model: ready' : 'Free AI model: slow to start, it will load on the first question'));
  } else console.log('Free AI model: not installed (optional, see README)');
  console.log(music.ready() ? 'Spotify: connected' : music.configured() ? `Spotify: click Connect Spotify on the page to sign in` : 'Spotify: not set up (optional, see README)');
  console.log(claude.off() ? 'Claude backup: turned off' : await claude.check() ? 'Claude backup: ready (uses your Claude plan, last resort only)' : 'Claude backup: Claude Code not found (optional)');
  if (!claude.off() && await claude.check()) claude.warm();
  // Start Jarvis's browser quietly in the background, so "open your browser" is quick. BROWSER_WARM=off to skip.
  if (inb && !/^off$/i.test(env.BROWSER_WARM || '')) setTimeout(() => inb.warm().then(ok => console.log(ok ? "Jarvis's browser: ready" : "Jarvis's browser: not started (Chrome or Edge not found)")).catch(() => {}), 20000); // open the quick session now, so the first question doesn't wait for Claude Code to start
});
