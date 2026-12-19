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

export function claudeFallback({ env = {}, spawnFn = spawn, timeoutMs = 90000, platform = process.platform, chatFile = null } = {}) {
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
    const past = history.slice(-12).map(m => `${m.role === 'user' ? 'User' : 'Jarvis'}: ${m.content}`).join('\n');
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
  // Talk to Claude directly, with the model you picked. Same safety as above: words only, no tools, no files.
  const MODELS = { haiku: 'haiku', sonnet: 'sonnet', opus: 'opus' };
  // The conversation is kept in data/claude-chat.json, so Claude remembers it after Jarvis restarts, until you say "new chat".
  let chatLog = [];
  try { if (chatFile && fs.existsSync(chatFile)) chatLog = JSON.parse(fs.readFileSync(chatFile, 'utf8')).slice(-40); } catch { chatLog = []; }
  const saveChat = () => { if (chatFile) try { fs.mkdirSync(path.dirname(chatFile), { recursive: true }); fs.writeFileSync(chatFile, JSON.stringify(chatLog)); } catch {} };
  function chat(text, { model = 'sonnet', notes = '', context = '' } = {}) {
    if (off) return Promise.resolve({ error: 'off' });
    if (missing) return Promise.resolve({ error: 'missing' });
    const m = MODELS[model] || 'sonnet';
    const dir = path.join(os.tmpdir(), 'jarvis-claude');
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    const past = chatLog.slice(-20).map(x => `${x.role === 'user' ? 'User' : 'Claude'}: ${x.content}`).join('\n\n');
    const prompt = [
      'You are Claude, made by Anthropic, chatting with the user inside Jarvis, their own assistant app on their Windows computer.',
      'Help the way you would in a normal Claude chat. Write in plain text: short paragraphs, and simple lists starting with "- " when they help. No tables, no headings, no markdown symbols like ** or #.',
      'Keep it as short as the question allows; the first sentence may be read out loud. You cannot browse the web or see files, and you cannot change Jarvis\'s code (new features are built for the user in their Claude app).',
      'You can ask Jarvis to do room things for the user: music, lights, modes and routines. When the user asks for one, answer briefly and put each command on its own last line as "ACTION: " followed by a plain Jarvis command, for example "ACTION: make the lights red", "ACTION: play Blinding Lights by The Weeknd", "ACTION: focus for 25 minutes", "ACTION: wake me up at 6:30". At most three, and only when the user asked. Jarvis never runs computer, money or trading commands from you.',
      context,
      notes ? `Things the user asked Jarvis to remember: ${notes}.` : '',
      past ? `Conversation so far:\n\n${past}` : '',
      `User: ${text}`, 'Claude:',
    ].filter(Boolean).join('\n\n');
    const args = ARGS.map(a => a === 'haiku' ? m : a);
    return new Promise(resolve => {
      let out = '', done = false, child;
      const finish = v => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
      try { child = run(args, { cwd: dir, stdio: ['pipe', 'pipe', 'ignore'] }); }
      catch { missing = true; return finish({ error: 'missing' }); }
      const timer = setTimeout(() => { try { child.kill(); } catch {} finish({ error: 'slow' }); }, Math.max(timeoutMs, 180000));
      child.on('error', e => { if (e.code === 'ENOENT') missing = true; finish({ error: missing ? 'missing' : 'failed' }); });
      child.stdout.on('data', d => { out += d; });
      child.on('close', code => {
        if (code === 9009 || code === 127) { missing = true; return finish({ error: 'missing' }); }
        const said = out.replace(/\*\*|__|`/g, '').replace(/^#+\s*/gm, '').trim();
        if (code !== 0 || !said) return finish({ error: 'failed' });
        chatLog.push({ role: 'user', content: text }, { role: 'assistant', content: said });
        chatLog = chatLog.slice(-40); saveChat();
        finish({ say: said, model: m });
      });
      child.stdin.on('error', () => {});
      child.stdin.end(prompt);
    });
  }
  // A one-off request with a prompt Jarvis writes itself (for money ideas). Words only, no tools, no files, no memory.
  function think(prompt, { model = 'sonnet' } = {}) {
    if (off || missing) return Promise.resolve(null);
    const dir = path.join(os.tmpdir(), 'jarvis-claude');
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    const args = ARGS.map(a => a === 'haiku' ? (MODELS[model] || 'sonnet') : a);
    return new Promise(resolve => {
      let out = '', done = false, child;
      const finish = v => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
      try { child = run(args, { cwd: dir, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { missing = true; return finish(null); }
      const timer = setTimeout(() => { try { child.kill(); } catch {} finish(null); }, Math.max(timeoutMs, 180000));
      child.on('error', e => { if (e.code === 'ENOENT') missing = true; finish(null); });
      child.stdout.on('data', d => { out += d; });
      child.on('close', code => { if (code === 9009 || code === 127) missing = true; finish(code === 0 && out.trim() ? out.trim() : null); });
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
  return { ask, chat, think, newChat() { chatLog = []; saveChat(); }, check, off: () => off, missing: () => missing };
}
