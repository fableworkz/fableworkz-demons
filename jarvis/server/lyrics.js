// Lyrics for the song that's playing, from LRCLIB (lrclib.net), a free and open lyrics database. No account or key.
// Synced lyrics come with a time for each line, so the page can light up each line as it's sung.
// Nothing is stored except a short list of recent songs in memory, so the same song isn't asked for twice.
const API = 'https://lrclib.net/api';
const UA = 'Jarvis personal assistant (https://github.com/fableworkz/fableworkz-demons)';

// "[01:02.34] some words" -> [{ t: 62340, text: 'some words' }]
export function parseLrc(lrc) {
  const out = [];
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0')) : 0;
      out.push({ t: (Number(m[1]) * 60 + Number(m[2])) * 1000 + frac, text });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

const clean = s => String(s || '').replace(/\s*[([](feat|with|ft)\.?[^)\]]*[)\]]/gi, '').replace(/\s+-\s+.*(remaster|version|edit).*$/i, '').trim();

export function lyricsSource({ fetchFn = fetch } = {}) {
  const cache = new Map();
  async function get(url) {
    const r = await fetchFn(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`lyrics service answered ${r.status}`);
    return r.json();
  }
  function shape(hit) {
    if (!hit) return null;
    if (hit.instrumental) return { kind: 'instrumental', lines: [] };
    const synced = parseLrc(hit.syncedLyrics);
    if (synced.length) return { kind: 'synced', lines: synced };
    const plain = String(hit.plainLyrics || '').split(/\r?\n/).map(text => ({ t: null, text: text.trim() }));
    return plain.some(l => l.text) ? { kind: 'plain', lines: plain } : null;
  }

  // item: { id, name, artists, album, durationMs }
  return async function lyrics(item) {
    if (!item || !item.name) return { kind: 'none', lines: [] };
    const key = item.id || `${item.name}|${item.artists}`;
    if (cache.has(key)) return cache.get(key);
    const track = clean(item.name), artist = String(item.artists || '').split(',')[0].trim();
    let found = null;
    try {
      const q = new URLSearchParams({ track_name: track, artist_name: artist, album_name: item.album || '', duration: String(Math.round((item.durationMs || 0) / 1000)) });
      found = shape(await get(`${API}/get?${q}`));
      if (!found) {
        const list = await get(`${API}/search?${new URLSearchParams({ track_name: track, artist_name: artist })}`) || [];
        const near = list.filter(x => !item.durationMs || Math.abs((x.duration || 0) * 1000 - item.durationMs) < 8000);
        found = shape(near.find(x => x.syncedLyrics) || near.find(x => x.plainLyrics || x.instrumental) || null);
      }
    } catch { return { kind: 'error', lines: [] }; } // don't remember a failure; try again next time
    const result = { ...(found || { kind: 'none', lines: [] }), song: item.name };
    cache.set(key, result);
    if (cache.size > 60) cache.delete(cache.keys().next().value);
    return result;
  };
}
