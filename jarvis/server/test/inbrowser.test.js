import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inBrowser, typedToUrl, okUrl } from '../inbrowser.js';

test('the address bar takes addresses or words', () => {
  assert.equal(typedToUrl('roblox.com'), 'https://roblox.com/');
  assert.equal(typedToUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.match(typedToUrl('best gaming mouse'), /google\.com\/search\?q=best%20gaming%20mouse/);
  assert.equal(okUrl('javascript:alert(1)'), null);
  assert.equal(okUrl('file:///C:/secret.txt'), null);
});

// A pretend Chrome: answers the remote-control messages the panel uses, and sends one picture of the page.
function fakeChrome(log) {
  return class {
    constructor(u) { this.url = u; this.readyState = 1; log.push(['connect', u]); setTimeout(() => this.onopen && this.onopen(), 5); }
    send(raw) {
      const m = JSON.parse(raw); log.push([m.method, m.params]);
      const reply = r => setTimeout(() => this.onmessage({ data: JSON.stringify({ id: m.id, result: r }) }), 1);
      if (m.method === 'Target.createTarget') return reply({ targetId: 'T1' });
      if (m.method === 'Target.attachToTarget') return reply({ sessionId: 'S1' });
      if (m.method === 'Page.getNavigationHistory') return reply({ currentIndex: 1, entries: [{ id: 1 }, { id: 2 }] });
      if (m.method === 'Page.startScreencast') { reply({}); setTimeout(() => this.onmessage({ data: JSON.stringify({ method: 'Page.screencastFrame', sessionId: 'S1', params: { data: 'AAAA', sessionId: 7 } }) }), 5); return; }
      reply({});
    }
    close() { this.readyState = 3; }
  };
}

test('opens pages in the panel, streams the picture, and passes clicks and typing through', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inb-')), home = fs.mkdtempSync(path.join(os.tmpdir(), 'inbh-')), log = [];
  let args = null;
  const spawnFn = (exe, a) => { args = a; const dir = a.find(x => x.startsWith('--user-data-dir=')).slice(16); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'DevToolsActivePort'), '9333\n/devtools/browser/abc'); return { on() {}, kill() {} }; };
  const b = inBrowser({ root, home, env: { JARVIS_BROWSER: process.execPath }, platform: 'win32', spawnFn, WS: fakeChrome(log), wait: () => new Promise(r => setTimeout(r, 1)) });
  const seen = [];
  b.watch({ write: s => seen.push(JSON.parse(s.slice(6))), on() {} });
  const r = await b.open('https://www.roblox.com/');
  assert.equal(r.inapp, true); assert.match(r.say, /roblox\.com/);
  assert.ok(args.includes('--headless=new') && args.includes('--remote-debugging-address=127.0.0.1'), 'runs without its own window and only listens on this computer');
  assert.deepEqual(log[0], ['connect', 'ws://127.0.0.1:9333/devtools/browser/abc']);
  assert.ok(log.some(([m, p]) => m === 'Browser.setDownloadBehavior' && p.downloadPath === path.join(home, 'Downloads', 'Jarvis')));
  assert.ok(log.some(([m, p]) => m === 'Page.navigate' && p.url === 'https://www.roblox.com/'));
  await new Promise(r => setTimeout(r, 120));
  assert.ok(seen.some(x => x.frame === 'AAAA'), 'the picture reaches the panel');
  assert.ok(log.some(([m]) => m === 'Page.screencastFrameAck'));
  await b.input({ type: 'mouse', event: 'down', x: 100, y: 50, clicks: 1 });
  assert.deepEqual(log.at(-1), ['Input.dispatchMouseEvent', { type: 'mousePressed', x: 100, y: 50, button: 'left', clickCount: 1, deltaX: 0, deltaY: 0 }]);
  await b.input({ type: 'key', key: 'a', code: 'KeyA' });
  assert.ok(log.some(([m, p]) => m === 'Input.dispatchKeyEvent' && p.type === 'keyDown' && p.text === 'a'));
  await b.input({ type: 'text', text: 'hello' });
  assert.deepEqual(log.at(-1), ['Input.insertText', { text: 'hello' }]);
  await b.nav('back');
  assert.deepEqual(log.at(-1), ['Page.navigateToHistoryEntry', { entryId: 1 }]);
  assert.match((await b.open('javascript:alert(1)')).say, /can't open/);
  await b.close();
  assert.equal(b.running(), true, 'closing the panel keeps the browser warm so it opens instantly next time');
  assert.deepEqual(log.filter(([m]) => m === 'Page.navigate').at(-1), ['Page.navigate', { url: 'about:blank' }]);
  assert.ok(args.includes('--disable-extensions'), 'runs light');
  assert.ok(log.some(([m, p]) => m === 'Network.setBlockedURLs' && p.urls.some(u => /doubleclick/.test(u))), 'skips ads and trackers');
  assert.ok(b.timings().start >= 0);
  await b.quit();
  assert.equal(b.running(), false);
});

test('closing the panel while Jarvis works only hides it; the job keeps going', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inb-')), home = fs.mkdtempSync(path.join(os.tmpdir(), 'inbh-')), log = [];
  const spawnFn = (exe, a) => { const dir = a.find(x => x.startsWith('--user-data-dir=')).slice(16); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'DevToolsActivePort'), '9333\n/devtools/browser/abc'); return { on() {}, kill() {} }; };
  const b = inBrowser({ root, home, env: { JARVIS_BROWSER: process.execPath }, platform: 'win32', spawnFn, WS: fakeChrome(log), wait: () => new Promise(r => setTimeout(r, 1)) });
  await b.open('https://example.com/');
  b.working(true, 'Researching');
  await b.close();
  assert.ok(!log.some(([m, p]) => m === 'Page.navigate' && p.url === 'about:blank'), 'the page Jarvis is working on stays');
  assert.equal(await b.quit(), false); assert.equal(b.running(), true);
  b.working(false);
  await b.close();
  assert.ok(log.some(([m, p]) => m === 'Page.navigate' && p.url === 'about:blank'));
  await b.quit();
});

test('uses a browser left over from last time instead of starting a second one', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inb-')), home = fs.mkdtempSync(path.join(os.tmpdir(), 'inbh-')), log = [];
  fs.mkdirSync(path.join(root, 'data', 'browser'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data', 'browser', 'DevToolsActivePort'), '9444\n/devtools/browser/old');
  let spawned = 0;
  const b = inBrowser({ root, home, env: { JARVIS_BROWSER: process.execPath }, platform: 'win32', spawnFn: () => { spawned++; return { on() {}, kill() {} }; }, WS: fakeChrome(log),
    fetchFn: async u => ({ ok: u === 'http://127.0.0.1:9444/json/version' }), wait: () => new Promise(r => setTimeout(r, 1)) });
  const r = await b.open('https://example.com/');
  assert.equal(r.inapp, true); assert.equal(spawned, 0);
  assert.deepEqual(log[0], ['connect', 'ws://127.0.0.1:9444/devtools/browser/old']);
  await b.quit();
  assert.ok(log.some(([m]) => m === 'Browser.close'), 'quitting closes it too');
});

test('the live picture only runs while someone is watching the panel', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inb-')), home = fs.mkdtempSync(path.join(os.tmpdir(), 'inbh-')), log = [];
  const spawnFn = (exe, a) => { const dir = a.find(x => x.startsWith('--user-data-dir=')).slice(16); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'DevToolsActivePort'), '9333\n/devtools/browser/abc'); return { on() {}, kill() {} }; };
  const b = inBrowser({ root, home, env: { JARVIS_BROWSER: process.execPath }, platform: 'win32', spawnFn, WS: fakeChrome(log), wait: () => new Promise(r => setTimeout(r, 1)) });
  let closeViewer;
  b.watch({ write() {}, on: (ev, f) => { if (ev === 'close') closeViewer = f; } });
  await b.open('https://example.com/');
  const starts = () => log.filter(([m]) => m === 'Page.startScreencast').length, stops = () => log.filter(([m]) => m === 'Page.stopScreencast').length;
  assert.equal(starts(), 1);
  closeViewer(); await new Promise(r => setTimeout(r, 10));
  assert.equal(stops(), 1, 'nobody watching: the picture stops, the page keeps working');
  b.watch({ write() {}, on() {} }); await new Promise(r => setTimeout(r, 10));
  assert.equal(starts(), 2, 'watching again: it starts again');
  await b.quit();
});
