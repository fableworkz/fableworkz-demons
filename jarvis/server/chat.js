// Free-form conversation. If a free AI model runs on this computer through Ollama (https://ollama.com),
// Jarvis uses it to talk about anything. Without it, Jarvis still answers with its built-in replies.
// Nothing here costs money and nothing leaves the computer: Ollama runs on 127.0.0.1.

export function systemPrompt(facts, now = new Date(), notes = '') {
  return [
    'You are Jarvis, a friendly, witty voice assistant that lives on the user\'s computer. Call the user "sir" now and then.',
    'Talk simply: everyday words a teenager uses, short sentences, no jargon. If you must use a money or stock term, explain it in a few words.',
    'Your answers are read out loud, so keep them to 1 to 3 short sentences. No lists, no emoji, no markdown.',
    'Keep the conversation going naturally and remember what was said earlier in this chat.',
    'You cannot browse the web, check the news or weather, place trades or change settings. If asked, say so in a few words.',
    'You run practice trading bots with pretend money. Real trades only happen when the user clicks APPROVE on the screen. Never say you placed or approved a trade.',
    'Lights and charts are handled by other parts of you, so if the user asks for those, tell them to just say it, like "make my room blue".',
    'Never give financial advice. Only use the numbers below, never make up numbers.',
    `Right now it is ${now.toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.`,
    `What you know about the practice trading right now: ${facts || 'nothing yet, the trading part is not running.'}`,
    notes ? `Things the user asked you to remember: ${notes}.` : '',
  ].filter(Boolean).join('\n');
}

export function chatBrain({ env = {}, fetchFn = globalThis.fetch } = {}) {
  const base = (env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const history = [];
  let model = null, ok = false, checkedAt = 0;

  function note(user, assistant) {
    history.push({ role: 'user', content: user }, { role: 'assistant', content: assistant });
    if (history.length > 16) history.splice(0, history.length - 16); // the last 8 back-and-forths
  }

  async function available() {
    if (/^off$/i.test(env.AI || '')) return false;
    if (Date.now() - checkedAt < 60000) return ok;
    checkedAt = Date.now();
    try {
      const r = await fetchFn(`${base}/api/tags`, { signal: AbortSignal.timeout(1500) });
      const names = ((await r.json()).models || []).map(m => m.name);
      const want = env.OLLAMA_MODEL;
      model = (want && names.find(n => n === want || n.startsWith(want + ':'))) || names.find(n => /^llama3\.2/.test(n)) || names[0] || null;
      ok = !!model;
    } catch { ok = false; }
    return ok;
  }

  async function reply(text, facts, notes = '') {
    if (!await available()) return null;
    try {
      const r = await fetchFn(`${base}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, stream: false, options: { num_predict: 200 },
          messages: [{ role: 'system', content: systemPrompt(facts, new Date(), notes) }, ...history, { role: 'user', content: text }] }),
        signal: AbortSignal.timeout(60000),
      });
      const out = String(((await r.json()).message || {}).content || '').replace(/[*_#`]/g, '').trim();
      if (!out) return null;
      note(text, out);
      return out;
    } catch { checkedAt = 0; return null; }
  }

  return { available, reply, note, history: () => history.slice(), model: () => model };
}
