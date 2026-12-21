import fs from 'node:fs';
// Room lights: turns what you say or type ("make my room blue", "lights off", "dim the lights")
// into a command for the Keepsmile helper (lights/keepsmile.py), which talks to the lights over Bluetooth.
import { spawn } from 'node:child_process';
import path from 'node:path';

export const LIGHT_WORDS = /\b(lights?|lamp|leds?|led strip|room|brighter|brighten|dimmer|brightness|brightest|dimmest)\b/i;

const COLORS = {
  red: [255, 0, 0], orange: [255, 100, 0], yellow: [255, 200, 0], gold: [255, 170, 0],
  green: [0, 255, 0], lime: [150, 255, 0], teal: [0, 200, 150], cyan: [0, 255, 255], aqua: [0, 255, 255],
  blue: [0, 0, 255], 'light blue': [80, 170, 255], 'sky blue': [80, 170, 255], 'dark blue': [0, 0, 160], navy: [0, 0, 120],
  purple: [140, 0, 255], violet: [160, 60, 255], magenta: [255, 0, 255], pink: [255, 60, 150], 'hot pink': [255, 20, 120],
  white: [255, 255, 255], warm: [255, 140, 40], 'warm white': [255, 160, 60], cozy: [255, 120, 30],
};
const EFFECTS = [[/\b(rainbow|party|disco|colorful|colourful|all the colou?rs)\b/i, 'rainbow'],
  [/\b(fade|fading|smooth|chill mode)\b/i, 'fade'], [/\b(flash|flashing|strobe|blink)\b/i, 'flash']];

// Returns { change, say } for a light request, or null when the words are not about the lights.
export function parseLights(text, now = { on: true, rgb: [255, 255, 255], brightness: 100 }) {
  const t = ` ${String(text).toLowerCase()} `;
  if (!LIGHT_WORDS.test(t)) return null;
  const next = { ...now, effect: null };
  let what = [];
  if (/\b(off|out)\b/.test(t) && !/\bon\b/.test(t)) return { change: { on: false }, state: { ...now, on: false }, say: 'Lights off.' };
  if (/\bon\b/.test(t)) { next.on = true; what.push('on'); }
  const name = Object.keys(COLORS).sort((a, b) => b.length - a.length).find(c => new RegExp(`\\b${c}\\b`).test(t));
  if (name) { next.rgb = COLORS[name]; next.on = true; what.push(name); }
  const fx = EFFECTS.find(([re]) => re.test(t));
  if (fx) { next.effect = fx[1]; next.on = true; what.push(fx[1] + ' mode'); }
  const n = t.match(/(\d{1,3})\s*(%|percent)/);
  if (n) next.brightness = Math.max(1, Math.min(100, +n[1]));
  else if (/\b(half|halfway)\b/.test(t)) next.brightness = 50;
  else if (/\b(min|minimum|lowest|dimmest|all the way down)\b/.test(t)) next.brightness = 5;
  else if (/\b(full|max|maximum|brightest|all the way up)\b/.test(t)) next.brightness = 100;
  // "Brighten my lights", "make the lights bright", "light up the room": all the way up.
  else if (/\bbrighten\b|\bbright\b|\blight (up|it up)\b/.test(t)) next.brightness = 100;
  else if (/\b(brighter|more light|turn (it|them) up|brightness up)\b/.test(t)) next.brightness = Math.min(100, (now.brightness || 100) + 25);
  else if (/\b(dimmer|darker|dim|turn (it|them) down|brightness down|lower)\b/.test(t)) next.brightness = Math.max(5, (now.brightness || 100) - 25);
  else if (/\b(low|soft|night ?light)\b/.test(t)) next.brightness = 20;
  if (next.brightness !== now.brightness) { next.on = true; what.push(`at ${next.brightness} percent`); }
  const asked = /\b(brighter|brighten|bright|more light|turn (it|them) up|brightness up|full|max|maximum|brightest)\b/.test(t) ? 'up'
    : /\b(dimmer|darker|dim|turn (it|them) down|brightness down|min|minimum|lowest|dimmest)\b/.test(t) ? 'down' : null;
  // Already at the top or bottom by my count: send it anyway, since the lights may have been changed from the phone app.
  if (!what.length && asked) {
    next.on = true;
    const st = { on: true, rgb: next.rgb, brightness: next.brightness };
    return { change: { ...st, effect: null }, state: st, say: asked === 'up' ? 'Done. Your lights are as bright as they go.' : 'Done. Your lights are as dim as they go.' };
  }
  if (!what.length) return { change: null, say: 'I can turn your lights on or off, change the color, or make them brighter or dimmer. Try "make my room blue".' };
  return { change: { on: next.on, rgb: next.rgb, brightness: next.brightness, effect: next.effect }, state: { on: next.on, rgb: next.rgb, brightness: next.brightness },
    say: name || fx ? `Done. Your lights are ${what.filter(w => w !== 'on').join(', ')}.` : `Done. Lights ${what.join(', ')}.` };
}

// "scan for Bluetooth", "find my mirror": look for nearby Bluetooth devices. Only looks, connects to nothing.
export const SCAN_WORDS = /\b(scan|search)\b.*\b(bluetooth|devices?|mirror|lights?|lamps?|projectors?)\b|\blook\b.*\b(bluetooth|devices?|mirror)\b|\bfind\b.*\b(new |other |my )?(lamp|projector)s?\b|\b(find|where'?s|wheres)\b.*\b(my )?mirror\b|\bbluetooth\b.*\b(scan|devices?|nearby|around|see)\b|\bwhat bluetooth\b/i;

// Your star projector (a Rossetta RS-KLD10 shows up as RS-KLD10-APP).
// "Connect to my light again", "reconnect the lights", "my lights aren't working": drop the old Bluetooth link and find the light now.
export const RECONNECT_WORDS = /\b(re-?connect|connect( back)?( to)?|pair)\b.*\b(lights?|lamps?|led|leds|bulbs?|strip)\b|\b(lights?|lamps?|leds?)\b.*\b(aren'?t|are not|isn'?t|is not|won'?t|not|stopped)\b.*\b(working|responding|connect(ed|ing)?|listening|changing)\b|\blights? (disconnected|dropped|lost)\b/i;
export const PROBE_WORDS = /\b(check|connect|set ?up|add|hook up)\b.*\b(projector|star ?light|galaxy ?light)\b/i;
// "Projector test 3": try light language 3 on it. "Test 3 worked": use it from now on.
export const PROJECTOR_TRY = /\bprojector test (\d{1,2})\b/i;
export const PROJECTOR_PICK = /\b(?:it was |use |uses |pick |picked )?(?:test|number) (\d{1,2})\b.*\b(work(?:ed|s)?|it was|right|one)\b|\b(?:it was|use|projector uses) (?:test |number )?(\d{1,2})\b/i;
export const PROJECTOR_NONE = /\bnone of (them|the tests)\b.*\b(work|worked|changed)\b|\bnothing (worked|changed)\b/i;
export const PROJECTOR_WORDS = /\b(projector|star ?light|galaxy ?light)\b/i;
export function describeServices(services = []) {
  return services.map(s => `${s.uuid}: ` + (s.chars || []).map(c => `${c.uuid} (${(c.props || []).join(', ')})`).join('; ')).join('\n');
}

function closeness(rssi) {
  if (rssi == null) return 'signal unknown';
  if (rssi >= -60) return 'very close';
  if (rssi >= -75) return 'close';
  if (rssi >= -85) return 'a bit far';
  return 'far away';
}

// Turns the helper's list into plain words, strongest signal first.
export function describeScan(devices = []) {
  if (!devices.length) return "I didn't find any Bluetooth devices nearby. Make sure Bluetooth is on, then ask me to scan again.";
  const top = devices.slice(0, 8).map((d, i) => {
    const who = d.name ? `${d.name}` : `a device with no name, address ending in ${String(d.address).slice(-5)}`;
    return `${i + 1}. ${who}, ${closeness(d.rssi)}${d.keepsmile ? ', that is your Keepsmile lights' : d.projector ? ', that looks like your star projector' : ''}.`;
  });
  const more = devices.length > 8 ? ` Plus ${devices.length - 8} more that are farther away.` : '';
  return `I found ${devices.length} Bluetooth ${devices.length === 1 ? 'device' : 'devices'} nearby. Closest first: ${top.join(' ')}${more} I only looked. I didn't connect to anything.`;
}

export const PLAIN_ERRORS = {
  no_python: "I can't control your lights yet, because Python isn't set up on this computer.",
  bleak_missing: "I can't control your lights yet. The Bluetooth helper isn't installed. In the black window, type: py -m pip install bleak",
  unknown_kind: "Your projector doesn't use any light commands I know yet. Say: check my projector, so I can look inside it.",
  not_found: "I couldn't find your lights. Make sure they're plugged in and Bluetooth is on. Close the Keepsmile app on your phone too, because the lights only talk to one device at a time.",
  failed: "I found your lights but couldn't change them. Try again in a few seconds.",
  timeout: "Your lights took too long to answer. Try again in a few seconds.",
};

// Runs the Python helper once and keeps it open, so the Bluetooth connection stays up between commands.
export function lightController({ root, env = process.env, spawnFn = spawn, stepMs = Number(env.LIGHTS_STEP_MS || 90), sleep = ms => new Promise(r => setTimeout(r, ms)), projectorFile = path.join(root, 'data', 'projector.json') }) {
  // Once a check shows the projector speaks a light language Jarvis knows, it follows the room lights and the music too.
  let projector = null;
  try { projector = JSON.parse(fs.readFileSync(projectorFile, 'utf8')); } catch { projector = null; }
  let proc = null, buf = '', waiting = [], state = { on: true, rgb: [255, 255, 255], brightness: 100 };
  let musicBefore = null, target = null, fading = false, idleBefore = null, manualAt = 0, musicAt = 0;
  // Moves most of the way at once, then settles gently. (A slow start stalled when a new lyric line cut in every couple of seconds.)
  const ease = x => 1 - Math.pow(1 - x, 3);
  const script = path.join(root, 'lights', 'keepsmile.py');
  const candidates = env.LIGHTS_PYTHON ? [[env.LIGHTS_PYTHON, []]]
    : process.platform === 'win32' ? [['py', ['-3']], ['python', []]] : [['python3', []], ['python', []]];
  let tried = 0;

  function start() {
    const [cmd, pre] = candidates[tried];
    proc = spawnFn(cmd, [...pre, script], { env: { ...env, PYTHONUNBUFFERED: '1' }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const me = proc;
    me.stdin.on('error', () => {}); // a helper that never started: handled below
    me.on('error', e => {
      me.failed = true;
      if (proc === me) proc = null;
      if (e.code === 'ENOENT' && tried < candidates.length - 1) { // try the next way of starting Python
        tried++; start(); for (const w of waiting) proc.stdin.write(w.line); return;
      }
      finishAll({ ok: false, error: e.code === 'ENOENT' ? 'no_python' : 'failed' });
    });
    me.on('exit', () => { if (me.failed) return; if (proc === me) proc = null; finishAll({ ok: false, error: 'failed' }); });
    proc.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let reply; try { reply = JSON.parse(line); } catch { continue; }
        const w = waiting.shift(); if (w) { clearTimeout(w.timer); w.resolve(reply); }
      }
    });
  }
  function finishAll(reply) { for (const w of waiting.splice(0)) { clearTimeout(w.timer); w.resolve(reply); } }

  let lastResult = null; // how the last command went, for the self-check
  function send(change) {
    const r0 = send0(change); r0.then(r => { if (!change.scan && !change.probe && !change.try) lastResult = { ok: !!r.ok, error: r.error || null, at: Date.now() }; }); return r0;
  }
  function send0(change) {
    if (projector && !change.target && !change.scan && !change.probe && !change.try) change = { ...change, target: 'all' };
    if (projector && projector.proto && ['all', 'projector'].includes(change.target)) change = { ...change, proto: projector.proto };
    return new Promise(resolve => {
      if (!proc) start();
      const line = JSON.stringify(change) + '\n';
      const timer = setTimeout(() => { waiting = waiting.filter(x => x.resolve !== resolve); resolve({ ok: false, error: 'timeout' }); }, 30000);
      waiting.push({ resolve, timer, line });
      try { proc.stdin.write(line); } catch { /* the error handler answers */ }
    });
  }

  let gen = 0; // a newer fade, or you changing the lights yourself, stops the one running
  return {
    async handle(text) {
      gen++; idleBefore = null; manualAt = Date.now(); // you changed the lights yourself, so waking up won't undo it
      if (SCAN_WORDS.test(String(text))) {
        const r = await send({ scan: true });
        if (r.ok) return { ok: true, say: describeScan(r.devices), devices: r.devices };
        return { ok: false, error: r.error, say: r.error === 'failed' ? "I couldn't scan for Bluetooth. Make sure Bluetooth is turned on, then try again." : (PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed).replace('control your lights', 'scan for Bluetooth') };
      }
      if (RECONNECT_WORDS.test(String(text)) && !/\b(projector|star ?light|galaxy ?light|mirror)\b/i.test(String(text))) {
        const r = await send({ reconnect: true });
        if (r.ok) return { ok: true, say: `Reconnected to your lights${r.device ? ` (${r.device})` : ''}. They should work again.` };
        return { ok: false, error: r.error, say: PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed };
      }
      const tryN = PROJECTOR_TRY.exec(String(text));
      if (tryN) {
        const r = await send({ try: Number(tryN[1]) });
        if (!r.ok) return { ok: false, error: r.error, say: r.error === 'not_found' ? "I couldn't find your projector. Make sure it's plugged in, and close its app on your phone." : (PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed) };
        return { ok: true, say: r.skipped ? '' : `Test ${r.n}.`, test: { n: r.n, total: r.total, name: r.name, skipped: !!r.skipped, heard: r.heard || [] } };
      }
      if (/\bprojector\b|\btest\b/i.test(String(text)) && PROJECTOR_NONE.test(String(text))) {
        return { ok: true, say: "Okay. Then your projector uses its own light language. Run: check my projector, once more, and send what it shows to Claude, together with the words: none of the tests worked." };
      }
      const pick = /\btest|number|projector\b/i.test(String(text)) && !PROBE_WORDS.test(String(text)) ? PROJECTOR_PICK.exec(String(text)) : null;
      if (pick && Number(pick[1] || pick[3]) >= 1) {
        const n = Number(pick[1] || pick[3]);
        const keep = { name: (projector && projector.name) || 'RS-KLD10-APP', proto: n, family: `test ${n}`, at: Date.now() };
        const r = await send({ on: true, rgb: [170, 0, 255], brightness: 100, target: 'projector', proto: n });
        if (!r.ok) return { ok: false, error: r.error, say: r.error === 'not_found' ? "I couldn't find your projector. Make sure it's plugged in, and close its app on your phone." : (PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed) };
        projector = keep;
        try { fs.mkdirSync(path.dirname(projectorFile), { recursive: true }); fs.writeFileSync(projectorFile, JSON.stringify(projector)); } catch {}
        return { ok: true, say: `Got it, your projector speaks test ${n}. I just made it purple. From now on it follows your room lights and the music, and you can say things like: projector blue, or projector off.` };
      }
      if (PROBE_WORDS.test(String(text))) {
        const r = await send({ probe: true, test: true });
        if (!r.ok) return { ok: false, error: r.error, say: r.error === 'not_found' ? "I couldn't find your projector. Make sure it's plugged in and turned on, and close its app on your phone, because it only talks to one device at a time." : (PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed) };
        if (r.family) {
          projector = { name: r.device, family: r.family, at: Date.now() };
          try { fs.mkdirSync(path.dirname(projectorFile), { recursive: true }); fs.writeFileSync(projectorFile, JSON.stringify(projector)); } catch {}
          return { ok: true, say: `I connected to ${r.device}, and it speaks a light language I know. I just flashed it red, then blue, then white. If it changed, it now follows your room lights and the music. You can also say things like: make the projector purple, or projector off.` };
        }
        return { ok: true, say: `I connected to ${r.device}, but it doesn't use any light commands I know yet. I put its details below. Send them to Claude so the right commands can be added.`, details: `${r.device}\n${describeServices(r.services)}` };
      }
      if (PROJECTOR_WORDS.test(String(text))) {
        const p = parseLights(String(text).replace(PROJECTOR_WORDS, 'lights'), state);
        if (!p || !p.change) return p ? { ok: true, say: p.say } : null;
        const r = await send({ ...p.change, target: 'projector' });
        if (r.ok) return { ok: true, say: p.say.replace(/your lights are/gi, 'your projector is').replace(/\blights\b/gi, 'projector') };
        return { ok: false, error: r.error, say: r.error === 'not_found' ? "I couldn't find your projector. Make sure it's plugged in, and close its app on your phone." : (PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed) };
      }
      if (/\bmirror\b/i.test(String(text))) return { ok: false, say: "I can't change your mirror yet. Turn its lights on and ask me to scan for Bluetooth, so we can see if your computer can talk to it." };
      const p = parseLights(text, state);
      if (!p) return null;
      if (!p.change) return { ok: true, say: p.say };
      // A new colour or brightness glides in over about half a second instead of cutting (on and off stay instant).
      if (state.on && p.change.on !== false && !p.change.effect && Array.isArray(p.change.rgb) && !/^0$/.test(env.LIGHTS_GLIDE_MS || '')) {
        const f = await this.fade({ rgb: p.change.rgb, brightness: p.change.brightness, ms: Number(env.LIGHTS_GLIDE_MS || 600), everyMs: 120 });
        if (f.ok !== false) { state = p.state; return { ok: true, say: p.say }; }
      }
      const r = await send(p.change);
      if (r.ok) { state = p.state; return { ok: true, say: p.say }; }
      return { ok: false, error: r.error, say: PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed };
    },
    // Music sync: the page sends the song's colour and a brightness that moves with the lyrics.
    // Changes fade smoothly in small steps instead of cutting. A newer request takes over from wherever the fade is.
    async music({ rgb, brightness, fadeMs = 900 }) {
      gen++; musicAt = Date.now(); // the music takes over: any slow fade (time-of-day, routines) stops at once instead of fighting it
      if (!musicBefore) musicBefore = { ...state };
      target = { rgb, brightness, fadeMs };
      if (fading) return { ok: true, queued: true };
      fading = true;
      let r = { ok: true };
      try {
        while (target) {
          const t = target; target = null;
          const from = { rgb: [...state.rgb], brightness: state.brightness };
          if (!state.on) { const r0 = await send({ on: true }); if (r0.ok) state = { ...state, on: true }; } // only switch on once, not every step
          const steps = Math.max(1, Math.round(t.fadeMs / stepMs));
          for (let k = 1; k <= steps && !target; k++) {
            const f = ease(k / steps), began = Date.now();
            const c = { rgb: from.rgb.map((v, i) => Math.round(v + (t.rgb[i] - v) * f)), brightness: Math.round(from.brightness + (t.brightness - from.brightness) * f) };
            r = await send({ rgb: c.rgb, brightness: c.brightness, effect: null }); // colour only: re-sending "on" each step made the lights flick
            if (!r.ok) { target = null; break; }
            state = { on: true, ...c };
            if (k < steps) await sleep(Math.max(0, stepMs - (Date.now() - began)));
          }
        }
      } finally { fading = false; }
      if (!r.ok) console.log(`Lights: couldn't follow the music (${r.error}). ${PLAIN_ERRORS[r.error] || ''}`);
      return r.ok ? { ok: true } : { ok: false, error: r.error, say: PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed };
    },
    // Back to how the lights were before the music took over, with a slow fade.
    async musicStop() {
      if (!musicBefore) return { ok: true };
      const b = musicBefore;
      const r = await this.music({ rgb: b.rgb, brightness: b.brightness, fadeMs: 1500 });
      musicBefore = null;
      if (b.on === false) { const off = await send({ on: false }); if (off.ok) state = { ...state, on: false }; }
      return { ok: r.ok !== false };
    },
    // A slow fade for the wake-up and night routines: minutes long, one small step every few seconds.
    // Turns the light on first if it was off (starting dim), and can end with it off.
    async fade({ rgb, brightness, ms = 60000, everyMs = 3000, off = false, startRgb = null, startBrightness = null }) {
      const me = ++gen;
      musicBefore = null;
      if (!state.on) {
        const r0 = await send({ on: true, rgb: startRgb || rgb, brightness: startBrightness || 1, effect: null });
        if (!r0.ok) return { ok: false, error: r0.error, say: PLAIN_ERRORS[r0.error] || PLAIN_ERRORS.failed };
        state = { on: true, rgb: startRgb || rgb, brightness: startBrightness || 1 };
      }
      const from = { rgb: [...state.rgb], brightness: state.brightness };
      const steps = Math.max(1, Math.round(ms / everyMs));
      for (let k = 1; k <= steps; k++) {
        if (me !== gen) return { ok: true, stopped: true };
        const f = k / steps;
        const c = { rgb: from.rgb.map((v, i) => Math.round(v + (rgb[i] - v) * f)), brightness: Math.max(1, Math.round(from.brightness + (brightness - from.brightness) * f)) };
        const r = await send({ rgb: c.rgb, brightness: c.brightness, effect: null });
        if (!r.ok) return { ok: false, error: r.error, say: PLAIN_ERRORS[r.error] || PLAIN_ERRORS.failed };
        state = { on: true, ...c };
        if (k < steps) await sleep(everyMs);
      }
      if (off && me === gen) { const r = await send({ on: false }); if (r.ok) state = { ...state, on: false }; }
      return { ok: true };
    },
    // Inactive mode: dim the room while you're away, and put it back the way it was when you clap.
    // What the lights are doing, for the time-of-day lighting: it leaves them alone while music drives them,
    // while the room is dimmed for being away, and for 2 hours after you set them yourself.
    health: () => lastResult,
    status: () => ({ on: state.on, rgb: [...state.rgb], brightness: state.brightness, music: !!musicBefore, musicAt, idle: !!idleBefore, manualAt }),
    async idle(on, { clap = false } = {}) {
      if (on) {
        if (idleBefore || !state.on) return { ok: true }; // already dim, or the lights are off
        idleBefore = { ...state };
        // Away from the PC: down to a soft 40%, not dark, since you're often still in the room. AWAY_DIM in .env changes it.
        const r = await this.fade({ rgb: state.rgb, brightness: Math.min(Math.max(1, Math.min(100, Number(env.AWAY_DIM) || 40)), state.brightness), ms: 4000, everyMs: 500 });
        return { ok: r.ok !== false };
      }
      // Waking up: back to how they were. If Jarvis restarted while you were away it can't know that, so lights
      // left at the dim "away" level come back bright. A clap counts as you choosing, so the time-of-day lighting
      // leaves them alone for a while afterwards.
      let b = idleBefore; idleBefore = null;
      if (!b) { if (!(state.on && state.brightness <= Math.max(8, Number(env.AWAY_DIM) || 40))) return { ok: true }; b = { rgb: state.rgb, brightness: 100 }; }
      if (clap) manualAt = Date.now();
      let r = await this.fade({ rgb: b.rgb, brightness: b.brightness, ms: 1200, everyMs: 300 });
      if (r.ok === false) { await sleep(400); r = await send({ on: true, rgb: b.rgb, brightness: b.brightness, effect: null }); if (r.ok) state = { on: true, rgb: [...b.rgb], brightness: b.brightness }; } // Bluetooth hiccup: one more try, straight to the end
      return { ok: r.ok !== false };
    },
    stop() { if (proc) proc.kill(); },
  };
}
