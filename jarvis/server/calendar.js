// Calendar app: your Google Calendar events, read-only, from your calendar's private address (its "secret address in
// iCal format"). No Google sign-in needed. The address is kept in data/calendar.json on this computer and never shared.
import fs from 'node:fs';

// Wall-clock time in a time zone to a real moment: "2026-12-19T10:00" in America/Chicago -> ms.
export function zoned(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!tz) return new Date(y, mo - 1, d, h, mi, s).getTime(); // floating: this computer's time
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const at = ms => { const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); };
    const off1 = at(guess) - guess; let t = guess - off1;
    const off2 = at(t) - t; if (off2 !== off1) t = guess - off2; // near a clock change
    return t;
  } catch { return new Date(y, mo - 1, d, h, mi, s).getTime(); }
}

function parseDate(val, params = '') {
  const tz = (params.match(/TZID=([^;:]+)/) || [])[1];
  const m = String(val).match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, z] = m;
  if (h == null) return { t: new Date(+y, +mo - 1, +d).getTime(), allDay: true };
  if (z) return { t: Date.UTC(+y, +mo - 1, +d, +h, +mi, +s), allDay: false };
  return { t: zoned(+y, +mo, +d, +h, +mi, +s, tz), allDay: false };
}

const unescape = v => String(v).replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

// The events in an .ics file, with repeats (daily, weekly, monthly, yearly) worked out between from and to.
export function parseIcs(text, from, to) {
  const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = []; let ev = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = { ex: [] }; continue; }
    if (line === 'END:VEVENT') { if (ev && ev.start) events.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const [name, ...ps] = line.slice(0, i).split(';'); const params = ps.join(';'), val = line.slice(i + 1);
    if (name === 'SUMMARY') ev.title = unescape(val);
    else if (name === 'LOCATION') ev.where = unescape(val);
    else if (name === 'DTSTART') ev.start = parseDate(val, params);
    else if (name === 'DTEND') ev.end = parseDate(val, params);
    else if (name === 'RRULE') ev.rule = Object.fromEntries(val.split(';').map(x => x.split('=')));
    else if (name === 'EXDATE') for (const v of val.split(',')) { const d = parseDate(v, params); if (d) ev.ex.push(d.t); }
    else if (name === 'STATUS') ev.status = val;
    else if (name === 'RECURRENCE-ID') ev.recurrence = parseDate(val, params);
    else if (name === 'UID') ev.uid = val;
  }
  const out = [];
  const moved = new Set(events.filter(e => e.recurrence).map(e => e.uid + '@' + e.recurrence.t));
  const DAY = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  for (const e of events) {
    if (e.status === 'CANCELLED') continue;
    const len = e.end ? e.end.t - e.start.t : (e.start.allDay ? 86400000 : 3600000);
    const push = t => { if (t + len > from && t < to && !e.ex.includes(t) && !(e.rule && moved.has(e.uid + '@' + t))) out.push({ title: e.title || '(No title)', where: e.where || '', start: t, end: t + len, allDay: e.start.allDay }); };
    if (!e.rule) { push(e.start.t); continue; }
    const r = e.rule, every = Math.max(1, +r.INTERVAL || 1), until = r.UNTIL ? (parseDate(r.UNTIL) || {}).t : Infinity, max = r.COUNT ? +r.COUNT : Infinity;
    const days = r.BYDAY ? r.BYDAY.split(',').map(x => DAY[x.slice(-2)]).filter(x => x != null) : null;
    const s0 = new Date(e.start.t);
    let n = 0;
    for (let k = 0; k < 2000 && n < max; k++) {
      let cands;
      if (r.FREQ === 'DAILY') cands = [new Date(s0.getFullYear(), s0.getMonth(), s0.getDate() + k * every, s0.getHours(), s0.getMinutes())];
      else if (r.FREQ === 'WEEKLY') {
        const wk = new Date(s0.getFullYear(), s0.getMonth(), s0.getDate() - s0.getDay() + k * 7 * every, s0.getHours(), s0.getMinutes());
        cands = (days || [s0.getDay()]).slice().sort((a, b) => a - b).map(d => new Date(wk.getFullYear(), wk.getMonth(), wk.getDate() + d, wk.getHours(), wk.getMinutes()));
      } else if (r.FREQ === 'MONTHLY') cands = [new Date(s0.getFullYear(), s0.getMonth() + k * every, s0.getDate(), s0.getHours(), s0.getMinutes())];
      else if (r.FREQ === 'YEARLY') cands = [new Date(s0.getFullYear() + k * every, s0.getMonth(), s0.getDate(), s0.getHours(), s0.getMinutes())];
      else break;
      let stop = false;
      for (const c of cands) {
        const t = c.getTime();
        if (t < e.start.t) continue;
        if (t > until || n >= max) { stop = true; break; }
        n++; if (t >= to) { stop = true; break; }
        push(t);
      }
      if (stop) break;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function calendar({ file, fetchFn = fetch, now = () => Date.now() } = {}) {
  let saved = {};
  try { if (file && fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { saved = {}; }
  const save = () => { if (file) try { fs.writeFileSync(file, JSON.stringify(saved)); } catch {} };
  let cache = null;
  async function fetchIcs(url) {
    const r = await fetchFn(url, { headers: { 'User-Agent': 'Jarvis personal assistant' } });
    if (!r.ok) throw new Error(`Calendar answered ${r.status}`);
    const text = await r.text();
    if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('not a calendar');
    return text;
  }
  async function setLink(url) {
    url = String(url || '').trim().replace(/^webcal:\/\//i, 'https://');
    if (!/^https:\/\/calendar\.google\.com\/calendar\/ical\/[^\s]+\.ics$/i.test(url) && !/^https:\/\/[^\s]+\.ics(\?[^\s]*)?$/i.test(url)) return { error: 'That doesn\'t look like a calendar address. In Google Calendar it ends in basic.ics.' };
    try { await fetchIcs(url); } catch { return { error: "I couldn't open that calendar address. Copy the secret address in iCal format again and paste it." }; }
    saved.url = url; save(); cache = null;
    return { ok: true };
  }
  // Events from the start of today to 7 days later.
  async function upcoming(days = 7) {
    if (!saved.url) return { linked: false, events: [] };
    const d = new Date(now()), from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), to = from + days * 86400000;
    if (!cache || now() - cache.at > 10 * 60000) cache = { at: now(), text: await fetchIcs(saved.url) };
    return { linked: true, events: parseIcs(cache.text, from, to) };
  }
  const clock = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00', '');
  // Today's events in a sentence, for the briefing and "what's on my calendar".
  async function todaySay() {
    if (!saved.url) return null;
    const { events } = await upcoming(1);
    const left = events.filter(e => e.allDay || e.end > now());
    if (!left.length) return 'Your calendar is clear today.';
    return `Today you have ${left.length === 1 ? 'one thing' : `${left.length} things`}: ${left.slice(0, 4).map(e => e.allDay ? e.title : `${e.title} at ${clock(e.start)}`).join(', ')}${left.length > 4 ? ', and more' : ''}.`;
  }
  async function say(text) {
    const t = String(text).toLowerCase();
    if (!/\b(calendar|schedule|events?|what do i have|what'?s on (today|tomorrow)|plans today|anything today)\b/.test(t)) return null;
    if (!saved.url) return 'Open Calendar in Apps and paste your Google Calendar\'s secret address first. It shows you where to find it.';
    if (/\btomorrow\b/.test(t)) {
      const { events } = await upcoming(2);
      const d = new Date(now()), start = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      const tm = events.filter(e => e.start >= start);
      return tm.length ? `Tomorrow you have ${tm.map(e => e.allDay ? e.title : `${e.title} at ${clock(e.start)}`).join(', ')}.` : 'Nothing on your calendar tomorrow.';
    }
    return todaySay();
  }
  return { upcoming, setLink, todaySay, say, linked: () => !!saved.url, unlink() { delete saved.url; save(); cache = null; } };
}
