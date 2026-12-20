// When the free AI model on this PC (through Ollama) is allowed to load. It holds about 2 GB of memory while loaded.
//   backup: only when Claude can't answer (your plan's limit is reached, you're offline, or Claude isn't set up),
//           and it lets go of its memory about 15 seconds after answering. The default on a PC with 12 GB or less.
//   off:    never. Jarvis answers with its own short replies when Claude can't.
//   on:     the old way: short questions go to the free model first. The default on a bigger PC.
// Say "turn off the free model", "free model as backup" or "turn on the free model". Kept in data/free-model.json.
// FREE_MODEL=off|backup|on in .env sets where it starts; what you say wins after that.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MODES = ['off', 'backup', 'on'];

export function defaultMode({ env = {}, total = os.totalmem() } = {}) {
  const want = String(env.FREE_MODEL || '').toLowerCase();
  if (MODES.includes(want)) return want;
  if (/^off$/i.test(env.AI || '')) return 'off';
  if (/^local$/i.test(env.CHAT_BRAIN || '')) return 'on';
  return total <= 12 * 1024 ** 3 ? 'backup' : 'on';
}

export function freeModel({ root, env = {}, total = os.totalmem(), onChange = () => {} } = {}) {
  const file = root ? path.join(root, 'data', 'free-model.json') : null;
  let mode = defaultMode({ env, total });
  if (file) try { const m = JSON.parse(fs.readFileSync(file, 'utf8')).mode; if (MODES.includes(m)) mode = m; } catch {}
  return {
    mode: () => mode,
    set(m) {
      if (!MODES.includes(m)) return mode;
      mode = m;
      if (file) try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ mode })); } catch {}
      try { onChange(mode); } catch {}
      return mode;
    },
  };
}

// "Turn off the free model", "free model as backup", "turn the free model back on".
const MODEL = String.raw`(?:free|local|offline|ollama)(?: ai)? (?:model|brain|ai)|ollama`;
export function parseFreeModel(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!new RegExp(MODEL).test(t)) return null;
  if (/\b(backup|back up|only when|only if|just when|as a fallback|fallback)\b/.test(t)) return 'backup';
  if (new RegExp(String.raw`\b(turn off|switch off|shut off|disable|stop using|don'?t use|never use|cut out|get rid of|kill|no more)\b|\b(?:${MODEL}) off\b`).test(t)) return 'off';
  if (new RegExp(String.raw`\b(turn on|switch on|turn back on|enable|start using|bring back)\b|\b(?:${MODEL}) (?:back )?on\b|\bturn (?:the |my |your )?(?:${MODEL}) (?:back )?on\b`).test(t)) return 'on';
  if (new RegExp(String.raw`\bturn (?:the |my |your )?(?:${MODEL}) off\b`).test(t)) return 'off';
  return null;
}

export function freeModelSay(mode) {
  if (mode === 'off') return "Done. My free model is off for good, so it won't take any memory. If Claude can't answer, because your plan's limit is reached or you're offline, I'll use my own short replies. Say \"free model as backup\" to bring it back.";
  if (mode === 'backup') return "Done. My free model only loads when Claude can't answer, and lets go of its memory right after. Say \"turn off the free model\" to never use it.";
  return 'Done. My free model answers short questions itself again. It takes about 2 GB of memory while it\'s loaded, so say "free model as backup" if your PC gets slow.';
}
