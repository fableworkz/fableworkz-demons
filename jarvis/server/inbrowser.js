// The browser inside Jarvis. Jarvis's own Chrome (or Edge) profile runs without a window of its own, and its page
// is shown live in a panel in the Jarvis app, with Jarvis's own address bar, back, forward and reload.
// Your clicks, scrolling and typing in that panel go straight to the page. Nothing you type is saved or logged.
// It talks to the browser through Chrome's built-in remote control (DevTools), which only listens on this computer.
// Same profile as before: your sign-ins stay, saving passwords and cards is off, downloads go to Downloads\Jarvis.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { findBrowser, urlFor } from './jbrowser.js';

// Ads and trackers slow pages down a lot on a slow PC, so Jarvis's browser skips them (BROWSER_BLOCK_ADS=off to allow).
export const BLOCKED = ['*doubleclick.net*', '*googlesyndication.com*', '*googleadservices.com*', '*adservice.google.*', '*google-analytics.com*',
  '*googletagmanager.com*', '*amazon-adsystem.com*', '*adnxs.com*', '*taboola.com*', '*outbrain.com*', '*criteo.*', '*scorecardresearch.com*',
  '*hotjar.com*', '*quantserve.com*', '*moatads.com*', '*pubmatic.com*', '*rubiconproject.com*', '*openx.net*', '*casalemedia.com*', '*adsrvr.org*'];
// Chrome switches that keep it light: no extensions, no background updates, no translate or casting.
export const LIGHT_FLAGS = ['--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
  '--disable-features=Translate,OptimizationHints,MediaRouter,AutofillServerCommunication,InterestFeedContentSuggestions', '--no-pings', '--mute-audio'];

export function okUrl(u) {
  try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
}
// What you type in the address bar: an address, or words to search for.
export function typedToUrl(t) {
  const s = String(t || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return okUrl(s);
  if (/^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(s)) return okUrl('https://' + s);
  return urlFor(s, true);
}

export function inBrowser({ root, home = os.homedir(), env = process.env, platform = os.platform(), spawnFn = spawn, WS = globalThis.WebSocket, fetchFn = globalThis.fetch, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const profile = path.join(root, 'data', 'browser'), downloads = path.join(home, 'Downloads', 'Jarvis');
  let proc = null, ws = null, seq = 0, session = null, target = null, starting = null, mainFrame = null;
  const pending = new Map(), viewers = new Set();
  let state = { url: '', title: '', loading: false, ready: true, canBack: false, canForward: false }, lastFrame = null, lastFrameAt = 0, size = { w: 1280, h: 800 };
  let shotTimer = null, idleTimer = null, usedAt = Date.now(), workingNow = false;
  // How long things took, so you can ask "how long did that take".
  const times = { start: 0, load: 0, loadAt: 0 };
  let navAt = 0;
  const idleMin = Number(env.BROWSER_IDLE_MIN || 20);
  const quality = Number(env.BROWSER_QUALITY || 55); let frameGapMs = Number(env.BROWSER_FRAME_MS || 80);
  let casting = false;
  // The live picture only runs while the panel is open, so a job in the background costs no picture-making.
  async function cast(on) {
    if (!session || on === casting) return;
    casting = on;
    if (on) await send('Page.startScreencast', { format: 'jpeg', quality, maxWidth: size.w, maxHeight: size.h, everyNthFrame: 1 }).catch(() => {});
    else await send('Page.stopScreencast').catch(() => {});
  }

  const send = (method, params = {}, sid = session) => new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== 1) return reject(new Error('not connected'));
    const id = ++seq; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params }));
    const t = setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout')); } }, 15000);
    t.unref && t.unref();
  });
  const push = msg => { const line = `data: ${JSON.stringify(msg)}\n\n`; for (const v of viewers) { try { v.write(line); } catch { viewers.delete(v); } } };

  async function refreshHistory() {
    try { const h = await send('Page.getNavigationHistory'); state.canBack = h.currentIndex > 0; state.canForward = h.currentIndex < h.entries.length - 1; } catch {}
    push({ state });
  }
  async function attach(targetId) {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }, null);
    session = sessionId; target = targetId;
    await send('Page.enable');
    try { const t = await send('Page.getFrameTree'); mainFrame = t.frameTree && t.frameTree.frame && t.frameTree.frame.id; } catch { mainFrame = null; }
    if (env.BROWSER_BLOCK_ADS !== 'off') { await send('Network.enable').catch(() => {}); await send('Network.setBlockedURLs', { urls: BLOCKED }).catch(() => {}); }
    await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: false });
    casting = false; await cast(viewers.size > 0 || !lastFrame);
    await refreshHistory();
  }
  // If the live picture stalls (it can on a busy PC), take a plain screenshot now and then so the panel never sits empty.
  function startShots() {
    if (shotTimer) return;
    shotTimer = setInterval(async () => {
      if (!session || !viewers.size || Date.now() - lastFrameAt < 1500) return;
      try { const r = await send('Page.captureScreenshot', { format: 'jpeg', quality: Math.min(quality, 50) }); if (r.data) { lastFrame = r.data; lastFrameAt = Date.now(); push({ frame: r.data }); } } catch {}
    }, 900);
    shotTimer.unref && shotTimer.unref();
  }
  // Keeps the browser running for a while after you close the panel so it opens instantly next time, then quits to free memory.
  function touch() {
    usedAt = Date.now();
    clearTimeout(idleTimer);
    if (idleMin > 0) { idleTimer = setTimeout(() => { if (!viewers.size && Date.now() - usedAt >= idleMin * 60000) quit(); else touch(); }, idleMin * 60000); idleTimer.unref && idleTimer.unref(); }
  }
  function quit() {
    clearInterval(shotTimer); shotTimer = null; clearTimeout(idleTimer);
    try { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ id: ++seq, method: 'Browser.close' })); } catch {} // also closes one left over from last time
    try { if (ws) ws.close(); } catch {}
    try { if (proc) proc.kill(); } catch {}
    proc = null; ws = null; session = null; lastFrame = null;
  }
  const isMain = id => !mainFrame || id === mainFrame;
  function onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); return m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result || {}); }
    if (m.method === 'Page.screencastFrame' && m.sessionId === session) {
      lastFrame = m.params.data; lastFrameAt = Date.now();
      push({ frame: m.params.data });
      // Chrome sends the next picture only after this answer, so waiting a moment caps it at about 12 a second: plenty to watch, much less work for a slow PC.
      const sid = m.params.sessionId, t = setTimeout(() => send('Page.screencastFrameAck', { sessionId: sid }).catch(() => {}), frameGapMs); t.unref && t.unref();
    } else if (m.method === 'Target.targetInfoChanged' && m.params.targetInfo.targetId === target) {
      state.url = m.params.targetInfo.url; state.title = m.params.targetInfo.title; push({ state });
    } else if (m.method === 'Target.targetCreated' && m.params.targetInfo.type === 'page' && m.params.targetInfo.openerId === target) {
      attach(m.params.targetInfo.targetId).catch(() => {}); // a link that opens a new tab shows here instead
    } else if (m.method === 'Page.frameStartedLoading' && m.sessionId === session && isMain(m.params.frameId)) { state.loading = true; state.ready = false; push({ state }); }
    else if (m.method === 'Page.domContentEventFired' && m.sessionId === session) { state.ready = true; if (navAt) { times.load = Date.now() - navAt; times.loadAt = Date.now(); navAt = 0; } }
    else if (m.method === 'Page.frameStoppedLoading' && m.sessionId === session && isMain(m.params.frameId)) { state.loading = false; state.ready = true; if (navAt) { times.load = Date.now() - navAt; times.loadAt = Date.now(); navAt = 0; } refreshHistory(); }
  }

  async function start() {
    if (ws && ws.readyState === 1) { touch(); return true; }
    if (starting) return starting;
    starting = (async () => {
      const exe = findBrowser({ env });
      if (!exe || !WS) return false;
      const t0 = Date.now();
      push({ status: 'Starting browser' });
      try { fs.mkdirSync(downloads, { recursive: true }); } catch {}
      const portFile = path.join(profile, 'DevToolsActivePort');
      // A browser left over from last time (Jarvis closed without tidying up) still holds the profile, and a new one
      // would quietly hand off to it and exit. So if it's still answering, use it instead of starting another.
      let info = null;
      try {
        const [port, p] = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
        if (port && fetchFn) { const r = await Promise.race([fetchFn(`http://127.0.0.1:${Number(port)}/json/version`), wait(1500).then(() => null)]); if (r && r.ok) info = { port: Number(port), p, reused: true }; }
      } catch {}
      if (!info) try { fs.unlinkSync(portFile); } catch {}
      if (!info) proc = spawnFn(exe, [`--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
        '--no-first-run', '--no-default-browser-check', '--disable-sync', ...LIGHT_FLAGS, `--window-size=${size.w},${size.h}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
      if (proc && proc.on) proc.on('exit', () => { proc = null; ws = null; session = null; push({ state: { ...state, closed: true } }); });
      for (let i = 0; i < 150 && !info; i++) { await wait(200); try { const [port, p] = fs.readFileSync(portFile, 'utf8').split(/\r?\n/); if (port) info = { port, p }; } catch {} }
      if (!info) { push({ status: "My browser didn't start. Your PC may be too busy: try again in a moment." }); try { proc && proc.kill(); } catch {} return false; }
      ws = new WS(`ws://127.0.0.1:${info.port}${info.p}`);
      await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; setTimeout(reject, 8000); });
      ws.onmessage = e => onMessage(typeof e.data === 'string' ? e.data : String(e.data));
      ws.onclose = () => { ws = null; session = null; };
      await send('Target.setDiscoverTargets', { discover: true }, null);
      await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: false }, null).catch(() => {});
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, null);
      await attach(targetId);
      startShots(); touch();
      times.start = Date.now() - t0;
      return true;
    })().catch(() => false).finally(() => { starting = null; });
    return starting;
  }

  const KEYS = { Enter: 13, Backspace: 8, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34, ' ': 32 };
  return {
    async open(url) {
      const u = okUrl(url); if (!u) return { say: "I can't open that page." };
      if (platform !== 'win32' && !env.JARVIS_BROWSER) return { say: 'My browser only works on Windows.' };
      if (!(await start())) return { say: "I couldn't start my browser. Make sure Chrome or Edge is installed, and close any window of my browser that's still open." };
      push({ status: 'Loading page' });
      navAt = Date.now();
      await send('Page.navigate', { url: u });
      state.url = u; state.loading = true; state.ready = false; push({ state, open: true });
      const host = new URL(u).hostname;
      return { say: `Here's ${host.replace(/^www\./, '')}.`, inapp: true, host };
    },
    async nav(action, value) {
      if (!(await start())) return { ok: false };
      if (action === 'go') { const u = typedToUrl(value); if (!u) return { ok: false }; navAt = Date.now(); await send('Page.navigate', { url: u }); }
      else if (action === 'reload') await send('Page.reload');
      else if (action === 'back' || action === 'forward') {
        const h = await send('Page.getNavigationHistory'), i = h.currentIndex + (action === 'back' ? -1 : 1);
        if (h.entries[i]) await send('Page.navigateToHistoryEntry', { entryId: h.entries[i].id });
      }
      return { ok: true };
    },
    // Clicks, scrolling and typing from the panel. Coordinates are in the page's own pixels.
    async input(e) {
      if (!session) return { ok: false };
      usedAt = Date.now();
      const n = v => Math.max(0, Math.min(5000, Number(v) || 0));
      if (e.type === 'mouse') {
        const type = { down: 'mousePressed', up: 'mouseReleased', move: 'mouseMoved', wheel: 'mouseWheel' }[e.event];
        if (!type) return { ok: false };
        await send('Input.dispatchMouseEvent', { type, x: n(e.x), y: n(e.y), button: type === 'mouseMoved' && !e.held ? 'none' : (e.button === 2 ? 'right' : 'left'), clickCount: e.event === 'move' || e.event === 'wheel' ? 0 : Math.min(3, Number(e.clicks) || 1), deltaX: Number(e.dx) || 0, deltaY: Number(e.dy) || 0 });
      } else if (e.type === 'key') {
        const key = String(e.key || '').slice(0, 20), mods = (e.alt ? 1 : 0) | (e.ctrl ? 2 : 0) | (e.meta ? 4 : 0) | (e.shift ? 8 : 0);
        const code = KEYS[key] || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
        const text = key.length === 1 && !e.ctrl && !e.meta ? key : key === 'Enter' ? '\r' : '';
        await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, code: String(e.code || '').slice(0, 30), windowsVirtualKeyCode: code, modifiers: mods, text });
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: String(e.code || '').slice(0, 30), windowsVirtualKeyCode: code, modifiers: mods });
      } else if (e.type === 'text') await send('Input.insertText', { text: String(e.text || '').slice(0, 2000) });
      return { ok: true };
    },
    async resize(w, h) {
      size = { w: Math.max(320, Math.min(2560, Math.round(w) || 1280)), h: Math.max(240, Math.min(1600, Math.round(h) || 800)) };
      if (!session) return;
      await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: false }).catch(() => {});
      if (casting) { casting = false; await send('Page.stopScreencast').catch(() => {}); await cast(true); }
    },
    // The live picture for the panel (Server-Sent Events).
    watch(res) {
      viewers.add(res); cast(true);
      res.on && res.on('close', () => { viewers.delete(res); if (!viewers.size) cast(false); });
      res.write(`data: ${JSON.stringify({ state, frame: lastFrame })}\n\n`);
    },
    // Closing the panel parks the browser on a blank page and keeps it running for a while, so it opens instantly next time.
    async close() {
      if (workingNow) return; // Jarvis is in the middle of a job: closing the panel only hides it, the job keeps going
      if (session) { await send('Page.navigate', { url: 'about:blank' }).catch(() => {}); lastFrame = null; touch(); }
      push({ state: { ...state, closed: true } });
    },
    // Quits the browser for real, to free memory.
    async quit() { if (workingNow) return false; quit(); push({ state: { ...state, closed: true } }); },
    // Performance mode: the live picture of Jarvis's browser updates about 3 times a second instead of 12.
    setLite(on) { frameGapMs = on ? 300 : Number(env.BROWSER_FRAME_MS || 80); },
    // Starts the browser in the background so the first "open your browser" is quick.
    async warm() { if (platform !== 'win32' && !env.JARVIS_BROWSER) return false; return start(); },
    timings: () => ({ ...times }),
    // ---- For Jarvis working in the page itself (agent.js). Its cursor is drawn in the panel so you can watch. ----
    async elements() {
      if (!session) return [];
      const r = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
        const out = [], seen = new Set(); let i = 0;
        for (const el of document.querySelectorAll('a[href],button,input,textarea,select,[role=button],[role=link],[contenteditable=true]')) {
          const b = el.getBoundingClientRect(); if (b.width < 4 || b.height < 4 || b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) continue;
          const st = getComputedStyle(el); if (st.visibility === 'hidden' || st.display === 'none') continue;
          const text = (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || el.name || '').trim().replace(/\\s+/g, ' ').slice(0, 80);
          const key = text + '|' + Math.round(b.left) + '|' + Math.round(b.top); if (seen.has(key)) continue; seen.add(key);
          el.setAttribute('data-jarvis-i', String(i));
          const ac = (el.getAttribute('autocomplete') || '') + ' ' + (el.name || '') + ' ' + (el.id || '');
          out.push({ i: i++, tag: el.tagName.toLowerCase(), type: (el.type || '').toLowerCase(), text, href: el.href ? String(el.href).slice(0, 200) : '',
            x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2), secret: el.type === 'password' || /cc-|card|cvv|cvc|ssn|security.?code|iban|routing|account.?num/i.test(ac),
            field: /^(input|textarea|select)$/.test(el.tagName.toLowerCase()) || el.isContentEditable });
          if (out.length >= 70) break;
        }
        return out;
      })()` });
      return (r.result && r.result.value) || [];
    },
    async pageText() {
      if (!session) return '';
      const r = await send('Runtime.evaluate', { returnByValue: true, expression: '(document.title + "\\n" + (document.body ? document.body.innerText : "")).replace(/\\n{3,}/g, "\\n\\n").slice(0, 7000)' });
      return (r.result && r.result.value) || '';
    },
    // ---- For the gig desk's "Approve and send" (gigs.js) ----
    // The best box on the page to write a message in (a textarea or a rich text box, also inside page widgets), scrolled
    // into view. Search, email, name, password and code boxes are never picked.
    async messageBox() {
      if (!session) return null;
      const r = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
        const boxes = [], visit = root => root.querySelectorAll('*').forEach(el => { if (el.shadowRoot) visit(el.shadowRoot); if (el.matches('textarea,[contenteditable]:not([contenteditable=false]),[role=textbox]')) boxes.push(el); });
        visit(document);
        const label = el => [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('name'), el.id, el.getAttribute('data-placeholder')].filter(Boolean).join(' ').toLowerCase();
        let best = null, bestScore = 0;
        for (const el of boxes) {
          if (el.disabled || el.readOnly || (el.parentElement && el.parentElement.closest('[contenteditable]:not([contenteditable=false])'))) continue; // the outer rich text box, not a line inside it
          const l = label(el); if (/search|find|filter|email|e-mail|name|password|code|subject|title|url|link|phone|card/.test(l) && !/message|reply|comment|write/.test(l)) continue;
          const st = getComputedStyle(el); if (st.visibility === 'hidden' || st.display === 'none') continue;
          const b = el.getBoundingClientRect(); if (b.width < 60 || b.height < 16) continue;
          const score = b.width * Math.min(b.height, 200) * (/message|reply|comment|write|proposal|cover|pitch|chat|describe|tell|respond/.test(l) ? 3 : 1);
          if (score > bestScore) { best = el; bestScore = score; }
        }
        if (!best) return null;
        best.scrollIntoView({ block: 'center' });
        const b = best.getBoundingClientRect();
        return { x: Math.round(b.left + Math.min(b.width / 2, 120)), y: Math.round(b.top + Math.min(b.height / 2, 20)), label: label(best).slice(0, 60), filled: String(best.value || best.innerText || '').trim().length };
      })()` });
      return (r.result && r.result.value) || null;
    },
    // Is this text in a writing box on the page? (Before Send: our pitch is there. After Send: it's gone from the box.)
    async boxHas(text) {
      if (!session) return false;
      const t = JSON.stringify(String(text || '').replace(/\s+/g, ' ').trim().slice(0, 40));
      const r = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => { let hit = false; const visit = root => root.querySelectorAll('*').forEach(el => { if (el.shadowRoot) visit(el.shadowRoot); if (!hit && el.matches('textarea,[contenteditable]:not([contenteditable=false]),[role=textbox]') && String(el.value || el.innerText || '').replace(/\\s+/g, ' ').includes(${t})) hit = true; }); visit(document); return hit; })()` });
      return !!(r.result && r.result.value);
    },
    // The Send button that belongs to the box Jarvis just typed in: in the same form or close below or beside it.
    // Only a plain Send, Reply, Comment, Post or Submit button; never one about paying, buying, signing up or agreeing.
    async sendButton() {
      if (!session) return null;
      const r = await send('Runtime.evaluate', { returnByValue: true, expression: `(() => {
        const active = (() => { let a = document.activeElement; while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement; return a; })();
        if (!active) return null;
        const ab = active.getBoundingClientRect(), btns = [];
        const visit = root => root.querySelectorAll('*').forEach(el => { if (el.shadowRoot) visit(el.shadowRoot); if (el.matches('button,[role=button],input[type=submit]')) btns.push(el); });
        visit(document);
        let best = null, bestD = 1e9;
        for (const el of btns) {
          const t = String(el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || '').trim().replace(/\\s+/g, ' ').toLowerCase();
          if (!/^(send|send message|send reply|reply|post reply|comment|post comment|post|submit|send proposal|message)$/.test(t)) continue;
          if (el.disabled) continue;
          const b = el.getBoundingClientRect(); if (b.width < 4 || b.height < 4) continue;
          const sameForm = active.form && el.form === active.form || (active.closest('form') && active.closest('form').contains(el));
          const d = Math.hypot((b.left + b.width / 2) - (ab.left + ab.width / 2), Math.max(0, b.top - ab.bottom, ab.top - b.bottom));
          if (!sameForm && (d > 420 || b.top < ab.top - 60)) continue;
          if ((sameForm ? d - 1000 : d) < bestD) { best = el; bestD = sameForm ? d - 1000 : d; }
        }
        if (!best) return null;
        const b = best.getBoundingClientRect();
        return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2), text: String(best.innerText || best.value || best.getAttribute('aria-label') || '').trim().slice(0, 30) };
      })()` });
      return (r.result && r.result.value) || null;
    },
    // Moves Jarvis's cursor (drawn in the panel), then clicks or types where it is.
    async cursor(x, y, action = 'move') { push({ cursor: { x, y, action } }); await wait(action === 'move' ? 180 : 80); },
    async clickAt(x, y) {
      await this.cursor(x, y, 'move');
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      await this.cursor(x, y, 'click');
      await this.settle(4000);
    },
    async typeText(text) { push({ cursor: { action: 'type' } }); await send('Input.insertText', { text: String(text).slice(0, 4000) }); await wait(100); },
    async scrollBy(dy, x = size.w / 2, y = size.h / 2) { await this.cursor(x, y, 'move'); await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy }); await wait(200); },
    async go(u) { const v = okUrl(u); if (!v) return false; navAt = Date.now(); await send('Page.navigate', { url: v }); await this.settle(); return true; },
    // Waits until the page's text is there (not every picture and ad), up to 6 seconds, instead of a fixed pause.
    async settle(max = 6000) { const t = Date.now(); await wait(150); while (!state.ready && state.loading && Date.now() - t < max) await wait(150); },
    async back() { return this.nav('back'); },
    working(on, label = '') { workingNow = !!on; if (on) usedAt = Date.now(); push({ working: on ? (label || true) : false }); },
    busy: () => workingNow,
    running: () => !!(ws && ws.readyState === 1),
    state: () => state,
  };
}
