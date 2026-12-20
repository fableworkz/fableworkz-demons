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
  assert.match(g.say(), /^\$0 of your \$100 goal so far\. Your Claude plan's limit is reached for now, so the gig team waits until it resets\./);
});

test('when you ask, the team starts right away; a busy PC only holds the background for an hour; failures say why', async () => {
  const root = tmp(); let t = new Date(2026, 11, 21, 10, 0).getTime(), busy = true, webOut = null;
  const calls = [];
  const claude = { off: () => false, limited: () => false,
    webThink: async p => { calls.push('web'); return /Scout/.test(p) ? JSON.stringify(LEADS) : webOut; },
    think: async p => { calls.push('think'); return /Writer/.test(p) ? '["a","b"]' : /can't browse/.test(p) ? 'not json' : 'x'; } };
  const g = gigDesk({ root, claude, now: () => t, busy: () => busy });
  assert.equal(await g.tick(), null); t += 30 * 60000; assert.equal(await g.tick(), null, 'still waiting');
  t += 31 * 60000; await g.tick(); // over an hour busy: goes anyway, and the kit fails (Claude sent nothing useful, web or not)
  assert.deepEqual(calls, ['web', 'think'], 'tries without the web when the web answer is no good');
  assert.equal(g.view().status.state, 'failed');
  assert.match(g.say(), /Writing your gig kit didn't work last time: Claude didn't answer in time.*Say "find gigs"/);
  assert.match(g.events(0).at(-1).text, /try again in 15 minutes/);
  calls.length = 0; await g.tick(); assert.equal(calls.length, 0, 'waits 15 minutes before trying again by itself');
  webOut = JSON.stringify(KIT);
  const r = g.go('scout'); assert.match(r.say, /^Starting now: I'm writing your gig kit.*then I'll look for people hiring/);
  assert.match(g.go().say, /^I'm already on it/);
  await new Promise(res => setTimeout(res, 30));
  const v = g.view(); assert.equal(v.kit.services.length, 2); assert.equal(v.leads.length, 2); assert.equal(v.status.state, 'ok');
  assert.ok(g.events(0).some(e => e.kind === 'leads'));
  const off = gigDesk({ root: tmp(), claude: { off: () => true }, now: () => t });
  assert.match(off.go().say, /asking Claude is turned off/);
});

// A fake browser page: a post with a message box and a Send button.
function fakeBrowser({ box = true, sendBtn = true, host = 'www.reddit.com', sends = true } = {}) {
  const log = []; let typed = '', url = '', boxText = '', page = 'A post';
  return { log, inb: {
    running: () => true, state: () => ({ url }), settle: async () => {}, working: () => {},
    open: async u => { url = u.replace(/^https:\/\/[^/]+/, `https://${host}`); log.push(['open', u]); return { inapp: true }; },
    pageText: async () => page,
    messageBox: async () => box ? { x: 10, y: 20, filled: boxText.length } : null,
    clickAt: async (x, y) => { log.push(['click', x, y]); if (x === 99 && sends) { log.push(['sent', boxText]); boxText = ''; } },
    typeText: async t => { boxText += t; typed = t; log.push(['type', t]); },
    boxHas: async t => boxText.includes(String(t).slice(0, 40)),
    sendButton: async () => sendBtn ? { x: 99, y: 30, text: 'Send' } : null,
  }, typed: () => typed };
}

test('Approve and send: one click sends exactly that pitch to that post, a few a day, spaced out', async () => {
  const root = tmp(); let t = new Date(2026, 11, 21, 10, 0).getTime();
  const claude = { off: () => false, limited: () => false, webThink: async p => /Scout/.test(p) ? JSON.stringify(LEADS) : JSON.stringify(KIT), think: async () => '["Hi! I can script your shop for $15.", "Hey, I can edit these for $10 each."]' };
  const fb = fakeBrowser(), agentRuns = [];
  const agent = { run: async o => { agentRuns.push(o); return { say: 'done' }; } };
  const g = gigDesk({ root, claude, inb: fb.inb, agent, now: () => t, env: { GIG_SENDS_PER_DAY: 2, GIG_SEND_GAP_MIN: 10 }, wait: async () => {} });
  g.go('scout'); while (g.busy()) await new Promise(r => setTimeout(r, 5));
  const [a, b] = g.view().leads;
  const r = await g.approveSend(a.id);
  assert.match(r.say, /^Sent your pitch for "Edit my TikTok clips" on Reddit/);
  assert.deepEqual(fb.log.find(x => x[0] === 'sent'), ['sent', a.pitch], 'exactly the pitch the desk showed');
  assert.equal(g.view().leads.find(l => l.id === a.id).status, 'sent');
  assert.equal(agentRuns.length, 0, 'the box was right there');
  assert.equal((await g.approveSend(a.id)).say, 'That one is already sent.');
  assert.match((await g.approveSend(b.id)).say, /spacing sends out.*about 10 minutes/);
  t += 11 * 60000;
  // b's link is on create.roblox.com, but the fake browser lands on reddit: a different site, so nothing is sent
  assert.match((await g.approveSend(b.id)).say, /sent me to reddit\.com instead of the post, so I didn't send anything/);
  assert.equal(g.view().sentToday, 1);
});

test('Approve and send stops instead of guessing: no box, no Send button, writing already there, or it did not go', async () => {
  const mk = async (opts, agentSay = 'There is no way to message them here.') => {
    const root = tmp(), fb = fakeBrowser(opts), agentRuns = [];
    const g = gigDesk({ root, claude: { off: () => false, limited: () => false }, inb: fb.inb, agent: { run: async o => { agentRuns.push(o); return { say: agentSay }; } }, wait: async () => {} });
    fs.mkdirSync(path.join(root, 'data'), { recursive: true });
    const id = 'abc';
    fs.writeFileSync(path.join(root, 'data', 'gigs.json'), JSON.stringify({ leads: [{ id, title: 'Edit my clips', where: 'Reddit', link: 'https://www.reddit.com/r/forhire/1', pitch: 'Hey, I can edit these for $10 each.', status: 'new' }] }));
    const g2 = gigDesk({ root, claude: { off: () => false, limited: () => false }, inb: fb.inb, agent: { run: async o => { agentRuns.push(o); return { say: agentSay }; } }, wait: async () => {} });
    return { r: await g2.approveSend(id), fb, agentRuns, g: g2 };
  };
  let x = await mk({ box: false });
  assert.match(x.r.say, /couldn't find a way to message them/); assert.equal(x.agentRuns[0].mode, 'pitch', 'it tried to open the box first, without typing');
  x = await mk({ box: false }, 'The page asks the user to log in first.');
  assert.match(x.r.say, /wants you signed in before you can message/);
  x = await mk({ sendBtn: false });
  assert.match(x.r.say, /couldn't find its Send button\. Press Send yourself/); assert.ok(!x.fb.log.some(l => l[0] === 'sent'));
  x = await mk({ sends: false });
  assert.match(x.r.say, /still in the box, so it may not have gone/); assert.equal(x.g.view().leads[0].status, 'new', 'not marked sent');
});

test('Approve and save fills your profile with your kit; a job you got gets a plan and a delivery message', async () => {
  const root = tmp(), runs = [];
  const claude = { off: () => false, limited: () => false, webThink: async () => JSON.stringify(KIT), think: async p => /hired/.test(p) ? JSON.stringify({ plan: '1. Make the shop', message: 'Hi! Your shop is done.' }) : '[]' };
  const fb = fakeBrowser();
  const g = gigDesk({ root, claude, inb: fb.inb, agent: { run: async o => { runs.push(o); return { say: 'I filled in your bio and pressed Save.' }; } }, wait: async () => {} });
  assert.match((await g.approveProfile('Roblox Talent Hub')).say, /Sign up and sign in there|isn't written yet/);
  await g.buildKit();
  const r = await g.approveProfile('Roblox Talent Hub');
  assert.match(r.say, /^I filled in your bio and pressed Save\./);
  assert.equal(runs[0].mode, 'gig'); assert.equal(runs[0].start, 'https://create.roblox.com/talent'); assert.match(runs[0].goal, /I edit short videos/);
  assert.ok(g.view().profiles['Roblox Talent Hub']);
  fs.writeFileSync(path.join(root, 'data', 'gigs.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(root, 'data', 'gigs.json'), 'utf8')), leads: [{ id: 'w1', title: 'Shop system', where: 'Reddit', link: 'https://www.reddit.com/x', status: 'won', pitch: 'p' }] }));
  const g2 = gigDesk({ root, claude, inb: fb.inb, agent: { run: async () => ({ say: '' }) }, wait: async () => {} });
  assert.match((await g2.deliver('w1')).say, /plan and the delivery message for "Shop system" are on the gig desk/);
  assert.match((await g2.sendDelivery('w1')).say, /^Sent your delivery message/);
  assert.deepEqual(fb.log.find(x => x[0] === 'sent'), ['sent', 'Hi! Your shop is done.']);
});
