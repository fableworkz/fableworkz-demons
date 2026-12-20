// What Jarvis is working on right now and how far along it is, for the progress bar at the top of the screen.
// Each job has a name, how many parts are done out of how many, and what it's doing at this moment.
const jobs = new Map();
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export const progress = {
  // total: how many parts there are at most. upTo: true when the job can finish sooner (a browser job of up to 12 steps).
  set(id, { label, done = 0, total = 1, what = '', upTo = false } = {}) {
    const old = jobs.get(id) && !jobs.get(id).finished ? jobs.get(id) : { at: Date.now() };
    jobs.set(id, { ...old, id, label: clean(label || old.label, 60), done: Math.max(0, Number(done) || 0), total: Math.max(1, Number(total) || 1), what: clean(what, 80), upTo: !!upTo, finished: false });
  },
  // Done: the bar fills up and goes away a few seconds later.
  end(id, what = 'Done') {
    const j = jobs.get(id); if (!j) return;
    j.done = j.total; j.what = clean(what, 80); j.finished = true; j.endAt = Date.now();
    const t = setTimeout(() => { if (jobs.get(id) === j) jobs.delete(id); }, 6000); t.unref && t.unref();
  },
  list() {
    return [...jobs.values()].map(j => ({ id: j.id, label: j.label, what: j.what, done: j.done, total: j.total, upTo: j.upTo, finished: j.finished, secs: Math.round(((j.endAt || Date.now()) - j.at) / 1000),
      pct: Math.round(100 * Math.min(1, j.done / j.total)) }));
  },
  clear() { jobs.clear(); },
};
