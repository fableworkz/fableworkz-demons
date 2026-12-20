// Money opportunities: a few times a day, Jarvis researches the web for one honest way you could earn,
// using what it knows about you (your "about me" note in data/about-me.md) and what you've said yes or no to.
// Each one shows up in the corner with what it is, rough effort and payoff, and the first step.
// Only legal, honest ideas: no scams, spam, fake reviews, pretending to be someone, or getting around a site's rules.
// Jarvis never trades real money, bets, moves money, signs up for anything or contacts anyone by itself.
// "Show me" opens the page in Jarvis's browser; the doing is yours.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// Things Jarvis will never bring you, whatever a page says.
export const OFF_LIMITS = /\b(casino|gambl|betting|bet on|sportsbook|lottery|crypto|bitcoin|forex|day ?trad|options trading|stock tips|pump|mlm|multi-?level|pyramid|ponzi|get rich|fake review|paid reviews?|reviews? (for money|on amazon)|write (paid )?reviews|(buy|sell)(ing)? (\w+ )?(followers|likes|views|subscribers)|sell(ing)? (your |my |an? )?(\w+ )?accounts?|account selling|botting|bots? to farm|exploit|cheat|hack|scrap(e|ing) (personal|emails)|spam|cold dm blast|impersonat|counterfeit|replica|resell(ing)? (tickets|sneakers) with bots|loan|payday|cash advance|adult|onlyfans|nsfw|vape|weed|cbd|gift ?card (flip|resale)|chargeback|refund trick|arbitrage glitch)/i;

export function oppPrompt({ about = '', have = [], said = [], liked = [], today = new Date() } = {}) {
  return [
    'You help Jarvis, the voice assistant of an 18 year old in the United States, find ONE real, current way for them to earn money.',
    about ? `What they wrote about themselves:\n${about}` : 'They code, make games and make short videos.',
    'Search the web and read pages to find something real and current (programs, contests, game jams with prizes, creator funds, freelance gigs that fit their skills, paid beta tests, bounties, local jobs, ways to earn more from what they already make).',
    'Rules: legal and honest only. No gambling, betting, crypto, real-money trading, stock tips, MLM, get-rich-quick, fake reviews, buying or selling accounts or followers, spam, bots, exploits, or anything that breaks a site\'s rules. Nothing that needs money up front. Must be open to someone who is 18.',
    have.length ? `Already suggested, do not repeat: ${have.join('; ')}.` : '',
    said.length ? `They said no to these, so avoid things like them: ${said.join('; ')}.` : '',
    liked.length ? `They liked these, so more in this direction is good: ${liked.join('; ')}.` : '',
    `Today is ${today.toDateString()}. Skip anything whose deadline has passed.`,
    'Reply with JSON only, no other text: {"title":"short name, under 60 characters","what":"one or two plain sentences on what it is","why":"why it fits them, one sentence","effort":"like 2 hours, or a weekend","payoff":"a rough, honest range, like $50 to $300, or unknown","first_step":"the single first thing to do, one sentence","link":"https address of the page to start from","deadline":"date or none"}',
  ].filter(Boolean).join('\n');
}

export function parseOpp(out) {
  const m = String(out || '').match(/\{[\s\S]*\}/); if (!m) return null;
  let j; try { j = JSON.parse(m[0]); } catch { return null; }
  const o = { title: clean(j.title, 70), what: clean(j.what, 320), why: clean(j.why, 200), effort: clean(j.effort, 40), payoff: clean(j.payoff, 50), first: clean(j.first_step, 240), deadline: clean(j.deadline, 40) };
  const link = String(j.link || '').trim();
  o.link = /^https:\/\/[^\s<>"']+$/.test(link) ? link.slice(0, 400) : '';
  if (!o.title || !o.what) return null;
  if (OFF_LIMITS.test([o.title, o.what, o.first, o.link].join(' '))) return null;
  return o;
}

export function opportunities({ root, claude = null, jbrowser = null, env = process.env, now = () => Date.now(), hourOf = t => new Date(t).getHours() } = {}) {
  const file = path.join(root, 'data', 'opportunities.json');
  const everyH = Number(env.OPPS_EVERY_HOURS || 8), off = /^off$/i.test(env.OPPORTUNITIES || '');
  let data = { items: [], lastAt: 0 };
  try { data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch {} };
  const open = () => data.items.filter(i => i.status === 'new' && (!i.later || i.later < now()));
  const about = () => { try { return fs.readFileSync(path.join(root, 'data', 'about-me.md'), 'utf8').replace(/^#.*$/gm, '').trim().slice(0, 2500); } catch { return ''; } };
  let busy = false;

  async function find() {
    if (busy || !claude || !claude.webThink || (claude.off && claude.off())) return null;
    busy = true;
    try {
      const have = data.items.map(i => i.title).slice(-40), said = data.items.filter(i => i.status === 'no').map(i => i.title).slice(-15), liked = data.items.filter(i => i.status === 'yes').map(i => i.title).slice(-10);
      const o = parseOpp(await claude.webThink(oppPrompt({ about: about(), have, said, liked, today: new Date(now()) }), { model: env.OPPS_MODEL || 'sonnet' }));
      data.lastAt = now();
      if (!o || data.items.some(i => i.title.toLowerCase() === o.title.toLowerCase())) { save(); return null; }
      const item = { id: crypto.randomBytes(6).toString('hex'), ...o, status: 'new', at: now() };
      data.items.push(item); data.items = data.items.slice(-80); save();
      return item;
    } finally { busy = false; }
  }

  return {
    // A new idea every few hours (8 by default), from 9 in the morning to 9 at night, at most 2 waiting at once.
    async tick() {
      if (off) return null;
      const h = hourOf(now());
      if (h < 9 || h >= 21 || open().length >= 2 || now() - data.lastAt < everyH * 3600000) return null;
      return find();
    },
    now: () => find(),
    open,
    all: () => data.items.slice(),
    // yes: open the page in Jarvis's browser and say the first step. no: never again, and fewer like it. later: in 6 hours.
    async answer(id, answer) {
      const item = data.items.find(i => i.id === String(id));
      if (!item) return { say: "That idea isn't on my list anymore." };
      if (answer === 'later') { item.later = now() + 6 * 3600000; save(); return { say: "Okay, I'll bring it back later." }; }
      if (answer === 'started') { item.status = 'yes'; save(); return { say: 'Started a money project for it.' }; }
      if (answer !== 'yes') { item.status = 'no'; save(); return { say: "Okay. I'll look for different kinds of ideas." }; }
      item.status = 'yes'; save();
      const r = item.link && jbrowser ? await jbrowser.openUrl(item.link) : null;
      return { say: `${r && (r.browser || r.inapp) ? 'I opened the page. ' : ''}First step: ${item.first || 'read the page and see if it fits.'} Signing up or sending anything is yours to do.`, browser: !!(r && r.browser), inapp: !!(r && r.inapp), host: r && r.host };
    },
    summary() {
      const o = open();
      if (!o.length) return "No new money ideas waiting. I look a few times a day and tell you in the corner of the screen.";
      return `${o.length === 1 ? 'One idea is' : `${o.length} ideas are`} waiting: ${o.map(i => `${i.title}, ${i.payoff || 'payoff unknown'}`).join('; ')}.`;
    },
  };
}
