// Things you ask Jarvis to remember: "remember that my favorite color is blue".
// Saved in data/notes.json on this computer, and shared with the AI so it knows you.
// Only what you ask it to remember is kept. It won't keep how much stock or money you have.
import fs from 'node:fs';
import path from 'node:path';

const MONEY = /(\$\s*\d|\b\d[\d,.]*\s*(dollars?|bucks|shares?|stocks?)\b|\b(i|my)\b.*\b(own|hold|have|holding|bought)\b.*\b\d)/i;

export function notesStore({ file, max = 50 } = {}) {
  let notes = [];
  try { notes = JSON.parse(fs.readFileSync(file, 'utf8')); if (!Array.isArray(notes)) notes = []; } catch { notes = []; }
  const save = () => {
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(notes, null, 1)); fs.renameSync(file + '.tmp', file); } catch { /* keep going without saving */ }
  };
  const words = s => new Set(String(s).toLowerCase().match(/[a-z0-9']+/g) || []);
  const you = s => s.replace(/\bmy\b/gi, 'your').replace(/\bi am\b|\bi'm\b/gi, 'you are').replace(/\bi\b/g, 'you').replace(/\bme\b/gi, 'you').replace(/\bmine\b/gi, 'yours');

  function handle(raw) {
    const t = String(raw).trim().replace(/^\W*(hey\s+)?(jarvis\W+)?/i, '');
    const low = t.toLowerCase();
    if (/^(what do you (remember|know)( about me)?|what have you remembered|what did i (tell you to remember|ask you to remember))\W*$/.test(low)) {
      if (!notes.length) return 'Nothing yet. Say "remember that" and then what to keep, like "remember that my favorite color is blue".';
      return 'Here is what you asked me to remember: ' + notes.map(n => you(n.text)).join('. ') + '.';
    }
    if (/^forget (everything|all of it|all that|it all)\W*$/.test(low)) {
      const n = notes.length; notes = []; save();
      return n ? 'Done. I forgot everything you asked me to remember.' : 'There was nothing to forget.';
    }
    let m = low.match(/^forget (?:that |about |the )?(.+?)\W*$/);
    if (m) {
      const want = words(m[1]);
      const keep = notes.filter(n => { const w = words(n.text); return [...want].filter(x => w.has(x)).length < Math.max(1, Math.ceil(want.size * 0.6)); });
      const n = notes.length - keep.length; if (n) { notes = keep; save(); }
      return n ? `Okay, I forgot ${n === 1 ? 'that' : `${n} things`}.` : "I didn't have that saved.";
    }
    m = t.match(/^(?:please\s+)?(?:remember|don'?t forget|keep in mind|note)(?:\s+that)?\s+(.{3,200}?)\W*$/i);
    if (m && !/^(to |me |in \d)/i.test(m[1])) {
      const text = m[1].trim();
      if (MONEY.test(text)) return "I'd rather not keep how much money or stock you have. Ask me about prices anytime, though.";
      notes = notes.filter(n => n.text.toLowerCase() !== text.toLowerCase());
      notes.push({ text, at: Date.now() });
      if (notes.length > max) notes.shift();
      save();
      return `Got it. I'll remember that ${you(text)}.`;
    }
    return null;
  }
  return { handle, list: () => notes.map(n => n.text), forTheAI: () => notes.map(n => you(n.text)).join('. ') };
}
