// Picks the strongest free AI model (Ollama) your PC can run, and how much of the chat it can keep in mind.
// It only reads how much memory the computer and graphics card have. It never downloads or installs anything:
// Jarvis tells you the one command to run yourself.
import os from 'node:os';
import { execFile } from 'node:child_process';

export async function hardware({ run = execFile, totalmem = os.totalmem } = {}) {
  const ramGB = Math.round(totalmem() / 2 ** 30);
  const vramGB = await new Promise(resolve => {
    try {
      run('nvidia-smi', ['--query-gpu=memory.total', '--format=csv,noheader,nounits'], { timeout: 3000, windowsHide: true }, (err, out) => {
        if (err) return resolve(0);
        const mb = String(out).split(/\r?\n/).map(Number).filter(n => n > 0);
        resolve(mb.length ? Math.round(Math.max(...mb) / 1024) : 0);
      });
    } catch { resolve(0); }
  });
  return { ramGB, vramGB };
}

// Official models from the Ollama library, biggest first, with roughly how much memory each needs.
const TIERS = [
  { model: 'gemma3:27b', needGB: 20, label: 'Gemma 3, 27 billion' },
  { model: 'gemma3:12b', needGB: 10, label: 'Gemma 3, 12 billion' },
  { model: 'llama3.1:8b', needGB: 6, label: 'Llama 3.1, 8 billion' },
  { model: 'llama3.2:3b', needGB: 3.5, label: 'Llama 3.2, 3 billion' },
  { model: 'llama3.2:1b', needGB: 0, label: 'Llama 3.2, 1 billion' },
];

export function recommend({ ramGB = 0, vramGB = 0 } = {}) {
  // A graphics card runs models fast. Without one, use about half the computer's memory, and stay small so it isn't slow.
  const budget = vramGB >= 4 ? vramGB : Math.min(ramGB * 0.5, 6);
  const pick = TIERS.find(t => budget >= t.needGB) || TIERS[TIERS.length - 1];
  const ctx = vramGB >= 12 ? 32768 : vramGB >= 6 ? 16384 : ramGB >= 16 ? 8192 : 4096;
  return { ...pick, ctx, budget };
}

export function adviceText(hw, rec, installed = [], use = {}) {
  // use: { model, tuned, skippedMyAi } from the chat brain, so Jarvis says what it's actually using.
  const slow = use.speed > 0 && use.speed < 12 ? ` On this PC it writes about ${Math.max(1, Math.round(use.speed))} words a second, so it handles quick questions and commands, and I hand long answers to Claude.` : '';
  if (use.tuned) return `I'm using my-ai, the model your rip setup made, built from a standard model. It already has a long memory, so I can keep a lot more of our conversation in mind.${slow}`;
  const skip = use.skippedMyAi ? ' Your rip setup made my-ai from a version with its safety training removed, so I keep it out of my own actions. You can still chat with it yourself by typing: ollama run my-ai.' : '';
  return adviceCore(hw, rec, installed) + skip;
}

function adviceCore(hw, rec, installed) {
  const has = installed.some(n => n === rec.model || n.startsWith(rec.model + ':') || n === rec.model.replace(/:.*/, ':latest'));
  const card = hw.vramGB >= 4 ? `a graphics card with ${hw.vramGB} gigabytes` : `${hw.ramGB} gigabytes of memory and no big graphics card I can see`;
  const mem = rec.ctx >= 32768 ? 'about eight times more of our conversation than before' : rec.ctx >= 16384 ? 'about four times more of our conversation' : rec.ctx >= 8192 ? 'about twice as much of our conversation' : 'the usual amount of our conversation';
  if (has) return `Your PC has ${card}. The strongest free model that fits is ${rec.label}, and you already have it, so I'm using it. I can keep ${mem} in mind.`;
  return `Your PC has ${card}. The strongest free model that fits is ${rec.label}. To get it, open a terminal and type: ollama pull ${rec.model}. Then restart me and I'll switch to it by myself. With it I can keep ${mem} in mind. It's an official model, nothing with its safety removed.`;
}
