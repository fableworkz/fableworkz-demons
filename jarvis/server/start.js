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

let child = null, restarting = false;
function run() {
  child = spawn(process.execPath, [path.join(root, 'server', 'server.js')], { stdio: 'inherit' });
  child.on('exit', code => { if (!restarting) process.exit(code ?? 0); });
}

await check();
run();
setInterval(async () => {
  if (!(await check())) return;
  console.log('Restarting Jarvis with the update...');
  restarting = true;
  child.once('exit', () => { restarting = false; run(); });
  child.kill();
}, 60 * 60 * 1000);
