// YouTube search for the video player inside Jarvis. Videos play in YouTube's own embedded player on the page;
// nothing is downloaded. With YOUTUBE_API_KEY in .env, search uses YouTube's official Data API. Without it,
// Jarvis reads the normal YouTube search results page from this computer, like your browser would.

// Finds every video in YouTube's page data, however deep it sits.
function walk(node, out, seen) {
  if (!node || typeof node !== 'object' || out.length >= 15) return;
  if (Array.isArray(node)) { for (const x of node) walk(x, out, seen); return; }
  const v = node.videoRenderer;
  if (v && /^[\w-]{11}$/.test(v.videoId || '') && !seen.has(v.videoId)) {
    seen.add(v.videoId);
    const text = t => t ? (t.simpleText || (t.runs || []).map(r => r.text).join('')) : '';
    out.push({ id: v.videoId, title: text(v.title), channel: text(v.ownerText || v.longBylineText), duration: text(v.lengthText), views: text(v.shortViewCountText || v.viewCountText), live: !v.lengthText });
  }
  for (const k of Object.keys(node)) if (k !== 'videoRenderer') walk(node[k], out, seen);
}

// The JSON YouTube puts in its results page (var ytInitialData = {...};).
export function parseResults(html) {
  const at = html.search(/ytInitialData\s*=\s*\{/);
  if (at < 0) return [];
  const start = html.indexOf('{', at);
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { end = i; break; }
  }
  if (end < 0) return [];
  let data; try { data = JSON.parse(html.slice(start, end + 1)); } catch { return []; }
  const out = []; walk(data, out, new Set());
  return out.slice(0, 12);
}

const iso = d => { const m = String(d || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/); if (!m) return ''; const [h, mi, s] = [m[1] || 0, m[2] || 0, m[3] || 0].map(Number); return h ? `${h}:${String(mi).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${mi}:${String(s).padStart(2, '0')}`; };

export function youtube({ env = {}, fetchFn = fetch } = {}) {
  const cache = new Map();
  async function search(q) {
    q = String(q || '').trim().slice(0, 120);
    if (!q) return [];
    if (cache.has(q)) return cache.get(q);
    let list;
    if (env.YOUTUBE_API_KEY) {
      const r = await fetchFn(`https://www.googleapis.com/youtube/v3/search?${new URLSearchParams({ part: 'snippet', type: 'video', maxResults: '12', q, key: env.YOUTUBE_API_KEY })}`);
      if (!r.ok) throw new Error(`YouTube answered ${r.status}`);
      const items = ((await r.json()).items || []).filter(i => i.id && /^[\w-]{11}$/.test(i.id.videoId || ''));
      list = items.map(i => ({ id: i.id.videoId, title: i.snippet.title, channel: i.snippet.channelTitle, duration: '', views: '', live: i.snippet.liveBroadcastContent === 'live' }));
      try { // lengths, in one more call
        const d = await fetchFn(`https://www.googleapis.com/youtube/v3/videos?${new URLSearchParams({ part: 'contentDetails', id: list.map(x => x.id).join(','), key: env.YOUTUBE_API_KEY })}`);
        const len = Object.fromEntries(((await d.json()).items || []).map(x => [x.id, iso(x.contentDetails.duration)]));
        for (const x of list) x.duration = len[x.id] || '';
      } catch {}
    } else {
      const r = await fetchFn(`https://www.youtube.com/results?${new URLSearchParams({ search_query: q, hl: 'en', gl: 'US' })}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9' } });
      if (!r.ok) throw new Error(`YouTube answered ${r.status}`);
      list = parseResults(await r.text());
    }
    cache.set(q, list); if (cache.size > 50) cache.delete(cache.keys().next().value);
    return list;
  }
  return { search };
}
