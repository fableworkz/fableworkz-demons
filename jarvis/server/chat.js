import os from 'node:os';
// Free-form conversation. If a free AI model runs on this computer through Ollama (https://ollama.com),
// Jarvis uses it to talk about anything. Without it, Jarvis still answers with its built-in replies.
// Nothing here costs money and nothing leaves the computer: Ollama runs on 127.0.0.1.

import { isStandard, myAiIsStandard } from './localmodel.js';
// The instructions stay exactly the same from one message to the next, so the model can reuse its earlier work
// and answer faster. What changes (the time, trading numbers, your notes) goes with your newest message instead.
export const SYSTEM = [
  'You are Jarvis, a friendly, witty voice assistant that lives on the user\'s computer. Call the user "sir" now and then.',
  'Talk simply: everyday words a teenager uses, short sentences, no jargon. If you must use a money or stock term, explain it in a few words.',
  'Your answers are read out loud, so answer in 1 or 2 short sentences, unless the user asks for more. No lists, no emoji, no markdown.',
  'Keep the conversation going naturally and remember what was said earlier in this chat.',
  'You cannot browse the web, check the news or weather, place trades or change settings. If asked, say so in a few words.',
  'You run practice trading bots with pretend money. Real trades only happen when the user clicks APPROVE on the screen. Never say you placed or approved a trade.',
  'Lights, timers and charts are handled by other parts of you, so if the user asks for those, tell them to just say it, like "make my room blue".',
  'Never give financial advice. Only use numbers given to you in [Now: ...], never make up numbers.',
].join('\n');

export function context(facts, now = new Date(), notes = '') {
  return `[Now: ${now.toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}. ` +
    `Practice trading: ${facts || 'not running right now.'}` + (notes ? ` Things the user asked you to remember: ${notes}.` : '') + ']';
}

// Kept for older callers and tests: the whole picture in one block.
export function systemPrompt(facts, now = new Date(), notes = '') {
  return SYSTEM + '\n' + context(facts, now, notes);
}

// Splits streamed words into sentences, so Jarvis can start talking on the first one.
export function sentences(onPart) {
  let buf = '';
  return {
    push(t) {
      buf += t;
      let m;
      while ((m = buf.match(/^([\s\S]{12,}?[.!?])(\s+)/))) { onPart(m[1].trim()); buf = buf.slice(m[0].length); }
    },
    end() { const rest = buf.trim(); buf = ''; if (rest) onPart(rest); },
  };
}

// Keeps the model loaded between messages so it answers fast, but on a PC that's short on memory (like 8 GB with a
// browser open) it lets go after 5 quiet minutes, or 1 when memory is nearly full, so Windows doesn't slow to a crawl. OLLAMA_KEEP in .env overrides it.
export function keepAlive({ env = process.env, free = os.freemem(), total = os.totalmem() } = {}) {
  if (env.OLLAMA_KEEP) return String(env.OLLAMA_KEEP);
  if (free < 1.5 * 1024 ** 3) return '1m';
  return total <= 12 * 1024 ** 3 ? '5m' : '2h';
}

// mode (see freemodel.js): 'on' as before, 'backup' lets go of the model's memory about 15 seconds after each answer, 'off' never loads it.
export function chatBrain({ env = {}, fetchFn = globalThis.fetch, firstWordMs = 7000, maxMs = 45000, prefer = null, ctx = 0, mode = () => 'on' } = {}) {
  const base = (env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const history = [];
  let model = null, ok = false, checkedAt = 0, tuned = false, skipped = false, tps = 0, thinkOff = true;
  // How long the model stays loaded between messages: shorter when the PC is low on memory, and only seconds when it's just the backup.
  const KEEP = () => mode() === 'backup' ? String(env.OLLAMA_KEEP_BACKUP || '15s') : keepAlive({ env });
  const keepMs = () => { const m = String(KEEP()).match(/^(\d+(?:\.\d+)?)(ms|s|m|h)?$/); if (!m) return 5 * 60000; return Number(m[1]) * ({ ms: 1, s: 1000, m: 60000, h: 3600000 }[m[2] || 's']); };

  function note(user, assistant) {
    history.push({ role: 'user', content: user }, { role: 'assistant', content: assistant });
    const keep = ctx >= 16384 || tuned ? 24 : 12; // with a bigger memory (see modelpick.js), more of the chat is kept
    if (history.length > keep) history.splice(0, history.length - keep);
  }

  async function available() {
    if (/^off$/i.test(env.AI || '') || mode() === 'off') return false;
    if (Date.now() - checkedAt < 60000) return ok;
    checkedAt = Date.now();
    try {
      const r = await fetchFn(`${base}/api/tags`, { signal: AbortSignal.timeout(1500) });
      const names = ((await r.json()).models || []).map(m => m.name);
      const want = env.OLLAMA_MODEL;
      // OLLAMA_MODEL in .env is your own pick and always wins. Otherwise only standard models (see localmodel.js):
      // a my-ai that rip built from a standard model (it already has a long memory), then the strongest
      // standard model that fits this PC, then the small fast ones.
      const safe = names.filter(n => isStandard(n));
      const mine = names.find(n => /^my-ai(:|$)/.test(n));
      tuned = false;
      if (want) model = names.find(n => n === want || n.startsWith(want + ':')) || null;
      else model = null;
      if (model && /^my-ai(:|$)/.test(model)) tuned = true;
      if (!model && !want && mine && await myAiIsStandard({ fetchFn, base, names })) { model = mine; tuned = true; }
      if (!model) model = (prefer && safe.find(n => n === prefer || n.startsWith(prefer + ':'))) || safe.find(n => /^llama3\.2:1b/.test(n))
        || safe.find(n => /^llama3\.2/.test(n)) || safe[0] || null;
      skipped = !!(mine && model !== mine && !want);
      ok = !!model;
    } catch { ok = false; }
    return ok;
  }

  // Loads the model into memory when Jarvis starts, so the first question isn't slow.
  async function warm() {
    if (!await available()) return false;
    try {
      const r = await fetchFn(`${base}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: false, keep_alive: KEEP(), ...(thinkOff ? { think: false } : {}), options: { num_predict: 8 },
          messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: 'hi' }] }),
        signal: AbortSignal.timeout(120000),
      });
      const j = await r.json();
      if (j && j.error && /think/i.test(j.error)) thinkOff = false; // an older Ollama that doesn't know the setting
      if (j && j.eval_count > 1 && j.eval_duration) tps = j.eval_count / (j.eval_duration / 1e9);
      return true;
    } catch { return false; }
  }

  // onPart gets each sentence as soon as it's ready. Returns the whole answer, or null so Jarvis can try Claude.
  let usedAt = 0;
  // Lets go of the model's memory now (Ollama loads it again on the next question).
  async function unload(force = false) {
    if (!model || (!force && Date.now() - usedAt < 90000)) return false;
    usedAt = 0;
    try { await fetchFn(`${base}/api/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(5000) }); return true; } catch { return false; }
  }
  async function reply(text, facts, notes = '', onPart = null) {
    usedAt = Date.now();
    if (!await available()) return null;
    const ac = new AbortController();
    let out = '', gotWord = false;
    const firstTimer = setTimeout(() => { if (!gotWord) ac.abort(); }, firstWordMs);
    const allTimer = setTimeout(() => ac.abort(), maxMs);
    const split = sentences(p => { if (onPart) onPart(p.replace(/[*_#`]/g, '')); });
    try {
      const r = await fetchFn(`${base}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: true, keep_alive: KEEP(), ...(thinkOff ? { think: false } : {}), options: { num_predict: 120, ...(ctx && !tuned ? { num_ctx: ctx } : {}) },
          messages: [{ role: 'system', content: SYSTEM }, ...history, { role: 'user', content: `${context(facts, new Date(), notes)}\n${text}` }] }),
        signal: ac.signal,
      });
      const dec = new TextDecoder();
      let line = '';
      for await (const chunk of r.body) {
        line += typeof chunk === 'string' ? chunk : dec.decode(chunk, { stream: true });
        let i;
        while ((i = line.indexOf('\n')) >= 0) {
          const one = line.slice(0, i); line = line.slice(i + 1);
          if (!one.trim()) continue;
          let j; try { j = JSON.parse(one); } catch { continue; }
          if (j.error && /think/i.test(j.error)) thinkOff = false;
          if (j.done && j.eval_count && j.eval_duration) tps = j.eval_count / (j.eval_duration / 1e9); // how fast this PC writes
          const t = (j.message && j.message.content) || '';
          if (t) { gotWord = true; out += t; split.push(t); }
        }
      }
    } catch { if (!out) checkedAt = 0; }
    clearTimeout(firstTimer); clearTimeout(allTimer);
    split.end();
    usedAt = Date.now(); // the keep time counts from the end of the answer
    out = out.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/[*_#`]/g, '').trim(); // thinking models: keep only the answer
    if (!out) return null;
    note(text, out);
    return out;
  }

  async function installed() { try { const r = await fetchFn(`${base}/api/tags`, { signal: AbortSignal.timeout(1500) }); return ((await r.json()).models || []).map(m => m.name); } catch { return []; } }
  // Whether the model is most likely still in memory (it was used within its keep time).
  const loaded = () => !!(usedAt && mode() !== 'off' && Date.now() - usedAt < keepMs());
  return { available, warm, reply, unload, note, keep: KEEP, loaded, mode, installed, history: () => history.slice(), model: () => model, tuned: () => tuned, skippedMyAi: () => skipped, speed: () => tps };
}
