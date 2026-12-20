// Song guessing game: a few random songs from playlists you made, and forgiving name matching.

export async function quizRounds(music, { rounds = 5, rnd = Math.random } = {}) {
  if (!music || !music.ready || !music.ready()) return { error: 'nospotify', rounds: [] };
  const lists = (await music.playlists()).filter(p => p.count == null || p.count > 0).slice(0, 12);
  const pool = [], seen = new Set();
  for (const p of lists) {
    let r; try { r = await music.playlistTracks(p.id); } catch { continue; }
    if (!r || !r.canList) continue;
    for (const t of r.tracks) if (!seen.has(t.id) && t.durationMs > 60000) { seen.add(t.id); pool.push({ ...t, playlistUri: p.uri }); }
    if (pool.length > 400) break;
  }
  if (pool.length < 3) return { error: 'nosongs', rounds: [] };
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return { rounds: pool.slice(0, rounds).map(t => ({ uri: t.uri, playlistUri: t.playlistUri, name: t.name, artists: t.artists, durationMs: t.durationMs, art: t.art })) };
}

// Is the guess the song? Ignores case, punctuation, "feat.", and extras like "(Remastered)" or "- Radio Edit".
export function guessMatches(guess, name) {
  const norm = s => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s-\s.*$/, ' ').replace(/\b(feat|ft)\b.*$/, ' ').replace(/&/g, 'and').replace(/[^a-z0-9' ]/g, ' ').replace(/'/g, '').replace(/\s+/g, ' ').trim();
  const g = norm(guess), t = norm(name);
  if (!g || !t) return false;
  if (g.includes(t)) return true;
  const tw = t.split(' ').filter(w => w.length > 1), gw = new Set(g.split(' '));
  if (tw.length >= 3 && tw.filter(w => gw.has(w)).length / tw.length >= 0.7) return true;
  const lev = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = tmp; } } return d[b.length]; };
  return t.length >= 4 && lev(g, t) <= Math.max(1, Math.floor(t.length * 0.2));
}
