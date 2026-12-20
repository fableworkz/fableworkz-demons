import { keepAlive } from './chat.js';
// Turns something you said that Jarvis's own word-matching didn't catch into one action it can do.
// The free local model (Ollama) tries first; Claude is the backup. Only the actions listed here can come back,
// so nothing it says can make Jarvis trade, buy, send or delete anything.

export const ACTIONS = ['open_weather', 'open_calendar', 'open_chess', 'open_youtube', 'open_music', 'open_chart', 'song_quiz', 'close',
  'music_play', 'music_pause', 'music_next', 'lights', 'bots_status', 'open_trading', 'pc_command', 'youtube_search', 'none'];

const clean = v => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

export function intentPrompt(text) {
  return [
    'You turn one thing a person said to their home assistant into one action. Reply with JSON only, like {"action":"open_weather","arg":""}.',
    `action is one of: ${ACTIONS.join(', ')}.`,
    'open_music opens the music player. music_play plays something: arg is the song, artist or playlist ("some music" means arg "music").',
    'lights: arg is the request said plainly, like "make the lights blue" or "dim the lights". open_chart: arg is a stock ticker if they named one.',
    'open_trading shows the day trading and investing panels (stocks, practice bots, portfolio) on screen.',
    'pc_command works the Windows PC: arg is the request rewritten as a short plain command, one of these shapes: "open <app>", "open my <file or folder>", "open my downloads", "switch to <app>", "close <app>", "snap <app> left", "minimize <app>", "make <app> full screen", "search my pc for <words>", "new tab", "go back", "refresh", "set the volume to <n>", "brightness <n>", "take a screenshot", "what\'s open", "buy <item> on amazon".',
    'youtube_search: arg is what to search for. close means close or hide what is on screen, or go back to the main screen.',
    'If it is a question, small talk, or anything else, use "none".',
    `They said: ${JSON.stringify(clean(text))}`,
  ].join('\n');
}

export function parseIntent(out) {
  if (!out) return null;
  const m = String(out).match(/\{[\s\S]*\}/); if (!m) return null;
  let j; try { j = JSON.parse(m[0]); } catch { return null; }
  const action = String(j.action || '').trim();
  if (!ACTIONS.includes(action)) return null;
  return { action, arg: clean(j.arg) };
}

export function intentParser({ env = {}, fetchFn = globalThis.fetch, brain = null, claude = null, timeoutMs = 6000 } = {}) {
  const base = (env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  async function viaOllama(text) {
    if (!brain || !(await brain.available())) return null;
    try {
      const r = await fetchFn(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({ model: brain.model(), stream: false, think: false, format: 'json', options: { temperature: 0 }, keep_alive: brain.keep ? brain.keep() : keepAlive(), messages: [{ role: 'user', content: intentPrompt(text) }] }) });
      const j = await r.json();
      return parseIntent(j && j.message && j.message.content);
    } catch { return null; }
  }
  async function viaClaude(text) {
    if (!claude || !claude.think) return null;
    try { return parseIntent(await claude.think(intentPrompt(text), { model: 'haiku' })); } catch { return null; }
  }
  return async function intent(text) {
    const t = clean(text); if (!t) return { action: 'none', arg: '' };
    const a = await viaOllama(t);
    if (a && a.action !== 'none') return { ...a, from: 'local' };
    const b = await viaClaude(t);
    if (b) return { ...b, from: 'claude' };
    return a || { action: 'none', arg: '' };
  };
}
