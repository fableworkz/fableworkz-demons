// Money ideas: once a day Jarvis looks for ways you could make money and shows them as cards.
// It only suggests. Nothing is signed up for, bought, posted, sent or traded: you decide, and you do
// those steps yourself. Approve gets you a short step-by-step plan; Skip teaches it what you don't want.
// Ideas come from Claude through Claude Code (one short request a day, plus one per Approve), or from a
// small built-in list when Claude isn't set up. Everything is kept in data/money.json on this computer.
import fs from 'node:fs';
import path from 'node:path';

const STARTERS = [
  { title: 'Sell short edits of what you already make', why: 'Clips you already know how to cut can be sold to small creators who need help with short videos.', firstStep: 'Pick your three best edits and put them in one folder as a sample.', effort: 'small', earn: 'Small at first, grows with repeat clients', needs: 'Signing up on a freelance site, if you choose to' },
  { title: 'Teach a skill you are good at', why: 'People pay for one-on-one lessons in things like chess, games or video editing.', firstStep: 'Write down what you could teach in a 30 minute lesson.', effort: 'small', earn: 'Paid per lesson', needs: 'Posting an offer, if you choose to' },
  { title: 'Help local people with tech', why: 'Neighbors and family friends often pay someone to set up phones, Wi-Fi or computers.', firstStep: 'Make a short list of tech jobs you can do confidently.', effort: 'small', earn: 'Paid per visit', needs: 'Telling people you offer it' },
  { title: 'Make a small game item or asset to sell', why: 'If you build games, small assets or templates can sell to other builders.', firstStep: 'Pick one thing from your own project that others could reuse.', effort: 'medium', earn: 'Varies a lot', needs: 'Listing it on a store, if you choose to' },
];

const clip = (v, n) => String(v || '').replace(/https?:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim().slice(0, n);
const key = t => clip(t, 80).toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').filter(w => w.length > 3).sort().join(' ');

export function moneyIdeas({ file, claude = null, notes = null, aboutFile = null, now = () => new Date(), runHour = 15, maxWaiting = 6 }) {
  let st = { ideas: [], lastRun: null, about: '' };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  let running = null;
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(st, null, 1)); } catch {} };
  const waiting = () => st.ideas.filter(i => i.status === 'new').length;
  const day = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const aboutYou = () => {
    let a = st.about || '';
    if (aboutFile) try { a += '\n' + fs.readFileSync(aboutFile, 'utf8').replace(/^#.*$/gm, '').slice(0, 1500); } catch {}
    if (notes && notes.forTheAI) a += '\n' + notes.forTheAI();
    return a.trim();
  };

  function prompt() {
    const skipped = st.ideas.filter(i => i.status === 'skipped').slice(-15).map(i => i.title);
    const liked = st.ideas.filter(i => i.status === 'approved' || i.status === 'done').slice(-10).map(i => i.title);
    const all = st.ideas.slice(-40).map(i => i.title);
    return [
      'You suggest realistic ways for a young adult (18) to make extra money, using their own skills and interests.',
      'Rules: legal and honest only. No trading, investing, crypto, betting or gambling. No get-rich-quick schemes, no MLMs, no spam, no fake reviews, no reselling other people\'s content, nothing that needs a big upfront payment. Never promise income: give a rough, honest range or say it varies.',
      'Each idea must be something they could start this week, with a concrete first step they can do alone in under an hour that does not spend money, sign up for anything, post anything or message anyone.',
      'Write in plain, everyday words. No links.',
      aboutYou() ? `About them (their own words):\n${aboutYou()}` : 'You know little about them yet, so keep ideas general.',
      liked.length ? `They liked these before: ${liked.join('; ')}.` : '',
      skipped.length ? `They skipped these, so avoid anything like them: ${skipped.join('; ')}.` : '',
      all.length ? `Don't repeat any of these: ${all.join('; ')}.` : '',
      'Reply with only a JSON array of 3 objects, each with: "title" (under 60 characters), "why" (one sentence on why it fits them), "firstStep" (one sentence), "effort" ("small", "medium" or "big"), "earn" (an honest rough range, under 60 characters), "needs" (what would need their OK later, like signing up somewhere or posting, under 80 characters).',
    ].filter(Boolean).join('\n\n');
  }
  function parse(text) {
    if (!text) return [];
    const a = text.indexOf('['), b = text.lastIndexOf(']');
    if (a < 0 || b <= a) return [];
    try {
      const arr = JSON.parse(text.slice(a, b + 1));
      return (Array.isArray(arr) ? arr : []).map(x => ({
        title: clip(x.title, 60), why: clip(x.why, 220), firstStep: clip(x.firstStep, 220),
        effort: ['small', 'medium', 'big'].includes(x.effort) ? x.effort : 'medium', earn: clip(x.earn, 60), needs: clip(x.needs, 90),
      })).filter(x => x.title && x.why);
    } catch { return []; }
  }
  function add(list, source) {
    const seen = new Set(st.ideas.map(i => key(i.title)));
    const added = [];
    for (const x of list) {
      if (added.length >= 3 || seen.has(key(x.title))) continue;
      seen.add(key(x.title));
      const idea = { id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...x, source, status: 'new', at: now().toISOString() };
      st.ideas.push(idea); added.push(idea);
    }
    if (st.ideas.length > 80) st.ideas = st.ideas.slice(-80);
    return added;
  }

  async function find() {
    if (running) return running;
    running = (async () => {
      let added = [];
      const useClaude = claude && claude.think && !(claude.off && claude.off());
      if (useClaude) { try { added = add(parse(await claude.think(prompt(), { model: 'sonnet' })), 'claude'); } catch {} }
      if (!added.length) added = add(STARTERS, 'starter');
      st.lastRun = now().toISOString(); save();
      return { added: added.length, ideas: added, from: added[0] ? added[0].source : null };
    })();
    try { return await running; } finally { running = null; }
  }

  async function decide(id, decision) {
    const idea = st.ideas.find(i => i.id === id);
    if (!idea) return { error: 'gone' };
    if (decision === 'skip') idea.status = 'skipped';
    else if (decision === 'done') idea.status = 'done';
    else if (decision === 'approve') {
      idea.status = 'approved';
      let plan = null;
      if (claude && claude.think && !(claude.off && claude.off())) {
        plan = await claude.think([
          `Write a short, honest plan for this money idea for an 18 year old: "${idea.title}". ${idea.why}`,
          aboutYou() ? `About them:\n${aboutYou()}` : '',
          'Give 3 to 5 numbered steps in plain words, each one sentence. Put "(needs your OK)" after any step that signs up for something, spends money, posts publicly, messages someone or shares personal details. No links, no promises about income.',
        ].filter(Boolean).join('\n\n'), { model: 'sonnet' }).catch(() => null);
      }
      idea.plan = plan ? clip(plan, 1200).replace(/ (\d)\. /g, '\n$1. ') : `1. ${idea.firstStep}`;
    }
    save();
    return { idea };
  }

  // Once a day in the afternoon, and only while you have fewer than six ideas waiting, so it doesn't pile up or use your Claude plan for nothing.
  async function tick() {
    const t = now();
    if (t.getHours() < runHour || t.getHours() >= 21) return null;
    if (st.lastRun && day(new Date(st.lastRun)) === day(t)) return null;
    if (waiting() >= maxWaiting) return null;
    return find();
  }

  return {
    list: () => ({ ideas: st.ideas.filter(i => i.status !== 'skipped').slice().reverse(), lastRun: st.lastRun, about: st.about, waiting: waiting(), running: !!running }),
    waiting, find, decide, tick,
    setAbout(text) { st.about = clip(text, 500); save(); return { ok: true }; },
  };
}
