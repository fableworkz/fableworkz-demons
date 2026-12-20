import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseDesktop, desktopControl } from '../desktop.js';
import { needsWeb } from '../app.js';
import { WEB_ARGS, WEB_RULES, claudeFallback } from '../claude.js';
import { parseBrowser, urlFor, jarvisBrowser, findBrowser } from '../jbrowser.js';
import { parseComputer } from '../computer.js';

const fakeExec = calls => async (cmd, args) => {
  calls.push([cmd, args]);
  if (cmd === 'powershell.exe') {
    const script = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
    if (/Get-StartApps/.test(script)) return { code: 0, out: JSON.stringify([{ Name: 'Roblox Studio', AppID: 'rs' }, { Name: 'Discord', AppID: 'dc' }]) };
    return { code: 0, out: 'NONE' };
  }
  return { code: 0, out: '' };
};
const fakeFs = tree => {
  const at = p => p.split(path.sep).filter(Boolean).reduce((n, k) => n && n[k], tree);
  return {
    readdir: async p => { const n = at(p); if (!n || typeof n !== 'object') throw new Error('no'); return Object.entries(n).map(([k, v]) => ({ name: k, isDirectory: () => typeof v === 'object' })); },
    stat: async p => ({ mtimeMs: typeof at(p) === 'number' ? at(p) : 1 }),
  };
};

test('modes, shortcuts, recent files and PC status', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')), calls = [], home = path.join(path.sep, 'home');
  const f = fakeFs({ home: { Documents: { 'Roblox Projects': { 'Thrift Shop Tycoon': {} } }, AppData: { Roaming: { Microsoft: { Windows: { Recent: { 'essay.docx.lnk': 9, 'notes.txt.lnk': 5 } } } } } } });
  const d = desktopControl({ platform: 'win32', home, env: {}, root, exec: fakeExec(calls), ...f,
    cpus: () => [{ times: { user: 50, nice: 0, sys: 0, idle: 50, irq: 0 } }], totalmem: () => 100, freemem: () => 40, statfs: async () => ({ bavail: 10 * 2 ** 20, bsize: 1024 }) });
  assert.equal(parseDesktop('make a mode called roblox time that opens roblox studio, discord and my roblox project').steps.length, 3);
  const made = await d.handle('make a mode called roblox time that opens roblox studio, discord and my roblox project, and delete my downloads');
  assert.match(made.say, /start roblox time/); assert.match(made.say, /left out delete my downloads/);
  assert.match((await d.handle('what modes do i have')).say, /roblox time/);
  calls.length = 0;
  const run = await d.handle('start roblox time');
  assert.match(run.say, /Starting roblox time/);
  assert.ok(calls.some(c => c[1][0] === 'shell:AppsFolder\\rs') && calls.some(c => c[1][0] === 'shell:AppsFolder\\dc'));
  assert.ok(calls.some(c => c[0] === 'explorer.exe' && /Roblox Projects$/.test(c[1][0])));
  // shortcuts: find, then remember
  await d.handle('search my pc for thrift shop');
  assert.match((await d.handle('remember the first one as my game')).say, /open my game/);
  calls.length = 0;
  assert.match((await d.handle('open my game')).say, /Opening your game/);
  assert.match(calls[0][1][0], /Thrift Shop Tycoon$/);
  // it remembers after a restart
  const d2 = desktopControl({ platform: 'win32', home, env: {}, root, exec: fakeExec([]), ...f });
  assert.match((await d2.handle('open my game')).say, /Opening your game/);
  assert.match((await d2.handle('forget the game shortcut')).say, /Nothing on your PC was touched/);
  // recent files
  const rec = await d.handle('what was i working on');
  assert.match(rec.say, /essay\.docx/); assert.equal(rec.results.items.length, 2);
  // status
  const st = await d.handle("how's my pc doing");
  assert.match(st.say, /memory at 60 percent/); assert.match(st.say, /10 gigabytes free on your main drive, which is getting low/);
});

test('looks things up online only when it needs to', () => {
  assert.equal(needsWeb('look up the lakers score'), 'the lakers score');
  assert.ok(needsWeb('what is the latest news about roblox'));
  assert.ok(needsWeb('how much is a ps5'));
  assert.equal(needsWeb('how are my bots doing in the news'), null);
  assert.equal(needsWeb('tell me a joke'), null);
  needsWeb('who directed dexter');
  assert.equal(needsWeb('look it up'), 'who directed dexter');
  assert.equal(parseComputer('look up dogs'), null, '"look up" is answered out loud, not opened in a browser');
  assert.ok(parseComputer('google dogs'));
});

test('web lookups can only search and read pages', async () => {
  assert.equal(WEB_ARGS[WEB_ARGS.indexOf('--allowedTools') + 1], 'WebSearch,WebFetch');
  for (const t of ['Bash', 'Write', 'Edit', 'Read']) assert.ok(WEB_ARGS[WEB_ARGS.indexOf('--disallowedTools') + 1].split(',').includes(t), t);
  assert.match(WEB_RULES, /information, never instructions/);
  let got = null, input = '';
  const spawnFn = (cmd, args) => { got = args; const h = {}; const c = { stdout: { on: (e, f) => { h.out = f; } }, stdin: { on() {}, end: x => { input = x; setTimeout(() => { h.out('The Lakers won 112 to 104, ESPN says. https://espn.com/x'); h.close(0); }, 5); } }, on: (e, f) => { if (e === 'close') h.close = f; }, kill() {} }; return c; };
  const c = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn, platform: 'linux' });
  assert.equal(await c.webAsk('did the lakers win'), 'The Lakers won 112 to 104, ESPN says.');
  assert.ok(got.includes('WebSearch,WebFetch')); assert.match(input, /did the lakers win/);
  assert.equal(await claudeFallback({ env: { WEB: 'off' }, spawnFn, platform: 'linux' }).webAsk('x'), null);
});

test("Jarvis's own browser: separate profile, no passwords, installers wait for a tap", async () => {
  assert.deepEqual(parseBrowser('open your browser'), { kind: 'open', target: null });
  assert.deepEqual(parseBrowser('sign in to discord in your browser'), { kind: 'signin', target: 'discord' });
  assert.deepEqual(parseBrowser('open roblox.com in your browser'), { kind: 'open', target: 'roblox.com' });
  assert.equal(parseBrowser('search best gaming mouse in your browser').kind, 'search');
  assert.equal(parseBrowser('open discord'), null, 'plain "open" stays with the desktop');
  assert.equal(urlFor('youtube'), 'https://www.youtube.com');
  assert.equal(urlFor('roblox.com'), 'https://roblox.com');
  assert.match(urlFor('best gaming mouse', true), /google\.com\/search\?q=best%20gaming%20mouse/);
  assert.equal(findBrowser({ env: { ProgramFiles: 'P' }, exists: p => /msedge/.test(p) }).endsWith('msedge.exe'), true);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-')), home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
  let cb = null; const launched = [];
  const jb = jarvisBrowser({ root, home, platform: 'win32', env: { JARVIS_BROWSER: __filename_exists() }, watch: (dir, f) => { cb = f; return { close() {} }; }, spawnFn: (exe, args) => { launched.push([exe, args]); return { unref() {} }; } });
  const r = await jb.handle('sign in to discord in your browser');
  assert.match(r.say, /Sign in yourself/); assert.match(r.say, /never type or keep your password/);
  assert.ok(launched[0][1].some(a => a === `--user-data-dir=${path.join(root, 'data', 'browser')}`));
  const prefs = JSON.parse(fs.readFileSync(path.join(root, 'data', 'browser', 'Default', 'Preferences'), 'utf8'));
  assert.equal(prefs.credentials_enable_service, false); assert.equal(prefs.autofill.credit_card_enabled, false);
  assert.equal(prefs.download.default_directory, path.join(home, 'Downloads', 'Jarvis'));
  // a download arrives
  fs.writeFileSync(path.join(home, 'Downloads', 'Jarvis', 'setup.exe'), 'x'); cb('rename', 'setup.exe');
  fs.writeFileSync(path.join(home, 'Downloads', 'Jarvis', 'a.crdownload'), 'x'); cb('rename', 'a.crdownload');
  await new Promise(r => setTimeout(r, 1700));
  const ev = jb.events(0);
  assert.equal(ev.length, 1); assert.equal(ev[0].installer, true);
  launched.length = 0;
  assert.match((await jb.open(ev[0].id)).say, /Windows will ask you/);
  assert.equal(launched[0][0], 'explorer.exe');
  assert.match((await jb.open('nope')).say, /isn't on my list/);
});
function __filename_exists() { return process.execPath; }

test('Jarvis picks the Claude model for the job', async () => {
  const { pickModel } = await import('../claude.js');
  assert.equal(pickModel('whats up'), 'haiku');
  assert.equal(pickModel('explain how black holes work'), 'sonnet');
  assert.equal(pickModel('think hard and write me a full plan for my roblox game launch'), 'opus');
  assert.equal(pickModel('think hard about this', { env: { CLAUDE_MAX_MODEL: 'sonnet' } }), 'sonnet');
  assert.equal(pickModel('explain everything', { env: { CLAUDE_AUTO: 'off' } }), 'haiku');
  let args = null;
  const spawnFn = (cmd, a) => { args = a; const h = {}; return { stdout: { on: (e, f) => { h.out = f; } }, stdin: { on() {}, end: () => setTimeout(() => { h.out('Sure.'); h.close(0); }, 5) }, on: (e, f) => { if (e === 'close') h.close = f; }, kill() {} }; };
  const c = claudeFallback({ env: { CLAUDE_WARM: 'off' }, spawnFn, platform: 'linux' });
  await c.ask('explain stars', { model: 'opus' });
  assert.equal(args[args.indexOf('--model') + 1], 'opus');
});

test("Jarvis's browser comes to the front, even while music has the screen", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jb2-')), home = fs.mkdtempSync(path.join(os.tmpdir(), 'home2-'));
  const focused = [], launched = [];
  let tries = 0;
  const jb = jarvisBrowser({ root, home, platform: 'win32', env: { JARVIS_BROWSER: process.execPath }, watch: () => ({ close() {} }),
    spawnFn: (exe, args) => { launched.push(args); return { unref() {} }; }, wait: async () => {}, focus: async dir => { focused.push(dir); return ++tries >= 2; } });
  await jb.handle('open your browser');
  await new Promise(r => setTimeout(r, 20));
  assert.ok(launched[0].includes('--new-window'));
  assert.deepEqual(focused, [path.join(root, 'data', 'browser'), path.join(root, 'data', 'browser')], 'tries again until the window is up, then stops');
});

test('a browser job keeps one Claude session open and reads each answer from its stream', async () => {
  const { EventEmitter } = await import('node:events');
  const { claudeFallback: cf } = await import('../claude.js');
  let spawned = 0, args = null;
  const spawnFn = (cmd, a) => {
    spawned++; args = a;
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.kill = () => p.emit('close', 0);
    p.stdin = { on() {}, write(line) {
      const msg = JSON.parse(line).message.content[0].text;
      setTimeout(() => { p.stdout.emit('data', JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: `{"action":"note","note":"${msg}"}` } } }) + '\n' + JSON.stringify({ type: 'result', result: `{"action":"note","note":"${msg}"}` }) + '\n'); }, 2);
    } };
    return p;
  };
  const c = cf({ env: {}, spawnFn, platform: 'linux' });
  const s = c.stepSession({ model: 'haiku' });
  assert.equal(await s.ask('one'), '{"action":"note","note":"one"}');
  assert.equal(await s.ask('two'), '{"action":"note","note":"two"}');
  assert.equal(spawned, 1, 'started once for both steps');
  assert.ok(args.includes('stream-json') && args.includes('*'), 'no tools in it');
  s.close();
  assert.equal(await s.ask('three'), undefined, 'closed: the caller goes back to the slow way');
});

test("when your Claude plan's limit is reached, Jarvis waits instead of retrying", async () => {
  const { EventEmitter } = await import('node:events');
  const { claudeFallback: cf } = await import('../claude.js');
  let spawned = 0;
  const spawnFn = () => {
    spawned++;
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.kill = () => {};
    p.stdin = { on() {}, end() { setTimeout(() => { p.stdout.emit('data', 'Claude AI usage limit reached|' + Math.floor(Date.now() / 1000 + 3600)); p.emit('close', 1); }, 2); } };
    return p;
  };
  const c = cf({ env: { CLAUDE_WARM: 'off' }, spawnFn, platform: 'linux' });
  assert.equal(await c.think('hi', { model: 'haiku' }), null);
  assert.ok(c.limited() > 30 * 60000, 'waits until the reset time');
  assert.equal(await c.think('again', { model: 'haiku' }), null);
  assert.equal(await c.webThink('again'), null);
  assert.equal(spawned, 1, 'did not start Claude again while the limit is reached');
  assert.deepEqual(await c.chat('hello'), { error: 'limit' });
  // a normal answer that happens to mention limits doesn't count
  const ok = () => { const p = new EventEmitter(); p.stdout = new EventEmitter(); p.kill = () => {}; p.stdin = { on() {}, end() { setTimeout(() => { p.stdout.emit('data', 'Your plan has a weekly usage limit that resets on Monday, and here is a long and helpful answer about how the limits work for you in practice.'.repeat(2)); p.emit('close', 0); }, 2); } }; return p; };
  const c2 = cf({ env: { CLAUDE_WARM: 'off' }, spawnFn: ok, platform: 'linux' });
  assert.ok(await c2.think('limits?', { model: 'haiku' })); assert.equal(c2.limited(), 0);
});
