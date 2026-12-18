import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, lyricsSource } from '../lyrics.js';

test('timed lyric lines are read in order', () => {
  assert.deepEqual(parseLrc('[00:12.30] second\n[00:01.5]first\n[01:02.345] third\nno time here\n[00:20.00]'), [
    { t: 1500, text: 'first' }, { t: 12300, text: 'second' }, { t: 20000, text: '' }, { t: 62345, text: 'third' },
  ]);
});

test('finds lyrics for the song playing, falls back to a search, and remembers it', async () => {
  const urls = [];
  const fetchFn = async url => {
    urls.push(url);
    if (url.includes('/api/get')) return { ok: false, status: 404 };
    return { ok: true, status: 200, json: async () => [
      { duration: 300, syncedLyrics: '[00:01.00] wrong length' },
      { duration: 105, syncedLyrics: '[00:01.00] a\n[00:03.00] b' },
    ] };
  };
  const ly = lyricsSource({ fetchFn });
  const item = { id: 't1', name: 'Get paid (feat. Someone)', artists: 'Liam Mc Cay, Other', album: 'Get paid', durationMs: 105000 };
  const r = await ly(item);
  assert.equal(r.kind, 'synced');
  assert.deepEqual(r.lines.map(l => l.text), ['a', 'b']);
  assert.match(urls[0], /track_name=Get\+paid&artist_name=Liam\+Mc\+Cay/);
  await ly(item);
  assert.equal(urls.length, 2, 'the second time comes from memory');
  const none = lyricsSource({ fetchFn: async () => ({ ok: false, status: 404 }) });
  assert.equal((await none({ id: 'x', name: 'n', artists: 'a', durationMs: 1000 })).kind, 'none');
  const broken = lyricsSource({ fetchFn: async () => { throw new Error('offline'); } });
  assert.equal((await broken({ id: 'y', name: 'n', artists: 'a' })).kind, 'error');
});
