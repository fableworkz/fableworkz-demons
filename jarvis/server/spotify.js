// Spotify: play any song, artist or playlist you name, and show what's playing in the music player.
// Uses Spotify's own sign-in (PKCE), so there is no secret to store: only the Client ID from your free
// Spotify developer app goes in .env as SPOTIFY_CLIENT_ID. The sign-in tokens are kept in data/spotify.json
// on this computer and are never printed. Controlling playback needs Spotify Premium.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

// streaming, user-read-email and user-read-private let the Jarvis page itself be a Spotify player.
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private streaming user-read-email user-read-private';
const API = 'https://api.spotify.com/v1';
const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const MUSIC = /\b(spotify|music|song|songs|track|playlist|album|playing|paused?|resume|skip|next (song|track)|previous (song|track)|last (song|track)|go back a song|play|shuffle)\b/i;

// Turns what you said into a music action, or null.
export function parseMusic(text) {
  let t = String(text).toLowerCase().replace(/[^\w\s'&-]/g, ' ').replace(/^\s*(hey |ok |okay )?jarvis\b/, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^(can you|could you|please|would you|will you)\s+/, '').replace(/\s+(please|for me|now)$/, '');
  if (!t) return null;
  if (/^(check|test|fix) (the |my )?(spotify|music)( connection| player)?$|^is (spotify|the music( player)?) working\b|^why (can'?t|cant|doesn'?t|isn'?t) (you|jarvis|the player) (see|show|pick up|find) (the |my )?(music|song|spotify|playlists?)\b/.test(t)) return { act: 'check' };
  if (/^(what('?s| is) (this )?(song|playing|this)|what song is (this|playing)|who (sings|is singing) this|what am i listening to|what('?s| is) on)\b/.test(t)) return { act: 'now' };
  if (/^(pause|stop)( the| my)? (music|song|spotify|it)?$|^pause$|^(stop|pause) playing$/.test(t)) return { act: 'pause' };
  if (/^(resume|unpause|continue|keep playing)( the)?( music| song| spotify)?$|^play( the)? (music|spotify|it)$|^play$/.test(t)) return { act: 'resume' };
  if (/^(skip|next)( this)?( song| track| one)?$|^skip it$|^play the next (song|track)$/.test(t)) return { act: 'next' };
  if (/^(previous|last|go back( a| to the last)?)( song| track)?$|^play the (previous|last) (song|track)$/.test(t)) return { act: 'previous' };
  if (/^(repeat|loop)( this| the)? (song|track|one)$|^(put|keep) (this|it|the song) on (repeat|loop)$|^(play )?(it |this )?on repeat$/.test(t)) return { act: 'repeat', mode: 'track' };
  if (/^(repeat|loop)( this| the)? (playlist|album)$|^repeat( all| on)?$/.test(t)) return { act: 'repeat', mode: 'context' };
  if (/^(repeat off|stop (repeating|looping)|turn off repeat|no repeat)$/.test(t)) return { act: 'repeat', mode: 'off' };
  if (/^(what('?s| is) (up )?next|what('?s| is) in (the|my) queue|what plays next)$/.test(t)) return { act: 'upnext' };
  const qa = t.match(/^(add|queue|queue up|put)\s+(.+?)\s+(to|in|on|into)\s+(the |my )?queue$|^(queue up|queue)\s+(.+)$|^play\s+(.+?)\s+next$/);
  if (qa) { const q = (qa[2] || qa[6] || qa[7]).trim(); if (q && !/^(this|it|that)$/.test(q)) return { act: 'queue', q: /\s+by\s+/.test(q) ? (([s, b]) => `track:${s} artist:${b}`)(q.split(/\s+by\s+/)) : q }; }
  if (/^(shuffle( on)?|turn on shuffle)$/.test(t)) return { act: 'shuffle', on: true };
  if (/^(shuffle off|turn off shuffle|stop shuffling)$/.test(t)) return { act: 'shuffle', on: false };
  const vol = t.match(/^(set |turn )?(the )?(music|spotify) (volume )?(to )?(\d{1,3})( percent|%)?$/);
  if (vol) return { act: 'volume', to: Math.min(100, +vol[6]) };
  if (/^(turn (the )?music (up|louder)|music louder|louder music)$/.test(t)) return { act: 'volume', by: 15 };
  if (/^(turn (the )?music (down|quieter)|music quieter|quieter music)$/.test(t)) return { act: 'volume', by: -15 };
  const dev = t.match(/^(switch|move|change|put|send|transfer|play)( the)?( music| it| spotify| song| playback)? (to|on|onto) (my |the )?(.+?)( speaker| device)?$/);
  if (dev && !/^(spotify|repeat|loop|shuffle)$/.test(dev[6])) return { act: 'device', name: dev[6] };
  if (/^(what|which) (devices?|speakers?)( can (you|i) (play|use)| are there| do i have)?|^(list|show)( my)? (devices|speakers)$/.test(t)) return { act: 'devices' };
  // "My playlist is ..." / "set my playlist to ...": the playlist "play my playlist" plays from now on.
  const mine = t.match(/^(?:set |make |change )?my (?:main |go to |favou?rite |default )?playlist (?:is|to|as) (?:the |my )?(.+?)(?: playlist)?$/);
  if (mine) return { act: 'setMine', q: mine[1] };
  if (/^(?:play|put on|start|shuffle) (?:my |our )(?:main |favou?rite |own |usual )?(?:playlist|music|songs|mix)$|^play my stuff$/.test(t)) return { act: 'mine', shuffle: /^shuffle/.test(t) };
  const m = t.match(/^(play|put on|start)\s+(.+?)(\s+on spotify)?$/);
  if (m) {
    let q = m[2].replace(/^(some|the song|the track|a song called|song)\s+/, '').trim();
    if (!q || /^(music|something|anything|some music)$/.test(q)) return { act: 'resume' };
    let type = 'track';
    if (/^my\s+(.+?)\s*playlist$|^(my )?playlist\s+(.+)$|^(.+?)\s+playlist$/.test(q)) { type = 'playlist'; q = q.replace(/^my\s+|\s*playlist$|^(my )?playlist\s+/g, '').trim(); }
    else if (/^(songs|music) by\s+/.test(q)) { type = 'artist'; q = q.replace(/^(songs|music) by\s+/, ''); }
    else if (/^(the )?album\s+/.test(q)) { type = 'album'; q = q.replace(/^(the )?album\s+/, ''); }
    else if (/\s+by\s+/.test(q)) { const [song, by] = q.split(/\s+by\s+/); q = `track:${song} artist:${by}`; }
    return { act: 'play', type, q };
  }
  return null;
}

export function spotify({ env = {}, file, fetchFn = fetch, port = 8787, now = () => Date.now(), launchApp = null, wait = ms => new Promise(r => setTimeout(r, ms)), media = null, budget = 40 }) {
  const clientId = env.SPOTIFY_CLIENT_ID || '';
  const redirect = `http://127.0.0.1:${env.PORT || port}/spotify/callback`;
  let tokens = null, pending = null;
  try { if (file && fs.existsSync(file)) tokens = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { tokens = null; }
  const save = () => { if (file) fs.writeFileSync(file, JSON.stringify(tokens)); };
  const mineFile = path.join(file ? path.dirname(file) : '.', 'my-playlist.json'); // your playlist, on this PC only

  async function tokenCall(params) {
    const r = await fetchFn('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, ...params }).toString(),
    });
    if (!r.ok) throw new Error('Spotify sign-in did not work. Try connecting again.');
    const j = await r.json();
    tokens = { access: j.access_token, refresh: j.refresh_token || (tokens && tokens.refresh), expires: now() + (j.expires_in - 60) * 1000, scope: j.scope || (tokens && tokens.scope) || '' };
    save();
  }

  async function access() {
    if (!tokens) return null;
    if (now() >= tokens.expires) {
      try { await tokenCall({ grant_type: 'refresh_token', refresh_token: tokens.refresh }); }
      catch { tokens = null; save(); return null; }
    }
    return tokens.access;
  }

  // When Spotify says "too many requests" (429), Jarvis waits as long as Spotify asks before asking again, instead of
  // asking every second and making it worse. Checks of what's playing just reuse the last answer meanwhile; a command
  // you give waits a few seconds if that's all it takes.
  let coolUntil = 0, problem = null; // problem: the last thing Spotify refused { status, path, at }
  const coolLeft = () => Math.max(0, coolUntil - now());
  // A budget: at most 40 reads from Spotify in any minute (commands you give always go through). Anything past that
  // is answered from what Jarvis already knows, so the screen, the lights and the quiz together can't run up a ban.
  let recent = [];
  async function call(method, path, body) {
    if (coolLeft() > 0) {
      if (method === 'GET' || coolLeft() > 10000) return { status: 429, cooling: true };
      await wait(coolLeft());
    }
    if (method === 'GET') {
      const t = now(); recent = recent.filter(x => t - x < 60000);
      if (recent.length >= budget) return { status: 429, budget: true };
      recent.push(t);
    }
    if (method !== 'GET') lastNowAt = 0; // you changed something: the next look asks Spotify afresh
    const tok = await access();
    if (!tok) return { status: 401 };
    const r = await fetchFn(API + path, { method, headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 429) {
      const ra = Number(r.headers && r.headers.get ? r.headers.get('retry-after') : NaN);
      coolUntil = now() + Math.min(6 * 3600, Number.isFinite(ra) && ra > 0 ? ra : 5) * 1000; // Spotify can ask for minutes or hours
    }
    if (r.status >= 400 && r.status !== 404) problem = { status: r.status, path: path.split('?')[0], at: now() };
    else if (r.status < 300) problem = null;
    let json = null;
    if (r.status !== 204) { try { json = await r.json(); } catch {} }
    return { status: r.status, json };
  }

  // A device to play on: the active one, else this computer's Spotify app, else any.
  const isWeb = d => /web player/i.test(d.name || '');
  const desktopOf = list => list.find(d => d.type === 'Computer' && !isWeb(d) && !isJarvis(d));
  const isJarvis = d => (d.name || '') === 'Jarvis';
  const jarvisOf = list => list.find(isJarvis);
  const canStream = () => !!(tokens && /\bstreaming\b/.test(tokens.scope || ''));
  async function deviceList() { const r = await call('GET', '/me/player/devices'); return (r.json && r.json.devices) || []; }
  async function device() {
    const list = await deviceList();
    return list.find(d => d.is_active) || jarvisOf(list) || desktopOf(list) || list.find(d => d.type === 'Computer') || list[0] || null;
  }

  // The Spotify app on this computer: opens it quietly when nothing is open, so you don't need a browser tab to play music.
  async function desktopDevice() {
    let d = desktopOf(await deviceList());
    if (d || !launchApp || !launchApp()) return d || null;
    for (let i = 0; i < 12 && !d; i++) { await wait(1000); d = desktopOf(await deviceList()); }
    return d || null;
  }

  let toApp = false; // the wake-up and night routines play on the Spotify app, which needs no click on the page first
  async function withDevice(method, path, body) {
    if (toApp && method === 'PUT' && path.startsWith('/me/player/play') && body) {
      const d = await desktopDevice();
      if (d) return call(method, `${path}${path.includes('?') ? '&' : '?'}device_id=${encodeURIComponent(d.id)}`, body);
    }
    // Starting new music while it would land in a browser tab: use the Spotify app on this computer when it's there.
    if (method === 'PUT' && path.startsWith('/me/player/play') && body) {
      // New music goes to the player inside Jarvis when it's ready, unless you picked another device (a phone, a speaker, the app).
      const list = await deviceList(), active = list.find(d => d.is_active), here = jarvisOf(list), desk = desktopOf(list);
      const to = (!active || isWeb(active)) ? (here || desk) : null;
      if (to && (!active || to.id !== active.id)) return call(method, `${path}${path.includes('?') ? '&' : '?'}device_id=${encodeURIComponent(to.id)}`, body);
    }
    let r = await call(method, path, body);
    if (r.status === 404) { // no active device: pick one, opening the Spotify app if needed, and try again
      const d = (await device()) || (await desktopDevice()); // the Spotify app is only opened when the player inside Jarvis isn't there
      if (!d) return { status: 404, noDevice: true };
      const sep = path.includes('?') ? '&' : '?';
      r = await call(method, `${path}${sep}device_id=${encodeURIComponent(d.id)}`, body);
    }
    return r;
  }

  const ready = () => !!clientId && !!tokens;
  const setupSay = () => clientId
    ? "Spotify isn't connected yet. Click Connect Spotify on the music player, then sign in once."
    : "Spotify isn't set up yet. The README has the two-minute steps: make a free Spotify developer app and put its Client ID in the .env file.";

  // What's playing. The screen, the lights and the morning routine all ask, often at the same moment, so one answer is
  // shared for a second. If Spotify is busy or says to slow down, the last answer stands (with the song's position moved
  // on), so music that's playing never shows as "nothing playing" because of a hiccup.
  let lastNow = null, lastNowAt = 0, nowInFlight = null;
  const carryOn = n => n && n.item && n.playing ? { ...n, progressMs: Math.min(n.durationMs || Infinity, n.progressMs + (now() - n.at)), at: now() } : n;
  async function nowPlaying() {
    if (!ready()) return { connected: false, setup: !!clientId };
    if (lastNow && now() - lastNowAt < 4000) return carryOn(lastNow); // one look every 4 seconds at most; the screen moves the position on by itself
    if (nowInFlight) return nowInFlight;
    nowInFlight = readNow().finally(() => { nowInFlight = null; });
    return nowInFlight;
  }
  async function readNow() {
    let r;
    try { r = await call('GET', '/me/player?additional_types=track,episode'); } catch { r = { status: 0 }; }
    if (r.status === 401) { lastNow = null; return { connected: false, setup: !!clientId }; }
    const limited = coolLeft() > 0 ? Math.ceil(coolLeft() / 1000) : 0;
    if (r.status === 429 && r.budget && lastNow) return carryOn(lastNow);
    if ((r.status === 429 || r.status === 0 || r.status >= 500 || r.status === 403) && media) {
      let w = null; try { w = await media.now(); } catch {}
      if (w) return { ...w, streaming: canStream(), limited, viaWindows: true };
    }
    if (r.status === 429 || r.status === 0 || r.status >= 500) return lastNow ? { ...carryOn(lastNow), stale: true, limited } : { connected: true, streaming: canStream(), playing: false, item: null, stale: true, limited, problem: r.status || 'offline' };
    if (r.status === 403) return { connected: true, streaming: canStream(), playing: false, item: null, problem: 403 };
    lastNowAt = now();
    if (r.status === 204 || !r.json || !r.json.item) return (lastNow = { connected: true, streaming: canStream(), playing: false, item: null, at: now() });
    const it = r.json.item, imgs = (it.album && it.album.images) || it.images || [];
    return lastNow = {
      connected: true, streaming: canStream(), playing: !!r.json.is_playing, shuffle: !!r.json.shuffle_state,
      volume: r.json.device ? r.json.device.volume_percent : null, device: r.json.device ? r.json.device.name : null,
      progressMs: r.json.progress_ms || 0, durationMs: it.duration_ms || 0, at: now(), repeat: r.json.repeat_state || 'off',
      canVolume: !!(r.json.device && r.json.device.supports_volume !== false),
      context: r.json.context ? r.json.context.uri : null,
      item: { id: it.id, name: it.name, artists: (it.artists || []).map(a => a.name).join(', ') || (it.show && it.show.name) || '', album: it.album ? it.album.name : '',
        art: (imgs.find(i => i.width && i.width <= 320) || imgs[0] || {}).url || null },
    };
  }

  const NO_DEVICE = launchApp ? "I couldn't open the Spotify app on this computer. If it isn't installed, get the free Spotify app for Windows, then ask me again." : "I can't find Spotify open anywhere. Open the Spotify app, then ask me again.";

  async function act(a) {
    if (!ready()) return setupSay();
    if (a.app) { toApp = true; try { return await act({ ...a, app: false }); } finally { toApp = false; } }
    if (a.act === 'check') return check();
    // Spotify asked Jarvis to wait: pause, play, next and previous go through Windows instead.
    if (coolLeft() > 0 && media && ['pause', 'resume', 'next', 'previous'].includes(a.act)) {
      const ok = await media.act(a.act).catch(() => false);
      return ok ? { pause: 'Paused.', resume: 'Playing.', next: 'Skipped.', previous: 'Going back.' }[a.act] : statusSay();
    }
    if (a.act === 'now') {
      const n = await nowPlaying();
      if (!n.item) return 'Nothing is playing right now.';
      return `${n.playing ? "This is" : "Paused on"} ${n.item.name}${n.item.artists ? ` by ${n.item.artists}` : ''}.`;
    }
    if (a.act === 'pause') { const r = await withDevice('PUT', '/me/player/pause'); return r.noDevice ? NO_DEVICE : r.status < 300 || r.status === 403 ? 'Paused.' : failed(r); }
    if (a.act === 'resume') { const r = await withDevice('PUT', '/me/player/play'); return r.noDevice ? NO_DEVICE : r.status < 300 ? 'Playing.' : failed(r); }
    if (a.act === 'next') { const r = await withDevice('POST', '/me/player/next'); return r.noDevice ? NO_DEVICE : r.status < 300 ? 'Skipped.' : failed(r); }
    if (a.act === 'previous') { const r = await withDevice('POST', '/me/player/previous'); return r.noDevice ? NO_DEVICE : r.status < 300 ? 'Going back.' : failed(r); }
    if (a.act === 'shuffle') { const r = await withDevice('PUT', `/me/player/shuffle?state=${a.on}`); return r.noDevice ? NO_DEVICE : r.status < 300 ? `Shuffle ${a.on ? 'on' : 'off'}.` : failed(r); }
    if (a.act === 'volume') {
      let to = a.to;
      if (to == null) { const n = await nowPlaying(); to = Math.max(0, Math.min(100, (n.volume ?? 50) + a.by)); }
      const r = await withDevice('PUT', `/me/player/volume?volume_percent=${to}`);
      return r.noDevice ? NO_DEVICE : r.status < 300 ? `Music volume ${to} percent.` : failed(r);
    }
    if (a.act === 'playctx') {
      if (!/^spotify:(playlist|album|artist):[A-Za-z0-9]+$/.test(a.uri || '')) return "I couldn't play that.";
      if (a.shuffle != null) await withDevice('PUT', `/me/player/shuffle?state=${!!a.shuffle}`);
      const body = { context_uri: a.uri };
      if (a.offset && /^spotify:track:[A-Za-z0-9]+$/.test(a.offset)) body.offset = { uri: a.offset };
      const r = await withDevice('PUT', '/me/player/play', body);
      return r.noDevice ? NO_DEVICE : r.status < 300 ? 'Playing.' : failed(r);
    }
    if (a.act === 'repeat') {
      const mode = ['off', 'context', 'track'].includes(a.mode) ? a.mode : 'off';
      const r = await withDevice('PUT', `/me/player/repeat?state=${mode}`);
      return r.noDevice ? NO_DEVICE : r.status < 300 ? (mode === 'track' ? 'This song is on repeat.' : mode === 'context' ? 'Repeating the playlist.' : 'Repeat off.') : failed(r);
    }
    if (a.act === 'queue') {
      const s = await call('GET', `/search?type=track&limit=1&q=${encodeURIComponent(a.q)}`);
      const hit = s.json && s.json.tracks && (s.json.tracks.items || []).find(Boolean);
      if (!hit) return `I couldn't find ${a.q.replace(/track:|artist:/g, '')} on Spotify.`;
      const r = await withDevice('POST', `/me/player/queue?uri=${encodeURIComponent(hit.uri)}`);
      return r.noDevice ? NO_DEVICE : r.status < 300 ? `Added ${hit.name} by ${hit.artists.map(x => x.name).join(', ')} to the queue.` : failed(r);
    }
    if (a.act === 'upnext') {
      const q = await queue();
      if (!q.length) return 'Nothing is lined up next.';
      return `Up next: ${q.slice(0, 3).map(x => `${x.name} by ${x.artists}`).join(', then ')}.`;
    }
    if (a.act === 'seek') {
      const r = await withDevice('PUT', `/me/player/seek?position_ms=${Math.max(0, Math.round(Number(a.ms) || 0))}`);
      return r.noDevice ? NO_DEVICE : r.status < 300 ? 'ok' : failed(r);
    }
    if (a.act === 'devices') {
      const list = await devices();
      if (!list.length) return NO_DEVICE;
      return `You can play on ${list.map(d => d.name + (d.active ? ' (playing now)' : '')).join(', ')}.`;
    }
    if (a.act === 'device') {
      const list = await devices(), want = a.name.toLowerCase();
      const words = { phone: 'Smartphone', computer: 'Computer', pc: 'Computer', laptop: 'Computer', tv: 'TV', speaker: 'Speaker', tablet: 'Tablet' };
      const d = a.id ? list.find(x => x.id === a.id)
        : list.find(x => x.name.toLowerCase() === want) || list.find(x => x.name.toLowerCase().includes(want))
          || list.find(x => Object.entries(words).some(([w, type]) => want.includes(w) && x.type === type));
      if (!d) return list.length ? `I can't find ${a.name}. You can play on ${list.map(x => x.name).join(', ')}.` : NO_DEVICE;
      const r = await call('PUT', '/me/player', { device_ids: [d.id], play: true });
      return r.status < 300 ? `Playing on ${d.name}.` : failed(r);
    }
    if (a.act === 'setMine') {
      const list = await playlists();
      const want = a.q.toLowerCase(), hit = list.find(p => p.name.toLowerCase() === want) || list.find(p => p.name.toLowerCase().includes(want)) || list.find(p => want.includes(p.name.toLowerCase()));
      if (!hit) return `I couldn't find a playlist called ${a.q} in your Spotify.`;
      try { fs.writeFileSync(mineFile, JSON.stringify({ uri: `spotify:playlist:${hit.id}`, name: hit.name })); } catch {}
      return `Got it. "Play my playlist" plays ${hit.name} from now on.`;
    }
    if (a.act === 'mine') {
      let p = null; try { p = JSON.parse(fs.readFileSync(mineFile, 'utf8')); } catch {}
      if (!p || !/^spotify:playlist:[A-Za-z0-9]+$/.test(p.uri || '')) return 'Which playlist is yours? Say "my playlist is" and its name, and I\'ll remember it.';
      return start({ context_uri: p.uri }, `your ${p.name} playlist`);
    }
    if (a.act === 'play') {
      let type = a.type, q = a.q;
      if (type === 'playlist' && !q) return 'Which playlist? Say "play my playlist", or the playlist\'s name.';
      if (type === 'playlist') { // your own playlists first
        const mine = await call('GET', '/me/playlists?limit=50');
        const hit = ((mine.json && mine.json.items) || []).find(p => p && p.name && p.name.toLowerCase().includes(q.toLowerCase()));
        if (hit) return start({ context_uri: hit.uri }, `your ${hit.name} playlist`);
      }
      const s = await call('GET', `/search?type=${type}&limit=1&q=${encodeURIComponent(q)}`);
      const list = s.json && (s.json[type + 's'] || {}).items;
      const hit = list && list.find(Boolean);
      if (!hit) return `I couldn't find ${q.replace(/^track:|artist:/g, '')} on Spotify.`;
      if (type === 'track') return start({ uris: [hit.uri] }, `${hit.name} by ${hit.artists.map(x => x.name).join(', ')}`);
      return start({ context_uri: hit.uri }, type === 'artist' ? `songs by ${hit.name}` : type === 'album' ? `the album ${hit.name}` : `the ${hit.name} playlist`);
    }
    return null;
  }

  const pickArt = (imgs = [], max = 320) => (imgs.find(i => i.width && i.width <= max) || imgs[imgs.length - 1] || imgs[0] || {}).url || null;

  // Your playlists, newest first, as Spotify lists them.
  async function playlists() {
    const out = [];
    for (let offset = 0; offset < 200; offset += 50) {
      const r = await call('GET', `/me/playlists?limit=50&offset=${offset}`);
      const items = (r.json && r.json.items) || [];
      for (const p of items) if (p && p.id) out.push({
        id: p.id, uri: p.uri, name: p.name, owner: p.owner ? p.owner.display_name || '' : '',
        count: (p.items && p.items.total) ?? (p.tracks && p.tracks.total) ?? null, art: pickArt(p.images || [], 640),
      });
      if (items.length < 50) break;
    }
    return out;
  }

  // The songs in one playlist. Spotify only lists the songs of playlists you own; for others it gives just the name.
  async function playlistTracks(id) {
    const out = [];
    for (let offset = 0; offset < 500; offset += 50) {
      const r = await call('GET', `/playlists/${encodeURIComponent(id)}/items?limit=50&offset=${offset}`);
      if (r.status === 403 || r.status === 404) return { canList: false, tracks: [] };
      const items = (r.json && r.json.items) || [];
      for (const it of items) {
        const tr = it && (it.item || it.track);
        if (!tr || !tr.id) continue;
        out.push({ id: tr.id, uri: tr.uri, name: tr.name, artists: (tr.artists || []).map(a => a.name).join(', '),
          album: tr.album ? tr.album.name : '', durationMs: tr.duration_ms || 0, art: pickArt((tr.album && tr.album.images) || [], 160), explicit: !!tr.explicit });
      }
      if (items.length < 50) break;
    }
    return { canList: true, tracks: out };
  }

  // The next songs, from Spotify's queue.
  async function queue() {
    const r = await call('GET', '/me/player/queue');
    return ((r.json && r.json.queue) || []).filter(Boolean).slice(0, 15).map(it => {
      const imgs = (it.album && it.album.images) || it.images || [];
      return { id: it.id, uri: it.uri, name: it.name, artists: (it.artists || []).map(x => x.name).join(', '), durationMs: it.duration_ms || 0,
        art: (imgs.find(i => i.width && i.width <= 320) || imgs[imgs.length - 1] || {}).url || null };
    });
  }

  async function devices() {
    const r = await call('GET', '/me/player/devices');
    return ((r.json && r.json.devices) || []).filter(d => d.id).map(d => ({ id: d.id, name: d.name, type: d.type, active: !!d.is_active, volume: d.volume_percent }));
  }

  async function start(body, what) {
    const r = await withDevice('PUT', '/me/player/play', body);
    if (r.noDevice) return NO_DEVICE;
    return r.status < 300 ? `Playing ${what}.` : failed(r);
  }

  // Why music can't be read right now, in plain words (null when it can).
  function statusSay() {
    if (!clientId) return 'Spotify is not set up yet. See the README.';
    if (!tokens) return 'Spotify is not connected. Click Connect Spotify in the music player and sign in.';
    const wait = Math.ceil(coolLeft() / 1000);
    if (wait > 0) return `Spotify asked Jarvis to stop asking for ${wait >= 5400 ? `about ${Math.round(wait / 3600)} hours` : wait >= 90 ? `about ${Math.round(wait / 60)} minutes` : `${wait} seconds`}, because it asked too often. ${media ? 'Until then the player reads the song from Windows, and play, pause and skip still work; searching for songs and playlists waits.' : 'Your music keeps playing; the player fills in again after that.'}`;
    if (problem && now() - problem.at < 10 * 60000) {
      if (problem.status === 401) return 'Your Spotify sign-in ran out. Click Connect Spotify in the music player and sign in again.';
      if (problem.status === 403) return "Spotify refused to share what's playing. In the Spotify developer dashboard, make sure your Spotify account is listed under User Management for the Jarvis app, then click Connect Spotify again.";
      return `Spotify didn't answer properly just now (error ${problem.status}). It usually sorts itself out in a minute.`;
    }
    return null;
  }
  async function check() {
    if (!ready()) return statusSay() || setupSay();
    if (coolLeft() > 0) return statusSay();
    const a = await call('GET', '/me/player?additional_types=track,episode'), b = await call('GET', '/me/playlists?limit=1');
    const bad = [a, b].find(x => x.status >= 400 && x.status !== 404);
    if (bad) return statusSay() || `Spotify answered with error ${bad.status}.`;
    lastNowAt = 0;
    const song = a.json && a.json.item ? `${a.json.is_playing ? 'Playing' : 'Paused on'} ${a.json.item.name}` : 'Nothing is playing on your account right now';
    const n = b.json && typeof b.json.total === 'number' ? b.json.total : null;
    return `Spotify is working. ${song}${a.json && a.json.device ? ` on ${a.json.device.name}` : ''}.${n != null ? ` I can see ${n} playlist${n === 1 ? '' : 's'}.` : ''}`;
  }

  function failed(r) {
    if (r.status === 401) return setupSay();
    if (r.status === 403) return 'Spotify said no to that. Playing songs from Jarvis needs Spotify Premium.';
    if (r.status === 429) { const s = Math.ceil(coolLeft() / 1000); return s > 0 ? `Spotify asked me to wait ${s} second${s === 1 ? '' : 's'} before the next request, so try that again then.` : 'Spotify asked me to slow down. Try again in a moment.'; }
    return "Spotify didn't do that. Make sure the Spotify app is open.";
  }

  return {
    ready, setupSay, statusSay, nowPlaying, act, winArt: () => (media && media.artFile ? media.artFile() : null), devices, queue, playlists, playlistTracks, canStream,
    // A short-lived key for the player inside the Jarvis page. Only the page on this computer asks for it.
    async playerToken() { return canStream() ? access() : null; },
    configured: () => !!clientId,
    // Step 1 of sign-in: send the browser to Spotify.
    loginUrl() {
      const verifier = b64url(crypto.randomBytes(48)), state = b64url(crypto.randomBytes(16));
      pending = { verifier, state, at: now() };
      const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
      return 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
        client_id: clientId, response_type: 'code', redirect_uri: redirect, scope: SCOPES,
        code_challenge_method: 'S256', code_challenge: challenge, state,
      });
    },
    // Step 2: Spotify sends the browser back here with a code.
    async finish(code, state) {
      if (!pending || state !== pending.state || now() - pending.at > 10 * 60000) throw new Error('That Spotify sign-in expired. Click Connect Spotify again.');
      const { verifier } = pending; pending = null;
      await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier });
    },
    disconnect() { tokens = null; try { if (file && fs.existsSync(file)) fs.unlinkSync(file); } catch {} },
  };
}
