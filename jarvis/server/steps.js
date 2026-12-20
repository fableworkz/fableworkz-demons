import path from 'node:path';

// Claude Code's live log (one JSON object per line): what step it's on, for the bar at the top, and its last words.
export function readStep(line, st = { done: 0, total: 0, what: '', final: '' }) {
  let d; try { d = JSON.parse(line); } catch { return st; }
  if (d.type === 'result') { if (typeof d.result === 'string') st.final = d.result; return st; }
  if (d.type !== 'assistant' || !d.message || !Array.isArray(d.message.content)) return st;
  for (const c of d.message.content) {
    if (c.type === 'text' && c.text && c.text.trim()) st.lastText = c.text.trim();
    if (c.type !== 'tool_use' || !c.input) continue;
    const i = c.input;
    if (c.name === 'TodoWrite' && Array.isArray(i.todos) && i.todos.length) {
      st.total = i.todos.length; st.done = i.todos.filter(t => t.status === 'completed').length;
      const now = i.todos.find(t => t.status === 'in_progress');
      if (now) st.what = String(now.activeForm || now.content || '').slice(0, 80);
    } else if (!st.total) {
      const cmd = String(i.command || '');
      st.what = c.name === 'Bash' ? (/ffmpeg|ffprobe/.test(cmd) ? 'Cutting and joining the video' : /whisper/i.test(cmd) ? 'Timing the words' : /piper/i.test(cmd) ? 'Recording the narration' : /py|python/.test(cmd) ? 'Running a script' : 'Working')
        : /^(Write|Edit|MultiEdit)$/.test(c.name) ? `Writing ${path.basename(String(i.file_path || 'a file'))}` : /^(Read|Glob|Grep|LS)$/.test(c.name) ? 'Looking through the folder' : st.what;
    }
  }
  return st;
}
