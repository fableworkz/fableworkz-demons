// Jarvis's wish list: now and then (once a day by default, in the daytime) Jarvis thinks of one thing that would
// help you or help it work better, like a better mic for "Hey Jarvis" or a graphics card for the local AI.
// It shows up as a corner notification with Yes and No. Yes only opens the item in the store, in your browser:
// you pick it and pay yourself with whatever you saved there. Jarvis never buys, signs up, installs or pays,
// and it never keeps card or bank details. Its ideas and prices come from what the AI knows, so check the store.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { STORES } from './desktop.js';

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

// Ideas that need no AI, picked to fit this PC. Used when Claude can't be reached.
export function builtInIdeas(hw = {}) {
  const out = [];
  if (!hw.vramGB || hw.vramGB < 6) out.push({ title: 'A graphics card with 12 GB, like a used RTX 3060', why: 'Your local AI runs on the processor right now. A card like this makes it answer about 5 to 10 times faster, so it could take long chats too.', price: 'about $200 to $260 used', query: 'RTX 3060 12GB', store: 'ebay' });
  if (!hw.ramGB || hw.ramGB < 16) out.push({ title: '16 GB of memory (RAM) for your PC', why: 'You have 8 GB. Double that and I can run a smarter local model and keep more apps open without slowing down.', price: 'about $25 to $45', query: '16GB DDR4 RAM desktop', store: 'amazon' });
  out.push({ title: 'A USB desk microphone', why: 'A mic close to you means I hear "Hey Jarvis" from across the room, even with music playing.', price: 'about $25 to $50', query: 'USB desk microphone', store: 'amazon' });
  out.push({ title: 'A Bluetooth 5 USB adapter', why: 'A newer Bluetooth adapter keeps the connection to your light strips steadier, so the lights follow the beat without dropping out.', price: 'about $12 to $20', query: 'Bluetooth 5.3 USB adapter', store: 'amazon' });
  out.push({ title: 'A 1 TB SSD', why: 'Your drive is getting full. More space means room for bigger AI models and your Roblox projects.', price: 'about $45 to $70', query: '1TB SSD', store: 'amazon' });
  return out;
}

export function ideaPrompt({ hw = {}, have = [], said = [] } = {}) {
  return [
    'You help Jarvis, a voice assistant on a teenager\'s Windows PC. Jarvis controls their desktop, music (Spotify), Bluetooth LED light strips, a chess app,',
    'practice stock-trading bots (pretend money only), and runs a small local AI model. They build Roblox games and make TikTok videos.',
    `Their PC: ${hw.ramGB || '?'} GB of memory, ${hw.vramGB ? hw.vramGB + ' GB graphics card' : 'no graphics card that helps AI'}.`,
    'Suggest ONE thing to buy that would clearly help them or help Jarvis work better (hardware, gear, or a one-time purchase). Nothing with a subscription,',
    'nothing for gambling, trading real money, or adults only, and nothing over $300.',
    have.length ? `Already suggested (do not repeat these or anything close): ${have.join('; ')}.` : '',
    said.length ? `They said no to: ${said.join('; ')}. Avoid things like those.` : '',
    'Reply with JSON only: {"title":"short name, under 60 characters","why":"one or two plain sentences on how it helps them","price":"a rough price range, like about $20 to $30","query":"what to type in a store search","store":"amazon"}',
    `store is one of: ${Object.keys(STORES).filter(s => s !== 'bestbuy').join(', ')}.`,
  ].filter(Boolean).join('\n');
}

export function parseIdea(out) {
  const m = String(out || '').match(/\{[\s\S]*\}/); if (!m) return null;
  let j; try { j = JSON.parse(m[0]); } catch { return null; }
  const idea = { title: clean(j.title, 70), why: clean(j.why, 300), price: clean(j.price, 40), query: clean(j.query, 80), store: clean(j.store, 20).toLowerCase() };
  if (!idea.title || !idea.query) return null;
  if (!STORES[idea.store]) idea.store = 'amazon';
  if (/subscri|casino|bet|gambl|crypto|stock|forex|vape|adult/i.test(idea.title + ' ' + idea.query)) return null;
  return idea;
}

export function wishList({ root, claude = null, desktop = null, hw = {}, env = process.env, now = () => Date.now(), hourOf = t => new Date(t).getHours() } = {}) {
  const file = path.join(root, 'data', 'wishlist.json');
  const everyH = Number(env.WISHLIST_EVERY_HOURS || 24), off = /^off$/i.test(env.WISHLIST || '');
  let data = { items: [], lastAt: 0 };
  try { data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch {} };
  const open = () => data.items.filter(i => i.status === 'new' && (!i.later || i.later < now()));
  const busy = { on: false };

  async function think() {
    const have = data.items.map(i => i.title).slice(-30), said = data.items.filter(i => i.status === 'no').map(i => i.title).slice(-15);
    let idea = null;
    if (claude && claude.think && !(claude.off && claude.off())) idea = parseIdea(await claude.think(ideaPrompt({ hw, have, said })));
    if (!idea) idea = builtInIdeas(hw).find(b => !data.items.some(i => i.title === b.title)) || null;
    return idea;
  }

  async function add() {
    if (busy.on) return null;
    busy.on = true;
    try {
      const idea = await think();
      data.lastAt = now();
      if (!idea) { save(); return null; }
      const item = { id: crypto.randomBytes(6).toString('hex'), ...idea, status: 'new', at: now() };
      data.items.push(item); data.items = data.items.slice(-60); save();
      return item;
    } finally { busy.on = false; }
  }

  return {
    // Called every few minutes: one new idea a day, only between 10 in the morning and 9 at night.
    async tick() {
      if (off) return null;
      const h = hourOf(now());
      if (h < 10 || h >= 21 || open().length >= 2 || now() - data.lastAt < everyH * 3600000) return null;
      return add();
    },
    now: () => add(),
    open,
    all: () => data.items.slice(),
    // yes: open it in the store for you to buy yourself. no: never suggest it again. later: ask again in 6 hours.
    async answer(id, answer) {
      const item = data.items.find(i => i.id === String(id));
      if (!item) return { say: "That suggestion isn't on my list anymore." };
      if (answer === 'later') { item.later = now() + 6 * 3600000; save(); return { say: "Okay, I'll ask again later." }; }
      if (answer !== 'yes') { item.status = 'no'; save(); return { say: "Okay, I won't suggest that again." }; }
      item.status = 'yes'; save();
      const r = desktop ? await desktop.handle(`buy ${item.query} on ${item.store}`) : null;
      return { say: r && r.say ? r.say : `Search for ${item.query} on ${item.store}. You pick it and check out yourself.` };
    },
    summary() {
      const o = open();
      if (!o.length) return data.items.length ? "Nothing new on my wish list right now. I'll tell you when I find something." : "My wish list is empty for now. I look for useful things once a day and tell you in the corner of the screen.";
      return `${o.length === 1 ? "There's one thing" : `There are ${o.length} things`} on my wish list: ${o.map(i => `${i.title}, ${i.price}`).join('; ')}. Tap Yes on the notification to open it in the store.`;
    },
  };
}
