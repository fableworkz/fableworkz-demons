// Computer control by voice or typing: open websites and apps, search, change the volume, lock the screen,
// take a screenshot, show the desktop. Only the fixed actions below exist; nothing you say is ever run as a command.
// Anything that could close unsaved work (closing an app, shutting down, restarting) waits for a spoken or typed yes.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const SITES = {
  youtube: 'https://www.youtube.com', google: 'https://www.google.com', gmail: 'https://mail.google.com',
  netflix: 'https://www.netflix.com', twitch: 'https://www.twitch.tv', reddit: 'https://www.reddit.com',
  tiktok: 'https://www.tiktok.com', instagram: 'https://www.instagram.com', twitter: 'https://x.com', x: 'https://x.com',
  amazon: 'https://www.amazon.com', github: 'https://github.com', roblox: 'https://www.roblox.com', claude: 'https://claude.ai',
  'google drive': 'https://drive.google.com', 'google docs': 'https://docs.google.com', maps: 'https://maps.google.com',
  'google maps': 'https://maps.google.com', wikipedia: 'https://www.wikipedia.org', tradingview: 'https://www.tradingview.com',
  alpaca: 'https://app.alpaca.markets', 'the weather': 'https://weather.com', weather: 'https://weather.com', pinterest: 'https://www.pinterest.com',
};
// App name -> how to open it, and the program name used to close it.
export const APPS = {
  spotify: { open: ['explorer.exe', ['spotify:']], exe: 'Spotify.exe', name: 'Spotify' },
  discord: { open: ['explorer.exe', ['discord://']], exe: 'Discord.exe', name: 'Discord' },
  steam: { open: ['explorer.exe', ['steam://open/main']], exe: 'steam.exe', name: 'Steam' },
  chrome: { open: ['explorer.exe', ['https://www.google.com']], exe: 'chrome.exe', name: 'Chrome' },
  browser: { open: ['explorer.exe', ['https://www.google.com']], exe: null, name: 'your browser' },
  calculator: { open: ['calc.exe', []], exe: 'CalculatorApp.exe', name: 'the calculator' },
  notepad: { open: ['notepad.exe', []], exe: 'notepad.exe', name: 'Notepad' },
  'file explorer': { open: ['explorer.exe', []], exe: null, name: 'File Explorer' },
  files: { open: ['explorer.exe', []], exe: null, name: 'File Explorer' },
  settings: { open: ['explorer.exe', ['ms-settings:']], exe: null, name: 'Settings' },
  'task manager': { open: ['taskmgr.exe', []], exe: null, name: 'Task Manager' },
  roblox: { open: ['explorer.exe', ['https://www.roblox.com/home']], exe: 'RobloxPlayerBeta.exe', name: 'Roblox' },
};

const PS = script => ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]];
const keys = (code, times) => PS(`$w = New-Object -ComObject WScript.Shell; 1..${times} | ForEach-Object { $w.SendKeys([char]${code}) }`);
const SHOT = PS([
  'Add-Type -AssemblyName System.Windows.Forms, System.Drawing',
  '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
  '$img = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
  '$g = [System.Drawing.Graphics]::FromImage($img); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $img.Size)',
  '$dir = Join-Path ([Environment]::GetFolderPath("MyPictures")) "Jarvis"; New-Item -ItemType Directory -Force -Path $dir | Out-Null',
  '$img.Save((Join-Path $dir ("screenshot-" + (Get-Date -Format "yyyy-MM-dd-HHmmss") + ".png")))',
].join('; '));

function tidy(text) {
  return String(text).toLowerCase().replace(/[^\w\s'.-]/g, ' ').replace(/^\s*(hey |ok |okay )?jarvis\b/, ' ')
    .replace(/^\s*(can you|could you|please|would you|will you)\s+/, ' ').replace(/\s+(please|for me|now)\s*$/, ' ').replace(/\s+/g, ' ').trim();
}

// Returns { run, say } for a safe action, { confirm, run, say } for one that needs a yes, or null.
export function parseComputer(text) {
  const t = tidy(text);
  if (!t) return null;
  let m;
  if ((m = t.match(/^(search|look up|google)( for)? (.+?) on youtube$|^search youtube for (.+)$|^youtube (.+)$/))) {
    const q = m[3] || m[4] || m[5];
    return { run: ['explorer.exe', [`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`]], say: `Searching YouTube for ${q}.` };
  }
  // "google X" opens the browser; "look up X" is answered out loud from the web instead (see needsWeb in app.js).
  if ((m = t.match(/^(google|search google)( for| up)? (.+)$/)) && !/\b(on spotify|song|music)\b/.test(t)) {
    return { run: ['explorer.exe', [`https://www.google.com/search?q=${encodeURIComponent(m[3])}`]], say: `Searching for ${m[3]}.` };
  }
  if ((m = t.match(/^(open|launch|start|go to|pull up|bring up)( up)? (the |my )?(.+?)( app| website| site)?$/))) {
    const what = m[4].replace(/\.com$/, '');
    if (APPS[what]) return { run: APPS[what].open, say: `Opening ${APPS[what].name}.` };
    if (SITES[what]) return { run: ['explorer.exe', [SITES[what]]], say: `Opening ${what.replace(/^the /, '')}.` };
    const dom = m[4].match(/^([a-z0-9-]+\.)+[a-z]{2,}$/);
    if (dom) return { run: ['explorer.exe', [`https://${m[4]}`]], say: `Opening ${m[4]}.` };
    return null;
  }
  if (/^(turn (the |my )?(volume|sound|computer) up|volume up|louder|make it louder|turn it up)$/.test(t)) return { run: keys(175, 5), say: 'Volume up.' };
  if (/^(turn (the |my )?(volume|sound|computer) down|volume down|make it quieter|turn it down)$/.test(t)) return { run: keys(174, 5), say: 'Volume down.' };
  if (/^(mute|unmute)( the| my)?( volume| sound| computer)?$/.test(t)) return { run: keys(173, 1), say: t.startsWith('un') ? 'Unmuted.' : 'Muted.' };
  if (/^(lock (my |the )?(computer|pc|screen)|lock it)$/.test(t)) return { run: ['rundll32.exe', ['user32.dll,LockWorkStation']], say: 'Locking the computer.' };
  if (/^(take a |grab a )?screenshot$|^screenshot (this|my screen)$|^take a picture of (my|the) screen$/.test(t)) return { run: SHOT, say: 'Screenshot saved in your Pictures folder, in Jarvis.' };
  if (/^(show (me )?(the )?desktop|minimi[sz]e (everything|all( windows)?))$/.test(t)) return { run: PS('(New-Object -ComObject Shell.Application).MinimizeAll()'), say: 'Showing the desktop.' };
  if (/^(cancel|stop|abort) (the )?(shut ?down|restart)$/.test(t)) return { run: ['shutdown.exe', ['/a']], say: 'Cancelled.' };
  // These can close unsaved work, so they wait for a yes.
  if ((m = t.match(/^(close|quit|exit|kill) (the |my )?(.+?)( app)?$/))) {
    const app = APPS[m[3]];
    if (!app || !app.exe) return m[3] && (APPS[m[3]] || SITES[m[3]]) ? { say: `I can't close ${m[3]} from here. Close it yourself.` } : null;
    return { confirm: true, run: ['taskkill.exe', ['/IM', app.exe]], say: `Closed ${app.name}.`, ask: `Close ${app.name}? Anything unsaved there could be lost. Say yes to close it, or no.` };
  }
  if (/^(shut ?down|turn off) (my |the )?(computer|pc)$|^shut ?down$/.test(t)) return { confirm: true, run: ['shutdown.exe', ['/s', '/t', '60']], say: 'Shutting down in one minute. Say "cancel shutdown" to stop it.', ask: 'Shut down the computer? Anything unsaved will be lost. Say yes to shut down in one minute, or no.' };
  if (/^(restart|reboot) (my |the )?(computer|pc)$/.test(t)) return { confirm: true, run: ['shutdown.exe', ['/r', '/t', '60']], say: 'Restarting in one minute. Say "cancel restart" to stop it.', ask: 'Restart the computer? Anything unsaved will be lost. Say yes to restart in one minute, or no.' };
  if (/^(put (my |the )?(computer|pc) to sleep|go to sleep|sleep mode)$/.test(t)) return { confirm: true, run: ['rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']], say: 'Going to sleep.', ask: 'Put the computer to sleep? Say yes or no.' };
  return null;
}

export function computerControl({ platform = os.platform(), spawnFn = spawn, now = () => Date.now(), desktop = null } = {}) {
  // desktop (desktop.js) takes everything the fixed list below doesn't know: any app, files, windows, the browser.
  const waiting = new Map(); // token -> { action, at }
  function run([cmd, args]) {
    return new Promise(resolve => {
      try {
        const p = spawnFn(cmd, args, { windowsHide: true, stdio: 'ignore', cwd: os.homedir() });
        p.on('error', () => resolve(false));
        p.on('close', () => resolve(true));
        setTimeout(() => resolve(true), 4000); // apps like explorer keep running; don't wait on them
      } catch { resolve(false); }
    });
  }
  return {
    async handle(text) {
      const d = desktop && desktop.parse(text);
      if (d && /^(screenshot|lastshot|refuse|shop)$/.test(d.kind)) return desktop.handle(text); // these show a preview or need care
      const a = parseComputer(text);
      if (!a) return desktop ? desktop.handle(text) : null;
      if (!a.run) return { say: a.say };
      if (platform !== 'win32') return { say: 'Controlling the computer only works on Windows.' };
      if (a.confirm) {
        const token = crypto.randomBytes(8).toString('hex');
        waiting.set(token, { a, at: now() });
        return { say: a.ask, confirm: token };
      }
      return { say: (await run(a.run)) ? a.say : "That didn't work on this computer." };
    },
    // Opens one of Jarvis's own text files in Notepad, like your "about me" note for Claude.
    async openNote(file) {
      if (platform !== 'win32') return { say: 'Opening files only works on Windows.' };
      return { say: (await run(['notepad.exe', [file]])) ? 'Opened your about me note in Notepad. Write anything you want Claude to know, then save it.' : "I couldn't open Notepad." };
    },
    // The yes (or no) to an action that was waiting.
    async confirm(token, yes) {
      if (!waiting.has(token) && desktop) { const r = await desktop.confirm(token, yes); if (r) return r; }
      const w = waiting.get(token);
      waiting.delete(token);
      if (!w || now() - w.at > 30000) return { say: 'That expired. Ask me again if you still want it.' };
      if (!yes) return { say: "Okay, I won't." };
      return { say: (await run(w.a.run)) ? w.a.say : "That didn't work on this computer." };
    },
  };
}
