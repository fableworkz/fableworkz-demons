import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { listProjects, findProject, parseProjects, projectsManager, ASK_ARGS, WORK_ARGS } from '../projects.js';

function fakeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'jh-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jw-'));
  const mk = (name, lines, ageMin) => {
    const folder = path.join(work, name); fs.mkdirSync(folder, { recursive: true });
    const dir = path.join(home, '.claude', 'projects', name.replace(/\W/g, '-')); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 's1.jsonl');
    fs.writeFileSync(f, lines(folder).map(x => JSON.stringify(x)).join('\n') + '\n');
    const t = new Date(Date.now() - ageMin * 60000); fs.utimesSync(f, t, t);
    return folder;
  };
  const fw = mk('fable workz', p => [{ type: 'user', cwd: p, message: { role: 'user', content: 'set up the agent team' } }, { type: 'assistant', cwd: p, message: { content: [{ type: 'text', text: 'Done, five agents.' }] } }, { type: 'summary', summary: 'Multi-agent team setup' }], 30);
  const jv = mk('jarvis', p => [{ type: 'user', cwd: p, message: { role: 'user', content: [{ type: 'text', text: 'make the lights pulse' }] } }], 5);
  return { home, fw, jv };
}

test('lists Claude Code projects, newest first, with what they were about', () => {
  const { home, fw } = fakeHome();
  const list = listProjects({ home, skip: [] });
  assert.deepEqual(list.map(p => p.name), ['jarvis', 'fable workz']);
  const f = list[1];
  assert.equal(f.path, fw); assert.equal(f.summary, 'Multi-agent team setup'); assert.equal(f.lastAsk, 'set up the agent team');
  assert.equal(listProjects({ home, skip: [] , exists: () => false }).length, 0, 'folders that are gone are left out');
});

test('finds a project by what you call it', () => {
  const list = [{ name: 'fable workz', path: 'C:\\Users\\s\\Documents\\fable workz' }, { name: 'jarvis', path: 'C:\\code\\jarvis' }];
  assert.equal(findProject(list, 'fable workz').name, 'fable workz');
  assert.equal(findProject(list, 'fableworkz').name, 'fable workz');
  assert.equal(findProject(list, 'the jarvis one').name, 'jarvis');
  assert.equal(findProject(list, 'roblox'), null);
});

test('parses what you say about projects', () => {
  assert.deepEqual(parseProjects('list my projects'), { act: 'list' });
  assert.deepEqual(parseProjects('What Claude projects do I have?'), { act: 'list' });
  assert.equal(parseProjects("how's my fable workz project going").act, 'ask');
  assert.equal(parseProjects("how's my fable workz project going").name, 'fable workz');
  assert.deepEqual(parseProjects('have my jarvis project fix the typo in the readme'), null);
  assert.deepEqual(parseProjects('tell my jarvis project to fix the typo in the readme'), { act: 'work', name: 'jarvis', task: 'fix the typo in the readme' });
  assert.deepEqual(parseProjects('in my jarvis project, add a dark mode'), { act: 'work', name: 'jarvis', task: 'add a dark mode' });
  assert.deepEqual(parseProjects('open my jarvis project in claude code'), { act: 'open', name: 'jarvis' });
  assert.deepEqual(parseProjects('open my claude projects online'), { act: 'web' });
  assert.equal(parseProjects('play my workout playlist'), null);
});

function fakeSpawn(calls, reply = 'All good.') {
  return (cmd, args, opts) => {
    const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stdin = new EventEmitter();
    let input = ''; c.stdin.end = s => { input = s; calls.push({ cmd, args, opts, input }); setTimeout(() => { c.stdout.emit('data', (Array.isArray(args) ? args.includes('stream-json') : String(cmd).includes('stream-json')) ? JSON.stringify({ type: 'result', result: reply }) + '\n' : reply); c.emit('close', 0); }, 5); };
    c.kill = () => {}; c.unref = () => {};
    if (cmd !== 'claude') calls.push({ cmd, args });
    return c;
  };
}

test('ask is read only; work waits for your Yes and can only edit files', async () => {
  const { home, jv } = fakeHome(), calls = [], done = [];
  const pm = projectsManager({ home, skip: [], platform: 'linux', spawnFn: fakeSpawn(calls, 'Lights now pulse with the music.'), onDone: r => done.push(r) });
  const a = await pm.voice("how's my jarvis project going");
  assert.equal(a.say, 'Lights now pulse with the music.');
  assert.equal(calls[0].opts.cwd, jv);
  assert.deepEqual(calls[0].args, ASK_ARGS);
  assert.ok(ASK_ARGS.includes('plan') && /Bash,Edit,Write/.test(ASK_ARGS.join(' ')));
  const w = await pm.voice('tell my jarvis project to add a dark mode');
  assert.match(w.confirm, /^proj-/); assert.match(w.say, /Tap Yes/);
  assert.equal(calls.length, 1, 'nothing runs before your Yes');
  assert.equal(pm.confirm(w.confirm, false).say, 'Okay, I left it alone.');
  assert.match(pm.confirm(w.confirm, true).say, /expired/, 'a token works once');
  const w2 = await pm.voice('tell my jarvis project to add a dark mode');
  assert.match(pm.confirm(w2.confirm, true).say, /On it/);
  await new Promise(r => setTimeout(r, 30));
  assert.deepEqual(calls[1].args, WORK_ARGS);
  assert.ok(WORK_ARGS.join(' ').includes('--disallowedTools Bash'));
  assert.match(calls[1].input, /Task: add a dark mode/);
  assert.equal(done[0].ok, true); assert.match(done[0].say, /^jarvis is done\./);
  assert.match((await pm.voice('ask my roblox project anything')).say, /couldn't find/);
});

test('on Windows the command line is fixed words; your words go in by stdin', async () => {
  const { home } = fakeHome(), calls = [];
  const pm = projectsManager({ home, skip: [], platform: 'win32', spawnFn: fakeSpawn(calls) });
  await pm.voice('ask my jarvis project what does it do & del *');
  const c = calls.find(x => x.input);
  assert.ok(!/&|what does/.test(c.cmd)); assert.match(c.input, /del \*/);
});
