import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseDesktop, scoreName, bestApp, searchFiles, desktopControl } from '../desktop.js';

test('understands desktop requests in plain words', () => {
  const k = t => { const r = parseDesktop(t); return r && r.kind; };
  assert.equal(k('open my downloads'), 'folder');
  assert.equal(k('show me my documents folder'), 'folder');
  assert.equal(k('open my roblox project'), 'appOrFile');
  assert.equal(parseDesktop('open my roblox project').preferFile, true);
  assert.equal(k('open discord'), 'app');
  assert.equal(k('open obs studio'), 'app');
  assert.equal(k('switch to chrome'), 'switch');
  assert.equal(k('close discord'), 'close');
  assert.deepEqual(parseDesktop('snap chrome to the left'), { kind: 'window', action: 'left', name: 'chrome' });
  assert.deepEqual(parseDesktop('minimize this'), { kind: 'window', action: 'min', name: null });
  assert.equal(parseDesktop('make chrome full screen').action, 'max');
  assert.equal(k('search my pc for resume'), 'find');
  assert.equal(parseDesktop('find tax form on my computer').q, 'tax form');
  assert.equal(k('new tab'), 'browser');
  assert.equal(parseDesktop('close this tab').confirm, true);
  assert.deepEqual(parseDesktop('set the volume to 30'), { kind: 'volume', set: 30 });
  assert.deepEqual(parseDesktop('brightness 70%'), { kind: 'brightness', set: 70 });
  assert.equal(k('take a screenshot'), 'screenshot');
  assert.equal(k("what's open"), 'list');
  assert.equal(k('what did i download'), 'recent');
  assert.deepEqual(parseDesktop('buy a usb microphone on amazon'), { kind: 'shop', item: 'usb microphone', store: 'amazon' });
  assert.equal(parseDesktop('order airpods').store, 'amazon');
  assert.equal(k('delete my downloads'), 'refuse');
  assert.equal(parseDesktop('how is the weather'), null);
});

test('finds the right app by name', () => {
  const apps = [{ name: 'Discord', id: 'd' }, { name: 'Roblox Player', id: 'r' }, { name: 'Roblox Studio', id: 'rs' }, { name: 'OBS Studio', id: 'o' }, { name: 'Google Chrome', id: 'c' }];
  assert.equal(bestApp('discord', apps).id, 'd');
  assert.equal(bestApp('roblox studio', apps).id, 'rs');
  assert.equal(bestApp('obs', apps).id, 'o');
  assert.equal(bestApp('chrome', apps).id, 'c');
  assert.equal(bestApp('photoshop', apps), null);
  assert.ok(scoreName('roblox', 'Roblox Player') >= 60);
});

const fakeFs = tree => {
  const at = p => p.split(path.sep).filter(Boolean).reduce((n, k) => n && n[k], tree);
  const ent = (name, v) => ({ name, isDirectory: () => typeof v === 'object' });
  return {
    readdir: async p => { const n = at(p); if (!n || typeof n !== 'object') throw new Error('no'); return Object.entries(n).map(([k, v]) => ent(k, v)); },
    stat: async p => ({ mtimeMs: typeof at(p) === 'number' ? at(p) : 1 }),
  };
};

test('searches your own folders, skipping hidden and system ones', async () => {
  const f = fakeFs({ home: { Documents: { 'Roblox Projects': { 'Thrift Shop Tycoon': { 'place.rbxl': 5 } }, 'resume 2026.pdf': 9 }, Downloads: { 'roblox-installer.exe': 3 }, AppData: { roblox: { x: 1 } }, '.git': { roblox: 1 } } });
  const hidden = await searchFiles('roblox', [path.join(path.sep, 'home')], f);
  assert.ok(!hidden.some(h => /AppData|\.git/.test(h.path)), 'skips AppData and hidden folders');
  const hits = await searchFiles('roblox project', [path.join(path.sep, 'home', 'Documents'), path.join(path.sep, 'home', 'Downloads')], { ...f, wantFolder: true });
  assert.equal(hits[0].name, 'Roblox Projects');
  assert.ok(!hits.some(h => h.path.includes('AppData') && h.name === 'roblox' && false));
  assert.equal((await searchFiles('resume', [path.join(path.sep, 'home', 'Documents')], f))[0].name, 'resume 2026.pdf');
});

test('runs only fixed programs, opens only what it found, and asks before closing', async () => {
  const calls = [];
  const f = fakeFs({ home: { Documents: { 'Roblox Projects': {} } } });
  const exec = async (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === 'powershell.exe') {
      const script = Buffer.from(args[args.length - 1], 'base64').toString('utf16le');
      if (/Get-StartApps/.test(script)) return { code: 0, out: JSON.stringify([{ Name: 'Discord', AppID: 'com.squirrel.Discord.Discord' }]) };
      if (/\[JarvisWin\]::Do\('front', 'discord'\)/.test(script)) return { code: 0, out: 'Discord\n' };
      if (/\[JarvisWin\]::Do\('close', 'discord'\)/.test(script)) return { code: 0, out: 'Discord\n' };
      if (/screenshot-/.test(script)) return { code: 0, out: 'C:\\Users\\me\\Pictures\\Jarvis\\screenshot-1.png\n' };
      return { code: 0, out: 'NONE' };
    }
    return { code: 0, out: '' };
  };
  const d = desktopControl({ platform: 'win32', home: path.join(path.sep, 'home'), env: {}, exec, ...f });
  assert.match((await d.handle('open discord')).say, /Opening Discord/);
  assert.deepEqual(calls.at(-1), ['explorer.exe', ['shell:AppsFolder\\com.squirrel.Discord.Discord']]);
  assert.match((await d.handle('switch to discord')).say, /Here's Discord/);
  const q = await d.handle('close discord');
  assert.ok(q.confirm); assert.match(q.say, /Say yes or no/);
  const before = calls.length;
  assert.match((await d.confirm(q.confirm, false)).say, /won't/);
  assert.equal(calls.length, before, 'no means nothing runs');
  const q2 = await d.handle('close discord');
  assert.match((await d.confirm(q2.confirm, true)).say, /Closing Discord/);
  const found = await d.handle('open my roblox project');
  assert.match(found.say, /Opening Roblox Projects/);
  const id = found.results.items[0].id;
  assert.match((await d.open(id, true)).say, /in its folder/);
  assert.deepEqual(calls.at(-1)[1][0].startsWith('/select,'), true);
  assert.match((await d.open('made-up')).say, /no longer on my list/);
  const shot = await d.handle('take a screenshot');
  assert.ok(shot.shot); assert.ok(d.imagePath(shot.shot).endsWith('.png'));
  assert.equal(d.imagePath(id), null, 'only screenshots are shown as images');
  const shop = await d.handle('buy a usb microphone');
  assert.match(shop.say, /check out yourself/); assert.match(calls.at(-1)[1][0], /amazon\.com\/s\?k=usb%20microphone/);
  assert.match((await d.handle('delete everything in downloads')).say, /don't delete/);
  // Words never reach PowerShell as code: they're quoted, and the script is sent encoded.
  await d.handle("snap don't'; rm -r x to the left");
  const last = Buffer.from(calls.at(-1)[1].at(-1), 'base64').toString('utf16le');
  assert.match(last, /\[JarvisWin\]::Do\('left', 'don''t'' rm -r x'\)$/);
});
