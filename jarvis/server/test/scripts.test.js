import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scriptHelper, quizRounds, guessMatches } from '../scripts.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'js-')), 'scripts.json');

test('script helper asks Claude once with the topic, length and style, and keeps the draft', async () => {
  const asked = [];
  const claude = { think: async (p, o) => { asked.push({ p, o }); return 'HOOK\n**What if** a movie was a chess game?\nBEATS\n1. 0:00-0:05 ...'; } };
  const file = tmp();
  const h = scriptHelper({ file, claude });
  const r = await h.write({ topic: 'a detective show as a chess game', seconds: 30, style: 'fast cuts, funny voiceover' });
  assert.match(r.draft.text, /^HOOK/); assert.doesNotMatch(r.draft.text, /\*\*/);
  assert.match(asked[0].p, /a detective show as a chess game/); assert.match(asked[0].p, /about 30 seconds/); assert.match(asked[0].p, /fast cuts, funny voiceover/);
  assert.match(asked[0].p, /under ten words/); assert.equal(asked[0].o.model, 'sonnet');
  const again = scriptHelper({ file, claude });
  assert.equal(again.list().drafts.length, 1); assert.equal(again.list().style, 'fast cuts, funny voiceover');
  assert.equal((await again.write({ topic: '' })).error, 'topic');
  assert.equal((await scriptHelper({ file: tmp(), claude: null }).write({ topic: 'x' })).error, 'noclaude');
});

test('song game picks songs only from playlists you made, at least 3 needed', async () => {
  const tracks = n => Array.from({ length: n }, (_, i) => ({ id: 't' + i, uri: 'spotify:track:t' + i, name: 'Song ' + i, artists: 'A', durationMs: 180000 }));
  const music = { ready: () => true, playlists: async () => [{ id: 'mine', uri: 'spotify:playlist:mine', count: 6 }, { id: 'theirs', uri: 'spotify:playlist:theirs', count: 50 }],
    playlistTracks: async id => id === 'mine' ? { canList: true, tracks: tracks(6) } : { canList: false, tracks: [] } };
  const r = await quizRounds(music);
  assert.equal(r.rounds.length, 5); assert.ok(r.rounds.every(x => x.playlistUri === 'spotify:playlist:mine'));
  assert.equal(new Set(r.rounds.map(x => x.uri)).size, 5, 'no song twice');
  assert.equal((await quizRounds({ ready: () => false })).error, 'nospotify');
  assert.equal((await quizRounds({ ...music, playlistTracks: async () => ({ canList: true, tracks: tracks(2) }) })).error, 'nosongs');
});

test('guesses match the song name the way people say it', () => {
  assert.ok(guessMatches('is it blinding lights', 'Blinding Lights'));
  assert.ok(guessMatches('blinding light', 'Blinding Lights'));
  assert.ok(guessMatches("god's plan", "God's Plan"));
  assert.ok(guessMatches('mr brightside', 'Mr. Brightside - 2004 Remaster'));
  assert.ok(guessMatches('sicko mode', 'SICKO MODE (feat. Drake)'));
  assert.ok(!guessMatches('bad guy', 'Blinding Lights'));
  assert.ok(!guessMatches('', 'Blinding Lights'));
});
