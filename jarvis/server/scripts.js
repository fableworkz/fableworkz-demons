// Script helper: drafts a short vertical video script (hook, beats, on-screen text, ending, caption) from a topic.
// Uses Claude through Claude Code, one request each time you ask. Drafts are kept in data/scripts.json.
import fs from 'node:fs';
import path from 'node:path';

const clip = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

export function scriptHelper({ file, claude = null, now = () => new Date() }) {
  let st = { style: '', drafts: [] };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(st, null, 1)); } catch {} };

  function prompt(topic, seconds, style) {
    return [
      `Write a script for a short vertical video (TikTok, Reels or Shorts) about: ${topic}`,
      `It should run about ${seconds} seconds when read out loud.`,
      style ? `How this creator makes videos, in their words: ${style}` : '',
      'Plain text only, no markdown symbols. Use exactly these headings, each on its own line in capitals: HOOK, BEATS, ON-SCREEN TEXT, ENDING, CAPTION, HASHTAGS.',
      'HOOK: one punchy line for the first two seconds that makes people stop scrolling.',
      'BEATS: numbered, each with a rough time like 0:03-0:08, the spoken line, and in brackets what is on screen. Short sentences, everyday words.',
      'ON-SCREEN TEXT: 3 short text overlays. ENDING: one line that gets people to comment or follow. CAPTION: one line. HASHTAGS: 5.',
      'Use your own words. If it is about a movie, show or game, stick to what happens in it, and quote dialogue only in tiny snippets under ten words. Do not make up facts about real people.',
    ].filter(Boolean).join('\n\n');
  }

  async function write({ topic, seconds = 60, style }) {
    topic = clip(topic, 300); seconds = [15, 30, 60, 90].includes(+seconds) ? +seconds : 60;
    if (style != null) st.style = clip(style, 400);
    if (!topic) return { error: 'topic' };
    if (!claude || !claude.think || (claude.off && claude.off())) return { error: 'noclaude' };
    const text = await claude.think(prompt(topic, seconds, st.style), { model: 'sonnet' });
    if (!text) return { error: 'failed' };
    const draft = { id: `s${Date.now().toString(36)}`, topic, seconds, text: text.replace(/\*\*|__|`|^#+\s*/gm, '').trim().slice(0, 6000), at: now().toISOString() };
    st.drafts.push(draft); if (st.drafts.length > 20) st.drafts = st.drafts.slice(-20);
    save();
    return { draft };
  }
  return {
    list: () => ({ style: st.style, drafts: st.drafts.slice().reverse() }),
    write,
    remove(id) { st.drafts = st.drafts.filter(d => d.id !== id); save(); return { ok: true }; },
    prompt,
  };
}

// Song guessing game: up to 5 songs picked at random from playlists you made, each with the playlist it's in,
// so Spotify can play it from there. Spotify only lists the songs in playlists you own.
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
