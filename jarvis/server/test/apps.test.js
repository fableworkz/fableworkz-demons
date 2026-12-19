process.env.TZ = 'America/Chicago'; // the calendar reads out times in your own time
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chesscom } from '../chesscom.js';
import { calendar, parseIcs } from '../calendar.js';
import { gmail, bodyText } from '../gmail.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ja-')), 'x.json');
const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o, text: async () => JSON.stringify(o) });

test('chess.com: username kept locally, ratings, recent games and the puzzle', async () => {
  const calls = [];
  const fetchFn = async u => {
    calls.push(u);
    if (u.endsWith('/player/nosuchname')) return json({}, 404);
    if (u.endsWith('/player/godbaconhaire')) return json({ username: 'godbaconhaire', avatar: 'https://images.chesscomfiles.com/a.png' });
    if (u.endsWith('/stats')) return json({ chess_rapid: { last: { rating: 812 }, best: { rating: 900 }, record: { win: 10, loss: 8, draw: 1 } }, chess_blitz: { last: { rating: 640 } }, tactics: { highest: { rating: 1500 } } });
    if (u.endsWith('/games/archives')) return json({ archives: ['https://api.chess.com/pub/player/godbaconhaire/games/2026/11', 'https://api.chess.com/pub/player/godbaconhaire/games/2026/12'] });
    if (u.endsWith('/games/2026/12')) return json({ games: [
      { url: 'https://www.chess.com/game/live/1', time_class: 'rapid', end_time: 1, white: { username: 'GodBaconHaire', rating: 800, result: 'win' }, black: { username: 'bob', rating: 790, result: 'checkmated' } },
      { url: 'https://www.chess.com/game/live/2', time_class: 'blitz', end_time: 2, white: { username: 'amy', rating: 700, result: 'win' }, black: { username: 'godbaconhaire', rating: 640, result: 'resigned' } },
    ] });
    if (u.endsWith('/games/2026/11')) return json({ games: [] });
    if (u.endsWith('/puzzle')) return json({ title: 'Knight fork', url: 'https://www.chess.com/forum/view/daily-puzzles/x', image: 'https://www.chess.com/dynboard?fen=x' });
    return json({}, 404);
  };
  const file = tmp();
  const c = chesscom({ file, fetchFn });
  assert.deepEqual(await c.overview(), { user: null });
  assert.match((await c.setUser('nosuchname')).error, /no player/);
  assert.deepEqual(await c.setUser('@GodBaconHaire'), { ok: true, user: 'godbaconhaire' });
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).user, 'godbaconhaire');
  const d = await c.overview();
  assert.deepEqual(d.ratings.map(r => [r.name, r.rating]), [['Rapid', 812], ['Blitz', 640], ['Puzzles', 1500]]);
  assert.deepEqual(d.games.map(g => [g.result, g.how, g.opponent, g.color]), [['loss', 'resignation', 'amy', 'black'], ['win', 'checkmate', 'bob', 'white']]);
  assert.equal(d.puzzle.title, 'Knight fork'); assert.equal(d.puzzle.image, null, 'only chess.com image hosts');
  assert.equal(await c.say("what's my chess rating"), 'Your Chess.com ratings: Rapid 812, Blitz 640, Puzzles 1500.');
  assert.match(await c.say('how did my last chess games go'), /^In your last 2 games: 1 wins, 1 losses and 0 draws\. Your last one was a loss by resignation against amy\./);
  assert.equal(await c.say('play some music'), null);
});

const ICS = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:a', 'DTSTART;TZID=America/Chicago:20261219T100000', 'DTEND;TZID=America/Chicago:20261219T110000', 'SUMMARY:Dentist\\, checkup', 'LOCATION:Main St', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:b', 'DTSTART;VALUE=DATE:20261220', 'DTEND;VALUE=DATE:20261221', 'SUMMARY:Holiday party', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:c', 'DTSTART:20261201T150000Z', 'DTEND:20261201T160000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE', 'EXDATE:20261223T150000Z', 'SUMMARY:Gym', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:d', 'DTSTART:20261219T200000Z', 'SUMMARY:Cancelled thing', 'STATUS:CANCELLED', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');

test('calendar: reads events, all-day ones and weekly repeats, skips cancelled and removed ones', () => {
  const from = Date.UTC(2026, 11, 19), to = from + 7 * 86400000;
  const ev = parseIcs(ICS, from, to);
  assert.deepEqual(ev.map(e => e.title), ['Dentist, checkup', 'Holiday party', 'Gym']);
  assert.equal(new Date(ev[0].start).toISOString(), '2026-12-19T16:00:00.000Z', 'Chicago time');
  assert.equal(ev[0].where, 'Main St'); assert.ok(ev[1].allDay);
  assert.equal(new Date(ev[2].start).toISOString(), '2026-12-21T15:00:00.000Z', 'Monday; Wednesday the 23rd was removed');
});

test('calendar: the private address is checked and kept locally, and today reads out', async () => {
  const file = tmp();
  const c = calendar({ file, fetchFn: async u => ({ ok: true, text: async () => u.includes('bad') ? '<html>' : ICS }), now: () => new Date(2026, 11, 19, 8, 0).getTime() });
  assert.deepEqual(await c.upcoming(), { linked: false, events: [] });
  assert.match((await c.setLink('https://example.com/page')).error, /calendar address/);
  assert.match((await c.setLink('https://calendar.google.com/calendar/ical/bad/private-x/basic.ics')).error, /couldn't open/);
  assert.deepEqual(await c.setLink('https://calendar.google.com/calendar/ical/me%40gmail.com/private-abc/basic.ics'), { ok: true });
  assert.match(fs.readFileSync(file, 'utf8'), /private-abc/);
  assert.match(await c.say("what's on my calendar today"), /^Today you have one thing: Dentist, checkup at 10 AM\.$/);
  assert.equal(await c.say('what do i have tomorrow'), 'Tomorrow you have Holiday party.');
});

test('gmail: read-only sign-in, inbox list, full text, and the spoken summary', async () => {
  const b = s => Buffer.from(s).toString('base64url');
  assert.equal(bodyText({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: b('<p>Hi&nbsp;<b>there</b></p>') } }] }), 'Hi there');
  assert.equal(bodyText({ mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b('Plain one') } }, { mimeType: 'text/html', body: { data: b('<p>x</p>') } }] }), 'Plain one');
  let t = 1000; const urls = [];
  const fetchFn = async (u, o = {}) => {
    urls.push(u);
    if (u.includes('oauth2.googleapis.com/token')) return json({ access_token: 'AT', refresh_token: 'RT', expires_in: 3600 });
    assert.equal(o.headers.Authorization, 'Bearer AT');
    if (u.includes('/messages?') && u.includes('is%3Aunread')) return json({ messages: [{ id: 'aa11' }] });
    if (u.includes('/messages?')) return json({ messages: [{ id: 'aa11' }, { id: 'bb22' }] });
    if (u.includes('/messages/aa11?format=metadata')) return json({ snippet: 'See you at 3 &amp; bring snacks', internalDate: '5', labelIds: ['IMPORTANT'], payload: { headers: [{ name: 'From', value: '"Maya" <maya@example.com>' }, { name: 'Subject', value: 'Saturday' }] } });
    if (u.includes('/messages/bb22?format=metadata')) return json({ snippet: 'Your order shipped', internalDate: '4', labelIds: [], payload: { headers: [{ name: 'From', value: 'shop@example.com' }, { name: 'Subject', value: 'Shipped' }] } });
    if (u.includes('/messages/aa11?format=full')) return json({ internalDate: '5', payload: { headers: [{ name: 'From', value: 'Maya <maya@example.com>' }, { name: 'Subject', value: 'Saturday' }], mimeType: 'text/plain', body: { data: b('See you at 3.') } } });
    return json({}, 404);
  };
  const file = tmp();
  const g = gmail({ env: { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec' }, file, fetchFn, now: () => t });
  assert.deepEqual(await g.inbox(), { connected: false, setup: true, messages: [] });
  const url = new URL(g.loginUrl());
  assert.equal(url.searchParams.get('scope'), 'https://www.googleapis.com/auth/gmail.readonly', 'read-only, nothing else');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:8787/google/callback');
  await assert.rejects(g.finish('code', 'wrong-state'));
  g.loginUrl(); const st = new URL(g.loginUrl()).searchParams.get('state');
  await g.finish('code', st);
  assert.ok(g.ready());
  const box = await g.inbox();
  assert.deepEqual(box.messages.map(m => [m.from, m.subject, m.unread, m.important]), [['Maya', 'Saturday', true, true], ['shop@example.com', 'Shipped', false, false]]);
  assert.equal(box.messages[0].snippet, 'See you at 3 & bring snacks');
  assert.equal((await g.message('aa11')).text, 'See you at 3.');
  assert.equal(await g.message('../x'), null);
  assert.equal(await g.say('any new emails?'), 'You have 1 unread email. From Maya: Saturday.');
  assert.ok(!urls.some(u => /\/(send|modify|trash|delete)\b/.test(u)), 'never sends or changes mail');
});
