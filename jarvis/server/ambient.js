// The room changes with the day: bright and cool in the morning, clear in the afternoon, warm in the evening,
// a bright violet-blue at night and a warm amber at half brightness late at night. It only touches the lights while you're at your PC, never
// while music or a video drives them, never while the room is dimmed because you're away, and not for 2 hours
// after you set the lights yourself. "Ambient lights off" turns it off (AMBIENT=off in .env turns it off for good).
// When you come back to your PC after a while, Jarvis welcomes you: the room fades to the scene for the time of day
// and Jarvis tells you the time and anything waiting for you.
import fs from 'node:fs';
import path from 'node:path';

export const SCENES = [
  { from: 0, to: 6, name: 'late night', rgb: [255, 110, 50], brightness: 50 },
  { from: 6, to: 11, name: 'morning', rgb: [200, 225, 255], brightness: 100 },
  { from: 11, to: 17, name: 'afternoon', rgb: [150, 210, 255], brightness: 100 },
  { from: 17, to: 21, name: 'evening', rgb: [255, 150, 60], brightness: 95 },
  { from: 21, to: 24, name: 'night', rgb: [130, 100, 255], brightness: 80 },
];
export const sceneFor = hour => SCENES.find(s => hour >= s.from && hour < s.to) || SCENES[0];

export function ambient({ root, lights = null, env = process.env, now = () => Date.now(), hourOf = t => new Date(t).getHours(), extras = async () => [] } = {}) {
  const file = path.join(root, 'data', 'ambient.json');
  let data = { on: true, last: '' };
  try { data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const save = () => { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); } catch {} };
  const off = () => /^off$/i.test(env.AMBIENT || '') || !data.on;
  let seenAt = 0, musicPlayingAt = 0;

  function free() {
    if (!lights || !lights.status || off()) return false;
    const st = lights.status(), t = now();
    // Hands off while music plays or was playing in the last 10 minutes (a pause, the gap between songs), so it never fights the music.
    return st.on && !st.music && !st.idle && t - (st.manualAt || 0) >= 2 * 3600000 && t - (st.musicAt || 0) >= 10 * 60000 && t - musicPlayingAt >= 10 * 60000;
  }
  async function apply(sc, ms = 60000) {
    data.last = `${sc.name}:${sc.brightness}`; save(); // with the brightness, so a brighter version after an update is applied too
    return lights.fade({ rgb: sc.rgb, brightness: sc.brightness, ms, everyMs: Math.max(250, Math.round(ms / 20)) });
  }

  return {
    // Every few minutes: move to the scene for this time of day, slowly, if it changed.
    async tick() {
      if (!free() || now() - seenAt > 15 * 60000) return null;
      const sc = sceneFor(hourOf(now()));
      if (`${sc.name}:${sc.brightness}` === data.last) return null;
      await apply(sc);
      return sc.name;
    },
    // The Jarvis page says you're at your PC. Returns how long you were away.
    seen({ music = false } = {}) { const t = now(), away = seenAt ? t - seenAt : 0; seenAt = t; if (music) musicPlayingAt = t; return away; },
    set(on) {
      data.on = !!on; if (on) data.last = ''; save();
      return { say: on ? "Okay, your room's lighting will follow the time of day: cool in the morning, warm in the evening, and dim late at night. It leaves the lights alone while music plays, and for 2 hours after you change them yourself." : "Okay, I'll leave your lights as they are." };
    },
    on: () => !off(),
    // You're back after a while: the room comes up to the scene for now, and Jarvis says hello.
    async welcome(awayMs = 0) {
      const t = now(), h = hourOf(t), sc = sceneFor(h);
      if (free()) await apply(sc, 4000).catch(() => {});
      const part = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : h < 22 ? 'Good evening' : 'Welcome back';
      const time = new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      let more = []; try { more = (await extras()).filter(Boolean).slice(0, 3); } catch {}
      return { say: `${part}, sir. It's ${time}.${more.length ? ' ' + more.join(' ') : ''}`, scene: sc.name, awayMin: Math.round(awayMs / 60000) };
    },
  };
}
