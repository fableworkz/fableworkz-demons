import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMusic, spotify } from '../spotify.js';
import { parseComputer, computerControl } from '../computer.js';

test('music words become music actions', () => {
  assert.deepEqual(parseMusic('play Blinding Lights by The Weeknd'), { act: 'play', type: 'track', q: 'track:blinding lights artist:the weeknd' });
  assert.deepEqual(parseMusic('hey jarvis play my chill playlist'), { act: 'play', type: 'playlist', q: 'chill' });
  assert.deepEqual(parseMusic('play songs by Drake'), { act: 'play', type: 'artist', q: 'drake' });
  assert.deepEqual(parseMusic('play some music'), { act: 'resume' });
  assert.deepEqual(parseMusic('pause the music'), { act: 'pause' });
  assert.deepEqual(parseMusic('skip this song'), { act: 'next' });
  assert.deepEqual(parseMusic('previous song'), { act: 'previous' });
  assert.deepEqual(parseMusic("what's this song"), { act: 'now' });
  assert.deepEqual(parseMusic('set the music volume to 40'), { act: 'volume', to: 40 });
  assert.equal(parseMusic('how is paper trading going'), null);
  assert.equal(parseMusic('stop'), null);
});

test('computer words become fixed actions, and closing things needs a yes', () => {
  assert.deepEqual(parseComputer('open youtube').run, ['explorer.exe', ['https://www.youtube.com']]);
  assert.deepEqual(parseComputer('open spotify').run, ['explorer.exe', ['spotify:']]);
  assert.deepEqual(parseComputer('search youtube for minecraft speedruns').run, ['explorer.exe', ['https://www.youtube.com/results?search_query=minecraft%20speedruns']]);
  assert.equal(parseComputer('google how tall is everest').run[1][0], 'https://www.google.com/search?q=how%20tall%20is%20everest');
  assert.equal(parseComputer('lock my computer').run[0], 'rundll32.exe');
  assert.ok(parseComputer('close chrome').confirm);
  assert.ok(parseComputer('shut down my computer').confirm);
  assert.ok(!parseComputer('open discord').confirm);
  assert.equal(parseComputer('open the pod bay doors'), null, 'unknown things are not run');
  assert.equal(parseComputer('open youtube & del stuff'), null);
  assert.equal(parseComputer('what time is it'), null);
});

test('a yes runs the waiting action, a no or an expired one does not', async () => {
  const ran = [];
  let t = 1000;
  const fake = (cmd, args) => { ran.push([cmd, ...args]); return { on: (ev, f) => ev === 'close' && setTimeout(f, 1) }; };
  const pc = computerControl({ platform: 'win32', spawnFn: fake, now: () => t });
  const q = await pc.handle('close spotify');
  assert.match(q.say, /Say yes/); assert.equal(ran.length, 0);
  assert.match((await pc.confirm(q.confirm, true)).say, /Closed Spotify/);
  assert.deepEqual(ran[0], ['taskkill.exe', '/IM', 'Spotify.exe']);
  const q2 = await pc.handle('restart my computer');
  assert.match((await pc.confirm(q2.confirm, false)).say, /won't/);
  const q3 = await pc.handle('close discord'); t += 60000;
  assert.match((await pc.confirm(q3.confirm, true)).say, /expired/);
  assert.equal(ran.length, 1);
  assert.match((await pc.handle('open youtube')).say, /Opening youtube/);
  assert.match((await computerControl({ platform: 'linux', spawnFn: fake }).handle('open youtube')).say, /only works on Windows/);
});

test('Spotify plays what you name and finds a device when none is active', async () => {
  const calls = [];
  const fetchFn = async (url, o = {}) => {
    calls.push(`${o.method || 'GET'} ${url.replace('https://api.spotify.com/v1', '')}`);
    const j = b => ({ ok: true, status: 200, json: async () => b });
    if (url.includes('/search')) return j({ tracks: { items: [{ uri: 'spotify:track:1', name: 'Blinding Lights', artists: [{ name: 'The Weeknd' }] }] } });
    if (url.endsWith('/me/player/devices')) return j({ devices: [{ id: 'pc1', type: 'Computer', is_active: false }] });
    if (url.includes('/me/player/play') && !url.includes('device_id')) return { ok: false, status: 404, json: async () => ({}) };
    if (url.includes('/me/player/play')) return { ok: true, status: 204 };
    return j({});
  };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => 0 });
  assert.match(await sp.act({ act: 'pause' }), /Connect Spotify/);
  // pretend the sign-in finished
  const url = new URL(sp.loginUrl());
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:8787/spotify/callback');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  const fetch2 = async (u, o) => u.includes('/api/token') ? { ok: true, json: async () => ({ access_token: 'T', refresh_token: 'R', expires_in: 3600 }) } : fetchFn(u, o);
  const sp2 = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn: fetch2, now: () => 0 });
  const st = new URL(sp2.loginUrl()).searchParams.get('state');
  await assert.rejects(sp2.finish('code', 'wrong-state'), /expired/);
  sp2.loginUrl();
  const st2 = new URL(sp2.loginUrl()).searchParams.get('state');
  await sp2.finish('code', st2);
  assert.ok(st);
  assert.equal(await sp2.act({ act: 'play', type: 'track', q: 'blinding lights' }), 'Playing Blinding Lights by The Weeknd.');
  assert.ok(calls.some(c => c.includes('device_id=pc1')));
});

test('the page reaches music and computer control, and other pages are refused', async () => {
  const { createApp } = await import('../app.js');
  const did = [];
  const music = { act: async a => (did.push(a.act), `music ${a.act}`), nowPlaying: async () => ({ connected: true, item: null }), configured: () => true, loginUrl: () => 'https://accounts.spotify.com/authorize?x=1' };
  const computer = { handle: async t => /youtube/.test(t) ? { say: 'Opening youtube.' } : null, confirm: async () => ({ say: 'ok' }) };
  const server = createApp({ engine: { summary: () => ({}) }, root: '.', music, computer }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const port = server.address().port, base = `http://127.0.0.1:${port}`;
  const post = (path, body, origin = base) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(body) }).then(r => r.status === 403 ? 403 : r.json());
  assert.deepEqual(await post('/api/computer', { text: 'skip this song' }), { say: 'music next' });
  assert.deepEqual(await post('/api/computer', { text: 'open youtube' }), { say: 'Opening youtube.' });
  assert.deepEqual(await post('/api/computer', { text: 'tell me a story' }), { notComputer: true });
  assert.equal(await post('/api/computer', { text: 'open youtube' }, 'https://evil.example'), 403);
  assert.deepEqual(await post('/api/music', { act: 'pause' }), { say: 'music pause' });
  const login = await fetch(base + '/spotify/login', { redirect: 'manual' });
  assert.equal(login.status, 302);
  assert.match(login.headers.get('location'), /^https:\/\/accounts\.spotify\.com\//);
  server.close();
});

test('switching the device', async () => {
  const calls = [];
  const fetchFn = async (url, o = {}) => {
    if (url.includes('/api/token')) return { ok: true, json: async () => ({ access_token: 'T', refresh_token: 'R', expires_in: 3600 }) };
    calls.push([o.method || 'GET', url.replace('https://api.spotify.com/v1', ''), o.body]);
    const j = b => ({ ok: true, status: 200, json: async () => b });
    if (url.endsWith('/me/player/devices')) return j({ devices: [{ id: 'pc', name: 'DESKTOP-PC', type: 'Computer', is_active: true }, { id: 'ph', name: "Sahand's iPhone", type: 'Smartphone', is_active: false }] });
    if (url.includes('/playlists/')) return j({ items: [{ item: { id: 't1', name: 'Get paid' } }, { track: { id: 't2', name: 'Colder' } }] });
    return { ok: true, status: 204 };
  };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => 0 });
  await sp.finish('c', new URL(sp.loginUrl()).searchParams.get('state'));
  assert.equal(await sp.act(parseMusic('switch the music to my phone')), "Playing on Sahand's iPhone.");
  assert.deepEqual(calls.at(-1), ['PUT', '/me/player', JSON.stringify({ device_ids: ['ph'], play: true })]);
  assert.equal(await sp.act({ act: 'device', id: 'pc', name: '' }), 'Playing on DESKTOP-PC.');
  assert.match(await sp.act(parseMusic('play it on the kitchen speaker')), /can't find kitchen/);
});

test('"update yourself" asks the black window to get the newest version', async () => {
  const { createApp } = await import('../app.js');
  let asked = 0;
  const server = createApp({ engine: { summary: () => ({}) }, root: '.', onUpdate: () => asked++ }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await fetch(base + '/api/update', { method: 'POST', headers: { Origin: base } }).then(x => x.json());
  assert.match(r.say, /newest version/);
  await new Promise(r => setTimeout(r, 400));
  assert.equal(asked, 1);
  server.close();
});

test('repeat, queue and up next by voice', async () => {
  const calls = [];
  const fetchFn = async (url, o = {}) => {
    if (url.includes('/api/token')) return { ok: true, json: async () => ({ access_token: 'T', refresh_token: 'R', expires_in: 3600 }) };
    calls.push(`${o.method || 'GET'} ${url.replace('https://api.spotify.com/v1', '')}`);
    const j = b => ({ ok: true, status: 200, json: async () => b });
    if (url.includes('/search')) return j({ tracks: { items: [{ uri: 'spotify:track:9', name: 'Luv', artists: [{ name: 'fakemink archive' }] }] } });
    if (url.endsWith('/me/player/queue')) return j({ queue: [{ id: 'a', name: 'Colder', artists: [{ name: 'fakemink archive' }], duration_ms: 1000 }, { id: 'b', name: 'superstar', artists: [{ name: 'yuke' }] }] });
    return { ok: true, status: 204 };
  };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => 0 });
  await sp.finish('c', new URL(sp.loginUrl()).searchParams.get('state'));
  assert.equal(await sp.act(parseMusic('put this on repeat')), 'This song is on repeat.');
  assert.ok(calls.includes('PUT /me/player/repeat?state=track'));
  assert.equal(await sp.act(parseMusic('add Luv by fakemink to the queue')), 'Added Luv by fakemink archive to the queue.');
  assert.ok(calls.includes('POST /me/player/queue?uri=spotify%3Atrack%3A9'));
  assert.equal(await sp.act(parseMusic("what's next")), 'Up next: Colder by fakemink archive, then superstar by yuke.');
});

test('your playlists, the songs in one, and playing from a song', async () => {
  const calls = [];
  const fetchFn = async (url, o = {}) => {
    if (url.includes('/api/token')) return { ok: true, json: async () => ({ access_token: 'T', refresh_token: 'R', expires_in: 3600 }) };
    calls.push([o.method || 'GET', url.replace('https://api.spotify.com/v1', ''), o.body]);
    const j = b => ({ ok: true, status: 200, json: async () => b });
    if (url.includes('/me/playlists')) return j({ items: [{ id: 'P1', uri: 'spotify:playlist:P1', name: 'men who move in silence', owner: { display_name: 'Sahand' }, items: { total: 30 }, images: [{ url: 'a', width: 640 }] }] });
    if (url.includes('/playlists/P1/items')) return j({ items: [{ item: { id: 't1', uri: 'spotify:track:t1', name: 'Get paid', artists: [{ name: 'Liam Mc Cay' }], duration_ms: 105000, album: { name: 'Get paid', images: [] } } }] });
    if (url.includes('/playlists/OTHER/items')) return { ok: false, status: 403, json: async () => ({}) };
    return { ok: true, status: 204 };
  };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => 0 });
  await sp.finish('c', new URL(sp.loginUrl()).searchParams.get('state'));
  assert.deepEqual(await sp.playlists(), [{ id: 'P1', uri: 'spotify:playlist:P1', name: 'men who move in silence', owner: 'Sahand', count: 30, art: 'a' }]);
  const list = await sp.playlistTracks('P1');
  assert.equal(list.canList, true); assert.equal(list.tracks[0].name, 'Get paid');
  assert.equal((await sp.playlistTracks('OTHER')).canList, false);
  assert.equal(await sp.act({ act: 'playctx', uri: 'spotify:playlist:P1', offset: 'spotify:track:t1' }), 'Playing.');
  assert.deepEqual(JSON.parse(calls.at(-1)[2]), { context_uri: 'spotify:playlist:P1', offset: { uri: 'spotify:track:t1' } });
  assert.equal(await sp.act({ act: 'playctx', uri: 'https://evil.example' }), "I couldn't play that.");
});

test('music goes to the Spotify app on this computer, opening it when nothing is open', async () => {
  let devices = [], launched = 0;
  const calls = [];
  const fetchFn = async (url, o = {}) => {
    if (url.includes('/api/token')) return { ok: true, json: async () => ({ access_token: 'T', refresh_token: 'R', expires_in: 3600 }) };
    calls.push(`${o.method || 'GET'} ${url.replace('https://api.spotify.com/v1', '')}`);
    const j = b => ({ ok: true, status: 200, json: async () => b });
    if (url.endsWith('/me/player/devices')) return j({ devices });
    if (url.includes('/search')) return j({ tracks: { items: [{ uri: 'spotify:track:1', name: 'Luv', artists: [{ name: 'fakemink archive' }] }] } });
    if (url.includes('/me/player/play') && !url.includes('device_id')) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 204 };
  };
  const launchApp = () => { launched++; devices = [{ id: 'app', name: 'DESKTOP-PC', type: 'Computer', is_active: false }]; return true; };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => 0, launchApp, wait: async () => {} });
  await sp.finish('c', new URL(sp.loginUrl()).searchParams.get('state'));
  assert.equal(await sp.act({ act: 'play', type: 'track', q: 'luv' }), 'Playing Luv by fakemink archive.');
  assert.equal(launched, 1, 'opened the Spotify app');
  assert.ok(calls.some(c => c.startsWith('PUT /me/player/play?device_id=app')));
  // A browser tab is playing but the app is open: new music goes to the app.
  devices = [{ id: 'web', name: 'Web Player (Chrome)', type: 'Computer', is_active: true }, { id: 'app', name: 'DESKTOP-PC', type: 'Computer', is_active: false }];
  calls.length = 0;
  await sp.act({ act: 'play', type: 'track', q: 'luv' });
  assert.ok(calls.includes('PUT /me/player/play?device_id=app'), calls.join(' | '));
});

test('new music plays inside Jarvis when its player is ready, and the key only goes to the Jarvis page', async () => {
  let devices = [{ id: 'jv', name: 'Jarvis', type: 'Computer', is_active: false }, { id: 'app', name: 'DESKTOP-PC', type: 'Computer', is_active: false }];
  const calls = [];
  let launched = 0;
  const fetchFn = async (url, o = {}) => {
    if (url.includes('/api/token')) return { ok: true, json: async () => ({ access_token: 'T', refresh_token: 'R', expires_in: 3600, scope: 'streaming user-modify-playback-state' }) };
    calls.push(`${o.method || 'GET'} ${url.replace('https://api.spotify.com/v1', '')}`);
    const j = b => ({ ok: true, status: 200, json: async () => b });
    if (url.endsWith('/me/player/devices')) return j({ devices });
    if (url.includes('/search')) return j({ tracks: { items: [{ uri: 'spotify:track:1', name: 'Luv', artists: [{ name: 'fakemink archive' }] }] } });
    return { ok: true, status: 204 };
  };
  const sp = spotify({ env: { SPOTIFY_CLIENT_ID: 'abc' }, fetchFn, now: () => 0, launchApp: () => (launched++, true), wait: async () => {} });
  await sp.finish('c', new URL(sp.loginUrl()).searchParams.get('state'));
  assert.equal(sp.canStream(), true);
  await sp.act({ act: 'play', type: 'track', q: 'luv' });
  assert.ok(calls.includes('PUT /me/player/play?device_id=jv'), calls.join(' | '));
  assert.equal(launched, 0, "the Spotify app isn't opened");
  assert.equal(await sp.playerToken(), 'T');
  // a phone you picked keeps playing there
  devices = [{ id: 'ph', name: 'Phone', type: 'Smartphone', is_active: true }, ...devices];
  calls.length = 0;
  await sp.act({ act: 'play', type: 'track', q: 'luv' });
  assert.ok(calls.includes('PUT /me/player/play'), calls.join(' | '));

  const { createApp } = await import('../app.js');
  const server = createApp({ engine: { summary: () => ({}) }, root: '.', music: sp }).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base + '/api/music/token')).status, 403, 'no header: refused');
  const http = await import('node:http');
  const viaHost = await new Promise(r => http.get({ host: '127.0.0.1', port: server.address().port, path: '/api/music/token', headers: { 'X-Jarvis': '1', Host: 'evil.example' } }, res => { res.resume(); r(res.statusCode); }));
  assert.equal(viaHost, 403, 'another host name: refused');
  assert.deepEqual(await (await fetch(base + '/api/music/token', { headers: { 'X-Jarvis': '1' } })).json(), { token: 'T', streaming: true });
  server.close();
});

test('"play my playlist" plays the one you picked, and "my playlist is ..." picks it', async () => {
  const { parseMusic } = await import('../spotify.js');
  assert.deepEqual(parseMusic('play my playlist'), { act: 'mine', shuffle: false });
  assert.deepEqual(parseMusic('my playlist is the gym mix'), { act: 'setMine', q: 'gym mix' });
  assert.deepEqual(parseMusic('play my gym playlist'), { act: 'play', type: 'playlist', q: 'gym' });
});
