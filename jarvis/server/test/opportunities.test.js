import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { opportunities, parseOpp, oppPrompt } from '../opportunities.js';

const good = (title = 'Roblox game jam with prizes') => JSON.stringify({ title, what: 'A weekend jam with cash prizes.', why: 'You already make games.', effort: 'a weekend', payoff: '$100 to $1,000', first_step: 'Read the rules and sign up before Friday.', link: 'https://example.com/jam', deadline: 'Jan 5' });

test('only honest, legal ideas get through', () => {
  assert.equal(parseOpp(good()).title, 'Roblox game jam with prizes');
  for (const bad of ['Crypto airdrop farming', 'Sell your Roblox account', 'Write paid reviews on Amazon', 'Sports betting bonus', 'Buy followers and resell']) {
    assert.equal(parseOpp(JSON.stringify({ title: bad, what: 'x', link: 'https://x.com' })), null, bad);
  }
  assert.equal(parseOpp(JSON.stringify({ title: 'A', what: 'b', link: 'javascript:alert(1)' })).link, '', 'only https links');
  const p = oppPrompt({ about: 'I code.', have: ['A'], said: ['B'], liked: ['C'] });
  assert.match(p, /legal and honest only/); assert.match(p, /do not repeat: A/); assert.match(p, /no to these.*B/); assert.match(p, /liked these.*C/);
});

test('keeps hunting about every half hour while you are here, until you pick one; Show me opens the page', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opp-'));
  fs.mkdirSync(path.join(root, 'data')); fs.writeFileSync(path.join(root, 'data', 'about-me.md'), '# About me\nI make games and videos.');
  let t = Date.UTC(2026, 11, 20, 16), hour = 12, calls = [];
  const names = ['Game jam', 'Video editing gig', 'Roblox UGC commissions', 'Thumbnail design gig'];
  let k = 0;
  const claude = { webThink: async (p, o) => {
    calls.push([p, o.model]);
    if (o.model === 'haiku') { const n = names[k++]; return JSON.stringify({ ideas: [{ title: 'Crypto airdrop', why: 'x', link: 'https://x.com' }, { title: n, why: 'fits', link: 'https://example.com/' + k }] }); }
    const m = p.match(/Write up this one[^:]*: ([^(]+) \(/); return good(m[1].trim());
  } };
  const opened = [];
  const jbrowser = { openUrl: async u => { opened.push(u); return { browser: true, host: 'example.com' }; } };
  const o = opportunities({ root, claude, jbrowser, env: {}, now: () => t, hourOf: () => hour });
  assert.equal(await o.tick(), null, 'not while you are away from your PC');
  o.seen();
  const a = await o.tick();
  assert.equal(a.title, 'Game jam', 'skipped the off-limits candidate');
  assert.deepEqual(calls.map(c => c[1]), ['haiku', 'sonnet'], 'a quick scan, then the better model writes up one');
  assert.match(calls[0][0], /I make games and videos/);
  assert.equal(await o.tick(), null, 'not again within 30 minutes');
  t += 31 * 60000; o.seen();
  const b = await o.tick(); assert.equal(b.title, 'Video editing gig');
  await o.answer(b.id, 'no');
  t += 31 * 60000; hour = 23; o.seen();
  assert.equal(await o.tick(), null, 'quiet at night');
  hour = 13;
  const c = await o.tick(); assert.equal(c.title, 'Roblox UGC commissions');
  assert.match(calls.at(-2)[0], /no to these.*Video editing gig/);
  assert.equal(o.hunting(), true);
  const r = await o.answer(a.id, 'yes');
  assert.deepEqual(opened, ['https://example.com/jam']); assert.match(r.say, /First step: Read the rules/); assert.match(r.say, /Signing up or sending anything is yours/);
  assert.equal(o.hunting(), false, 'you picked one, so the hunt pauses');
  t += 60 * 60000; o.seen();
  assert.equal(await o.tick(), null);
  assert.match(o.summary(), /paused the hunt while you work on Game jam/);
  assert.match(o.hunt(true).say, /keep looking/);
  const d = await o.tick(); assert.equal(d.title, 'Thumbnail design gig');
  assert.equal(await opportunities({ root, claude, env: { OPPORTUNITIES: 'off' }, hourOf: () => 12 }).tick(), null);
});

test('never shows something like an idea you turned down, and caps how many wait for you', async () => {
  const { similar } = await import('../opportunities.js');
  assert.ok(similar('Fiverr video editing gigs', 'Video editing on Fiverr'));
  assert.ok(!similar('Roblox game jam', 'Video editing on Fiverr'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opp-'));
  let t = Date.UTC(2026, 11, 20, 16), n = 0;
  const topics = ['Roblox jam', 'Thumbnail gigs', 'Tutoring coding', 'Pixel art commissions', 'Beta testing apps', 'Lawn mowing'];
  const claude = { webThink: async (p, o) => { if (o.model === 'haiku') n++; return o.model === 'haiku' ? JSON.stringify({ ideas: [{ title: topics[n], link: 'https://e.com' }] }) : good(topics[n]); } };
  const o = opportunities({ root, claude, env: {}, now: () => t, hourOf: () => 12 });
  for (let i = 0; i < 5; i++) { o.seen(); await o.tick(); t += 31 * 60000; }
  assert.equal(o.open().length, 3, 'at most 3 wait for an answer; the hunt waits for you after that');
});

test('rotates through kinds of ideas, never the same kind twice in a row, not just game jams', async () => {
  const { nextKind, KIND_CYCLE, KINDS, scanPrompt } = await import('../opportunities.js');
  for (let i = 0; i < KIND_CYCLE.length; i++) assert.notEqual(KIND_CYCLE[i], KIND_CYCLE[(i + 1) % KIND_CYCLE.length]);
  assert.ok(KIND_CYCLE.filter(k => k === 'contests').length === 1, 'contests and game jams are only one kind in the mix');
  assert.ok(Object.keys(KINDS).length >= 8);
  const items = [], kinds = [];
  let pos = 0;
  for (let i = 0; i < 20; i++) { const r = nextKind(items, pos); pos = r.pos; kinds.push(r.kind); items.push({ kind: r.kind, status: 'new' }); }
  for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1]);
  assert.ok(new Set(kinds).size >= 8);
  // turned down twice with no yes: that kind is skipped
  const tired = [{ kind: 'flip', status: 'no' }, { kind: 'flip', status: 'no' }, { kind: 'local', status: 'new' }];
  assert.notEqual(nextKind(tired, KIND_CYCLE.indexOf('flip')).kind, 'flip');
  assert.match(scanPrompt({ kind: 'freelance' }), /only this kind of idea: freelance gigs/);
});

test('only ideas that can pay you the way you can get paid, and no card or account numbers are kept', async () => {
  const { cleanPayout, scanPrompt } = await import('../opportunities.js');
  assert.equal(cleanPayout('my bank card 4111 1111 1111 1111 or direct deposit 021000021'), 'my bank card or direct deposit');
  assert.equal(parseOpp(JSON.stringify({ title: 'Gift card only survey', what: 'x', payout_ok: false })), null);
  assert.match(parseOpp(JSON.stringify({ title: 'Video editing', what: 'Edit clips.', payout: 'Paid to your debit card', payout_ok: true })).payout, /debit card/);
  assert.match(scanPrompt({ payout: 'a debit card or direct deposit' }), /only receive money through: a debit card or direct deposit/);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opp-'));
  const o = opportunities({ root, claude: null, env: {} });
  assert.match(o.setPayout("my debit card 1234 5678").say, /through my debit card, and/);
  assert.equal(fs.readFileSync(path.join(root, 'data', 'payout.txt'), 'utf8'), 'my debit card');
});

test('the progress bar shows how far along a job is, then fills up and goes away', async () => {
  const { progress } = await import('../progress.js');
  progress.clear();
  progress.set('x', { label: 'Money project: Tutoring', done: 1, total: 3, what: 'Writing the plan' });
  assert.deepEqual(progress.list()[0], { id: 'x', label: 'Money project: Tutoring', what: 'Writing the plan', done: 1, total: 3, upTo: false, finished: false, secs: 0, pct: 33 });
  progress.end('x', 'Plan ready');
  assert.equal(progress.list()[0].pct, 100); assert.equal(progress.list()[0].finished, true);
  progress.clear();
});
