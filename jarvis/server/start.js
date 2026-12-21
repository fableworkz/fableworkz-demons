// npm start runs this. It gets the newest Jarvis code, then starts Jarvis.
// Every hour it checks again, and after an update it restarts Jarvis by itself. Your .env file is never changed.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './config.js';
import { update } from './update.js';

let off = false;
try { off = /^\s*UPDATE\s*=\s*off\s*$/mi.test(fs.readFileSync(path.join(root, '.env'), 'utf8')); } catch {}

async function check() {
  if (off) return false;
  try {
    const r = await update({ root });
    if (r.updated) console.log(`Got the newest Jarvis (${r.changed.length} file${r.changed.length > 1 ? 's' : ''} updated).`);
    return r.updated;
  } catch (e) {
    console.log(`Could not check for a newer Jarvis (${e.message}). Starting the one you have.`);
    return false;
  }
}

// If Jarvis stops by mistake, start it again, a few times at most. A setup problem (exit code 2) just stops.
let child = null, restarting = false, crashes = [];
function run() {
  child = spawn(process.execPath, [path.join(root, 'server', 'server.js')], { stdio: 'inherit', env: { ...process.env, JARVIS_SUPERVISED: '1' } });
  child.on('exit', code => {
    if (restarting) return;
    if (code === 3) { console.log('Checking for a newer Jarvis, like you asked...'); check().then(run); return; } // you said "update yourself"
    if (code === 0 || code === 2 || code === null) process.exit(code ?? 0);
    crashes = crashes.filter(t => Date.now() - t < 10 * 60 * 1000).concat(Date.now());
    if (crashes.length > 5) {
      console.log('Jarvis keeps stopping. Close this window and run npm start again. If it still stops, send a screenshot of this window.');
      process.exit(code);
    }
    console.log('Jarvis stopped by mistake. Starting it again in 5 seconds...');
    setTimeout(async () => { await check(); run(); }, 5000); // a fix may already be waiting
  });
}

await check();
run();
// While Jarvis is in the middle of something long (like the big strategy test), it keeps data/busy.json fresh, and the
// hourly update waits for the next hour, so the restart doesn't cut it off. "Update yourself" still updates at once.
const busy = () => { try { const j = JSON.parse(fs.readFileSync(path.join(root, 'data', 'busy.json'), 'utf8')); return Date.now() - (j.at || 0) < 3 * 60000 ? j.what || 'something' : null; } catch { return null; } };
setInterval(async () => {
  const b = busy(); if (b) { console.log(`Jarvis is busy with ${b}, so the update check waits until it's done.`); return; }
  if (!(await check())) return;
  console.log('Restarting Jarvis with the update...');
  restarting = true;
  child.once('exit', () => { restarting = false; run(); });
  child.kill();
}, 60 * 60 * 1000);
