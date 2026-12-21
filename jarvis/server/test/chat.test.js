import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import http from 'node:http';
import { chatBrain } from '../chat.js';
import { claudeFallback } from '../claude.js';
import { createApp, isLongChat } from '../app.js';

const json = v => ({ json: async () => v });

const nd = parts => ({ body: (async function* () { for (const p of parts) yield new TextEncoder().encode(JSON.stringify({ message: { content: p } }) + '\n'); })() });

test('chat uses the free local model when it is installed, keeps it loaded, and remembers the chat', async () => {
  const sent = [];
  const fetchFn = async (url, opts) => {
    if (url.endsWith('/api/tags')) return json({ models: [{ name: 'llama3.2:latest' }] });
    sent.push(JSON.parse(opts.body));
    return nd(['Hey sir, ', '**all good**.']);
  };
  const b = chatBrain({ fetchFn });
  assert.equal(await b.reply('how was your day', 'facts here'), 'Hey sir, all good.');
  await b.reply('and yours?', '');
  assert.equal(sent[1].model, 'llama3.2:latest');
  assert.equal(sent[1].keep_alive, '2h');
  assert.equal(sent[1].stream, true);
  assert.deepEqual(sent[1].messages.slice(1, 3).map(m => m.content), ['how was your day', 'Hey sir, all good.']);
  assert.match(sent[0].messages.at(-1).content, /facts here/);
  assert.equal(sent[0].messages[0].content, sent[1].messages[0].content, 'the instructions stay the same, so the model answers faster');
});

test('chat hands over each sentence as soon as it is ready', async () => {
  const fetchFn = async url => url.endsWith('/api/tags') ? json({ models: [{ name: 'llama3.2:latest' }] })
    : nd(['Sure thing', ', sir. The', ' sky is blue because', ' of sunlight. Neat', ', right?']);
  const parts = [];
  const out = await chatBrain({ fetchFn }).reply('why is the sky blue', '', '', p => parts.push(p));
  assert.deepEqual(parts, ['Sure thing, sir.', 'The sky is blue because of sunlight.', 'Neat, right?']);
  assert.equal(out, 'Sure thing, sir. The sky is blue because of sunlight. Neat, right?');
});

test('chat gives up fast when the model is stuck, so Claude can answer', async () => {
  const fetchFn = async (url, opts) => {
    if (url.endsWith('/api/tags')) return json({ models: [{ name: 'llama3.2:latest' }] });
    return new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  };
  const t = Date.now();
  assert.equal(await chatBrain({ fetchFn, firstWordMs: 50 }).reply('hi', ''), null);
  assert.ok(Date.now() - t < 1000);
});

test('picks the faster 1b model if you downloaded it, and warms the model up', async () => {
  const sent = [];
  const fetchFn = async (url, opts) => url.endsWith('/api/tags') ? json({ models: [{ name: 'llama3.2:latest' }, { name: 'llama3.2:1b' }] })
    : (sent.push(JSON.parse(opts.body)), json({ message: { content: 'x' } }));
  const b = chatBrain({ fetchFn });
  assert.equal(await b.warm(), true);
  assert.equal(b.model(), 'llama3.2:1b');
  assert.equal(sent[0].keep_alive, '2h');
  assert.equal(chatBrain({ env: { OLLAMA_MODEL: 'llama3.2' }, fetchFn }).model(), null);
});

test('chat says nothing when no local model is there, or when it is turned off', async () => {
  assert.equal(await chatBrain({ fetchFn: async () => { throw new Error('ECONNREFUSED'); } }).reply('hi', ''), null);
  let called = false;
  assert.equal(await chatBrain({ env: { AI: 'off' }, fetchFn: async () => { called = true; } }).reply('hi', ''), null);
  assert.equal(called, false);
});

function fakeSpawn({ out = '', code = 0, error = null } = {}) {
  const calls = [];
  const fn = (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.kill = () => {};
    let input = '';
    child.stdin.on('data', d => { input += d; });
    child.stdin.on('finish', () => {
      calls.push({ cmd, args, opts, input });
      setImmediate(() => {
        if (error) return child.emit('error', error);
        child.stdout.end(out);
        setImmediate(() => child.emit('close', code));
      });
    });
    return child;
  };
  fn.calls = calls;
  return fn;
}

test('Claude fallback sends the message through stdin with fixed settings and no tools', async () => {
  const spawnFn = fakeSpawn({ out: 'Black holes are super heavy stars that collapsed.\n' });
  const c = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn });
  const said = await c.ask('what is a black hole; rm -rf /', { facts: 'bots up', history: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }] });
  assert.equal(said, 'Black holes are super heavy stars that collapsed.');
  const [call] = spawnFn.calls;
  assert.equal(call.cmd, 'claude');
  assert.ok(call.args.includes('-p') && call.args.includes('haiku'));
  assert.ok(call.args.includes('--disallowedTools'));
  assert.ok(!call.args.join(' ').includes('black hole'), 'the message never goes on the command line');
  assert.match(call.input, /User: what is a black hole/);
  assert.match(call.input, /Jarvis: hello/);
  assert.match(call.input, /bots up/);
});

test('Claude fallback gives up quietly when Claude Code is missing, fails or is turned off', async () => {
  const missing = fakeSpawn({ error: Object.assign(new Error('nope'), { code: 'ENOENT' }) });
  const c = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: missing });
  assert.equal(await c.ask('hi'), null);
  assert.equal(await c.ask('hi again'), null);
  assert.equal(missing.calls.length, 1, 'stops trying once it knows Claude Code is not installed');
  assert.equal(await claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: fakeSpawn({ out: 'x', code: 1 }) }).ask('hi'), null);
  const off = fakeSpawn({ out: 'x' });
  assert.equal(await claudeFallback({ env: { CLAUDE_FALLBACK: 'off', CLAUDE_WARM: 'off' }, spawnFn: off }).ask('hi'), null);
  assert.equal(off.calls.length, 0);
});

async function askApp(app, text) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  const r = await fetch(`http://127.0.0.1:${port}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ text }) });
  server.close();
  return r.json();
}

test('Claude is only the last resort', async () => {
  const engine = { summary: () => ({ leaderboard: [], prices: {}, market: { open: false } }) };
  let localAsked = 0, claudeAsked = 0;
  const brain = { reply: async () => { localAsked++; return null; }, note() {}, history: () => [] };
  const claude = { ask: async () => { claudeAsked++; return 'From Claude.'; } };
  const app = createApp({ engine, root: '.', brain, claude });
  assert.equal((await askApp(app, 'how are you')).from, 'jarvis');
  assert.equal(claudeAsked, 0);
  const r = await askApp(app, 'explain black holes');
  assert.equal(localAsked, 1);
  assert.deepEqual([r.say, r.from, claudeAsked], ['From Claude.', 'claude', 1]);
  brain.reply = async () => 'From the local model.';
  assert.equal((await askApp(app, 'explain stars')).from, 'local');
  assert.equal(claudeAsked, 1);
});

test('"status check" says what is working, in plain words', async () => {
  const engine = { summary: () => ({ leaderboard: [{}, {}, {}], prices: {}, market: { open: true } }) };
  const brain = { available: async () => false, reply: async () => null, note() {}, history: () => [] };
  const claude = { off: () => false, check: async () => true, ask: async () => { throw new Error('should not be asked'); } };
  const r = await askApp(createApp({ engine, root: '.', brain, claude }), 'jarvis run a status check');
  assert.equal(r.say, "Self-check: voice works, but I don't have any stock prices yet. Practice trading is running with 3 bots, and the market is open. The free AI model isn't installed, so when Claude can't answer I use my own replies. Claude is ready as my last-resort backup.");
  const fresh = { summary: () => ({ leaderboard: [{}, {}, {}], prices: { ANT: 1 }, priceAt: { ANT: Date.now() }, marketOpen: true, market: { open: true } }) };
  const r2 = await askApp(createApp({ engine: fresh, root: '.', brain, claude }), 'jarvis run a status check');
  assert.equal(r2.say, "All good, sir. Practice trading is running with 3 bots, and the market is open. The free AI model isn't installed, so when Claude can't answer I use my own replies. Claude is ready as my last-resort backup.");
});

test('the Claude Code check runs "claude --version" once', async () => {
  const spawnFn = fakeSpawn();
  const calls = [];
  const fn = (cmd, args, opts) => { calls.push(args); const c = new EventEmitter(); setImmediate(() => c.emit('close', 0)); c.kill = () => {}; return c; };
  const c = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: fn });
  assert.equal(await c.check(), true); assert.equal(await c.check(), true);
  assert.deepEqual(calls, [['--version']]);
  const gone = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: () => { const x = new EventEmitter(); setImmediate(() => x.emit('error', Object.assign(new Error(), { code: 'ENOENT' }))); return x; } });
  assert.equal(await gone.check(), false);
  assert.equal(await gone.ask('hi'), null);
});

test('on Windows, Claude Code runs as one fixed command line, with your words only on stdin', async () => {
  const calls = [];
  const fn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); const c = new EventEmitter(); c.stdin = new PassThrough(); c.stdout = new PassThrough(); c.kill = () => {};
    c.stdin.on('finish', () => setImmediate(() => { c.stdout.end('hi'); setImmediate(() => c.emit('close', 0)); })); return c; };
  assert.equal(await claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: fn, platform: 'win32' }).ask('hello & goodbye'), 'hi');
  assert.equal(typeof calls[0].cmd, 'string');
  assert.ok(calls[0].cmd.startsWith('claude -p --model haiku'));
  assert.ok(!calls[0].cmd.includes('hello'));
  assert.equal(calls[0].args.shell, true, 'options come second when there are no separate arguments');
});

test('the page gets the AI answer sentence by sentence', async () => {
  const engine = { summary: () => ({ leaderboard: [], prices: {}, market: { open: false } }) };
  const brain = { reply: async (q, f, n, onPart) => { onPart('First one.'); onPart('Second one.'); return 'First one. Second one.'; }, note() {}, history: () => [] };
  const app = createApp({ engine, root: '.', brain, claude: null });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  const r = await fetch(`http://127.0.0.1:${port}/api/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ text: 'tell me about space', stream: true }) });
  const lines = (await r.text()).trim().split('\n').map(l => JSON.parse(l));
  server.close();
  assert.match(r.headers.get('content-type'), /ndjson/);
  assert.deepEqual(lines, [{ part: 'First one.' }, { part: 'Second one.' }, { done: true, say: 'First one. Second one.', from: 'local' }]);
});

test('Talking to Claude directly: picked model, remembered conversation, no tools, new chat', async () => {
  const spawnFn = fakeSpawn({ out: '**Sure.** Here is the plan.\n- step one\n' });
  const c = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn });
  const r = await c.chat('help me plan my week', { model: 'opus' });
  assert.deepEqual(r, { say: 'Sure. Here is the plan.\n- step one', model: 'opus' });
  const [call] = spawnFn.calls;
  assert.ok(call.args.includes('opus') && !call.args.includes('haiku'));
  assert.ok(call.args.includes('--disallowedTools'));
  assert.ok(!call.args.join(' ').includes('plan my week'), 'the message never goes on the command line');
  assert.match(call.input, /You are Claude, made by Anthropic/);
  await c.chat('and next week?', { model: 'nonsense' });
  assert.ok(spawnFn.calls[1].args.includes('sonnet'), 'unknown models fall back to Sonnet');
  assert.match(spawnFn.calls[1].input, /User: help me plan my week\n\nClaude: Sure\. Here is the plan\./);
  c.newChat();
  await c.chat('hi', {});
  assert.ok(!/plan my week/.test(spawnFn.calls[2].input), 'a new chat starts empty');
  assert.deepEqual(await claudeFallback({ env: { CLAUDE_FALLBACK: 'off', CLAUDE_WARM: 'off' }, spawnFn }).chat('hi'), { error: 'off' });
  assert.deepEqual(await claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: fakeSpawn({ out: '', code: 1 }) }).chat('hi'), { error: 'failed' });
});

test('/api/claude answers with the picked model, and explains plainly when Claude Code is missing', async () => {
  const engine = { summary: () => ({ symbols: [] }) };
  const asked = [];
  const claude = { off: () => false, check: async () => true, chat: async (t, o) => { asked.push([t, o.model, o.context]); return { say: 'Hi from Claude.', model: o.model }; }, newChat() { asked.push('new'); } };
  const post = async (app, body) => {
    const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const { port } = server.address();
    const r = await fetch(`http://127.0.0.1:${port}/api/claude`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify(body) });
    server.close(); return r.json();
  };
  const first = await post(createApp({ engine, root: '.', claude }), { text: 'hello', model: 'haiku' });
  assert.equal(first.say, 'Hi from Claude.'); assert.equal(first.model, 'haiku');
  assert.deepEqual(asked[0].slice(0, 2), ['hello', 'haiku']);
  assert.match(asked[0][2], /Right now:/);
  assert.match((await post(createApp({ engine, root: '.', claude }), { fresh: true })).say, /new chat/);
  const gone = { ...claude, check: async () => false };
  assert.match((await post(createApp({ engine, root: '.', claude: gone }), { text: 'hi' })).say, /can't find Claude Code/);
  const off = { ...claude, off: () => true };
  assert.equal((await post(createApp({ engine, root: '.', claude: off }), { text: 'hi' })).error, 'off');
});

test('Claude inside Jarvis: knows about Jarvis, runs only room commands, remembers across restarts', async () => {
  const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jc-'));
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'claude-context.md'), 'About Jarvis: it plays music.');
  fs.writeFileSync(path.join(root, 'data', 'about-me.md'), '# About me\nI like purple.');
  let seen = null;
  const claude = { off: () => false, check: async () => true, chat: async (t, o) => { seen = o.context; return { say: 'Sure, going purple.\nACTION: make the lights purple\nACTION: shut down my computer', model: 'sonnet' }; } };
  const lightsAsked = [];
  const lights = { handle: async t => { lightsAsked.push(t); return /purple/.test(t) ? { ok: true, say: 'Lights purple.' } : null; } };
  const computerAsked = [];
  const computer = { handle: async t => { computerAsked.push(t); return { say: 'Shutting down.' }; } };
  const app = createApp({ engine: { summary: () => ({ symbols: [] }) }, root, claude, lights, computer });
  const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
  const { port } = server.address();
  const r = await (await fetch(`http://127.0.0.1:${port}/api/claude`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` }, body: JSON.stringify({ text: 'make it purple', model: 'sonnet' }) })).json();
  server.close();
  assert.equal(r.say, 'Sure, going purple.');
  assert.deepEqual(r.done, ['Lights purple.']);
  assert.equal(computerAsked.length, 0, 'never computer commands');
  assert.match(seen, /About Jarvis: it plays music\./); assert.match(seen, /I like purple\./);
  // the conversation survives a restart
  const file = path.join(root, 'data', 'claude-chat.json');
  const c1 = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: fakeSpawn({ out: 'Noted.' }), chatFile: file });
  await c1.chat('my favourite song is Colder');
  const spawn2 = fakeSpawn({ out: 'Colder.' });
  const c2 = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn: spawn2, chatFile: file });
  await c2.chat('what is my favourite song?');
  assert.match(spawn2.calls[0].input, /User: my favourite song is Colder/);
  c2.newChat(); assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), []);
});

// A stand-in for Claude Code's streaming mode: reads one JSON line per question, answers in small pieces.
function warmSpawn({ answers = ['Sure. It is sunny today.'], silent = false } = {}) {
  const calls = [], got = [];
  const fn = (cmd, args) => {
    calls.push(args);
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.kill = () => child.emit('close', null);
    let buf = '', n = 0;
    child.stdin.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const msg = JSON.parse(line); got.push(msg.message.content[0].text);
        if (silent) continue;
        const ans = answers[n++ % answers.length];
        const ev = t => JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } }) + '\n';
        setImmediate(() => { for (const w of ans.match(/\S+\s*/g)) child.stdout.write(ev(w)); child.stdout.write(JSON.stringify({ type: 'result', result: ans }) + '\n'); });
      }
    });
    return child;
  };
  fn.calls = calls; fn.got = got;
  return fn;
}

test('Claude stays open between questions and speaks each sentence as it arrives', async () => {
  const fn = warmSpawn({ answers: ['Sure, here you go. It is sunny today.', 'Two plus two is four.'] });
  const c = claudeFallback({ spawnFn: fn });
  assert.equal(c.warm(), true);
  const parts = [];
  assert.equal(await c.ask('weather?', { facts: 'bots up', onPart: p => parts.push(p) }), 'Sure, here you go. It is sunny today.');
  assert.deepEqual(parts.map(p => p.trim()), ['Sure, here you go.', 'It is sunny today.']);
  assert.equal(await c.ask('two plus two'), 'Two plus two is four.');
  assert.equal(fn.calls.length, 1, 'one Claude Code start for both questions');
  assert.ok(fn.calls[0].includes('stream-json') && fn.calls[0].includes('--disallowedTools'));
  assert.match(fn.got[0], /You are Jarvis/); assert.doesNotMatch(fn.got[1], /You are Jarvis/, 'the rules go in once');
  assert.match(fn.got[1], /User: two plus two/);
  c.stop();
});

test('a stuck Claude session is dropped and the old way answers instead', async () => {
  const warm = warmSpawn({ silent: true }), once = fakeSpawn({ out: 'From the old way.' });
  const fn = (cmd, args, opts) => args.includes('stream-json') ? warm(cmd, args, opts) : once(cmd, args, opts);
  const c = claudeFallback({ spawnFn: fn, warmFirstWordMs: 50 });
  assert.equal(await c.ask('hi'), 'From the old way.');
  assert.equal(await c.ask('hi again'), 'From the old way.');
  assert.equal(warm.calls.length, 1, 'not tried again after it got stuck');
});

test('on a slow PC, chat goes to Claude first and the local model is the backup', async () => {
  assert.equal(isLongChat('explain how black holes form'), true);
  assert.equal(isLongChat('what time is it'), false);
  const engine = { summary: () => ({ leaderboard: [], prices: {}, market: { open: false } }) };
  const asked = [];
  const brain = { speed: () => 5.8, reply: async q => { asked.push('local:' + q); return 'Local answer.'; }, note() {}, history: () => [] };
  const claude = { off: () => false, limited: () => 0, ask: async (q, o) => { if (claude.limited()) return null; asked.push('claude:' + q); return o && o.onPart ? 'Claude answer.' : /lights/.test(q) ? 'Sure.\nACTION: make the lights blue' : 'Claude answer.'; } };
  const lights = { handle: async t => ({ say: `Lights: ${t}.` }) };
  const app = createApp({ engine, root: '.', brain, claude, lights });
  assert.equal((await askApp(app, 'explain how black holes form')).from, 'claude');
  assert.equal((await askApp(app, 'whats your favorite color')).from, 'claude', 'short ones too');
  const room = await askApp(app, 'can you make it feel like the ocean with the lights');
  assert.equal(room.say, 'Sure.', 'the command line is not read out'); assert.ok(!/ACTION/.test(room.say));
  claude.limited = () => 60000; // your plan's limit is reached: the PC answers
  assert.equal((await askApp(app, 'explain how planets form')).from, 'local');
  claude.limited = () => 0;
  process.env.CHAT_BRAIN = 'local'; brain.speed = () => 40; // the old way, by choice
  try { assert.equal((await askApp(app, 'explain how stars form')).from, 'local'); } finally { delete process.env.CHAT_BRAIN; }
});

test('"how long did that take" says where the time went', async () => {
  const engine = { summary: () => ({ leaderboard: [], prices: {}, market: { open: false } }) };
  const empty = await askApp(createApp({ engine, root: '.', claude: null }), 'how long did that take');
  assert.match(empty.say, /haven't timed anything/);
  const agent = { lastRun: () => ({ at: Date.now(), ms: 21000, thinkMs: 15000, steps: 4 }) };
  const inb = { timings: () => ({ start: 3000, load: 2500, loadAt: Date.now() - 5000 }) };
  const r = await askApp(createApp({ engine, root: '.', claude: null, agent, inb }), 'why was that so slow');
  assert.match(r.say, /21 seconds: 4 steps, and 15 seconds of that was me thinking/);
});

test('the local AI lets go of memory sooner on a PC that is short on it', async () => {
  const { keepAlive } = await import('../chat.js');
  const GB = 1024 ** 3;
  assert.equal(keepAlive({ env: {}, total: 32 * GB, free: 16 * GB }), '2h');
  assert.equal(keepAlive({ env: {}, total: 8 * GB, free: 3 * GB }), '5m');
  assert.equal(keepAlive({ env: {}, total: 8 * GB, free: 1 * GB }), '1m');
  assert.equal(keepAlive({ env: { OLLAMA_KEEP: '5m' }, total: 32 * GB, free: 16 * GB }), '5m');
});

test('the local AI can let go of its memory when the PC runs short, but not mid-conversation', async () => {
  const { chatBrain } = await import('../chat.js');
  const calls = [];
  const brain = chatBrain({ fetchFn: async (u, o) => { calls.push({ u, body: o && o.body ? JSON.parse(o.body) : null }); return { ok: false, json: async () => ({}) }; } });
  assert.equal(await brain.unload(), false, 'no model picked yet');
});


test('"how much Claude have I used" counts what Jarvis asked for today', async () => {
  const engine = { summary: () => ({ leaderboard: [], prices: {}, market: { open: false } }) };
  const claude = { off: () => false, limited: () => 0, ask: async () => null, usage: () => ({ chat: 12, web: 2, background: 3, limitedMin: 0 }) };
  const r = await askApp(createApp({ engine, root: '.', claude }), 'how much claude have i used');
  assert.match(r.say, /17 times: 12 chats, 2 web lookups, 3 for background work/);
  assert.match(r.say, /Settings, under Usage/);
});
