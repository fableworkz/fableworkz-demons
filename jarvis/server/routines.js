// Wake-up mode, night mode, the weather and the morning briefing.
// The times use this computer's clock. Settings are kept in data/routines.json and can be changed by voice.
// Weather comes from Open-Meteo (free, no key). News comes from Alpaca's free news feed with your existing keys.
import fs from 'node:fs';
import { answer } from './ask.js';

const DEFAULTS = {
  wake: { on: true, time: '07:00' },
  night: { on: true, time: '22:00', out: '01:30' },
  place: null, // { name, lat, lon }
  startup: { on: true, lights: true, music: true }, // when you sit down at your PC: lights, your playlist and what matters today
  wakeMusic: 'good morning', // a playlist to search for, or one of yours by name
  nightMusic: 'chill',
  focusMusic: 'deep focus',
  // The morning brief: what "good morning" tells you, about 30 seconds. Change it by voice ("skip the weather").
  brief: { weather: true, stock: true, bots: true, waiting: true, calendar: true, email: false, news: false },
  morning: { auto: true, music: true, lights: true }, // auto: the first time you sit down in the morning
  nightMusicOn: true,
  sleepMins: 30, // "good night": everything goes off after this
};
const SECTIONS = { weather: /\b(weather|forecast)\b/, stock: /\b(stocks?|anthropic|ant|price|shares)\b/, bots: /\b(bots?|practice)\b/,
  waiting: /\b(waiting|money ideas|ideas|projects?|updates?)\b/, calendar: /\b(calendar|schedule|events?)\b/, email: /\b(e-?mails?|inbox)\b/, news: /\b(news|headlines?)\b/ };
const SECTION_NAMES = { weather: 'the weather', stock: 'your Anthropic stock', bots: 'the practice bots', waiting: "what's waiting for you", calendar: 'your calendar', email: 'your email', news: 'the news' };
const SUNRISE_MIN = 10; // the lights start this many minutes before wake-up time

const WEATHER = { 0: 'clear', 1: 'mostly clear', 2: 'partly cloudy', 3: 'cloudy', 45: 'foggy', 48: 'foggy', 51: 'drizzling', 53: 'drizzling', 55: 'drizzling', 56: 'freezing drizzle', 57: 'freezing drizzle',
  61: 'raining a little', 63: 'raining', 65: 'raining hard', 66: 'freezing rain', 67: 'freezing rain', 71: 'snowing a little', 73: 'snowing', 75: 'snowing hard', 77: 'snowing',
  80: 'showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'snow showers', 95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'thunderstorms with hail' };

const pad = n => String(n).padStart(2, '0');
const toMin = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const fromMin = m => { m = ((m % 1440) + 1440) % 1440; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
export const spoken = hm => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + pad(m) : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const dayOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// "6:30", "7 am", "10:15 pm", "half past 6". night=true means a bare hour like "10" is in the evening.
export function parseTime(text, night = false) {
  const t = String(text).toLowerCase().replace(/\./g, '');
  const m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|in the morning|at night|in the evening|tonight)?\b/);
  if (!m) return null;
  let h = +m[1], min = m[2] ? +m[2] : 0;
  if (h > 23 || min > 59) return null;
  const ap = m[3] || '';
  if (/pm|night|evening|tonight/.test(ap)) { if (h < 12) h += 12; }
  else if (/am|morning/.test(ap)) { if (h === 12) h = 0; }
  else if (night && h >= 5 && h < 12) h += 12;
  return `${pad(h)}:${pad(min)}`;
}

export function routines({ file, lights = null, music = null, engine = null, broker = null, symbols = [], analysts = null, calendar = null, gmail = null, fetchFn = fetch, now = () => new Date(), timers = globalThis, waiting = async () => [] }) {
  let waitingFn = waiting; // money ideas, plans and finished Claude Code work (set by the server once those exist)
  let s = structuredClone(DEFAULTS), last = {}, hold = null, latest = null, seq = 0;
  try { if (file && fs.existsSync(file)) { const j = JSON.parse(fs.readFileSync(file, 'utf8')); s = { ...s, ...j.settings, wake: { ...s.wake, ...(j.settings || {}).wake }, night: { ...s.night, ...(j.settings || {}).night } };
    s.brief = { ...DEFAULTS.brief, ...(j.settings || {}).brief }; s.morning = { ...DEFAULTS.morning, ...(j.settings || {}).morning }; s.startup = { ...DEFAULTS.startup, ...(j.settings || {}).startup };
    if (s.night.time === '21:00' && s.night.out === '22:00') s.night = { ...s.night, time: '22:00', out: '01:30' }; // the first default times, moved later as you asked
    last = j.last || {};
  } } catch {}
  const save = () => { if (file) try { fs.writeFileSync(file, JSON.stringify({ settings: s, last })); } catch {} };

  // Something for the Jarvis page to say out loud. The page picks up the newest one.
  function post(text) { latest = { id: ++seq + '-' + now().getTime(), say: text, at: now().getTime() }; return text; }

  async function weather() {
    if (!s.place) return 'Tell me your city first, for example: my city is Chicago.';
    try {
      const q = new URLSearchParams({ latitude: s.place.lat, longitude: s.place.lon, current: 'temperature_2m,weather_code', daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max', temperature_unit: 'fahrenheit', timezone: 'auto', forecast_days: '1' });
      const r = await fetchFn(`https://api.open-meteo.com/v1/forecast?${q}`);
      if (!r.ok) throw new Error();
      const j = await r.json(), c = j.current || {}, d = j.daily || {};
      const sky = WEATHER[c.weather_code] || 'out there';
      const rain = d.precipitation_probability_max && d.precipitation_probability_max[0];
      const parts = [`In ${s.place.name} it's ${Math.round(c.temperature_2m)} degrees and ${sky}.`];
      if (d.temperature_2m_max) parts.push(`Today's high is ${Math.round(d.temperature_2m_max[0])} and the low is ${Math.round(d.temperature_2m_min[0])}.`);
      if (rain >= 30) parts.push(`There's a ${rain} percent chance of rain or snow.`);
      return parts.join(' ');
    } catch { return "I couldn't get the weather just now."; }
  }

  // The numbers for the Weather screen: now, the next 12 hours and the next 5 days.
  async function weatherData() {
    if (!s.place) return { place: null };
    const q = new URLSearchParams({ latitude: s.place.lat, longitude: s.place.lon, current: 'temperature_2m,weather_code,apparent_temperature,wind_speed_10m',
      hourly: 'temperature_2m,weather_code', daily: 'temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code',
      temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', timezone: 'auto', forecast_days: '5' });
    const r = await fetchFn(`https://api.open-meteo.com/v1/forecast?${q}`);
    if (!r.ok) throw new Error('weather');
    const j = await r.json(), c = j.current || {}, h = j.hourly || {}, d = j.daily || {};
    const start = Math.max(0, (h.time || []).findIndex(t => t >= String(c.time || '').slice(0, 13)));
    return {
      place: s.place.name,
      now: { temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), wind: Math.round(c.wind_speed_10m), code: c.weather_code, sky: WEATHER[c.weather_code] || '' },
      hours: (h.time || []).slice(start, start + 12).map((t, i) => ({ t, temp: Math.round(h.temperature_2m[start + i]), code: h.weather_code[start + i] })),
      days: (d.time || []).map((t, i) => ({ t, hi: Math.round(d.temperature_2m_max[i]), lo: Math.round(d.temperature_2m_min[i]), rain: d.precipitation_probability_max ? d.precipitation_probability_max[i] : null, code: d.weather_code ? d.weather_code[i] : null })),
    };
  }

  async function setCity(name) {
    try {
      const r = await fetchFn(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '1', language: 'en' })}`);
      const hit = r.ok ? ((await r.json()).results || [])[0] : null;
      if (!hit) return `I couldn't find a place called ${name}.`;
      s.place = { name: hit.name, lat: hit.latitude, lon: hit.longitude }; save();
      return `Got it, ${[hit.name, hit.admin1, hit.country_code === 'US' ? null : hit.country].filter(Boolean).join(', ')}. ${await weather()}`;
    } catch { return "I couldn't look that place up just now. Try again in a minute."; }
  }

  async function news() {
    if (!broker || !broker.news) return "I can't read the news without the Alpaca keys.";
    try {
      const list = (await broker.news(symbols, 3)).filter(n => n.headline).slice(0, 2);
      if (!list.length) return `No new headlines about ${symbols.join(' or ')}.`;
      return 'In the news: ' + list.map(n => n.headline.replace(/[.!?]+$/, '') + (n.source ? ` (${n.source})` : '')).join('. Also: ') + '.';
    } catch { return "I couldn't get the news just now."; }
  }

  async function briefing() {
    const d = now(), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const day = d.toLocaleDateString('en-US', { weekday: 'long' });
    const greet = d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening';
    const parts = [`${greet}, sir. It's ${spoken(hm)} on ${day}.`];
    if (s.place) parts.push(await weather());
    if (calendar && calendar.linked && calendar.linked()) { try { const c = await calendar.todaySay(); if (c) parts.push(c); } catch {} }
    if (gmail && gmail.ready && gmail.ready()) { try { const { messages } = await gmail.inbox(15); const n = messages.filter(m => m.unread).length; parts.push(n ? `You have ${n} unread email${n > 1 ? 's' : ''}.` : 'No new emails.'); } catch {} }
    const prices = engine ? answer('prices', engine.summary()) : null;
    if (prices) parts.push(prices);
    if (analysts) { // a short read on Anthropic, the stock you own
      try { await analysts.maybeRefresh(engine ? engine.summary().prices : {}); } catch {}
      const v = analysts.view(symbols.includes('ANT') ? 'ANT' : symbols[0]);
      if (v) parts.push(`${v.name}: analysts and news lean ${v.lean}${v.reasons[0] ? `, with ${v.reasons[0]}` : ''}.`);
    }
    parts.push(await news());
    if (!s.place) parts.push('Tell me your city and I can add the weather too.');
    return parts.join(' ');
  }

  // The short morning brief, about 30 seconds out loud: only the parts you keep on (see SECTIONS). No Claude, so it costs no usage.
  async function morningBrief() {
    const d = now(), hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`, b = s.brief;
    const greet = d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening';
    const parts = [`${greet}, sir. It's ${spoken(hm)} on ${d.toLocaleDateString('en-US', { weekday: 'long' })}.`];
    if (b.weather) {
      if (!s.place) parts.push('Tell me your city once, like "my city is Chicago", and I\'ll add the weather.');
      else try {
        const w = await weatherData(), rain = w.days[0] && w.days[0].rain;
        parts.push(`It's ${w.now.temp} degrees and ${w.now.sky} in ${s.place.name.split(',')[0]}${w.days[0] ? `, with a high of ${w.days[0].hi}` : ''}${rain >= 40 ? ` and a ${rain} percent chance of rain or snow` : ''}.`);
      } catch { parts.push("I couldn't get the weather just now."); }
    }
    const sum = engine ? engine.summary() : {};
    if (b.stock && symbols.length) {
      const sym = symbols.includes('ANT') ? 'ANT' : symbols[0];
      try { if (analysts) await analysts.maybeRefresh(sum.prices || {}); } catch {}
      const v = analysts ? analysts.view(sym) : null, p = sum.prices && sum.prices[sym], o = sum.dayOpen && sum.dayOpen[sym];
      const ch = p != null && o ? (p / o - 1) * 100 : null;
      const bits = [];
      if (p != null) bits.push(`${v ? v.name : sym} is at $${p.toFixed(2)}${ch == null || Math.abs(ch) < 0.05 ? '' : `, ${ch > 0 ? 'up' : 'down'} ${Math.abs(ch).toFixed(1)} percent today`}.`);
      if (v && v.lean) bits.push(`My read${bits.length ? '' : ` on ${v.name || sym}`} leans ${v.lean}, ${v.confidence >= 65 ? 'fairly' : v.confidence >= 40 ? 'somewhat' : 'not very'} sure${v.risk && v.risk.level && v.risk.level !== 'unknown' ? `, with ${v.risk.level} risk` : ''}. It's a guess, not financial advice.`);
      if (bits.length) parts.push(bits.join(' '));
    }
    if (b.bots && (sum.leaderboard || []).length) {
      const lb = sum.leaderboard, avg = lb.reduce((a, r) => a + (r.returnPct || 0), 0) / lb.length;
      parts.push(Math.abs(avg) < 0.05 ? 'The practice bots are about even so far, with pretend money.' : `The practice bots are ${avg >= 0 ? 'up' : 'down'} ${Math.abs(avg).toFixed(1)} percent on average, with pretend money.`);
    }
    if (b.waiting) { try { const w = (await waitingFn()).filter(Boolean).slice(0, 2); if (w.length) parts.push(w.join(' ')); } catch {} }
    if (b.calendar && calendar && calendar.linked && calendar.linked()) { try { const c = await calendar.todaySay(); if (c) parts.push(String(c).split(/(?<=[.!?])\s/)[0]); } catch {} }
    if (b.email && gmail && gmail.ready && gmail.ready()) { try { const { messages } = await gmail.inbox(15); const n = messages.filter(m => m.unread).length; parts.push(n ? `You have ${n} unread email${n > 1 ? 's' : ''}.` : 'No new emails.'); } catch {} }
    if (b.news) parts.push((await news()).split('. Also: ')[0].replace(/\.?$/, '.'));
    return parts.join(' ');
  }
  // Plays your morning or night music, unless something is already playing. "mine" is your own playlist ("my playlist is ...").
  async function playFor(q, volume) {
    if (!music || !music.ready || !music.ready()) return false;
    try {
      const n = music.nowPlaying ? await music.nowPlaying() : null;
      if (n && n.playing) return false;
      await music.act(q === 'mine' ? { act: 'mine', app: true } : { act: 'play', type: 'playlist', q, app: true });
      await music.act({ act: 'volume', to: volume, app: true });
      return true;
    } catch { return false; }
  }
  // "Good morning", or the first time you sit down in the morning: the lights come up slowly, a song starts, and the short brief.
  async function goodMorning() {
    last.morning = dayOf(now()); save();
    stopMode();
    if (s.morning.lights && lights && lights.fade) { holdUntil('wake', 2); lights.fade({ startRgb: warm, startBrightness: 8, rgb: daylight, brightness: 100, ms: 90000, everyMs: 3000 }).catch(() => {}); }
    if (s.morning.music) await playFor(s.wakeMusic, 30);
    return morningBrief();
  }
  // Due the first time you sit down between 5 AM and noon, after being away a few hours, if it hasn't run today.
  function morningDue(awayMs = 0) {
    const d = now();
    return !!(s.morning.auto && d.getHours() >= 5 && d.getHours() < 12 && awayMs >= 3 * 3600000 && last.morning !== dayOf(d));
  }
  // The startup routine: when you start Jarvis or sit back down after an hour or more (not more than every 3 hours), the
  // lights come up, your playlist starts, and Jarvis says in a few lines what matters today: your stocks, today's price
  // alerts, earnings coming up, and what's waiting. From 10 PM to 8 AM it only says the short hello, with no lights or music.
  // "Turn off the startup routine" stops it; "skip it" right after stops the music.
  const quietNow = () => { const h = now().getHours(); return h >= 22 || h < 8; };
  function startupDue(awayMs = 0, starting = false) {
    const t = now().getTime();
    return !!(s.startup.on && (starting || awayMs >= 60 * 60000) && !(last.startupAt && t - last.startupAt < 3 * 3600000));
  }
  function todayLines() {
    const out = [];
    try {
      const st = engine && engine.summary ? engine.summary() : null, es = engine && engine.state ? engine.state : {};
      if (st) {
        const moves = (st.symbols || []).map(sym => { const p = st.prices && st.prices[sym], o = st.dayOpen && st.dayOpen[sym]; return p && o ? { sym, d: (p / o - 1) * 100 } : null; }).filter(Boolean);
        const named = sym => { const v = analysts && analysts.view ? analysts.view(sym) : null; return (v && v.name) || sym; };
        if (st.marketOpen && moves.length) out.push(moves.slice(0, 3).map(m => `${named(m.sym)} is ${m.d >= 0 ? 'up' : 'down'} ${Math.abs(m.d).toFixed(1)}% today`).join(', ') + '.');
        const day = new Date(now()); day.setHours(0, 0, 0, 0);
        const alerts = (st.updates || []).filter(u => u.kind === 'pricealert' && u.t >= day.getTime()).slice(-2);
        if (alerts.length) out.push(`Alert${alerts.length > 1 ? 's' : ''} today: ${alerts.map(a => a.text.replace(/ Just so you know.*$/, '')).join(' ')}`);
        if (!st.marketOpen && es.lastRecap && es.lastRecap.at >= day.getTime()) out.push(es.lastRecap.text.replace(/^Today's recap\. /, 'From today: ').replace(/ Not financial advice\.$/, ''));
      }
    } catch {}
    return out;
  }
  async function startup({ awayMs = 0, starting = false } = {}) {
    last.startupAt = now().getTime(); save();
    const quiet = quietNow(), h = now().getHours();
    let played = false;
    if (!quiet && !(hold && now().getTime() < hold.until)) {
      if (s.startup.lights && lights && lights.fade) lights.fade({ startBrightness: 20, rgb: h >= 18 ? [255, 170, 100] : daylight, brightness: h >= 18 ? 90 : 100, ms: 15000, everyMs: 1000 }).catch(() => {});
      if (s.startup.music) played = await playFor('mine', 35);
    }
    const hello = quiet ? (h < 5 ? "You're up late, sir." : 'Welcome back, sir.') : starting ? 'Systems online. Welcome back, sir.' : `Welcome back, sir.`;
    let waiting = []; try { waiting = (await waitingFn()).filter(x => !/^Gig money/.test(x)).slice(0, 2); } catch {}
    const lines = [...todayLines(), ...waiting].slice(0, 4);
    return { say: `${hello}${played ? ' Starting your playlist.' : ''} ${lines.length ? lines.join(' ') : 'Nothing needs you right now.'}`.replace(/\s+/g, ' ').trim(), played };
  }
  // "Good night": warm, dim lights and quiet music, then everything goes off by itself.
  let nightTimer = null;
  async function goodNight() {
    stopMode(); holdUntil('night', 12 * 60);
    if (lights && lights.fade) lights.fade({ rgb: dusk, brightness: 15, ms: 60000, everyMs: 3000 }).catch(() => {});
    const played = s.nightMusicOn ? await playFor(s.nightMusic, 15) : false;
    const mins = s.sleepMins;
    timers.clearTimeout(nightTimer); timers.clearTimeout(sleepTimer); sleepEnd = now().getTime() + mins * 60000;
    nightTimer = sleepTimer = timers.setTimeout(() => {
      nightTimer = sleepTimer = null; sleepEnd = 0;
      if (music && music.ready && music.ready()) music.act({ act: 'pause' }).catch(() => {});
      if (lights && lights.fade) lights.fade({ rgb: dusk, brightness: 1, ms: 60000, everyMs: 3000, off: true }).catch(() => {});
    }, mins * 60000);
    return `Good night, sir. The lights are down low${played ? ' and some quiet music is on' : ''}. Everything turns off in ${mins} minutes.${s.wake.on ? ` I'll wake you at ${spoken(s.wake.time)}.` : ''}`;
  }
  function describeBrief() {
    const on = Object.keys(SECTIONS).filter(k => s.brief[k]).map(k => SECTION_NAMES[k]), off = Object.keys(SECTIONS).filter(k => !s.brief[k]).map(k => SECTION_NAMES[k]);
    return `Your morning brief has ${on.length ? on.join(', ') : 'just the time'}.${off.length ? ` Left out: ${off.join(', ')}.` : ''} ${s.morning.music ? `It starts ${s.wakeMusic === 'mine' ? 'your playlist' : s.wakeMusic + ' music'}` : 'No music'}${s.morning.auto ? ', and it runs by itself the first time you sit down in the morning' : ''}. Say things like "skip the weather" or "add the news to my morning brief".`;
  }

  const holdUntil = (what, mins) => { hold = { what, until: now().getTime() + mins * 60000 }; };
  const warm = [255, 150, 70], daylight = [255, 225, 180], dusk = [255, 110, 30];

  async function sunrise(mins = SUNRISE_MIN) {
    holdUntil('wake', mins + 30);
    if (lights && lights.fade) lights.fade({ startRgb: warm, startBrightness: 1, rgb: daylight, brightness: 100, ms: mins * 60000, everyMs: mins > 2 ? 5000 : 2000 }).catch(() => {});
  }
  async function wakeUp() {
    holdUntil('wake', 30);
    if (s.morning.music) await playFor(s.wakeMusic, 35);
    last.morning = dayOf(now()); save();
    return post(await morningBrief());
  }
  async function windDown() {
    holdUntil('night', 12 * 60);
    if (lights && lights.fade) lights.fade({ rgb: dusk, brightness: 55, ms: 2 * 60000, everyMs: 3000 }).catch(() => {}); // warm, but still light enough to see
    if (s.nightMusicOn) await playFor(s.nightMusic, 20);
    return post(`It's ${spoken(fromMin(toMin(`${pad(now().getHours())}:${pad(now().getMinutes())}`)))}, sir. Night mode is on. Time to put your phone away and wind down, and don't forget your skin routine. Lights out at ${spoken(s.night.out)}.`);
  }
  async function lightsOut() {
    holdUntil('night', 9 * 60);
    if (lights && lights.fade) lights.fade({ rgb: dusk, brightness: 1, ms: 60000, everyMs: 3000, off: true }).catch(() => {});
    if (music && music.ready && music.ready()) await music.act({ act: 'pause' }).catch(() => {});
    return post('Lights out. Good night, sir.');
  }

  // Modes: focus (with a break timer), gaming, movie, party, and back to normal. They hold the lights like the routines.
  let modeTimer = null, partyTimer = null, focusEnd = 0;
  const glow = (rgb, brightness, ms = 2500) => { if (lights && lights.fade) lights.fade({ rgb, brightness, ms, everyMs: 250 }).catch(() => {}); };
  function stopMode() { timers.clearTimeout(modeTimer); timers.clearInterval(partyTimer); modeTimer = partyTimer = null; focusEnd = 0; livingName = ''; }
  async function focus(mins) {
    stopMode(); holdUntil('focus', mins + 10); focusEnd = now().getTime() + mins * 60000;
    glow([210, 230, 255], 100);
    if (music && music.ready && music.ready()) await music.act({ act: 'play', type: 'playlist', q: s.focusMusic }).catch(() => {});
    modeTimer = timers.setTimeout(() => {
      focusEnd = 0; holdUntil('focus', 6); glow([255, 170, 90], 70);
      if (music && music.ready && music.ready()) music.act({ act: 'pause' }).catch(() => {});
      post(`That's ${mins} minutes of focus, sir. Nice work. Take a five-minute break.`);
      modeTimer = timers.setTimeout(() => { hold = null; post("Break's over, sir. Say focus mode when you're ready to go again."); }, 5 * 60000);
    }, mins * 60000);
    return `Focus mode for ${mins} minutes. Cool white light and ${s.focusMusic} music. I'll tell you when it's time for a break.`;
  }
  async function scene(name) {
    stopMode(); holdUntil(name, 4 * 60);
    if (name === 'gaming') { glow([120, 40, 255], 100); return 'Gaming mode. Purple lights on. Good luck, sir.'; }
    if (name === 'movie') { glow([20, 30, 120], 5, 4000); if (music && music.ready && music.ready()) await music.act({ act: 'pause' }).catch(() => {}); return 'Movie mode. Lights down. Enjoy the film, sir.'; }
    if (name === 'party') {
      const colours = [[255, 0, 80], [255, 120, 0], [255, 230, 0], [0, 255, 120], [0, 160, 255], [160, 0, 255]];
      let i = 0; glow(colours[0], 100, 600);
      partyTimer = timers.setInterval(() => { i = (i + 1) % colours.length; glow(colours[i], 100, 800); }, 2500);
      return "Party mode. Lights are going. Say stop party mode when it's over.";
    }
    if (name === 'home') {
      hold = null; glow([255, 200, 140], 90);
      if (music && music.ready && music.ready()) await music.act({ act: 'resume' }).catch(() => {});
      return `Welcome home, sir. ${s.place ? await weather() : ''}`.trim();
    }
    return null;
  }
  // Living scenes: the room slowly moves through a set of colours, like an aurora or a fireplace. They hold the lights
  // (music doesn't take them over) until you say "normal mode" or "stop the scene". "With music" also starts matching music.
  const LIVING = {
    aurora: { colours: [[0, 255, 170], [0, 200, 255], [120, 60, 255], [40, 255, 120]], every: 9000, fade: 7000, bright: [85], music: 'chill lofi', say: 'Aurora. Greens, teals and violets drifting slowly across the room.' },
    ocean: { colours: [[0, 90, 255], [0, 200, 255], [0, 255, 220], [20, 60, 200]], every: 7000, fade: 6000, bright: [75, 90], music: 'ocean ambient', say: 'Ocean. Blues rolling in like waves.' },
    sunset: { colours: [[255, 90, 20], [255, 40, 90], [200, 40, 180], [255, 140, 40]], every: 10000, fade: 8000, bright: [85], music: 'chill r&b', say: 'Sunset. Orange, pink and purple, slowly.' },
    cyberpunk: { colours: [[255, 0, 170], [0, 230, 255], [150, 0, 255], [0, 255, 200]], every: 4000, fade: 2500, bright: [100], music: 'synthwave', say: 'Cyberpunk. Neon pink and cyan.' },
    fireplace: { colours: [[255, 90, 10], [255, 130, 20], [255, 70, 0], [255, 110, 30]], every: 1300, fade: 900, bright: [60, 80, 70, 75], music: 'cozy jazz', say: 'Fireplace. A warm flicker.' },
    galaxy: { colours: [[60, 0, 255], [140, 0, 255], [0, 40, 200], [200, 0, 180]], every: 8000, fade: 6000, bright: [70, 85], music: 'space ambient', say: 'Galaxy. Deep purples and blues.' },
  };
  let livingName = '';
  async function living(name, withMusic = false) {
    const sc = LIVING[name]; if (!sc) return null;
    stopMode(); holdUntil(name, 6 * 60); livingName = name;
    let i = 0; glow(sc.colours[0], sc.bright[0], 1500);
    partyTimer = timers.setInterval(() => { i++; glow(sc.colours[i % sc.colours.length], sc.bright[i % sc.bright.length], sc.fade); }, sc.every);
    let tail = ' Say "stop the scene" or "next scene" any time.';
    if (withMusic && music && music.ready && music.ready()) { await music.act({ act: 'play', type: 'playlist', q: sc.music }).catch(() => {}); tail = ` Playing ${sc.music} music.${tail}`; }
    return sc.say + tail;
  }
  const livingNames = Object.keys(LIVING);
  // Stock moves on the lights: a quick green or red pulse when an automatic price alert fires, then back to how they were.
  // Not at night, not while a routine or scene holds the lights, and "stop flashing the lights for stocks" turns it off.
  async function stockFlash(up) {
    if (s.stockFlash === false || !lights || !lights.fade || !lights.status) return false;
    const h = now().getHours(); if (h >= 22 || h < 8 || (hold && now().getTime() < hold.until)) return false;
    const was = lights.status(); if (!was.on) return false;
    await lights.fade({ rgb: up ? [0, 255, 90] : [255, 30, 20], brightness: 100, ms: 400, everyMs: 100 }).catch(() => {});
    await new Promise(r => timers.setTimeout(r, 1500));
    await lights.fade({ rgb: was.rgb, brightness: was.brightness, ms: 800, everyMs: 200 }).catch(() => {});
    return true;
  }
  // Sleep timer: the music stops by itself after a while.
  let sleepTimer = null, sleepEnd = 0;
  function sleepIn(mins) {
    timers.clearTimeout(sleepTimer); sleepEnd = now().getTime() + mins * 60000;
    sleepTimer = timers.setTimeout(() => {
      sleepTimer = null; sleepEnd = 0;
      if (music && music.ready && music.ready()) music.act({ act: 'pause' }).catch(() => {});
      post('Sleep timer done. I stopped the music. Good night, sir.');
    }, mins * 60000);
    return `Okay, the music stops in ${mins} minute${mins === 1 ? '' : 's'}.`;
  }
  function normal() { stopMode(); hold = null; glow([255, 255, 255], 100); return 'Back to normal, sir.'; }

  // Called every 20 seconds or so. Runs each step once a day, within a few minutes of its time.
  async function tick() {
    const d = now(), m = d.getHours() * 60 + d.getMinutes(), day = dayOf(d);
    const due = [];
    if (s.wake.on) due.push(['sunrise', toMin(s.wake.time) - SUNRISE_MIN, sunrise], ['wake', toMin(s.wake.time), wakeUp]);
    if (s.night.on) due.push(['night', toMin(s.night.time), windDown], ['out', toMin(s.night.out), lightsOut]);
    for (const [name, at, run] of due) {
      const t = ((at % 1440) + 1440) % 1440;
      if (m >= t && m - t <= 3 && last[name] !== day) { last[name] = day; save(); await run(); }
    }
  }

  function describe() {
    const w = s.wake.on ? `I wake you at ${spoken(s.wake.time)}, with the lights coming up ${SUNRISE_MIN} minutes before.` : 'Wake-up mode is off.';
    const n = s.night.on ? `Night mode starts at ${spoken(s.night.time)}, and lights out is at ${spoken(s.night.out)}.` : 'Night mode is off.';
    return `${w} ${n}`;
  }

  // What you say. Returns { say } or null when it isn't about the routines, weather or news.
  async function handle(text) {
    const t = String(text).toLowerCase().replace(/[^\w\s:'.,-]/g, ' ').replace(/^\s*(hey |ok |okay )?jarvis[\s,]*/, '').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    const city = t.match(/^(?:my city is|i live in|i'?m in|set my city to|change my city to|my location is|weather for|use)\s+([a-z][a-z .,'-]{1,60}?)(?: for the weather)?\.?$/);
    if (city && (!/^use\s/.test(t) || /for the weather$/.test(t))) return { say: await setCity(city[1].replace(/[.,]+$/, '')) };
    const offOn = t.match(/\b(turn off|stop|cancel|disable|no more|don'?t|turn on|enable|start using)\b.*\b(wake ?up|alarm|waking me|night mode|bedtime|wind ?down|routines?)\b/);
    if (offOn && !/\bnow\b/.test(t) && !/^(start|run) /.test(t) && !/\bmorning (routine|brief)/.test(t) && !/\bstart ?-?up\b/.test(t)) {
      const on = /turn on|enable|start using/.test(offOn[1]), which = /wake|alarm/.test(offOn[2]) ? ['wake'] : /routines?/.test(offOn[2]) ? ['wake', 'night'] : ['night'];
      for (const k of which) s[k].on = on;
      save();
      return { say: `${which.map(k => k === 'wake' ? 'Wake-up mode' : 'Night mode').join(' and ')} ${which.length > 1 ? 'are' : 'is'} ${on ? 'on' : 'off'}.` };
    }
    if (/\b(wake me|set (my |an )?alarm|wake ?up (time|at)|set (my )?wake ?up|change (my )?wake ?up|alarm (for|at))\b/.test(t) && /\d/.test(t)) {
      const hm = parseTime(t); if (!hm) return { say: "I didn't catch the time. Say something like: wake me up at 6:30." };
      s.wake = { on: true, time: hm }; save();
      return { say: `Okay, I'll wake you at ${spoken(hm)}. The lights start coming up ${SUNRISE_MIN} minutes before.` };
    }
    if (/\blights out\b.*\b(at|to|for)\b/.test(t) && /\d/.test(t)) {
      const hm = parseTime(t, true); if (!hm) return null;
      s.night.out = hm; s.night.on = true; save(); return { say: `Okay, lights out at ${spoken(hm)}.` };
    }
    if (/\b(night mode|bedtime|bed time|wind ?down)\b.*\b(at|to|for)\b/.test(t) && /\d/.test(t)) {
      const hm = parseTime(t, true); if (!hm) return null;
      s.night.time = hm; s.night.on = true; save(); return { say: `Okay, night mode starts at ${spoken(hm)}.` };
    }
    const tune = t.match(/^(?:set |use |make )?(?:my |the )?(wake ?up|morning|night|bedtime|sleep) (?:song|music|playlist)(?: to| is| as)?\s+(.{2,60})$/);
    if (tune) { const k = /wake|morning/.test(tune[1]) ? 'wakeMusic' : 'nightMusic'; s[k] = /^(my|my own|my main) playlist$/.test(tune[2]) ? 'mine' : tune[2].replace(/\s*playlist$/, '').replace(/^my\s+/, ''); save();
      if (s[k] === 'mine') return { say: `Okay, I'll play your playlist for ${k === 'wakeMusic' ? 'waking up' : 'night mode'}.` }; return { say: `Okay, I'll play ${s[k]} for ${k === 'wakeMusic' ? 'waking up' : 'night mode'}.` }; }
    if (/\b(when (do|will) you wake me|what time (is|'?s) my alarm|what are my routines|my routines|when is (night mode|lights out|my alarm|bedtime))\b/.test(t)) return { say: describe() };
    // Changing the morning brief and the routines' music by voice.
    const sec = Object.keys(SECTIONS).find(k => SECTIONS[k].test(t));
    const briefy = /\b(morning|brief|briefing|routine)\b/.test(t), songy = /\b(song|track|this|that one)\b/.test(t);
    if (sec && !songy && (briefy || t.split(' ').length <= 5) && /\b(skip|drop|leave out|cut|remove|no more|without|don'?t (tell|read|give|say)( me)?|stop (telling|reading|giving)( me)?)\b/.test(t)) { s.brief[sec] = false; save(); return { say: `Okay, I'll leave ${SECTION_NAMES[sec]} out of your morning brief.` }; }
    if (sec && !songy && (briefy || /\bback\b/.test(t)) && /\b(add|include|bring back|put back|turn on|tell me)\b/.test(t)) { s.brief[sec] = true; save(); return { say: `Okay, ${SECTION_NAMES[sec]} is in your morning brief.` }; }
    if (/\b(no|stop|don'?t (play|start)|without|turn off)( the)? music (in the morning|when i say good ?morning)\b|\bmorning music off\b/.test(t)) { s.morning.music = false; save(); return { say: "Okay, no music in the morning. Just the lights and the brief." }; }
    if (/\b(play|start|turn on)( the)? music in the morning\b|\bmorning music on\b/.test(t)) { s.morning.music = true; save(); return { say: 'Okay, music starts with your morning brief again.' }; }
    if (/\b(don'?t|stop|never) (start|run|do)(ing)? (the |my )?morning (routine|brief(ing)?) (by itself|on (its|your) own|automatically)\b/.test(t)) { s.morning.auto = false; save(); return { say: 'Okay, the morning routine only runs when you say "good morning".' }; }
    if (/\b(start|run|do) (the |my )?morning (routine|brief(ing)?) (by itself|on (its|your) own|automatically|when i sit down)\b/.test(t)) { s.morning.auto = true; save(); return { say: 'Okay, the morning routine runs by itself the first time you sit down in the morning.' }; }
    if (/\b(no|stop|without|turn off)( the)? music (at night|when i say good ?night)\b|\bnight music off\b/.test(t)) { s.nightMusicOn = false; save(); return { say: 'Okay, "good night" just dims the lights, no music.' }; }
    if (/\b(play|start|turn on)( the)? music at night\b|\bnight music on\b/.test(t)) { s.nightMusicOn = true; save(); return { say: 'Okay, "good night" plays quiet music again.' }; }
    const off = t.match(/\b(?:turn (?:everything|it all|the lights) off|lights off|everything off) (?:after|in) (\d{1,3}) ?min(?:ute)?s? (?:at night|when i say good ?night)\b/);
    if (off) { s.sleepMins = Math.max(1, Math.min(180, +off[1])); save(); return { say: `Okay, after "good night" everything turns off in ${s.sleepMins} minutes.` }; }
    if (/\b(what'?s in|what is in|tell me about|change) (my |the )?morning (brief(ing)?|routine)\b|^(my )?morning (brief(ing)?|routine)( settings)?$/.test(t)) return { say: describeBrief() };
    if (/^(start |run |do |begin |test )?(the )?wake ?up (mode|routine)( now)?$|^wake me up now$/.test(t)) { await sunrise(1); return { say: await wakeUp() }; }
    const fm = t.match(/^(?:start |turn on |begin )?(?:focus|study|work|lock in)(?: mode)?(?: for)?(?: (\d{1,3}|an?|half an?) ?(minutes?|mins?|hours?))?(?: now)?$|^(?:help me |let'?s |i need to |time to )(?:focus|study|lock in)(?: for (\d{1,3}|an?) ?(minutes?|mins?|hours?))?$/);
    if (fm) {
      const n = fm[1] || fm[3], unit = fm[2] || fm[4] || 'min';
      let mins = !n ? 25 : /^half/.test(n) ? 30 : /^an?$/.test(n) ? (/hour/.test(unit) ? 60 : 1) : +n * (/hour/.test(unit) ? 60 : 1);
      mins = Math.max(1, Math.min(240, mins));
      return { say: await focus(mins) };
    }
    if (/^(how (long|much time) (is )?left|time left)( on (my |the )?focus)?$/.test(t) && focusEnd) return { say: `${Math.max(1, Math.round((focusEnd - now().getTime()) / 60000))} minutes of focus left, sir.` };
    const sl = t.match(/^(?:set (?:a |the )?|start (?:a |the )?)?sleep timer(?: for)?(?: (\d{1,3}|an?|half an?) ?(minutes?|mins?|hours?))?$|^(?:stop|turn off|pause|end) (?:the |my )?(?:music|song|spotify) in (\d{1,3}|an?|half an?) ?(minutes?|mins?|hours?)$/);
    if (sl) {
      const n = sl[1] || sl[3], unit = sl[2] || sl[4] || 'min';
      const mins = Math.max(1, Math.min(240, !n ? 30 : /^half/.test(n) ? 30 : /^an?$/.test(n) ? (/hour/.test(unit) ? 60 : 1) : +n * (/hour/.test(unit) ? 60 : 1)));
      return { say: sleepIn(mins) };
    }
    if (/^(cancel|stop|turn off|clear)( the| my)? sleep timer$/.test(t)) { const had = !!sleepTimer; timers.clearTimeout(sleepTimer); sleepTimer = null; sleepEnd = 0; return { say: had ? 'Sleep timer cancelled.' : "There's no sleep timer on." }; }
    if (/^(how long|how much time)( is)? left on( the| my)? sleep timer$/.test(t)) return { say: sleepEnd ? `The music stops in ${Math.max(1, Math.round((sleepEnd - now().getTime()) / 60000))} minutes.` : "There's no sleep timer on." };
    const sc = t.match(/^(?:start |turn on |begin |go to |switch to )?(gaming|game|movie|film|party) (mode|time)( now)?$|^(i'?m home|i'?m back home|welcome me home)$|^(let'?s party|movie night|time to game)$/);
    if (sc) return { say: await scene(sc[4] ? 'home' : /party/.test(sc[1] || sc[5]) ? 'party' : /movie|film/.test(sc[1] || sc[5]) ? 'movie' : 'gaming') };
    { const lv = t.match(/^(?:start |turn on |set |put on |switch to |go to |make it |make (?:my |the )?room (?:look )?like )?(?:an? |the )?(aurora|northern lights|ocean|sea|waves|sunset|cyberpunk|neon|fireplace|fire|cozy fire|galaxy|space)(?: lights| mode| scene| vibes?| room| theme)?( with music| and music| vibes?)?$/);
      if (lv) { const key = { 'northern lights': 'aurora', sea: 'ocean', waves: 'ocean', neon: 'cyberpunk', fire: 'fireplace', 'cozy fire': 'fireplace', space: 'galaxy' }[lv[1]] || lv[1]; return { say: await living(key, !!lv[2]) }; } }
    if (/^(next|another|different|change the) scene$|^(surprise me|random scene|make my room (look )?(cool|cooler|sick|fire)|room scenes?)$/.test(t)) {
      const pick = /^next|another|different|change/.test(t) && livingName ? livingNames[(livingNames.indexOf(livingName) + 1) % livingNames.length] : livingNames.filter(n => n !== livingName)[Math.floor(Math.random() * (livingNames.length - 1))];
      return { say: await living(pick) };
    }
    if (/^(turn off|stop|disable|no more|don'?t do) (the |my )?(startup|start ?up|start-up) (routine|thing)?$/.test(t)) { s.startup.on = false; save(); return { say: 'Okay, no startup routine. Say "turn on the startup routine" to bring it back.' }; }
    if (/^(turn on|start using|enable|bring back) (the |my )?(startup|start ?up|start-up) (routine|thing)?$/.test(t)) { s.startup.on = true; save(); return { say: "Okay. When you start Jarvis or sit back down after an hour, the lights come up, your playlist starts, and I tell you what matters today." }; }
    if (/^(no|skip the|don'?t (play|start) the) music (on|at|when i) (startup|start ?up|sit down)$|^(startup|start ?up) without music$/.test(t)) { s.startup.music = false; save(); return { say: "Okay, the startup routine won't start music." }; }
    if (/^(play|start) (my )?(playlist|music) (on|at|when i) (startup|start ?up|sit down)$/.test(t)) { s.startup.music = true; save(); return { say: 'Okay, your playlist starts with the startup routine.' }; }
    if (/^(run|start|do|test) (the |my )?(startup|start ?up|start-up)( routine)?$/.test(t)) return { say: (await startup({})).say };
    if (/^(what|which) scenes?( do you have| can you do)?$|^list (the |your )?scenes$/.test(t)) return { say: `Room scenes: aurora, ocean, sunset, cyberpunk, fireplace and galaxy. Say "aurora with music" to add matching music, "next scene" to change, and "stop the scene" to stop.` };
    if (/^(stop|turn off|no more) (flashing|pulsing) (the )?lights (for|with|on) (stocks?|price alerts?)$/.test(t)) { s.stockFlash = false; save(); return { say: "Okay, price alerts won't flash the lights anymore." }; }
    if (/^(flash|pulse) (the )?lights (for|with|on) (stocks?|price alerts?)$/.test(t)) { s.stockFlash = true; save(); return { say: 'Okay, the lights pulse green when a stock jumps and red when it drops, for a second, then go back.' }; }
    if (/^(stop|end|turn off) (the )?(scene|room scene|aurora|ocean|sunset|cyberpunk|fireplace|galaxy)( mode| lights)?$/.test(t)) return { say: normal() };
    if (/^(normal mode|stop (focus|focusing|studying|party|gaming|movie) mode|stop (focusing|studying)|end (the )?(focus|party|movie|gaming)( mode)?|(party|movie|focus)'?s over|mode off|exit .* mode)$/.test(t)) return { say: normal() };
    if (/^(set |use |make )?(my |the )?(focus|study) (song|music|playlist)/.test(t)) { const m2 = t.match(/(?:to|is|as)\s+(.{2,60})$/); if (m2) { s.focusMusic = m2[1].replace(/\s*playlist$/, '').replace(/^my\s+/, ''); save(); return { say: `Okay, I'll play ${s.focusMusic} for focus mode.` }; } }
    if (/^(start |turn on |begin |run )?(the )?(night mode|bedtime mode|wind ?down mode|wind ?down)( now)?$/.test(t)) return { say: await windDown() };
    if (/^(lights out( now)?)( jarvis)?( sir)?$/.test(t)) return { say: await lightsOut() };
    if (/^(good ?night|night night|nighty night|i'?m going to (sleep|bed)|time (for|to go to) bed)( jarvis)?( sir)?$/.test(t)) return { say: await goodNight() };
    if (/^(good ?morning|morning)( jarvis)?( sir)?$/.test(t)) return { say: await goodMorning() };
    if (/^(full|long|whole) briefing$|\bfull brief(ing)?\b/.test(t)) return { say: await briefing() };
    if (/\b(morning )?briefing\b|\bbrief me\b|\bmorning brief\b/.test(t)) return { say: await morningBrief() };
    if (/\b(weather|forecast|temperature outside|how (cold|hot|warm) is it|is it (cold|hot|raining|snowing)|do i need a (jacket|coat|umbrella))\b/.test(t)) return { say: await weather() };
    if (/\bnews\b/.test(t)) return { say: await news() };
    return null;
  }

  return {
    handle, tick, briefing, morningBrief, goodMorning, goodNight, morningDue, startup, startupDue, weather, weatherData, describe,
    setWaiting(fn) { waitingFn = fn; },
    latest: () => latest,
    // While a routine has the lights (sunrise, night), the music doesn't take them over.
    holdsLights: () => !!(hold && now().getTime() < hold.until),
    stockFlash, living, scene: () => livingName,
    release() { hold = null; },
    settings: () => structuredClone(s),
  };
}
