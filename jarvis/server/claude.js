// Last resort: when nothing else in Jarvis understood a message, ask Claude through Claude Code
// on this computer (claude -p). It uses the Claude sign-in you already have in Claude Code,
// so it counts toward your Claude usage. Turn it off with CLAUDE_FALLBACK=off in .env.
// Claude gets no tools here: it can only answer in words. Your message goes in through stdin,
// never on a command line, and it runs in an empty folder so it can't see your files.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ARGS = ['-p', '--model', 'haiku', '--output-format', 'text', '--max-turns', '1',
  '--disallowedTools', '*', '--no-session-persistence', '--strict-mcp-config'];

export function claudeFallback({ env = {}, spawnFn = spawn, timeoutMs = 90000, platform = process.platform } = {}) {
  // On Windows, Claude Code is often claude.cmd, which needs the shell. There the command goes as one fixed line
  // (every part of it is written here, nothing you say), which also keeps Node from warning about it.
  const run = (args, opts) => platform === 'win32'
    ? spawnFn(['claude', ...args].join(' '), { ...opts, shell: true, windowsHide: true })
    : spawnFn('claude', args, { ...opts, windowsHide: true });
  let missing = false;
  const off = /^off$/i.test(env.CLAUDE_FALLBACK || '');

  function ask(text, { facts = '', notes = '', history = [] } = {}) {
    if (off || missing) return Promise.resolve(null);
    const dir = path.join(os.tmpdir(), 'jarvis-claude');
    try { fs.mkdirSync(dir, { recursive: true }); } catch { /* use it anyway */ }
    const past = history.slice(-8).map(m => `${m.role === 'user' ? 'User' : 'Jarvis'}: ${m.content}`).join('\n');
    const prompt = [
      'You are Jarvis, a friendly voice assistant on the user\'s computer. Reply as Jarvis, out loud, in 1 to 3 short sentences.',
      'Use everyday words a teenager uses, no jargon, no lists, no markdown, no emoji. Never give financial advice.',
      'You cannot place trades, browse the web or change anything; real trades only happen when the user clicks APPROVE.',
      facts ? `Practice trading right now: ${facts}` : '',
      notes ? `Things the user asked you to remember: ${notes}.` : '',
      past ? `Conversation so far:\n${past}` : '',
      `User: ${text}`, 'Jarvis:',
    ].filter(Boolean).join('\n\n');
    return new Promise(resolve => {
      let out = '', done = false, child;
      const finish = v => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
      try {
        child = run(ARGS, { cwd: dir, stdio: ['pipe', 'pipe', 'ignore'] });
      } catch { missing = true; return finish(null); }
      const timer = setTimeout(() => { try { child.kill(); } catch {} finish(null); }, timeoutMs);
      child.on('error', e => { if (e.code === 'ENOENT') missing = true; finish(null); });
      child.stdout.on('data', d => { out += d; });
      child.on('close', code => {
        if (code === 9009 || code === 127) missing = true; // "not recognized" / "not found" from the shell
        const said = out.replace(/[*_#`]/g, '').trim();
        finish(code === 0 && said ? said : null);
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
  }
  // Is Claude Code on this computer? Runs "claude --version" once and remembers the answer.
  let found = null;
  function check() {
    if (off) return Promise.resolve(false);
    if (found !== null) return Promise.resolve(found && !missing);
    return new Promise(resolve => {
      let child, done = false;
      const finish = v => { if (done) return; done = true; clearTimeout(timer); found = v; if (!v) missing = true; resolve(v); };
      try { child = run(['--version'], { stdio: ['ignore', 'ignore', 'ignore'] }); }
      catch { return finish(false); }
      const timer = setTimeout(() => { try { child.kill(); } catch {} finish(false); }, 15000);
      child.on('error', () => finish(false));
      child.on('close', code => finish(code === 0));
    });
  }
  return { ask, check, off: () => off, missing: () => missing };
}
