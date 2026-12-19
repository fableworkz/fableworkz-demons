import test from 'node:test';
import assert from 'node:assert/strict';
import { parseResults, youtube } from '../youtube.js';

const page = data => `<html><script>var ytInitialData = ${JSON.stringify(data)};</script><script>var other = {"a":1};</script></html>`;
const vr = (id, title, ch, len) => ({ videoRenderer: { videoId: id, title: { runs: [{ text: title }] }, ownerText: { runs: [{ text: ch }] }, ...(len ? { lengthText: { simpleText: len } } : {}), shortViewCountText: { simpleText: '1.2M views' } } });
const data = { contents: { twoColumnSearchResultsRenderer: { primaryContents: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [
  vr('dQw4w9WgXcQ', 'A song "with" {braces}', 'Rick', '3:33'), { adSlotRenderer: {} }, vr('aaaaaaaaaaa', 'Live now', 'Lofi Girl', null), vr('dQw4w9WgXcQ', 'dup', 'x', '1:00'), { videoRenderer: { videoId: 'bad id' } },
] } }] } } } } };

test('youtube: reads videos out of the results page', () => {
  const r = parseResults(page(data));
  assert.deepEqual(r.map(x => x.id), ['dQw4w9WgXcQ', 'aaaaaaaaaaa']);
  assert.deepEqual(r[0], { id: 'dQw4w9WgXcQ', title: 'A song "with" {braces}', channel: 'Rick', duration: '3:33', views: '1.2M views', live: false });
  assert.equal(r[1].live, true);
  assert.deepEqual(parseResults('<html>nothing</html>'), []);
});

test('youtube: search uses the page, or the official API with a key, and caches', async () => {
  const urls = [];
  const yt = youtube({ fetchFn: async u => { urls.push(u); return { ok: true, text: async () => page(data) }; } });
  assert.equal((await yt.search('lofi beats')).length, 2);
  await yt.search('lofi beats');
  assert.equal(urls.length, 1); assert.match(urls[0], /youtube\.com\/results\?search_query=lofi\+beats/);
  const api = youtube({ env: { YOUTUBE_API_KEY: 'k' }, fetchFn: async u => ({ ok: true, json: async () => /\/search\?/.test(u) ? { items: [{ id: { videoId: 'bbbbbbbbbbb' }, snippet: { title: 'T', channelTitle: 'C', liveBroadcastContent: 'none' } }] } : { items: [{ id: 'bbbbbbbbbbb', contentDetails: { duration: 'PT1H2M3S' } }] } }) });
  assert.deepEqual(await api.search('x'), [{ id: 'bbbbbbbbbbb', title: 'T', channel: 'C', duration: '1:02:03', views: '', live: false }]);
});
