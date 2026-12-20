import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wishList, parseIdea, builtInIdeas, ideaPrompt } from '../wishlist.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wish-'));

test('ideas from the AI are cleaned up, and bad ones are dropped', () => {
  const i = parseIdea('Sure! {"title":"USB mic <b>","why":"Hears you better. https://evil.example/x","price":"about $30","query":"usb mic","store":"nowhere"}');
  assert.equal(i.title, 'USB mic b'); assert.doesNotMatch(i.why, /http/); assert.equal(i.store, 'amazon');
  assert.equal(parseIdea('{"title":"Casino chips","query":"casino chips","store":"amazon"}'), null);
  assert.equal(parseIdea('no json here'), null);
  assert.match(ideaPrompt({ hw: { ramGB: 8 }, have: ['A'], said: ['B'] }), /Already suggested.*A[\s\S]*said no to: B/);
  assert.ok(builtInIdeas({ ramGB: 8, vramGB: 0 }).some(i => /graphics card/i.test(i.title)));
  assert.ok(!builtInIdeas({ ramGB: 32, vramGB: 12 }).some(i => /graphics card|memory/i.test(i.title)));
});

test('one idea a day in the daytime; Yes only opens the store; No is remembered', async () => {
  let t = Date.UTC(2026, 11, 20, 15), hour = 15, asked = 0;
  const claude = { think: async p => { asked++; return /USB desk mic/.test(p) ? '{"title":"Ring light","why":"Better TikToks.","price":"about $25","query":"ring light","store":"amazon"}' : '{"title":"USB desk mic","why":"Hears you.","price":"about $30","query":"usb desk mic","store":"amazon"}'; } };
  const opened = [];
  const desktop = { handle: async text => { opened.push(text); return { say: 'Opened. You check out yourself.' }; } };
  const root = tmp();
  const w = wishList({ root, claude, desktop, hw: { ramGB: 8 }, env: {}, now: () => t, hourOf: () => hour });
  const first = await w.tick();
  assert.equal(first.title, 'USB desk mic');
  assert.equal(await w.tick(), null, 'not twice in one day');
  t += 25 * 3600000; hour = 22;
  assert.equal(await w.tick(), null, 'not at night');
  hour = 11;
  const second = await w.tick();
  assert.equal(second.title, 'Ring light', 'the AI is told what was already suggested');
  assert.equal(w.open().length, 2);
  assert.match((await w.answer(first.id, 'yes')).say, /check out yourself/);
  assert.deepEqual(opened, ['buy usb desk mic on amazon']);
  await w.answer(second.id, 'no');
  assert.equal(w.open().length, 0);
  // It remembers across restarts, and "no" goes into the next prompt.
  let prompt = '';
  const w2 = wishList({ root, claude: { think: async p => { prompt = p; return null; } }, desktop, hw: { ramGB: 8 }, env: {}, now: () => t + 30 * 3600000, hourOf: () => 12 });
  const third = await w2.tick();
  assert.match(prompt, /said no to: Ring light/);
  assert.ok(third && third.title, 'falls back to a built-in idea when the AI gives nothing');
  // "later" snoozes it for six hours.
  await w2.answer(third.id, 'later');
  assert.equal(w2.open().length, 0);
});

test('WISHLIST=off turns it off', async () => {
  const w = wishList({ root: tmp(), env: { WISHLIST: 'off' }, hourOf: () => 12 });
  assert.equal(await w.tick(), null);
});
