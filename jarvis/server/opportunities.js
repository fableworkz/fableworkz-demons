// Money opportunities: Jarvis keeps hunting the web for honest ways you could earn, one new idea about every half
// hour while you're at your PC in the daytime, until you pick one (Work on it). Then the hunt pauses until you say
// "keep looking for money ideas". It uses your "about me" note (data/about-me.md) and what you said yes or no to.
// To go easy on your Claude plan, a quick model scans for candidates and the better model only writes up the best one.
// Each one shows up in the corner with what it is, rough effort and payoff, and the first step.
// Only legal, honest ideas: no scams, spam, fake reviews, pretending to be someone, or getting around a site's rules.
// Jarvis never trades real money, bets, moves money, signs up for anything or contacts anyone by itself.
// "Show me" opens the page in Jarvis's browser; the doing is yours.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { progress } from './progress.js';

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// Things Jarvis will never bring you, whatever a page says.
export const OFF_LIMITS = /\b(casino|gambl|betting|bet on|sportsbook|lottery|crypto|bitcoin|forex|day ?trad|options trading|stock tips|pump|mlm|multi-?level|pyramid|ponzi|get rich|fake review|paid reviews?|reviews? (for money|on amazon)|write (paid )?reviews|(buy|sell)(ing)? (\w+ )?(followers|likes|views|subscribers)|sell(ing)? (your |my |an? )?(\w+ )?accounts?|account selling|botting|bots? to farm|exploit|cheat|hack|scrap(e|ing) (personal|emails)|spam|cold dm blast|impersonat|counterfeit|replica|resell(ing)? (tickets|sneakers) with bots|loan|payday|cash advance|adult|onlyfans|nsfw|vape|weed|cbd|gift ?card (flip|resale)|chargeback|refund trick|arbitrage glitch)/i;

export function oppPrompt({ about = '', have = [], said = [], liked = [], today = new Date(), payout = '' } = {}) {
  return [
    'You help Jarvis, the voice assistant of an 18 year old in the United States, find ONE real, current way for them to earn money.',
    about ? `What they wrote about themselves:\n${about}` : 'They code, make games and make short videos.',
    'Search the web and read pages to find something real and current that pays (freelance gigs that fit their skills, local jobs, selling things, earning more from what they already make, tutoring, creator programs, digital products, paid testing, small businesses, contests). Prefer a realistic payoff over a long shot.',
    'Rules: legal and honest only. No gambling, betting, crypto, real-money trading, stock tips, MLM, get-rich-quick, fake reviews, buying or selling accounts or followers, spam, bots, exploits, or anything that breaks a site\'s rules. Nothing that needs money up front. Must be open to someone who is 18.',
    have.length ? `Already suggested, do not repeat: ${have.join('; ')}.` : '',
    said.length ? `They said no to these, so avoid things like them: ${said.join('; ')}.` : '',
    liked.length ? `They liked these, so more in this direction is good: ${liked.join('; ')}.` : '',
    `Today is ${today.toDateString()}. Skip anything whose deadline has passed.`,
    payoutLine(payout),
    'Reply with JSON only, no other text: {"title":"short name, under 60 characters","payout":"how the money reaches them, one short sentence","payout_ok":true or false (false when it can only pay in a way they said they can\'t use),"what":"one or two plain sentences on what it is","why":"why it fits them, one sentence","effort":"like 2 hours, or a weekend","payoff":"a rough, honest range, like $50 to $300, or unknown","first_step":"the single first thing to do, one sentence","link":"https address of the page to start from","deadline":"date or none"}',
  ].filter(Boolean).join('\n');
}

// The kinds of ideas Jarvis rotates through, so it isn't all game jams. The order weights the ones that tend to pay
// best for an 18 year old who codes, makes games and makes videos: freelance work and local jobs come up most often.
export const KINDS = {
  freelance: 'freelance gigs that use their skills, like video editing, Roblox scripting, thumbnails or small coding jobs, on sites like Fiverr or Upwork',
  local: 'local part-time jobs or paid help near them that an 18 year old can get',
  monetize: 'earning more from the short videos and the Roblox game they already make (the platform\'s own programs, game passes, brand deals)',
  flip: 'selling things they own or make, or buying cheap and reselling legally, on sites like eBay, Facebook Marketplace or Depop',
  tutoring: 'tutoring or teaching what they know, like coding, Roblox Studio or video editing',
  creator: 'creator funds, sponsorships, affiliate programs and partner programs they can apply to',
  digital: 'digital products they could make once and sell, like templates, assets, plugins or presets',
  testing: 'legit paid user testing, research studies or beta testing (well known sites only, nothing that charges a fee)',
  business: 'small online businesses an 18 year old could start with little or no money',
  contests: 'contests, game jams, hackathons or challenges with real prizes',
};
// No two of the same kind in a row, and the last one wraps around to a different kind.
export const KIND_CYCLE = ['freelance', 'local', 'monetize', 'flip', 'freelance', 'tutoring', 'creator', 'local', 'digital', 'testing', 'freelance', 'business', 'monetize', 'contests'];
// The next kind: the next in the cycle that isn't the last one shown and that you haven't turned down twice with no yes.
export function nextKind(items = [], pos = 0) {
  const last = items.length ? items[items.length - 1].kind : '';
  const tired = k => items.filter(i => i.kind === k && i.status === 'no').length >= 2 && !items.some(i => i.kind === k && i.status === 'yes');
  for (let n = 0; n < KIND_CYCLE.length; n++) {
    const k = KIND_CYCLE[(pos + n) % KIND_CYCLE.length];
    if (k !== last && !tired(k)) return { kind: k, pos: (pos + n + 1) % KIND_CYCLE.length };
  }
  const k = KIND_CYCLE.find(x => x !== last) || 'freelance';
  return { kind: k, pos: (pos + 1) % KIND_CYCLE.length };
}

// The quick scan: a few short candidates, with no write-up yet.
// How you can get paid, in your words (saved in data/payout.txt, never shared). Numbers are cut out, so no card or account number is kept.
export function cleanPayout(t) { return String(t || '').replace(/\d[\d\s-]{2,}\d/g, '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120); }
const payoutLine = payout => payout ? `They can only receive money through: ${payout}. Only suggest ways that can pay out like that (straight to it, or to a debit card or bank account it supports), and say how the money reaches them.` : '';

export function scanPrompt({ about = '', have = [], said = [], today = new Date(), kind = '', payout = '' } = {}) {
  return [
    'Find up to 3 real, current ways an 18 year old in the United States could earn money, for Jarvis, their voice assistant.',
    kind && KINDS[kind] ? `This time, only this kind of idea: ${KINDS[kind]}. Prefer the ones with the best realistic payoff for them.` : '',
    payoutLine(payout),
    about ? `What they wrote about themselves:\n${about}` : 'They code, make games and make short videos.',
    'Search the web. Legal and honest only: no gambling, betting, crypto, real-money trading, stock tips, MLM, get-rich-quick, fake reviews, buying or selling accounts or followers, spam, bots, exploits, or anything that breaks a site\'s rules. Nothing that needs money up front.',
    have.length ? `Already suggested, skip: ${have.join('; ')}.` : '',
    said.length ? `They said no to these, so skip anything like them: ${said.join('; ')}.` : '',
    `Today is ${today.toDateString()}. Skip anything whose deadline has passed.`,
    'Reply with JSON only: {"ideas":[{"title":"short name","why":"why it fits, one sentence","link":"https address"}]}',
  ].filter(Boolean).join('\n');
}
export function parseScan(out) {
  const m = String(out || '').match(/\{[\s\S]*\}/); if (!m) return [];
  try { const j = JSON.parse(m[0]); return (Array.isArray(j.ideas) ? j.ideas : []).map(i => ({ title: clean(i && i.title, 70), why: clean(i && i.why, 200), link: /^https:\/\/[^\s<>"']+$/.test(String(i && i.link || '')) ? String(i.link).slice(0, 400) : '' })).filter(i => i.title && !OFF_LIMITS.test(`${i.title} ${i.why} ${i.link}`)).slice(0, 3); } catch { return []; }
}
// Close enough to something you already turned down ("Fiverr video editing" vs "Video editing on Fiverr").
const words = t => new Set(String(t).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3));
export function similar(a, b) { const x = words(a), y = words(b); if (!x.size || !y.size) return false; let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.min(x.size, y.size) >= 0.6; }

export function parseOpp(out) {
  const m = String(out || '').match(/\{[\s\S]*\}/); if (!m) return null;
  let j; try { j = JSON.parse(m[0]); } catch { return null; }
  if (j.payout_ok === false) return null; // it can't pay you the way you can get paid
  const o = { title: clean(j.title, 70), what: clean(j.what, 320), why: clean(j.why, 200), effort: clean(j.effort, 40), payoff: clean(j.payoff, 50), first: clean(j.first_step, 240), deadline: clean(j.deadline, 40), payout: cleanPayout(j.payout) };
  const link = String(j.link || '').trim();
  o.link = /^https:\/\/[^\s<>"']+$/.test(link) ? link.slice(0, 400) : '';
  if (!o.title || !o.what) return null;
  if (OFF_LIMITS.test([o.title, o.what, o.first, o.link].join(' '))) return null;
  return o;
}

export function opportunities({ root, claude = null, jbrowser = null, env = process.env, now = () => Date.now(), hourOf = t => new Date(t).getHours() } = {}) {
  const file = path.join(root, 'data', 'opportunities.json');
  const everyMin = Number(env.OPPS_EVERY_MIN || (env.OPPS_EVERY_HOURS ? Number(env.OPPS_EVERY_HOURS) * 60 : 30)), off = /^off$/i.test(env.OPPORTUNITIES || '');
  const fromH = Number(env.OPPS_FROM_HOUR || 9), toH = Number(env.OPPS_TO_HOUR || 22), dayMax = Number(env.OPPS_DAY_MAX || 12), waitMax = 3;
  let data = { items: [], lastAt: 0, paused: '', day: '', dayCount: 0 };
  let seenAt = 0; // the last time the Jarvis page said you're at your PC
  try { data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch {} };
  const open = () => data.items.filter(i => i.status === 'new' && (!i.later || i.later < now()));
  const payoutFile = path.join(root, 'data', 'payout.txt');
  const payout = () => { try { return cleanPayout(fs.readFileSync(payoutFile, 'utf8')); } catch { return ''; } };
  const about = () => { try { return fs.readFileSync(path.join(root, 'data', 'about-me.md'), 'utf8').replace(/^#.*$/gm, '').trim().slice(0, 2500); } catch { return ''; } };
  let busy = false;

  async function find() {
    if (busy || !claude || !claude.webThink || (claude.off && claude.off())) return null;
    busy = true;
    try {
      const have = data.items.map(i => i.title).slice(-40), said = data.items.filter(i => i.status === 'no').map(i => i.title).slice(-15), liked = data.items.filter(i => i.status === 'yes').map(i => i.title).slice(-10);
      const today = new Date(now()), dayKey = today.toDateString();
      if (data.day !== dayKey) { data.day = dayKey; data.dayCount = 0; }
      data.lastAt = now(); data.dayCount++; save();
      // 1. A quick scan for candidates. 2. Skip anything already shown or like what you turned down. 3. Write up the best one.
      const { kind, pos } = nextKind(data.items, data.kindPos || 0);
      data.kindPos = pos; save();
      progress.set('hunt', { label: 'Looking for a money idea', done: 0, total: 2, what: `Searching: ${kind}` });
      const fresh = parseScan(await claude.webThink(scanPrompt({ about: about(), have, said, today, kind, payout: payout() }), { model: env.OPPS_SCAN_MODEL || 'haiku' }))
        .filter(c => !have.some(h => similar(h, c.title)) && !said.some(n => similar(n, c.title)));
      if (!fresh.length) { progress.end('hunt', 'Nothing good this time'); return null; }
      const pick = fresh[0];
      progress.set('hunt', { label: 'Looking for a money idea', done: 1, total: 2, what: `Checking: ${pick.title}` });
      const o = parseOpp(await claude.webThink(oppPrompt({ about: about(), have, said, liked, today, payout: payout() }) + `\n\nIt should be this kind: ${KINDS[kind]}.\nWrite up this one (check it is real and still open; if it isn't, write up a better one of the same kind): ${pick.title}${pick.link ? ` (${pick.link})` : ''}. ${pick.why}`, { model: env.OPPS_MODEL || 'sonnet' }));
      if (!o || data.items.some(i => i.title.toLowerCase() === o.title.toLowerCase() || similar(i.title, o.title) && i.status === 'no')) { progress.end('hunt', 'Nothing good this time'); save(); return null; }
      progress.end('hunt', `Found: ${o.title}`);
      const item = { id: crypto.randomBytes(6).toString('hex'), ...o, kind, status: 'new', at: now() };
      data.items.push(item); data.items = data.items.slice(-80); save();
      return item;
    } catch (e) { progress.end('hunt', 'Nothing good this time'); throw e; } finally { busy = false; }
  }

  return {
    // The hunt: a new idea about every 30 minutes, 9 in the morning to 10 at night, only while you're at your PC,
    // at most 3 waiting for an answer and 12 a day, until you pick one.
    async tick() {
      if (off || data.paused) return null;
      if (claude && claude.limited && claude.limited()) return null; // your Claude plan's limit is reached: wait instead of retrying
      const h = hourOf(now());
      if (h < fromH || h >= toH || now() - seenAt > 15 * 60000 || open().length >= waitMax || now() - data.lastAt < everyMin * 60000) return null;
      if (data.day === new Date(now()).toDateString() && data.dayCount >= dayMax) return null;
      return find();
    },
    now: () => find(),
    // "I can only get paid through Cash App": every idea from now on has to be able to pay out that way.
    setPayout(text) {
      const v = cleanPayout(text);
      if (!v) return { say: "Tell me how you can get paid, like I can only get paid through my bank card." };
      try { fs.mkdirSync(path.dirname(payoutFile), { recursive: true }); fs.writeFileSync(payoutFile, v); } catch {}
      return { say: `Got it. I'll only bring you money ideas that can pay out through ${v}, and I'll say how the money reaches you. I don't keep any card or account numbers.` };
    },
    payout,
    // The Jarvis page says you're at your PC.
    seen() { seenAt = now(); },
    hunting: () => !off && !data.paused,
    // "Keep looking for money ideas" / "stop looking for money ideas".
    hunt(on) {
      if (off) return { say: 'Money ideas are turned off in your settings file.' };
      if (on) { data.paused = ''; data.lastAt = 0; save(); return { say: "Okay, I'll keep looking for ways to make money and show you each one in the corner, about every half hour while you're here." }; }
      data.paused = 'you'; save(); return { say: "Okay, I've stopped looking for money ideas. Say keep looking for money ideas to start again." };
    },
    open,
    all: () => data.items.slice(),
    // yes: open the page in Jarvis's browser and say the first step. no: never again, and fewer like it. later: in 6 hours.
    async answer(id, answer) {
      const item = data.items.find(i => i.id === String(id));
      if (!item) return { say: "That idea isn't on my list anymore." };
      if (answer === 'later') { item.later = now() + 6 * 3600000; save(); return { say: "Okay, I'll bring it back later." }; }
      if (answer === 'started') { item.status = 'yes'; data.paused = item.title; save(); return { say: "Started a money project for it. I've stopped hunting for new ideas so you can focus on this one; say keep looking for money ideas to start again." }; }
      if (answer !== 'yes') { item.status = 'no'; save(); return { say: "Okay. I'll look for different kinds of ideas." }; }
      item.status = 'yes'; data.paused = item.title; save();
      const r = item.link && jbrowser ? await jbrowser.openUrl(item.link) : null;
      return { say: `${r && (r.browser || r.inapp) ? 'I opened the page. ' : ''}First step: ${item.first || 'read the page and see if it fits.'} Signing up or sending anything is yours to do.`, browser: !!(r && r.browser), inapp: !!(r && r.inapp), host: r && r.host };
    },
    summary() {
      const o = open();
      const tail = off ? '' : data.paused ? (data.paused === 'you' ? " I've stopped looking; say keep looking for money ideas to start again." : ` I've paused the hunt while you work on ${data.paused}; say keep looking for money ideas to start again.`) : " I'm still hunting, about one new idea every half hour while you're here.";
      if (!o.length) return `No new money ideas waiting.${tail}`;
      return `${o.length === 1 ? 'One idea is' : `${o.length} ideas are`} waiting: ${o.map(i => `${i.title}, ${i.payoff || 'payoff unknown'}`).join('; ')}.${tail}`;
    },
  };
}
