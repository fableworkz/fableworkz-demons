// Performance mode, for a PC that's short on power: everything Jarvis can do still works, it just uses less.
// The page drops animations and the glass blur; the free AI model isn't loaded (Claude's quick model answers, or the free
// model only when Claude can't); money idea and wish list hunts pause; practice on past prices runs every 3 hours
// instead of every hour; and the live picture of Jarvis's browser updates less often. Kept in data/perf.json.
import fs from 'node:fs';
import path from 'node:path';

export function perfMode({ root, onChange = () => {} } = {}) {
  const file = path.join(root, 'data', 'perf.json');
  let on = false; try { on = !!JSON.parse(fs.readFileSync(file, 'utf8')).on; } catch {}
  return {
    on: () => on,
    set(v) {
      on = !!v;
      try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ on })); } catch {}
      try { onChange(on); } catch {}
      return on;
    },
  };
}
