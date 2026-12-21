// Jarvis's own browser: Chrome (or Edge) with a separate profile that only Jarvis uses, kept in data/browser.
// It never touches your personal browser, its passwords or its cards. You sign in to sites there yourself once,
// and the browser remembers the sign-in like any browser does. Jarvis never types or stores passwords or card details.
// Its downloads go to Downloads\Jarvis. When a file lands there, Jarvis shows it in the corner; an installer only
// runs if you tap Install, and then Windows asks you too.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { SITES } from './computer.js';

const tidy = t => String(t).toLowerCase().replace(/[^\w\s'.:/-]/g, ' ').replace(/^\s*(hey |ok |okay )?jarvis\b/, ' ')
  .replace(/^\s*(can you|could you|please|would you)\s+/, ' ').replace(/\s+(please|for me)\s*$/, ' ').replace(/\s+/g, ' ').trim();
const YOURS = "(your|jarvis'?s?|the jarvis|your own)";

export function parseBrowser(text) {
  const t = tidy(text);
  let m;
  if (new RegExp(`^(pop out|pop|open) ${YOURS} browser( out| in a window| in its own window)$|^pop (it|the browser) out$`).test(t)) return { kind: 'popout' };
  if (/^(quit|shut down|turn off) (your |the |jarvis'?s? )?browser$/.test(t)) return { kind: 'quit' };
  if (/^(close|hide|exit) (your |the |jarvis'?s? )?browser$/.test(t)) return { kind: 'close' };
  if (new RegExp(`^(open|launch|start|show)( up)? ${YOURS} browser$`).test(t)) return { kind: 'open', target: null };
  if ((m = t.match(new RegExp(`^(sign|log) ?in(to| to| on)? (.+?)( in ${YOURS} browser)?$`))) && m[5]) return { kind: 'signin', target: m[3] };
  if ((m = t.match(new RegExp(`^(sign|log) ?in(to| to| on)? (.+?) (in|on|with) ${YOURS} browser$`)))) return { kind: 'signin', target: m[3] };
  if ((m = t.match(new RegExp(`^(open|go to|load|show|pull up|search|look up|find) (.+?) (in|on|with) ${YOURS} browser$`)))) return { kind: /^(search|look up|find)$/.test(m[1]) ? 'search' : 'open', target: m[2] };
  if (/^(what did (you|it) download|(show|list) (your|jarvis'?s?) downloads)$/.test(t)) return { kind: 'downloads' };
  return null;
}

export function urlFor(target, search = false) {
  const t = String(target || '').trim().replace(/^(the|my) /, '');
  if (!t) return 'https://www.google.com';
  if (!search && SITES[t]) return SITES[t];
  if (!search && /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/.test(t)) return `https://${t}`;
  if (!search && SITES[t.replace(/\.com$/, '')]) return SITES[t.replace(/\.com$/, '')];
  return `https://www.google.com/search?q=${encodeURIComponent(t)}`;
}

export function findBrowser({ env = process.env, exists = p => fs.existsSync(p) } = {}) {
  const pf = env.ProgramFiles || 'C:\\Program Files', pf86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', local = env.LOCALAPPDATA || '';
  const list = [env.JARVIS_BROWSER, path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    local && path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe')].filter(Boolean);
  return list.find(exists) || null;
}

const PARTIAL = /\.(crdownload|tmp|part|download)$|^~\$|^\.|^desktop\.ini$/i;
const INSTALLER = /\.(exe|msi|msix|appx)$/i;
// Scripts run when Windows opens them, so a downloaded one is only ever shown in its folder.
const SCRIPT = /\.(js|jse|mjs|cjs|vbs|vbe|wsf|wsh|ws|bat|cmd|ps1|psm1|psd1|hta|scr|com|pif|cpl|msc|reg|jar|py|pyw|sh|inf)$/i;

export function jarvisBrowser({ root, platform = os.platform(), home = os.homedir(), env = process.env, spawnFn = spawn, watch = fs.watch, now = () => Date.now(), focus = null, wait = ms => new Promise(r => setTimeout(r, ms)), inapp = null } = {}) {
  // inapp (inbrowser.js) shows pages in a panel inside Jarvis. Without it, or when you say "pop out", it opens as a window.
  const profile = path.join(root, 'data', 'browser'), downloads = path.join(home, 'Downloads', 'Jarvis');
  const events = [], files = new Map();
  let watcher = null;

  function ensureProfile() {
    try {
      fs.mkdirSync(downloads, { recursive: true });
      const prefs = path.join(profile, 'Default', 'Preferences');
      if (!fs.existsSync(prefs)) {
        fs.mkdirSync(path.dirname(prefs), { recursive: true });
        // Downloads go straight to Downloads\Jarvis. Saving passwords and cards in this profile is switched off.
        fs.writeFileSync(prefs, JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true }, savefile: { default_directory: downloads },
          credentials_enable_service: false, profile: { password_manager_enabled: false, name: 'Jarvis' }, autofill: { credit_card_enabled: false, profile_enabled: false } }));
      }
    } catch {}
  }
  function startWatch() {
    if (watcher) return;
    try {
      const seen = new Set(fs.existsSync(downloads) ? fs.readdirSync(downloads) : []);
      watcher = watch(downloads, (type, name) => {
        if (!name || PARTIAL.test(name) || seen.has(name)) return;
        setTimeout(() => { // wait until the browser has finished writing it
          const full = path.join(downloads, name);
          if (!fs.existsSync(full) || seen.has(name)) return;
          seen.add(name);
          const id = crypto.randomBytes(6).toString('hex');
          files.set(id, full);
          events.push({ id, name, installer: INSTALLER.test(name), at: now() });
          if (events.length > 30) events.shift();
        }, 1500);
      });
    } catch {}
  }
  function launch(url) {
    const exe = findBrowser({ env });
    if (!exe) return false;
    ensureProfile(); startWatch();
    try {
      const p = spawnFn(exe, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--new-window', '--start-maximized', url], { detached: true, stdio: 'ignore', windowsHide: false });
      if (p && p.unref) p.unref();
      // Bring it to the front, even when music or another app has the screen. Tries again if it's still starting.
      if (focus) (async () => { for (const ms of [1500, 2500, 4000]) { await wait(ms); try { if (await focus(profile)) break; } catch {} } })();
      return true;
    } catch { return false; }
  }

  return {
    parse: parseBrowser,
    async handle(text) {
      const a = parseBrowser(text);
      if (!a) return null;
      if (platform !== 'win32') return { say: 'My own browser only works on Windows.' };
      if (a.kind === 'downloads') {
        let list = []; try { list = fs.readdirSync(downloads).filter(n => !PARTIAL.test(n)); } catch {}
        if (!list.length) return { say: "I haven't downloaded anything yet. My downloads go to Downloads, in a Jarvis folder." };
        const items = list.slice(-8).reverse().map(n => { const id = crypto.randomBytes(6).toString('hex'); files.set(id, path.join(downloads, n)); return { id, name: n, where: '~/Downloads/Jarvis' }; });
        return { say: `I've downloaded ${list.length} file${list.length > 1 ? 's' : ''}. Here they are.`, results: { title: "Jarvis's downloads", items, source: 'browser' } };
      }
      const working = !!(inapp && inapp.busy && inapp.busy());
      if (a.kind === 'close') { if (inapp) await inapp.close(); return { say: working ? "Hidden. I'm still working in the background, and the bar at the bottom shows how far along I am. Say show your browser to watch." : 'Browser closed.', inappClose: true }; }
      if (working && (a.kind === 'quit' || a.kind === 'popout')) return { say: "I'm in the middle of a job in my browser. Say stop working first, or let me finish." };
      if (working && a.kind === 'open' && !a.target) return { say: "Here's what I'm working on.", inapp: true, host: '' };
      if (a.kind === 'quit') { if (inapp && inapp.quit) await inapp.quit(); return { say: "I've shut my browser down to free up memory. It'll take a few seconds longer to open next time.", inappClose: true }; }
      if (a.kind === 'popout') {
        const u = (inapp && inapp.state().url && /^https?:/.test(inapp.state().url)) ? inapp.state().url : 'https://www.google.com';
        if (inapp) await inapp.close();
        await wait(800);
        if (!launch(u)) return { say: "I can't find Chrome or Edge on this PC." };
        return { say: 'Opened in its own window.', inappClose: true };
      }
      const url = a.kind === 'open' && !a.target ? 'https://www.google.com' : urlFor(a.target, a.kind === 'search');
      if (inapp) {
        const r = await inapp.open(url);
        if (a.kind === 'signin' && r.inapp) r.say = `Here's ${a.target}. Sign in yourself in the panel once, and it will remember you. I never keep your password.`;
        return r;
      }
      if (!launch(url)) return { say: "I can't find Chrome or Edge on this PC." };
      const host = (url.match(/^https:\/\/([^/]+)/) || [])[1] || '';
      if (a.kind === 'signin') return { say: `I opened ${a.target} in my browser. Sign in yourself there once, and it will remember you. I never type or keep your password.`, browser: true, host };
      return { say: a.target ? `Opened ${a.target} in my browser.` : 'My browser is open. It keeps its own sign-ins, separate from yours.', browser: true, host };
    },
    // A page Jarvis read online. Only https addresses.
    async openUrl(u) {
      if (!/^https:\/\/[^\s]+$/.test(String(u))) return { say: "I can't open that page." };
      if (inapp) return inapp.open(u);
      if (platform !== 'win32') return { say: 'My own browser only works on Windows.' };
      if (!launch(u)) return { say: "I can't find Chrome or Edge on this PC." };
      const host = u.match(/^https:\/\/([^/]+)/)[1];
      return { say: `Here's the page from ${host.replace(/^www\./, '')}.`, browser: true, host };
    },
    // New downloads since the page last asked.
    events(since = 0) { return events.filter(e => e.at > since); },
    // Opens a downloaded file by its id. For an installer this is your tap on Install; Windows then asks you as well.
    async open(id, reveal = false) {
      const f = files.get(String(id));
      if (!f) return { say: "That download isn't on my list anymore." };
      if (platform !== 'win32') return { say: 'Opening files only works on Windows.' };
      if (!reveal && SCRIPT.test(f)) { try { const p = spawnFn('explorer.exe', [`/select,${f}`], { detached: true, stdio: 'ignore' }); if (p && p.unref) p.unref(); } catch {} return { say: `${path.basename(f)} is a script, and Windows would run it instead of showing it, so I showed it in its folder instead.` }; }
      try { const p = spawnFn('explorer.exe', reveal ? [`/select,${f}`] : [f], { detached: true, stdio: 'ignore' }); if (p && p.unref) p.unref(); } catch { return { say: "I couldn't open it." }; }
      return { say: reveal ? `Showing ${path.basename(f)} in the Jarvis downloads folder.` : INSTALLER.test(f) ? `Starting ${path.basename(f)}. Windows will ask you before it changes anything.` : `Opening ${path.basename(f)}.` };
    },
    startWatch, profile, downloads,
  };
}
