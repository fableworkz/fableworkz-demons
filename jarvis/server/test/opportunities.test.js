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

test('looks a few times a day in the daytime; Show me opens the page; signing up stays with you', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'opp-'));
  fs.mkdirSync(path.join(root, 'data')); fs.writeFileSync(path.join(root, 'data', 'about-me.md'), '# About me\nI make games and videos.');
  let t = Date.UTC(2026, 11, 20, 16), hour = 12, prompts = [], n = 0;
  const claude = { webThink: async (p, o) => { prompts.push([p, o.model]); n++; return good(n === 1 ? 'Game jam' : 'Video editing gig'); } };
  const opened = [];
  const jbrowser = { openUrl: async u => { opened.push(u); return { browser: true, host: 'example.com' }; } };
  const o = opportunities({ root, claude, jbrowser, env: {}, now: () => t, hourOf: () => hour });
  const a = await o.tick();
  assert.equal(a.title, 'Game jam'); assert.match(prompts[0][0], /I make games and videos/); assert.equal(prompts[0][1], 'sonnet');
  assert.equal(await o.tick(), null, 'not again within 8 hours');
  t += 9 * 3600000; hour = 23;
  assert.equal(await o.tick(), null, 'not at night');
  hour = 10;
  const b = await o.tick(); assert.equal(b.title, 'Video editing gig');
  const r = await o.answer(a.id, 'yes');
  assert.deepEqual(opened, ['https://example.com/jam']); assert.match(r.say, /First step: Read the rules/); assert.match(r.say, /Signing up or sending anything is yours/);
  await o.answer(b.id, 'no');
  t += 9 * 3600000;
  await o.tick();
  assert.match(prompts.at(-1)[0], /no to these.*Video editing gig/); assert.match(prompts.at(-1)[0], /liked these.*Game jam/);
  assert.equal(await opportunities({ root, claude, env: { OPPORTUNITIES: 'off' }, hourOf: () => 12 }).tick(), null);
});
