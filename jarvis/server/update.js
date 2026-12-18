// Self-update: fetches the newest Jarvis files from GitHub, so you never download the code by hand again.
// Only files in the jarvis folder change. Your .env file (your keys) and the data folder are never touched.
// Turn it off with UPDATE=off in .env.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'fableworkz/fableworkz-demons';
const DIR = 'jarvis/';
const keep = rel => rel === '.env' || rel.startsWith('data/') || rel.startsWith('node_modules/');
const blobSha = buf => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

export function readVersion(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'data', 'version.json'), 'utf8')).sha || null; } catch { return null; }
}

export async function update({ root, branch = 'claude/jolly-planck-evn6st', fetchFn = fetch }) {
  const get = async (url, json = true) => {
    const r = await fetchFn(url, { headers: { 'User-Agent': 'jarvis-updater', Accept: json ? 'application/vnd.github+json' : '*/*' } });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    return json ? r.json() : Buffer.from(await r.arrayBuffer());
  };
  const [head] = await get(`https://api.github.com/repos/${REPO}/commits?sha=${encodeURIComponent(branch)}&per_page=1`);
  if (!head || !/^[0-9a-f]{40}$/.test(head.sha)) throw new Error('no version found');
  if (readVersion(root) === head.sha) return { updated: false, changed: [], sha: head.sha };

  const tree = await get(`https://api.github.com/repos/${REPO}/git/trees/${head.commit.tree.sha}?recursive=1`);
  const base = path.resolve(root);
  const writes = []; // download everything first, so a broken connection never leaves half an update
  for (const e of tree.tree || []) {
    if (e.type !== 'blob' || !e.path.startsWith(DIR)) continue;
    const rel = e.path.slice(DIR.length);
    const dest = path.resolve(base, rel);
    if (!rel || keep(rel) || !dest.startsWith(base + path.sep)) continue; // never write outside the jarvis folder
    let local = null; try { local = fs.readFileSync(dest); } catch {}
    if (local && blobSha(local) === e.sha) continue;
    const body = await get(`https://raw.githubusercontent.com/${REPO}/${head.sha}/${e.path.split('/').map(encodeURIComponent).join('/')}`, false);
    if (blobSha(body) !== e.sha) throw new Error(`download of ${rel} did not match`);
    writes.push({ rel, dest, body });
  }
  for (const w of writes) {
    fs.mkdirSync(path.dirname(w.dest), { recursive: true });
    fs.writeFileSync(w.dest + '.new', w.body);
    fs.renameSync(w.dest + '.new', w.dest);
  }
  const changed = writes.map(w => w.rel);
  fs.mkdirSync(path.join(base, 'data'), { recursive: true });
  fs.writeFileSync(path.join(base, 'data', 'version.json'), JSON.stringify({ sha: head.sha, at: new Date().toISOString() }));
  return { updated: changed.length > 0, changed, sha: head.sha };
}
