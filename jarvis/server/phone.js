// Phone control: your phone, on the same Wi-Fi as this computer, opens a small remote page and sends Jarvis commands.
// Off unless you turn it on ("turn on phone control", or PHONE=on in .env). It only works inside your home network:
// nothing here opens your computer to the internet. Every request needs the pairing code shown on the computer.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';

const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L, so it's easy to type

export function phoneAccess({ file, env = {}, now = () => Date.now(), rand = n => crypto.randomBytes(n), nets = () => os.networkInterfaces() }) {
  let saved = {};
  try { if (file && fs.existsSync(file)) saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { saved = {}; }
  const save = () => { if (file) try { fs.writeFileSync(file, JSON.stringify(saved)); } catch {} };
  const fresh = () => { const b = rand(8); let c = ''; for (let i = 0; i < 8; i++) c += ABC[b[i] % ABC.length]; return c.slice(0, 4) + '-' + c.slice(4); };
  if (!saved.code) { saved.code = fresh(); save(); }
  const fails = new Map(); // address -> [times]
  const clean = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  return {
    on: () => typeof saved.on === 'boolean' ? saved.on : env.PHONE === 'on', // what you said last wins over .env
    setOn(on) { saved.on = !!on; save(); },
    code: () => saved.code,
    newCode() { saved.code = fresh(); save(); return saved.code; },
    // true when the code is right. Ten wrong tries in ten minutes from one address locks that address for ten minutes.
    check(given, addr = '') {
      const t = now(), list = (fails.get(addr) || []).filter(x => t - x < 600000);
      if (list.length >= 10) { fails.set(addr, list); return { ok: false, locked: true }; }
      const a = Buffer.from(clean(given)), b = Buffer.from(clean(saved.code));
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) return { ok: true };
      list.push(t); fails.set(addr, list);
      return { ok: false, locked: list.length >= 10 };
    },
    // This computer's addresses on your home network, for the phone to open.
    urls(port) {
      const out = [];
      for (const list of Object.values(nets() || {})) for (const n of list || []) {
        if ((n.family === 'IPv4' || n.family === 4) && !n.internal && /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(n.address)) out.push(`http://${n.address}:${port}/remote`);
      }
      return out;
    },
  };
}

export const isLoopback = a => /^(127\.|::1$|::ffff:127\.)/.test(String(a || ''));
// Only plain IP addresses may reach Jarvis from the network, so a website can't trick your browser into it with a made-up name.
export const isIpHost = h => /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?$/i.test(String(h || ''));
