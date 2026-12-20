import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gigDesk, parseKit, parseLeads, kitPrompt, scoutPrompt } from '../gigs.js';

const KIT = { bio: 'I edit short videos and script Roblox games.', services: [{ name: 'Short video editing', title: 'I will edit your TikTok', desc: 'Cuts, captions and music.', tiers: [{ name: 'Basic', price: 10, includes: 'one 30 second edit' }] }, { name: 'Roblox scripting', title: 'I will script your Roblox system', desc: 'Shops, saves and UI.', tiers: [{ name: 'Basic', price: 15, includes: 'one small system' }] }],
  samples: [{ name: 'Shop script', what: 'a coin shop', how: 'in Studio' }], where: [{ site: 'Roblox Talent Hub', link: 'https://create.roblox.com/talent', why: 'Roblox devs hire there', payout: 'varies' }, { site: 'Casino gigs', link: 'https://x.example', why: 'gambling promos', payout: '' }], tips: ['Reply fast.'] };
const LEADS = [{ title: 'Need a shop system scripted', where: 'Roblox Talent Hub', link: 'https://create.roblox.com/talent/jobs/1', pay: '$40', service: 'Roblox scripting', why: 'Fits your shop sample', payout: 'PayPal or bank' },
  { title: 'Edit my TikTok clips', where: 'Reddit', link: 'https://www.reddit.com/r/forhire/1', pay: '$15 per video', service: 'Short video editing', why: 'Short edits', payout: 'bank' },
  { title: 'Sell my followers', where: 'x', link: 'https://x.example/2', pay: '$5', service: '', why: 'buy followers', payout: '' }];
const tmp = () => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-')); return r; };

test('the gig kit and the leads are checked before Jarvis keeps them', () => {
  const k = parseKit('Here you go: ' + JSON.stringify(KIT));
  assert.equal(k.services.length, 2); assert.equal(k.services[0].tiers[0].price, 10);
  assert.deepEqual(k.where.map(w => w.site), ['Roblox Talent Hub'], 'nothing off-limits');
  assert.equal(parseKit('no json'), null);
  const l = parseLeads(JSON.stringify(LEADS));
  assert.equal(l.length, 2, 'the followers one is dropped');
  assert.equal(parseLeads(JSON.stringify([{ title: 'x', link: 'javascript:alert(1)' }])).length, 0, 'only https links');
  assert.match(kitPrompt({}), /only receive money into Cash App/);
  assert.match(scoutPrompt({ kit: k }), /Short video editing or Roblox scripting/);
});

test('the team builds the kit, then the sample, then scouts once a day; you log the money and mark the posts', async () => {
  const root = tmp(), calls = [];
  const claude = {
    off: () => false, limited: () => false,
    webThink: async (p, o) => { calls.push(['web', o.model]); return /Scout/.test(p) ? JSON.stringify(LEADS) : JSON.stringify(KIT); },
    think: async (p, o) => { calls.push(['think', o.model]); return /Writer/.test(p) ? JSON.stringify(['Hi! I can script your shop for $15.', 'Hey, I can edit these for $10 each.']) : '```lua\n--!strict\n' + '-- sample\n'.repeat(40) + '```'; },
  };
  let t = new Date(2026, 11, 21, 10, 0).getTime(), busy = false;
  const g = gigDesk({ root, claude, now: () => t, busy: () => busy });
  busy = true; assert.equal(await g.tick(), null, 'waits while the PC is busy'); busy = false;
  await g.tick(); assert.equal(g.view().kit.services.length, 2); assert.deepEqual(calls[0], ['web', 'sonnet']);
  await g.tick(); assert.match(fs.readFileSync(path.join(root, 'data', 'gigs', 'roblox-shop-sample.lua'), 'utf8'), /^--!strict/);
  await g.tick(); const v = g.view();
  assert.equal(v.leads.length, 2); assert.equal(v.leads[1].pitch, 'Hi! I can script your shop for $15.'); assert.deepEqual(calls[2], ['web', 'haiku'], 'the scout uses the quick model');
  const n = calls.length; await g.tick(); assert.equal(calls.length, n, 'once a day');
  assert.deepEqual(g.waiting(), ['2 gig requests are waiting with a pitch ready.']);
  assert.equal(g.mark(v.leads[0].id, 'sent').say, 'Marked as sent.');
  assert.match(g.mark(v.leads[0].id, 'won').say, /got the job/);
  assert.equal(g.earned(25, 'shop script').say, 'Nice. Logged $25. You\'re at $25 of $100, $75 to go.');
  assert.match(g.earned(80).say, /You hit your \$100 goal/);
  assert.equal(g.earned(-5).say, "I couldn't log that.");
  assert.match(g.say(), /^You did it: \$105 earned/);
  t += 86400000; const m = calls.length; await g.tick(); assert.equal(calls.length, m, 'no more scouting once the goal is reached');
  assert.equal(g.setGoal(250).say, "Your new goal is $250. You're at $105.");
  assert.match(g.pause(true).say, /paused/); t += 86400000; await g.tick(); assert.equal(calls.length, m, 'paused');
  // remembered after a restart
  const again = gigDesk({ root, claude, now: () => t });
  assert.equal(again.total(), 105); assert.equal(again.view().goal, 250);
  assert.ok(g.events(0).some(e => e.kind === 'leads'));
});

test('without Claude, or with the plan limit reached, the team waits', async () => {
  const g = gigDesk({ root: tmp(), claude: { off: () => false, limited: () => true }, now: () => Date.now() });
  assert.equal(await g.tick(), null);
  assert.match(g.say(), /^\$0 of your \$100 goal so far\. I'll write your gig kit once your Claude plan's limit resets\./);
});
