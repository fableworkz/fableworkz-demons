import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ambient, sceneFor } from '../ambient.js';

const fakeLights = (st = {}) => { const fades = []; let status = { on: true, music: false, idle: false, manualAt: 0, ...st }; return { fades, set: s => { status = { ...status, ...s }; }, status: () => status, fade: async f => { fades.push(f); return { ok: true }; } }; };

test('the room follows the time of day, only while you are here and the lights are free', async () => {
  assert.equal(sceneFor(8).name, 'morning'); assert.equal(sceneFor(19).name, 'evening'); assert.equal(sceneFor(2).name, 'late night'); assert.equal(sceneFor(23).name, 'night');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amb-'));
  let t = Date.UTC(2026, 11, 20, 18), hour = 19;
  const lights = fakeLights();
  const a = ambient({ root, lights, env: {}, now: () => t, hourOf: () => hour });
  assert.equal(await a.tick(), null, 'not while you are away');
  a.seen();
  assert.equal(await a.tick(), 'evening'); assert.deepEqual(lights.fades[0].rgb, [255, 140, 40]);
  assert.equal(await a.tick(), null, 'already the evening scene');
  hour = 22; lights.set({ music: true });
  assert.equal(await a.tick(), null, 'music drives the lights');
  lights.set({ music: false, manualAt: t - 30 * 60000 });
  assert.equal(await a.tick(), null, 'you set them yourself half an hour ago');
  lights.set({ manualAt: t - 3 * 3600000 });
  assert.equal(await a.tick(), 'night');
  assert.match(a.set(false).say, /leave your lights/); hour = 2;
  assert.equal(await a.tick(), null, 'turned off');
  assert.equal(await ambient({ root, lights, env: { AMBIENT: 'off' }, now: () => t, hourOf: () => 8 }).tick(), null);
});

test('welcome back: the room comes up and Jarvis says what is waiting', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amb-'));
  const lights = fakeLights();
  const a = ambient({ root, lights, env: {}, now: () => Date.UTC(2026, 11, 20, 15, 5), hourOf: () => 9, extras: async () => ['One money idea is waiting for you.'] });
  const w = await a.welcome(45 * 60000);
  assert.match(w.say, /^Good morning, sir\. It's \d{1,2}:05 (AM|PM)\. One money idea is waiting for you\.$/);
  assert.equal(lights.fades.length, 1); assert.equal(lights.fades[0].ms, 4000);
});

test('never fights the music: hands off while a song plays, in a pause and between songs', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'amb-'));
  let t = Date.UTC(2026, 11, 20, 18);
  const lights = fakeLights();
  const a = ambient({ root, lights, env: {}, now: () => t, hourOf: () => 19 });
  a.seen({ music: true });
  assert.equal(await a.tick(), null, 'a song is playing');
  t += 5 * 60000; a.seen();
  assert.equal(await a.tick(), null, 'paused 5 minutes ago: maybe it starts again');
  lights.set({ musicAt: t - 60000 });
  t += 6 * 60000; a.seen();
  assert.equal(await a.tick(), null, 'the lights followed a song 7 minutes ago');
  t += 10 * 60000; a.seen();
  assert.equal(await a.tick(), 'evening', 'quiet for 10 minutes: the room can change');
});
