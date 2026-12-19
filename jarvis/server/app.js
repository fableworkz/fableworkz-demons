// HTTP routes for the Jarvis page. Kept separate from server.js so tests can run it with a fake broker.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { readVersion } from './update.js';
import { answer, smallTalk } from './ask.js';
import { parseMusic } from './spotify.js';
import { parseComputer } from './computer.js';
import { isLoopback, isIpHost } from './phone.js';

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

const HEALTH = /\b(status check|system'?s? check|are you working|is everything working|what('?s| is) working|run a (check|diagnostic)|diagnostics?)\b/i;

export function createApp({ engine, root, lights = null, brain = null, claude = null, notes = null, music = null, computer = null, lyrics = null, onUpdate = null, routines = null, phone = null, remoteAddr = req => req.socket.remoteAddress }) {
  async function readJson(req) {
    let body = '';
    for await (const chunk of req) { body += chunk; if (body.length > 2000) throw new Error('Too long.'); }
    return JSON.parse(body || '{}');
  }
  let lastSay = '';
  async function health(st) {
    const bots = (st.leaderboard || []).length, open = st.market && st.market.open;
    const parts = [bots ? `Practice trading is running with ${bots} bots, and the market is ${open ? 'open' : 'closed'}.` : `Practice trading is running, and the market is ${open ? 'open' : 'closed'}.`];
    const local = brain && await brain.available();
    parts.push(local ? 'My free AI model is on, so I can chat about anything.' : "The free AI model isn't installed yet, so I chat with my own replies.");
    if (claude && !claude.off()) parts.push(await claude.check() ? 'Claude is ready as my last-resort backup.' : "I can't find Claude Code on this computer, so I can't ask Claude for help.");
    else parts.push('Asking Claude is turned off.');
    return `All good, sir. ${parts.join(' ')}`;
  }
  // Everyday questions: Jarvis's own replies first, then a free AI model on this computer, and Claude only as the last resort.
  async function ask(q, onPart = null) {
    const st = engine.summary();
    const noted = notes ? notes.handle(q) : null;
    if (noted) { lastSay = noted; return { say: noted, from: 'jarvis' }; }
    if (HEALTH.test(q)) return { say: await health(st), from: 'jarvis' };
    // Trading facts come from Jarvis itself, so the numbers are always right.
    const exact = answer(q, st);
    if (exact) { lastSay = exact; if (brain) brain.note(q, exact); return { say: exact, from: 'jarvis' }; }
    const facts = [answer('how is paper trading going', st), answer('prices', st)].filter(Boolean).join(' ');
    let say = smallTalk(q, lastSay), from = 'jarvis';
    const known = notes ? notes.forTheAI() : '';
    if (!say && brain) { say = await brain.reply(q, facts, known, onPart); from = 'local'; }
    if (!say && claude) { say = await claude.ask(q, { facts, notes: known, history: brain ? brain.history() : [] }); from = 'claude'; }
    if (say && brain && from !== 'local') brain.note(q, say);
    lastSay = say || lastSay;
    return { say, from };
  }
  // A command from the phone remote. Same as typing on the computer, except nothing that needs a yes on the computer.
  async function remote(text) {
    const q = String(text || '').slice(0, 300).trim();
    if (!q) return "Type something, or tap your keyboard's microphone and talk.";
    if (/\b(approve|accept|reject)\b/i.test(q)) return 'Trades can only be approved on the computer, sir.';
    if (routines) { const r = await routines.handle(q); if (r) return r.say; }
    const m = parseMusic(q);
    if (m && music) return music.act(m);
    if (lights) { const r = await lights.handle(q); if (r) { if (routines) routines.release(); return r.say; } }
    const c = parseComputer(q);
    if (c && c.confirm) return "I'll only do that from the computer itself, sir, since it could close unsaved work.";
    if (c && computer) { const r = await computer.handle(q); if (r) return r.say; }
    const a = await ask(q);
    return a.say || "Sorry, I didn't get that.";
  }
  const version = readVersion(root); // the page reloads itself when this changes after an update
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      // From another device (your phone): only the remote page and its commands, only with phone control on.
      if (!isLoopback(remoteAddr(req))) {
        if (!phone || !phone.on() || !isIpHost(req.headers.host)) {
          if (req.method === 'GET') return send(res, 403, '<!DOCTYPE html><meta name="viewport" content="width=device-width"><body style="font:18px system-ui;padding:24px;background:#fff;color:#111">Phone control is off. On the computer, say "turn on phone control" to Jarvis, then "connect my phone".</body>', 'text/html; charset=utf-8');
          return send(res, 403, { error: 'Refused.' });
        }
        if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) { res.writeHead(302, { Location: '/remote', 'Cache-Control': 'no-store' }); return res.end(); } // the phone gets the remote, not the computer page
        if (req.method === 'GET' && url.pathname === '/remote') return send(res, 200, fs.readFileSync(path.join(root, 'remote.html')), 'text/html; charset=utf-8');
        if (!(req.method === 'POST' && url.pathname === '/api/remote')) return send(res, 403, { error: 'Refused.' });
      }
      if (req.method === 'POST' && url.pathname === '/api/remote') {
        if (!phone || !phone.on()) return send(res, 403, { error: 'Phone control is off.' });
        if (req.headers.origin !== `http://${req.headers.host}`) return send(res, 403, { error: 'Refused.' }); // only the remote page itself
        const ok = phone.check(req.headers['x-jarvis-code'], remoteAddr(req));
        if (!ok.ok) return send(res, 401, { error: ok.locked ? 'Too many wrong codes. Wait ten minutes.' : 'Wrong code.' });
        const { text } = await readJson(req);
        return send(res, 200, { say: await remote(text) });
      }
      if (req.method === 'GET' && url.pathname === '/remote') return send(res, 200, fs.readFileSync(path.join(root, 'remote.html')), 'text/html; charset=utf-8');
      // Approving places orders, so only this page may POST. Browsers always send Origin on POST;
      // a request from another website open in your browser carries that site's origin and is refused.
      if (req.method === 'POST' && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin || '')) {
        return send(res, 403, { error: 'Request refused: not from the Jarvis page.' });
      }
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return send(res, 200, fs.readFileSync(path.join(root, 'index.html')), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, { ...engine.summary(), version, routine: routines ? routines.latest() : null });
      // Wake-up mode, night mode, the weather and the morning briefing, by voice or typing.
      if (req.method === 'POST' && url.pathname === '/api/routines') {
        const { text } = await readJson(req);
        const r = routines ? await routines.handle(String(text || '')) : null;
        return send(res, 200, r || { notRoutine: true });
      }
      // Phone control: the address and code for your phone (only this computer's page can read them), and turning it on or off.
      if (url.pathname === '/api/phone') {
        if (req.headers['x-jarvis'] !== '1' || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Refused.' });
        if (!phone) return send(res, 200, { on: false });
        if (req.method === 'POST') {
          const { on, newCode } = await readJson(req);
          if (newCode) phone.newCode();
          if (on != null) {
            const was = phone.on(); phone.setOn(!!on);
            if (was !== phone.on()) { // the server listens differently with phone control on, so it starts again
              if (!onUpdate) return send(res, 200, { on: phone.on(), restart: false, code: phone.code(), urls: phone.urls(Number((req.headers.host || '').split(':')[1]) || 8787) });
              send(res, 200, { on: phone.on(), restart: true, code: phone.code(), urls: phone.urls(Number((req.headers.host || '').split(':')[1]) || 8787) }); setTimeout(onUpdate, 300); return;
            }
          }
        }
        return send(res, 200, { on: phone.on(), code: phone.code(), urls: phone.urls(Number(req.headers.host.split(':')[1]) || 8787) });
      }
      if (req.method === 'GET' && url.pathname === '/api/report') return send(res, 200, engine.report());
      // Music: what's playing, and the player's buttons.
      if (req.method === 'GET' && url.pathname === '/api/music') return send(res, 200, music ? await music.nowPlaying() : { connected: false, setup: false });
      if (req.method === 'GET' && url.pathname === '/api/music/devices') return send(res, 200, music && music.ready() ? await music.devices() : []);
      if (req.method === 'GET' && url.pathname === '/api/music/playlists') return send(res, 200, music && music.ready() ? await music.playlists() : []);
      if (req.method === 'GET' && url.pathname === '/api/music/playlist') {
        const id = url.searchParams.get('id') || '';
        if (!/^[A-Za-z0-9]+$/.test(id)) return send(res, 400, { error: 'Bad playlist.' });
        return send(res, 200, music && music.ready() ? await music.playlistTracks(id) : { canList: false, tracks: [] });
      }
      if (req.method === 'GET' && url.pathname === '/api/music/token') { // for the Spotify player inside the page
        // Only the Jarvis page: the custom header can't be sent by other websites, and the host must be this computer.
        if (req.headers['x-jarvis'] !== '1' || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, { error: 'Refused.' });
        const token = music ? await music.playerToken() : null;
        return send(res, 200, { token, streaming: !!token });
      }
      if (req.method === 'GET' && url.pathname === '/api/music/queue') return send(res, 200, music && music.ready() ? await music.queue() : []);
      if (req.method === 'GET' && url.pathname === '/api/music/lyrics') { // lyrics for the song playing now
        const n = music && music.ready() ? await music.nowPlaying() : null;
        if (!n || !n.item || !lyrics) return send(res, 200, { kind: 'none', lines: [] });
        return send(res, 200, { ...(await lyrics({ ...n.item, durationMs: n.durationMs })), id: n.item.id });
      }
      if (req.method === 'POST' && url.pathname === '/api/music') {
        const { act, id, ms, on, mode, to, uri, offset, shuffle } = await readJson(req);
        if (!music || !['pause', 'resume', 'next', 'previous', 'device', 'seek', 'shuffle', 'repeat', 'volume', 'playctx'].includes(act)) return send(res, 400, { error: 'Unknown music action.' });
        const a = act === 'device' ? { act, id: String(id || ''), name: '' } : act === 'seek' ? { act, ms } : act === 'shuffle' ? { act, on: !!on }
          : act === 'playctx' ? { act, uri: String(uri || ''), offset: offset ? String(offset) : null, shuffle: shuffle == null ? null : !!shuffle }
          : act === 'repeat' ? { act, mode: String(mode || 'off') } : act === 'volume' ? { act, to: Math.max(0, Math.min(100, Math.round(Number(to) || 0))) } : { act };
        return send(res, 200, { say: await music.act(a) });
      }
      // Spotify's one-time sign-in: off to Spotify, then back here with a code.
      if (req.method === 'GET' && url.pathname === '/spotify/login') {
        if (!music || !music.configured()) return send(res, 200, 'Put SPOTIFY_CLIENT_ID in the .env file first. The README has the steps.', 'text/plain; charset=utf-8');
        res.writeHead(302, { Location: music.loginUrl(), 'Cache-Control': 'no-store' }); return res.end();
      }
      if (req.method === 'GET' && url.pathname === '/spotify/callback') {
        try {
          if (!music || !url.searchParams.get('code')) throw new Error(url.searchParams.get('error') === 'access_denied' ? 'You said no on the Spotify page, so nothing was connected.' : 'Spotify did not send a sign-in code.');
          await music.finish(url.searchParams.get('code'), url.searchParams.get('state'));
          res.writeHead(302, { Location: '/?spotify=connected', 'Cache-Control': 'no-store' }); return res.end();
        } catch (e) { return send(res, 200, `${e.message} Go back to Jarvis at http://127.0.0.1:${url.port || 8787}/`, 'text/plain; charset=utf-8'); }
      }
      if (req.method === 'POST' && url.pathname === '/api/spotify/disconnect') { if (music) music.disconnect(); return send(res, 200, { ok: true }); }
      // Computer control and music by voice or typing. Things that could close unsaved work come back with a question first.
      if (req.method === 'POST' && url.pathname === '/api/computer') {
        const { text, token, yes } = await readJson(req);
        if (token) return send(res, 200, computer ? await computer.confirm(String(token), !!yes) : { say: 'That expired.' });
        const q = String(text || ''), m = parseMusic(q);
        if (m && music) return send(res, 200, { say: await music.act(m) });
        const r = computer ? await computer.handle(q) : null;
        return send(res, 200, r || { notComputer: true });
      }
      // "Update yourself": the black window gets the newest version and starts again. The page reloads by itself after.
      if (req.method === 'POST' && url.pathname === '/api/update') {
        if (!onUpdate) return send(res, 200, { say: 'I can only update myself when I was started with npm start. Close the black window and run npm start.' });
        send(res, 200, { say: "Getting the newest version. I'll be back in a few seconds." });
        setTimeout(onUpdate, 300); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/lights/music') { // the lights follow the song
        const { rgb, brightness, stop, fadeMs } = await readJson(req);
        if (!lights || !lights.music) return send(res, 200, { ok: false, error: 'no_lights' });
        if (routines && routines.holdsLights() && !stop) return send(res, 200, { ok: true, held: true }); // wake-up or night mode has the lights
        if (stop) return send(res, 200, await lights.musicStop());
        const c = Array.isArray(rgb) && rgb.length === 3 ? rgb.map(v => Math.max(0, Math.min(255, Math.round(Number(v) || 0)))) : null;
        if (!c) return send(res, 400, { error: 'Bad colour.' });
        return send(res, 200, await lights.music({ rgb: c, brightness: Math.max(1, Math.min(100, Math.round(Number(brightness) || 80))), fadeMs: Math.max(0, Math.min(5000, Math.round(Number(fadeMs) || 900))) }));
      }
      if (req.method === 'POST' && url.pathname === '/api/lights') {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 2000) throw new Error('Too long.'); }
        const { text } = JSON.parse(body || '{}');
        const r = lights ? await lights.handle(String(text || '')) : null;
        if (r && routines) routines.release(); // you changed the lights yourself, so the music may follow again
        return send(res, 200, r || { ok: false, notLights: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/ask') { // everyday questions, answered from what Jarvis knows
        const { text, stream } = await readJson(req);
        // With stream, each sentence from the AI is sent as soon as it's ready, so the page can start talking right away.
        let streaming = false;
        const onPart = stream ? part => {
          if (!streaming) { streaming = true; res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' }); }
          res.write(JSON.stringify({ part }) + '\n');
        } : null;
        const { say, from } = await ask(String(text || ''), onPart);
        if (streaming) { res.end(JSON.stringify({ done: true, say, from }) + '\n'); return; }
        return send(res, 200, { say, from: say ? from : null });
      }
      const m = url.pathname.match(/^\/api\/proposals\/([\w-]+)\/(approve|reject)$/);
      if (req.method === 'POST' && m) {
        const p = m[2] === 'approve' ? await engine.approve(m[1]) : engine.reject(m[1]);
        return send(res, 200, p);
      }
      send(res, 404, { error: 'Not found' });
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  });
}
