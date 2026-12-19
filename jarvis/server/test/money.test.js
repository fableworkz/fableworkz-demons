import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { moneyIdeas } from '../money.js';

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jm-')), 'money.json');
const reply = JSON.stringify([
  { title: 'Edit clips for small creators', why: 'You already edit short videos.', firstStep: 'Make a sample folder.', effort: 'small', earn: '$20-$100 a week, varies', needs: 'Signing up on a freelance site' },
  { title: 'Chess lessons for beginners', why: 'You play a lot of chess. See https://example.com', firstStep: 'Write a 30 minute lesson plan.', effort: 'small', earn: 'Paid per lesson', needs: 'Posting an offer' },
  { title: 'Sell game templates', why: 'You build games.', firstStep: 'Pick one reusable part.', effort: 'medium', earn: 'Varies', needs: 'Listing it on a store' },
]);

test('finds three ideas once a day in the afternoon, and only asks Claude then', async () => {
  const asked = [];
  const claude = { think: async (p, o) => { asked.push({ p, o }); return 'Sure! ' + reply; } };
  let t = new Date(2026, 11, 19, 10, 0);
  const m = moneyIdeas({ file: tmp(), claude, now: () => t });
  assert.equal(await m.tick(), null, 'not in the morning');
  t = new Date(2026, 11, 19, 15, 30);
  const r = await m.tick();
  assert.equal(r.added, 3); assert.equal(asked.length, 1); assert.equal(asked[0].o.model, 'sonnet');
  assert.match(asked[0].p, /No trading, investing, crypto, betting or gambling/);
  assert.equal(await m.tick(), null, 'once a day');
  assert.ok(!m.list().ideas.some(i => /https?:/.test(i.why)), 'no links');
  t = new Date(2026, 11, 20, 16, 0);
  await m.tick(); assert.equal(asked.length, 2, 'next day again');
  const titles = m.list().ideas.map(i => i.title);
  assert.equal(new Set(titles).size, titles.length, 'the same ideas are not added twice');
  assert.equal(titles.filter(x => /Edit clips/.test(x)).length, 1);
});

test('approve gets a plan to read, skip is remembered and avoided, nothing else happens', async () => {
  const prompts = [];
  const claude = { think: async p => { prompts.push(p); return prompts.length === 1 ? reply : '1. Make a sample. 2. Sign up on a site (needs your OK).'; } };
  const file = tmp();
  const m = moneyIdeas({ file, claude });
  await m.find();
  const [a, b] = m.list().ideas;
  const r = await m.decide(a.id, 'approve');
  assert.equal(r.idea.status, 'approved'); assert.match(r.idea.plan, /needs your OK/); assert.match(prompts[1], /needs your OK/);
  await m.decide(b.id, 'skip');
  assert.ok(!m.list().ideas.find(i => i.id === b.id), 'skipped ideas leave the list');
  assert.equal(m.waiting(), 1);
  const again = moneyIdeas({ file, claude: { think: async p => { prompts.push(p); return '[]'; } } });
  await again.find();
  assert.match(prompts.at(-1), new RegExp(`skipped these.*${b.title}`));
  assert.ok(again.list().ideas.some(i => i.source === 'starter'), 'falls back to built-in ideas when Claude gives none');
});

test('without Claude it still offers built-in ideas, and stops when six are waiting', async () => {
  let t = new Date(2026, 11, 19, 16, 0);
  const m = moneyIdeas({ file: tmp(), claude: null, now: () => t });
  assert.equal((await m.find()).from, 'starter');
  await m.find();
  assert.equal(m.waiting(), 4);
  const full = moneyIdeas({ file: tmp(), claude: { think: async () => reply.replace(/Edit|Chess|Sell/g, x => x + Math.random()) }, now: () => t, maxWaiting: 3 });
  await full.find(); t = new Date(2026, 11, 20, 16, 0);
  assert.equal(await full.tick(), null, 'enough ideas waiting already');
});
