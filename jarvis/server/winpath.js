// Programs you install while Jarvis is running (like ffmpeg from winget) land on the Windows PATH, but Jarvis still
// has the PATH from when it started. Before Claude Code starts work, Jarvis reads the current PATH from the registry
// (yours and the computer's) and adds anything new, so new tools are found without restarting.
import { execFileSync } from 'node:child_process';

export function parseRegPath(out) {
  const m = String(out || '').match(/\bPath\s+REG_(?:EXPAND_)?SZ\s+(.*)/i);
  return m ? m[1].trim() : '';
}
export function expand(s, env) { return String(s).replace(/%([^%]+)%/g, (all, k) => { const key = Object.keys(env).find(x => x.toLowerCase() === k.toLowerCase()); return key ? env[key] : all; }); }
export function mergePath(current, extra) {
  const seen = new Set(), out = [];
  for (const p of [...String(current || '').split(';'), ...extra.flatMap(e => String(e || '').split(';'))]) { const k = p.trim().replace(/\\+$/, '').toLowerCase(); if (k && !seen.has(k)) { seen.add(k); out.push(p.trim()); } }
  return out.join(';');
}
export function freshEnv(env = process.env, { platform = process.platform, run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 4000 }) } = {}) {
  if (platform !== 'win32') return { ...env };
  const keys = ['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'];
  const extra = [];
  for (const k of keys) { try { extra.push(expand(parseRegPath(run('reg', ['query', k, '/v', 'Path'])), env)); } catch {} }
  const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'Path';
  return { ...env, [pathKey]: mergePath(env[pathKey], extra) };
}

// Jarvis's own keys (the practice trading account, Spotify, mail and so on) stay out of Claude Code's work in your
// folders, since the scripts it writes there could read them. Claude Code's own sign-in is kept.
const SECRET = /(KEY|SECRET|TOKEN|PASSWORD|PASS|CLIENT_ID|ALPACA|SPOTIFY|GMAIL|GOOGLE|OAUTH)/i;
export function workEnv(env = process.env, opts = {}) {
  const e = freshEnv(env, opts);
  for (const k of Object.keys(e)) if (SECRET.test(k) && !/^(ANTHROPIC_|CLAUDE_)/i.test(k)) delete e[k];
  return e;
}
