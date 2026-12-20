// Run the desktop by voice: open, switch to and close any app on the PC, open folders and files, search the PC,
// move windows (snap, minimise, full screen), work the browser (new tab, back, refresh), set the volume and
// brightness, take screenshots, and find things to buy.
// Only the fixed actions below exist. Nothing you say is ever run as a command: apps come from the Start menu's own
// list, files and folders only from a search of your own folders, and what Jarvis opens is picked from those lists.
// Closing an app waits for your yes. Jarvis never deletes files, and never pays or presses Buy: you check out yourself.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';

// ---------- understanding what you said ----------

const tidy = t => String(t).toLowerCase().replace(/[^\w\s'.%&+-]/g, ' ').replace(/^\s*(hey |ok |okay )?jarvis\b/, ' ')
  .replace(/^\s*(can you|could you|please|would you|will you|i want to|i wanna|i need to|go ahead and|just)\s+/, ' ')
  .replace(/\s+(please|for me|now|real quick)\s*$/, ' ').replace(/\s+/g, ' ').trim();

export const FOLDERS = { downloads: 'Downloads', download: 'Downloads', documents: 'Documents', docs: 'Documents', desktop: 'Desktop', pictures: 'Pictures',
  photos: 'Pictures', music: 'Music', videos: 'Videos', home: '', 'user folder': '', screenshots: path.join('Pictures', 'Screenshots') };
const FILE_WORDS = /\b(project|projects|folder|file|files|document|doc|essay|notes|video|videos|photo|photos|picture|pictures|pdf|spreadsheet|presentation|script|game|world|place|save)\b/;
const WIN = { 'snap left': 'left', 'to the left': 'left', left: 'left', 'snap right': 'right', 'to the right': 'right', right: 'right' };
const BROWSERS = 'chrome|msedge|firefox|brave|opera|vivaldi';
export const STORES = { amazon: q => `https://www.amazon.com/s?k=${q}`, walmart: q => `https://www.walmart.com/search?q=${q}`, target: q => `https://www.target.com/s?searchTerm=${q}`,
  ebay: q => `https://www.ebay.com/sch/i.html?_nkw=${q}`, 'best buy': q => `https://www.bestbuy.com/site/searchpage.jsp?st=${q}`, bestbuy: q => `https://www.bestbuy.com/site/searchpage.jsp?st=${q}`,
  steam: q => `https://store.steampowered.com/search/?term=${q}`, google: q => `https://www.google.com/search?tbm=shop&q=${q}` };

export function parseDesktop(text) {
  const t = tidy(text);
  if (!t) return null;
  let m;
  // Never deletes: point to File Explorer instead.
  if (/^(delete|remove|erase|trash|wipe|uninstall)\b/.test(t)) return { kind: 'refuse', say: "I don't delete or uninstall things. Do that yourself in File Explorer or Settings, so nothing goes by mistake." };
  // Shopping: find it and open the store; you check out yourself.
  if ((m = t.match(/^(buy|order|purchase|shop for|find me|get me|i want to buy|add) (an? |some |the )?(.+?)( to (my )?cart)?( (on|from|at) (amazon|walmart|target|ebay|best ?buy|steam|google))?$/)) && (/^(buy|order|purchase|shop for|add)/.test(m[1]) || m[8])) {
    const store = (m[8] || 'amazon').replace(/^best ?buy$/, 'best buy');
    return { kind: 'shop', item: m[3].trim(), store };
  }
  // Folders you know by name
  if ((m = t.match(/^(open|show|show me|go to|pull up|bring up|take me to)( up)? (my |the )?(downloads?|documents|docs|desktop folder|desktop files|pictures|photos|music folder|videos|home folder|user folder|screenshots)( folder)?$/))) {
    const k = m[4].replace(/ (folder|files)$/, '');
    return { kind: 'folder', which: FOLDERS[k] !== undefined ? k : 'home' };
  }
  if (/^(what('?s| is| did i) (in )?my downloads|what did i (just )?download|(show|list) (my )?recent downloads)$/.test(t)) return { kind: 'recent', which: 'downloads' };
  // Searching the PC
  if ((m = t.match(/^(search|look|find|look for)( for)? (.+?) (on|in) (my |the )?(pc|computer|files|laptop|drive)$|^(search|find) (my |the )?(pc|computer|files) for (.+)$|^where('?s| is) (my |the )?(.+?)( file| folder)?$/))) {
    const q = (m[3] || m[10] || m[13] || '').trim();
    if (q && !/^(the )?(weather|music|lights?)$/.test(q)) return { kind: 'find', q, open: false };
  }
  // Windows
  if ((m = t.match(/^(minimi[sz]e|hide) (this|that|it|the window|(the |my )?(.+?))( window)?$/))) return { kind: 'window', action: 'min', name: m[4] || null };
  if ((m = t.match(/^(maximi[sz]e|make (this|that|it|(the |my )?(.+?)) (full ?screen|bigger|big)|full ?screen( (this|that|it|(the |my )?(.+?)))?)$/))) return { kind: 'window', action: /full ?screen/.test(t) ? 'max' : 'max', name: m[4] || m[9] || null };
  if ((m = t.match(/^(snap|move|put) (this|that|it|the window|(the |my )?(.+?))( window)? (to the )?(left|right)( side)?$/))) return { kind: 'window', action: m[7], name: m[4] || null };
  if ((m = t.match(/^(restore|unminimi[sz]e|bring back) (this|that|it|the window|(the |my )?(.+?))( window)?$/))) return { kind: 'window', action: 'restore', name: m[4] || null };
  if (/^(what('?s| is) open|what apps are open|(list|show) (my )?open (apps|windows)|what am i running)$/.test(t)) return { kind: 'list' };
  // Browser
  if (/^(open (a )?new tab|new tab)$/.test(t)) return { kind: 'browser', action: 'newtab' };
  if (/^(close (this |the )?tab)$/.test(t)) return { kind: 'browser', action: 'closetab', confirm: true };
  if (/^(reopen|bring back|undo close|open) (the )?(last |closed )?(closed )?tab$/.test(t)) return { kind: 'browser', action: 'reopen' };
  if (/^(go back|back|previous page)( a page)?$/.test(t)) return { kind: 'browser', action: 'back' };
  if (/^(go forward|forward|next page)$/.test(t)) return { kind: 'browser', action: 'forward' };
  if (/^(refresh|reload)( (this|the) page)?$/.test(t)) return { kind: 'browser', action: 'refresh' };
  if (/^(next|switch) tab$/.test(t)) return { kind: 'browser', action: 'nexttab' };
  // Volume and brightness
  if ((m = t.match(/^(set |turn |put )?(the |my )?(volume|sound) (to |at )?(\d{1,3})( ?%| percent)?$|^volume (\d{1,3})( ?%| percent)?$/))) return { kind: 'volume', set: Math.min(100, +(m[5] || m[7])) };
  if (/^(max(imum)? volume|volume (all the way )?up|full volume)$/.test(t)) return { kind: 'volume', set: 100 };
  if ((m = t.match(/^(set |turn |put )?(the |my )?(screen |monitor )?brightness (to |at )?(\d{1,3})( ?%| percent)?$/))) return { kind: 'brightness', set: Math.min(100, Math.max(0, +m[5])) };
  if (/^(make (the |my )?screen brighter|brighter screen|turn up (the )?(screen )?brightness|(screen )?brightness up)$/.test(t)) return { kind: 'brightness', step: 20 };
  if (/^(make (the |my )?screen darker|dim (the |my )?screen|darker screen|turn down (the )?(screen )?brightness|(screen )?brightness down)$/.test(t)) return { kind: 'brightness', step: -20 };
  // Screenshots
  if (/^((take|grab|get) a |make a )?screenshot( this| of (this|my screen|the screen))?$|^take a picture of (my|the) screen$|^screen ?shot$/.test(t)) return { kind: 'screenshot' };
  if (/^(show|open)( me)? (my |the )?(last|latest) screenshot$/.test(t)) return { kind: 'lastshot' };
  // Apps: switch, close, open (any app in the Start menu)
  if ((m = t.match(/^(switch to|go to|show me|bring up|focus|jump to) (the |my )?(.+?)( app| window)?$/))) return { kind: 'switch', name: m[3] };
  if ((m = t.match(/^(close|quit|exit) (the |my )?(.+?)( app| window)?$/))) return { kind: 'close', name: m[3] };
  if ((m = t.match(/^(open|launch|start|run|pull up|load) (up )?(the |my )?(.+?)( app| program)?$/))) {
    const what = m[4];
    if (FILE_WORDS.test(what) || m[3] === 'my ') return { kind: 'appOrFile', name: what, preferFile: FILE_WORDS.test(what) };
    return { kind: 'app', name: what };
  }
  return null;
}

// ---------- matching names ----------

const norm = s => String(s).toLowerCase().replace(/\.(lnk|exe|url)$/i, '').replace(/[_\-.()[\]]+/g, ' ').replace(/[^\w\s&+]/g, '').replace(/\s+/g, ' ').trim();
const STOP = new Set(['my', 'the', 'a', 'an', 'project', 'projects', 'folder', 'file', 'files', 'app', 'program', 'of', 'for', 'on', 'in']);
export function scoreName(query, name) {
  const q = norm(query), n = norm(name);
  if (!q || !n) return 0;
  if (n === q) return 100;
  if (n.startsWith(q + ' ') || n.startsWith(q)) return 85;
  const words = q.split(' ').filter(w => !STOP.has(w));
  if (!words.length) return 0;
  const nw = n.split(' ');
  const hits = words.filter(w => nw.some(x => x === w || x.startsWith(w) || (w.length > 3 && x.includes(w)))).length;
  if (hits === words.length) return 60 + Math.max(0, 20 - (nw.length - words.length) * 4);
  return hits ? Math.round(40 * hits / words.length) : 0;
}
export function bestApp(query, apps) {
  let best = null, top = 0;
  for (const a of apps) { const s = scoreName(query, a.name); if (s > top || (s === top && best && a.name.length < best.name.length)) { best = a; top = s; } }
  return top >= 60 ? best : null;
}

// ---------- searching your folders ----------

const SKIP = /^(\.|node_modules$|appdata$|\$recycle\.bin$|__pycache__$|venv$|\.venv$|site-packages$|cache$|temp$|tmp$|windows$|program files)/i;
export async function searchFiles(query, roots, { maxEntries = 40000, maxDepth = 6, wantFolder = false, readdir = fs.readdir, stat = fs.stat } = {}) {
  const all = norm(query).split(' ').filter(Boolean), words = all.filter(w => !STOP.has(w));
  if (!words.length) return [];
  const extra = all.filter(w => STOP.has(w) && !/^(my|the|a|an|of|for|on|in)$/.test(w)); // "project", "folder": a bonus when the name has them
  const found = [];
  let seen = 0;
  async function walk(dir, depth) {
    if (depth > maxDepth || seen > maxEntries) return;
    let list; try { list = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list) {
      if (++seen > maxEntries) return;
      if (SKIP.test(d.name)) continue;
      const full = path.join(dir, d.name), isDir = d.isDirectory(), n = norm(d.name), nw = n.split(' ');
      const hits = words.filter(w => nw.some(x => x === w || x.startsWith(w) || (w.length > 3 && x.includes(w)))).length;
      if (hits === words.length) {
        let score = 50 + (n === words.join(' ') ? 30 : 0) - depth * 3 + (isDir && wantFolder ? 15 : 0) - Math.max(0, nw.length - words.length) * 2
          + extra.filter(w => nw.some(x => x.startsWith(w.replace(/s$/, '')))).length * 12;
        found.push({ path: full, name: d.name, folder: isDir, score });
      }
      if (isDir) await walk(full, depth + 1);
    }
  }
  for (const r of roots) await walk(r, 0);
  // Newer things first when the names match equally well.
  const top = found.sort((a, b) => b.score - a.score).slice(0, 20);
  for (const f of top) { try { f.mtime = (await stat(f.path)).mtimeMs; } catch { f.mtime = 0; } }
  return top.sort((a, b) => b.score - a.score || b.mtime - a.mtime).slice(0, 8);
}

// ---------- Windows helpers (PowerShell, sent encoded so no words you say end up as code) ----------

const psq = s => `'${String(s).replace(/'/g, "''")}'`;
export const WINDOW_CS = `
using System; using System.Text; using System.Runtime.InteropServices; using System.Diagnostics; using System.Collections.Generic;
public static class JarvisWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  static string Title(IntPtr h) { var b = new StringBuilder(512); GetWindowText(h, b, 512); return b.ToString(); }
  static string Proc(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); try { return Process.GetProcessById((int)p).ProcessName.ToLower(); } catch { return ""; } }
  // Real app windows, top one first, never Jarvis itself.
  static List<IntPtr> Windows() {
    var l = new List<IntPtr>();
    EnumWindows((h, x) => { if (IsWindowVisible(h) && (GetWindowLong(h, -20) & 0x80) == 0) { var t = Title(h); if (t.Length > 0 && t != "Program Manager" && !t.Contains("J.A.R.V.I.S") && !t.Contains("Jarvis")) l.Add(h); } return true; }, IntPtr.Zero);
    return l;
  }
  static IntPtr Find(string name) {
    var all = Windows(); if (string.IsNullOrEmpty(name)) return all.Count > 0 ? all[0] : IntPtr.Zero;
    foreach (var part in name.ToLower().Split('|')) foreach (var h in all) if (Proc(h).Contains(part)) return h;
    foreach (var part in name.ToLower().Split('|')) foreach (var h in all) if (Title(h).ToLower().Contains(part)) return h;
    return IntPtr.Zero;
  }
  static void Front(IntPtr h) { keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); if (IsIconic(h)) ShowWindow(h, 9); SetForegroundWindow(h); System.Threading.Thread.Sleep(150); }
  static void Keys(params byte[] ks) { foreach (var k in ks) keybd_event(k, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(50); for (int i = ks.Length - 1; i >= 0; i--) keybd_event(ks[i], 0, 2, UIntPtr.Zero); }
  public static string Do(string action, string name) {
    var h = Find(name); if (h == IntPtr.Zero) return "NONE";
    var t = Title(h);
    switch (action) {
      case "front": Front(h); break;
      case "min": ShowWindow(h, 6); break;
      case "max": Front(h); ShowWindow(h, 3); break;
      case "restore": ShowWindow(h, 9); Front(h); break;
      case "left": Front(h); Keys(0x5B, 0x25); break;
      case "right": Front(h); Keys(0x5B, 0x27); break;
      case "close": PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); break;
      case "newtab": Front(h); Keys(0x11, 0x54); break;
      case "closetab": Front(h); Keys(0x11, 0x57); break;
      case "reopen": Front(h); Keys(0x11, 0x10, 0x54); break;
      case "back": Front(h); Keys(0x12, 0x25); break;
      case "forward": Front(h); Keys(0x12, 0x27); break;
      case "refresh": Front(h); Keys(0x74); break;
      case "nexttab": Front(h); Keys(0x11, 0x09); break;
    }
    return t;
  }
  public static string List() { var sb = new StringBuilder(); foreach (var h in Windows()) sb.Append(Proc(h)).Append('\\t').Append(Title(h)).Append('\\n'); return sb.ToString(); }
}`;
const winScript = body => `Add-Type -TypeDefinition @'\n${WINDOW_CS}\n'@\n${body}`;
const encoded = script => ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]];
const SHOT_PS = [
  'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
  '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
  '$img = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
  '$g = [System.Drawing.Graphics]::FromImage($img); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $img.Size)',
  '$dir = Join-Path ([Environment]::GetFolderPath("MyPictures")) "Jarvis"; New-Item -ItemType Directory -Force -Path $dir | Out-Null',
  '$f = Join-Path $dir ("screenshot-" + (Get-Date -Format "yyyy-MM-dd-HHmmss") + ".png"); $img.Save($f); Write-Output $f',
].join('; ');
const volumeKeys = n => `$w = New-Object -ComObject WScript.Shell; 1..50 | ForEach-Object { $w.SendKeys([char]174) }; ${Math.round(n / 2) > 0 ? `1..${Math.round(n / 2)} | ForEach-Object { $w.SendKeys([char]175) }` : ''}`;
const brightnessPs = (set, step) => `try { $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1; `
  + (step ? `$now = (Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1).CurrentBrightness; $v = [Math]::Max(0, [Math]::Min(100, $now + (${step}))); `
    : `$v = ${set}; `)
  + `Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte]$v } | Out-Null; Write-Output ("OK " + $v) } catch { Write-Output "NO" }`;

// ---------- the controller ----------

export function desktopControl({ platform = os.platform(), home = os.homedir(), env = process.env, exec, spawnFn = spawn, now = () => Date.now(), readdir, stat } = {}) {
  // exec(cmd, args) -> { code, out }: runs one fixed program and collects what it prints.
  const runCap = exec || ((cmd, args) => new Promise(resolve => {
    let out = '';
    try {
      const p = spawnFn(cmd, args, { windowsHide: true, cwd: home });
      p.stdout && p.stdout.on('data', d => { out += d; });
      p.on('error', () => resolve({ code: -1, out }));
      p.on('close', code => resolve({ code, out }));
      setTimeout(() => resolve({ code: 0, out }), 15000);
    } catch { resolve({ code: -1, out: '' }); }
  }));
  const ps = script => runCap(...encoded(script));
  const results = new Map(); // id -> path, for files Jarvis found and can open
  const waiting = new Map();
  let apps = null, appsAt = 0, lastShot = null;
  const roots = () => {
    const r = ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Videos', 'Music'].map(x => path.join(home, x));
    for (const k of ['OneDrive', 'OneDriveConsumer']) if (env[k]) r.push(env[k]);
    r.push(path.join(home, 'OneDrive'));
    return [...new Set(r)];
  };
  const keep = p => { const id = crypto.randomBytes(6).toString('hex'); results.set(id, p); if (results.size > 300) results.delete(results.keys().next().value); return id; };
  const item = f => ({ id: keep(f.path), name: f.name, folder: !!f.folder, where: path.dirname(f.path).replace(home, '~') });

  async function appList() {
    if (apps && now() - appsAt < 10 * 60000) return apps;
    const r = await ps('Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress');
    try { const j = JSON.parse(r.out || '[]'); apps = (Array.isArray(j) ? j : [j]).filter(a => a && a.Name && a.AppID).map(a => ({ name: a.Name, id: a.AppID })); appsAt = now(); } catch { apps = apps || []; }
    return apps;
  }
  const openPath = p => runCap('explorer.exe', [p]);
  const winDo = async (action, name) => { const r = await ps(winScript(`[JarvisWin]::Do(${psq(action)}, ${psq(name || '')})`)); return (r.out || '').trim(); };
  const nice = name => name.replace(/\b\w/g, c => c.toUpperCase());

  async function find(q, open, wantFolder) {
    const hits = await searchFiles(q, roots(), { wantFolder, readdir, stat });
    if (!hits.length) return { say: `I couldn't find anything called ${q} in your folders.` };
    if (open && (hits.length === 1 || hits[0].score - (hits[1] ? hits[1].score : 0) >= 10)) {
      await openPath(hits[0].path);
      return { say: `Opening ${hits[0].name}.`, results: { title: q, items: hits.slice(0, 5).map(item) } };
    }
    return { say: hits.length === 1 ? `I found ${hits[0].name}.` : `I found ${hits.length} things for ${q}. Here they are. Say open the first one, or tap one.`, results: { title: q, items: hits.map(item) } };
  }

  async function act(a) {
    switch (a.kind) {
      case 'refuse': return { say: a.say };
      case 'folder': {
        const sub = FOLDERS[a.which] ?? '', p = path.join(home, sub);
        await openPath(p);
        return { say: `Opening your ${a.which === 'home' ? 'user folder' : a.which.replace(/^download$/, 'downloads')}.` };
      }
      case 'recent': {
        const dir = path.join(home, 'Downloads');
        let list = []; try { list = await (readdir || fs.readdir)(dir, { withFileTypes: true }); } catch {}
        const withTime = [];
        for (const d of list.slice(0, 400)) { if (d.name.startsWith('.') || /^desktop\.ini$/i.test(d.name)) continue; try { withTime.push({ path: path.join(dir, d.name), name: d.name, folder: d.isDirectory(), mtime: (await (stat || fs.stat)(path.join(dir, d.name))).mtimeMs }); } catch {} }
        const top = withTime.sort((x, y) => y.mtime - x.mtime).slice(0, 8);
        if (!top.length) return { say: 'Your downloads folder is empty.' };
        return { say: `Your newest download is ${top[0].name}. Here are the latest ${top.length}.`, results: { title: 'Recent downloads', items: top.map(item) } };
      }
      case 'find': return find(a.q, false, false);
      case 'appOrFile': {
        if (!a.preferFile) { const app = bestApp(a.name, await appList()); if (app) return act({ kind: 'app', name: a.name }); }
        return find(a.name, true, /\b(project|folder)\b/.test(a.name));
      }
      case 'app': {
        const app = bestApp(a.name, await appList());
        if (!app) {
          const r = await find(a.name, true, false);
          return /couldn't find/.test(r.say) ? { say: `I couldn't find an app or file called ${a.name} on this PC.` } : r;
        }
        await runCap('explorer.exe', [`shell:AppsFolder\\${app.id}`]);
        return { say: `Opening ${app.name}.` };
      }
      case 'switch': {
        const t = await winDo('front', a.name);
        if (t && t !== 'NONE') return { say: `Here's ${nice(a.name)}.` };
        const app = bestApp(a.name, await appList());
        if (app) { await runCap('explorer.exe', [`shell:AppsFolder\\${app.id}`]); return { say: `${app.name} wasn't open, so I opened it.` }; }
        return { say: `I can't see ${a.name} open.` };
      }
      case 'close': {
        const token = crypto.randomBytes(8).toString('hex');
        waiting.set(token, { a: { kind: 'closeNow', name: a.name }, at: now() });
        return { say: `Close ${nice(a.name)}? If something there isn't saved, it will ask you first. Say yes or no.`, confirm: token };
      }
      case 'closeNow': {
        const t = await winDo('close', a.name);
        return { say: t && t !== 'NONE' ? `Closing ${nice(a.name)}.` : `I can't see ${a.name} open.` };
      }
      case 'window': {
        const t = await winDo(a.action, a.name);
        if (!t || t === 'NONE') return { say: a.name ? `I can't see ${a.name} open.` : "I can't find a window to move." };
        const what = a.name ? nice(a.name) : 'the window';
        return { say: { min: `Minimised ${what}.`, max: `${what} is full screen.`, restore: `Brought ${what} back.`, left: `Snapped ${what} to the left.`, right: `Snapped ${what} to the right.` }[a.action] };
      }
      case 'list': {
        const r = await ps(winScript('[JarvisWin]::List()'));
        const rows = (r.out || '').split(/\r?\n/).map(l => l.split('\t')).filter(x => x[1]);
        if (!rows.length) return { say: "Nothing's open except me." };
        const names = [...new Set(rows.map(x => x[0]))];
        return { say: `You have ${names.length} app${names.length > 1 ? 's' : ''} open: ${names.slice(0, 6).join(', ')}.`, results: { title: 'Open now', items: rows.slice(0, 10).map(x => ({ name: x[1], where: x[0], app: true })) } };
      }
      case 'browser': {
        if (a.confirm) {
          const token = crypto.randomBytes(8).toString('hex');
          waiting.set(token, { a: { ...a, confirm: false }, at: now() });
          return { say: 'Close this tab? Anything typed there could be lost. Say yes or no.', confirm: token };
        }
        const t = await winDo(a.action, BROWSERS);
        if (!t || t === 'NONE') return { say: "I can't see your browser open." };
        return { say: { newtab: 'New tab.', closetab: 'Tab closed.', reopen: 'Brought it back.', back: 'Back.', forward: 'Forward.', refresh: 'Refreshed.', nexttab: 'Next tab.' }[a.action] };
      }
      case 'volume': { await ps(volumeKeys(a.set)); return { say: `Volume at ${a.set} percent.` }; }
      case 'brightness': {
        const r = await ps(brightnessPs(a.set, a.step));
        const m = (r.out || '').match(/OK (\d+)/);
        return { say: m ? `Brightness at ${m[1]} percent.` : "Your screen doesn't let Windows change its brightness. Use the buttons on the monitor." };
      }
      case 'screenshot': {
        const r = await ps(SHOT_PS);
        const f = (r.out || '').trim().split(/\r?\n/).pop();
        if (!f || !/\.png$/i.test(f)) return { say: "I couldn't take a screenshot." };
        lastShot = f;
        return { say: 'Got it. Saved in your Pictures folder, in Jarvis.', shot: keep(f), results: { title: 'Screenshot', items: [item({ path: f, name: path.basename(f) })] } };
      }
      case 'lastshot': {
        if (!lastShot) return { say: "I haven't taken a screenshot yet. Say take a screenshot." };
        return { say: "Here's your last screenshot.", shot: keep(lastShot) };
      }
      case 'shop': {
        const make = STORES[a.store] || STORES.amazon, url = make(encodeURIComponent(a.item));
        await runCap('explorer.exe', [url]);
        return { say: `I opened ${a.item} on ${nice(a.store)}. Pick the one you want and check out yourself with the card saved in your browser. I never press buy or pay for anything.` };
      }
    }
    return null;
  }

  return {
    parse: parseDesktop,
    async handle(text) {
      const a = parseDesktop(text);
      if (!a) return null;
      if (platform !== 'win32') return a.kind === 'refuse' ? { say: a.say } : { say: 'Controlling the desktop only works on Windows.' };
      return act(a);
    },
    async confirm(token, yes) {
      const w = waiting.get(token);
      if (!w) return null;
      waiting.delete(token);
      if (now() - w.at > 30000) return { say: 'That expired. Ask me again if you still want it.' };
      if (!yes) return { say: "Okay, I won't." };
      return act(w.a);
    },
    // Only things Jarvis itself found can be opened, by their id.
    async open(id, reveal = false) {
      const p = results.get(String(id));
      if (!p) return { say: "That's no longer on my list. Ask me to find it again." };
      if (platform !== 'win32') return { say: 'Opening files only works on Windows.' };
      await runCap('explorer.exe', reveal ? [`/select,${p}`] : [p]);
      return { say: reveal ? `Showing ${path.basename(p)} in its folder.` : `Opening ${path.basename(p)}.` };
    },
    imagePath(id) { const p = results.get(String(id)); return p && /\.png$/i.test(p) ? p : null; },
  };
}
