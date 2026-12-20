import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { parseBreakdown, breakdownManager, listVideos, breakdownArgs, readStep } from '../breakdowns.js';

test('parses what you say about breakdown videos', () => {
  assert.deepEqual(parseBreakdown('make a breakdown video'), { act: 'make', name: null, notes: '' });
  assert.deepEqual(parseBreakdown('work on my blunder breakdown'), { act: 'make', name: null, notes: '' });
  assert.deepEqual(parseBreakdown('make a breakdown of breaking bad'), { act: 'make', name: 'breaking bad', notes: '' });
  assert.deepEqual(parseBreakdown('make the breakdown for dexter and make it shorter'), { act: 'make', name: 'dexter', notes: 'make it shorter' });
  assert.deepEqual(parseBreakdown('change the breakdown for dexter so the narration is faster'), { act: 'make', name: 'dexter', notes: 'the narration is faster', change: true });
  assert.deepEqual(parseBreakdown('play my breakdown'), { act: 'open', name: null });
  assert.deepEqual(parseBreakdown('list my breakdowns'), { act: 'list' });
  assert.deepEqual(parseBreakdown('open my breakdown folder'), { act: 'folder' });
  assert.equal(parseBreakdown('my car broke down'), null);
});

function fakeSpawn(calls, { reply = 'Made a 70 second video.', makeFile = null } = {}) {
  return (cmd, args, opts) => {
    const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stdin = new EventEmitter(); c.kill = () => {}; c.unref = () => {};
    c.stdin.end = s => { calls.push({ cmd, args, opts, input: s }); setTimeout(() => { if (makeFile) fs.writeFileSync(makeFile(opts.cwd), 'x'); c.stdout.emit('data', JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'TodoWrite', input: { todos: [{ content: 'Time the words', status: 'completed' }, { content: 'Draw the cards', activeForm: 'Drawing the cards', status: 'in_progress' }] } }] } }) + '\n' + JSON.stringify({ type: 'result', result: reply }) + '\n'); c.emit('close', 0); }, 5); };
    if (!String(cmd).startsWith('claude')) calls.push({ cmd, args });
    return c;
  };
}

test('first time: makes the Breakdowns folder with a recipe; then builds a video after your Yes', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-')), calls = [], done = [];
  const pm = breakdownManager({ home, platform: 'linux', spawnFn: fakeSpawn(calls, { makeFile: cwd => path.join(cwd, `${path.basename(cwd)}_FINAL.mp4`) }), onDone: r => done.push(r) });
  const first = await pm.voice('make a breakdown video');
  assert.match(first.say, /made a Breakdowns folder/);
  assert.ok(fs.existsSync(path.join(home, 'Documents', 'Breakdowns', 'CLAUDE.md')));
  assert.match((await pm.voice('make a breakdown video')).say, /don't see a clip/);
  const dir = path.join(home, 'Documents', 'Breakdowns', 'dexter'); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'clip.mp4'), 'x');
  const ask = await pm.voice('make a breakdown video and keep it under a minute');
  assert.match(ask.confirm, /^brk-/); assert.match(ask.say, /Tap Yes/);
  assert.equal(calls.length, 0, 'nothing runs before your Yes');
  assert.match(pm.confirm(ask.confirm, true).say, /On it/);
  assert.match(pm.confirm(ask.confirm, true).say, /expired/);
  await new Promise(r => setTimeout(r, 30));
  const c = calls.find(x => x.input);
  assert.equal(c.opts.cwd, dir);
  assert.match(c.input, /clip clip\.mp4/); assert.match(c.input, /keep it under a minute/); assert.match(c.input, /Don't post or upload/);
  assert.ok(c.args.includes('acceptEdits') && !c.args.includes('--continue'));
  assert.ok(c.args.includes('Bash(pip:*)') && c.args.includes('Bash(rm:*)') && c.args.indexOf('Bash(rm:*)') > c.args.indexOf('--disallowedTools'));
  assert.equal(done[0].ok, true); assert.match(done[0].say, /is ready.*Posting it is yours/);
  assert.equal(listVideos(path.join(home, 'Documents', 'Breakdowns'))[0].done, 'dexter_FINAL.mp4');
  // A change continues the same Claude Code conversation in that folder.
  const ch = await pm.voice('change the breakdown for dexter so the narration is faster');
  pm.confirm(ch.confirm, true); await new Promise(r => setTimeout(r, 30));
  assert.ok(calls.filter(x => x.input).at(-1).args.includes('--continue'));
});

test('on Windows the fixed words are quoted, and your words go in by stdin', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-')), calls = [];
  const dir = path.join(home, 'Documents', 'Breakdowns', 'show'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'a.mov'), 'x');
  const pm = breakdownManager({ home, platform: 'win32', spawnFn: fakeSpawn(calls), envFn: () => ({}), toolsFn: async () => [] });
  const a = await pm.voice('make a breakdown video and say del * at the end'); pm.confirm(a.confirm, true);
  await new Promise(r => setTimeout(r, 30));
  const c = calls.find(x => x.input);
  assert.match(c.cmd, / "Bash\(python -m pip:\*\)" /); assert.ok(!/del \*/.test(c.cmd)); assert.match(c.input, /del \*/);
  assert.ok(breakdownArgs({ resume: true }).includes('--continue'));
});

test('missing video tools are named before anything starts', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-')), calls = [];
  const dir = path.join(home, 'Documents', 'Breakdowns', 'show'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'a.mp4'), 'x');
  const pm = breakdownManager({ home, platform: 'win32', spawnFn: fakeSpawn(calls), envFn: () => ({}), toolsFn: async () => ['ffmpeg', 'faster-whisper'] });
  const r = await pm.voice('make a breakdown video');
  assert.ok(!r.confirm); assert.match(r.say, /missing ffmpeg, faster-whisper.*winget install Gyan\.FFmpeg.*py -m pip install faster-whisper/);
  const { missingTools } = await import('../breakdowns.js');
  const seen = [];
  const miss = await missingTools({ platform: 'win32', exec: async (cmd, args) => { seen.push([cmd, ...args].join(' ')); return !/faster_whisper|piper/.test(args.join(' ')); } });
  assert.deepEqual(miss, ['faster-whisper', 'piper-tts']);
});

test('the bar at the top follows what Claude Code is doing', () => {
  const st = { done: 0, total: 0, what: '', final: '' };
  readStep(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ffmpeg -i clip.mp4 x.mkv' } }] } }), st);
  assert.equal(st.what, 'Cutting and joining the video');
  readStep(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'TodoWrite', input: { todos: [{ content: 'a', status: 'completed' }, { content: 'b', status: 'completed' }, { content: 'Mix the audio', activeForm: 'Mixing the audio', status: 'in_progress' }, { content: 'd', status: 'pending' }] } }] } }), st);
  assert.deepEqual([st.done, st.total, st.what], [2, 4, 'Mixing the audio']);
  readStep('not json', st);
  readStep(JSON.stringify({ type: 'result', result: 'Made it. 72 seconds.' }), st);
  assert.equal(st.final, 'Made it. 72 seconds.');
});
