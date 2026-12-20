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

export function inBrowser({ root, home = os.homedir(), env = process.env, platform = os.platform(), spawnFn = spawn, WS = globalThis.WebSocket, wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const profile = path.join(root, 'data', 'browser'), downloads = path.join(home, 'Downloads', 'Jarvis');
  let proc = null, ws = null, seq = 0, session = null, target = null, starting = null;
  const pending = new Map(), viewers = new Set();
  let state = { url: '', title: '', loading: false, canBack: false, canForward: false }, lastFrame = null, size = { w: 1280, h: 800 };

  const send = (method, params = {}, sid = session) => new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== 1) return reject(new Error('not connected'));
    const id = ++seq; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sid ? { id, method, params, sessionId: sid } : { id, method, params }));
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error('timeout')); } }, 15000);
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
    await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: false });
    await send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: size.w, maxHeight: size.h, everyNthFrame: 1 });
    await refreshHistory();
  }
  function onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); return m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result || {}); }
    if (m.method === 'Page.screencastFrame' && m.sessionId === session) {
      lastFrame = m.params.data;
      push({ frame: m.params.data });
      send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
    } else if (m.method === 'Target.targetInfoChanged' && m.params.targetInfo.targetId === target) {
      state.url = m.params.targetInfo.url; state.title = m.params.targetInfo.title; push({ state });
    } else if (m.method === 'Target.targetCreated' && m.params.targetInfo.type === 'page' && m.params.targetInfo.openerId === target) {
      attach(m.params.targetInfo.targetId).catch(() => {}); // a link that opens a new tab shows here instead
    } else if (m.method === 'Page.frameStartedLoading' && m.sessionId === session) { state.loading = true; push({ state }); }
    else if (m.method === 'Page.frameStoppedLoading' && m.sessionId === session) { state.loading = false; refreshHistory(); }
  }

  async function start() {
    if (ws && ws.readyState === 1) return true;
    if (starting) return starting;
    starting = (async () => {
      const exe = findBrowser({ env });
      if (!exe || !WS) return false;
      try { fs.mkdirSync(downloads, { recursive: true }); } catch {}
      const portFile = path.join(profile, 'DevToolsActivePort');
      try { fs.unlinkSync(portFile); } catch {}
      proc = spawnFn(exe, [`--user-data-dir=${profile}`, '--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
        '--no-first-run', '--no-default-browser-check', '--disable-sync', `--window-size=${size.w},${size.h}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
      proc.on && proc.on('exit', () => { proc = null; ws = null; session = null; push({ state: { ...state, closed: true } }); });
      let info = null;
      for (let i = 0; i < 50 && !info; i++) { await wait(200); try { const [port, p] = fs.readFileSync(portFile, 'utf8').split(/\r?\n/); if (port) info = { port, p }; } catch {} }
      if (!info) return false;
      ws = new WS(`ws://127.0.0.1:${info.port}${info.p}`);
      await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; setTimeout(reject, 8000); });
      ws.onmessage = e => onMessage(typeof e.data === 'string' ? e.data : String(e.data));
      ws.onclose = () => { ws = null; session = null; };
      await send('Target.setDiscoverTargets', { discover: true }, null);
      await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: false }, null).catch(() => {});
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, null);
      await attach(targetId);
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
      await send('Page.navigate', { url: u });
      state.url = u; state.loading = true; push({ state, open: true });
      await this.settle();
      const host = new URL(u).hostname;
      return { say: `Here's ${host.replace(/^www\./, '')}.`, inapp: true, host };
    },
    async nav(action, value) {
      if (!(await start())) return { ok: false };
      if (action === 'go') { const u = typedToUrl(value); if (!u) return { ok: false }; await send('Page.navigate', { url: u }); }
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
      await send('Page.stopScreencast').catch(() => {});
      await send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: size.w, maxHeight: size.h, everyNthFrame: 1 }).catch(() => {});
    },
    // The live picture for the panel (Server-Sent Events).
    watch(res) {
      viewers.add(res);
      res.on && res.on('close', () => viewers.delete(res));
      res.write(`data: ${JSON.stringify({ state, frame: lastFrame })}\n\n`);
    },
    async close() {
      try { if (ws) ws.close(); } catch {}
      try { if (proc) proc.kill(); } catch {}
      proc = null; ws = null; session = null; lastFrame = null;
      push({ state: { ...state, closed: true } });
    },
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
    // Moves Jarvis's cursor (drawn in the panel), then clicks or types where it is.
    async cursor(x, y, action = 'move') { push({ cursor: { x, y, action } }); await wait(action === 'move' ? 320 : 150); },
    async clickAt(x, y) {
      await this.cursor(x, y, 'move');
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', clickCount: 0 });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      await this.cursor(x, y, 'click');
      await this.settle(4000);
    },
    async typeText(text) { push({ cursor: { action: 'type' } }); await send('Input.insertText', { text: String(text).slice(0, 4000) }); await wait(200); },
    async scrollBy(dy, x = size.w / 2, y = size.h / 2) { await this.cursor(x, y, 'move'); await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy }); await wait(300); },
    async go(u) { const v = okUrl(u); if (!v) return false; await send('Page.navigate', { url: v }); await this.settle(); return true; },
    // Waits for the page to finish loading (up to 6 seconds), instead of a fixed pause.
    async settle(max = 6000) { const t = Date.now(); await wait(300); while (state.loading && Date.now() - t < max) await wait(200); },
    async back() { return this.nav('back'); },
    working(on, label = '') { push({ working: on ? (label || true) : false }); },
    running: () => !!(ws && ws.readyState === 1),
    state: () => state,
  };
}
