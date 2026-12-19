// Chess.com app: your ratings, recent games and the daily puzzle, from Chess.com's free public API (no sign-in).
// Your username is kept in data/chesscom.json on this computer. Playing happens on chess.com itself.
import fs from 'node:fs';

const API = 'https://api.chess.com/pub';
const KINDS = [['chess_rapid', 'Rapid'], ['chess_blitz', 'Blitz'], ['chess_bullet', 'Bullet'], ['chess_daily', 'Daily']];
const RESULT = r => r === 'win' ? 'win' : ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(r) ? 'draw' : 'loss';
const HOW = { checkmated: 'checkmate', resigned: 'resignation', timeout: 'time', abandoned: 'abandoned', agreed: 'agreement', repetition: 'repetition', stalemate: 'stalemate', insufficient: 'not enough pieces', '50move': '50-move rule', timevsinsufficient: 'time' };

export function chesscom({ file, fetchFn = fetch, now = () => Date.now() } = {}) {
  let saved = {};
  try { if (file && fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { saved = {}; }
  const save = () => { if (file) try { fs.writeFileSync(file, JSON.stringify(saved)); } catch {} };
  let cache = null;
  const get = async path => {
    const r = await fetchFn(API + path, { headers: { 'User-Agent': 'Jarvis personal assistant' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Chess.com answered ${r.status}`);
    return r.json();
  };

  async function setUser(name) {
    const u = String(name || '').trim().replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_-]{3,25}$/.test(u)) return { error: 'That doesn\'t look like a Chess.com username.' };
    const p = await get(`/player/${u}`);
    if (!p) return { error: `Chess.com has no player called ${u}.` };
    saved.user = u; save(); cache = null;
    return { ok: true, user: u };
  }

  async function overview() {
    if (!saved.user) return { user: null };
    if (cache && now() - cache.at < 5 * 60000) return cache.data;
    const u = saved.user;
    const [profile, stats, archives, puzzle] = await Promise.all([get(`/player/${u}`), get(`/player/${u}/stats`), get(`/player/${u}/games/archives`), get('/puzzle').catch(() => null)]);
    const ratings = KINDS.map(([k, name]) => stats && stats[k] ? { name, rating: stats[k].last ? stats[k].last.rating : null, best: stats[k].best ? stats[k].best.rating : null, record: stats[k].record || null } : null).filter(Boolean);
    if (stats && stats.tactics && stats.tactics.highest) ratings.push({ name: 'Puzzles', rating: stats.tactics.highest.rating, best: stats.tactics.highest.rating, record: null });
    let games = [];
    const months = (archives && archives.archives) || [];
    for (let i = months.length - 1; i >= 0 && games.length < 10 && i >= months.length - 2; i--) {
      const path = months[i].replace(/^https:\/\/api\.chess\.com\/pub/, '');
      if (!path.startsWith('/player/')) continue;
      const m = await get(path);
      games = games.concat(((m && m.games) || []).slice().reverse());
    }
    games = games.slice(0, 10).map(g => {
      const me = g.white && g.white.username && g.white.username.toLowerCase() === u ? 'white' : 'black';
      const mine = g[me], theirs = g[me === 'white' ? 'black' : 'white'];
      const res = RESULT(mine.result);
      return { url: /^https:\/\/www\.chess\.com\//.test(g.url || '') ? g.url : null, timeClass: g.time_class, color: me, result: res,
        how: HOW[res === 'win' ? theirs.result : mine.result] || '', opponent: theirs.username, oppRating: theirs.rating, rating: mine.rating, at: (g.end_time || 0) * 1000 };
    });
    const pz = puzzle && puzzle.title ? { title: puzzle.title, image: /^https:\/\/[\w.-]+\.chesscomfiles\.com\//.test(puzzle.image || '') ? puzzle.image : null, url: /^https:\/\/www\.chess\.com\//.test(puzzle.url || '') ? puzzle.url : 'https://www.chess.com/daily-chess-puzzle' } : null;
    const data = { user: u, name: (profile && (profile.name || profile.username)) || u, avatar: profile && /^https:\/\//.test(profile.avatar || '') ? profile.avatar : null, ratings, games, puzzle: pz };
    cache = { at: now(), data };
    return data;
  }

  // "What's my chess rating?" and friends, in a sentence.
  async function say(text) {
    const t = String(text).toLowerCase();
    const set = t.match(/\bmy chess(?:\.com| com)? (?:username|user name|name) is\s+@?([a-z0-9_-]{3,25})\b/);
    if (set) { const r = await setUser(set[1]); return r.error || `Got it, your Chess.com username is ${r.user}.`; }
    if (!/\bchess\b/.test(t)) return null;
    if (!saved.user) return 'Tell me your Chess.com username first, like: my chess.com username is magnus. Or open Chess.com in Apps and type it.';
    const d = await overview();
    if (/\b(rating|elo|ranked)\b/.test(t)) return d.ratings.length ? `Your Chess.com ratings: ${d.ratings.map(r => `${r.name} ${r.rating}`).join(', ')}.` : "You don't have a rating on Chess.com yet.";
    if (/\b(last|recent)( chess)? games?\b|\bhow did i do\b/.test(t)) {
      if (!d.games.length) return "I don't see any recent games.";
      const w = d.games.filter(g => g.result === 'win').length, l = d.games.filter(g => g.result === 'loss').length, dr = d.games.length - w - l;
      const g = d.games[0];
      return `In your last ${d.games.length} games: ${w} wins, ${l} losses and ${dr} draws. Your last one was a ${g.result}${g.how ? ` by ${g.how}` : ''} against ${g.opponent}.`;
    }
    if (/\bpuzzle\b/.test(t)) return d.puzzle ? `Today's Chess.com puzzle is "${d.puzzle.title}". It's in the Chess.com app.` : "I couldn't get today's puzzle.";
    return null;
  }
  return { overview, setUser, say, user: () => saved.user || null };
}
