// Gmail app: your newest inbox emails, read-only. Jarvis can read them out, but it can't send, delete or change anything:
// the only permission it asks Google for is "read your email" (gmail.readonly).
// Setup (once): a free Google Cloud "Desktop app" sign-in, with GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env
// (README, Gmail). The sign-in is kept in data/google.json on this computer and never printed.
import fs from 'node:fs';
import crypto from 'node:crypto';

const SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const b64url = buf => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = s => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

// The plain-text body of a message, or the HTML one with the tags taken out.
export function bodyText(payload) {
  const parts = [];
  (function walk(p) { if (!p) return; parts.push(p); (p.parts || []).forEach(walk); })(payload);
  const plain = parts.find(p => p.mimeType === 'text/plain' && p.body && p.body.data);
  if (plain) return fromB64(plain.body.data).replace(/\r/g, '').trim();
  const html = parts.find(p => p.mimeType === 'text/html' && p.body && p.body.data);
  if (html) return fromB64(html.body.data).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim();
  return '';
}
const sender = f => { const m = String(f || '').match(/^\s*"?([^"<]+?)"?\s*<[^>]+>\s*$/); return (m ? m[1] : String(f || '')).trim(); };

export function gmail({ env = {}, file, fetchFn = fetch, port = 8787, now = () => Date.now() } = {}) {
  const id = env.GOOGLE_CLIENT_ID || '', secret = env.GOOGLE_CLIENT_SECRET || '';
  const redirect = `http://127.0.0.1:${env.PORT || port}/google/callback`;
  let tokens = null, pending = null;
  try { if (file && fs.existsSync(file)) tokens = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { tokens = null; }
  const save = () => { if (file) try { fs.writeFileSync(file, JSON.stringify(tokens)); } catch {} };

  async function tokenCall(params) {
    const r = await fetchFn('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }).toString() });
    if (!r.ok) throw new Error('Google sign-in did not work. Try connecting again.');
    const j = await r.json();
    tokens = { access: j.access_token, refresh: j.refresh_token || (tokens && tokens.refresh), expires: now() + ((j.expires_in || 3600) - 60) * 1000 };
    save();
  }
  async function access() {
    if (!tokens) return null;
    if (now() >= tokens.expires) { try { await tokenCall({ grant_type: 'refresh_token', refresh_token: tokens.refresh }); } catch { tokens = null; save(); return null; } }
    return tokens.access;
  }
  async function call(path) {
    const tok = await access();
    if (!tok) return { status: 401 };
    const r = await fetchFn('https://gmail.googleapis.com/gmail/v1/users/me' + path, { headers: { Authorization: `Bearer ${tok}` } });
    let json = null; try { json = await r.json(); } catch {}
    return { status: r.status, json };
  }
  const cache = new Map();
  async function inbox(max = 15) {
    if (!tokens) return { connected: false, setup: !!(id && secret), messages: [] };
    const list = await call(`/messages?${new URLSearchParams({ q: 'in:inbox newer_than:7d -category:promotions -category:social', maxResults: String(max) })}`);
    if (list.status === 401) { tokens = null; save(); return { connected: false, setup: true, messages: [] }; }
    const ids = ((list.json && list.json.messages) || []).map(m => m.id);
    const messages = [];
    for (const mid of ids) {
      if (!cache.has(mid)) {
        const m = await call(`/messages/${mid}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`);
        if (!m.json) continue;
        const h = Object.fromEntries(((m.json.payload && m.json.payload.headers) || []).map(x => [x.name.toLowerCase(), x.value]));
        cache.set(mid, { id: mid, from: sender(h.from), subject: h.subject || '(No subject)', snippet: String(m.json.snippet || '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&'), at: +m.json.internalDate || 0, important: (m.json.labelIds || []).includes('IMPORTANT') });
        if (cache.size > 200) cache.delete(cache.keys().next().value);
      }
      const c = cache.get(mid); messages.push({ ...c, unread: true });
    }
    // which are still unread, fresh each time
    const unread = await call(`/messages?${new URLSearchParams({ q: 'in:inbox is:unread newer_than:7d', maxResults: '50' })}`);
    const un = new Set(((unread.json && unread.json.messages) || []).map(m => m.id));
    for (const m of messages) m.unread = un.has(m.id);
    return { connected: true, messages };
  }
  async function message(mid) {
    if (!/^[0-9a-f]{4,32}$/i.test(mid)) return null;
    const m = await call(`/messages/${mid}?format=full`);
    if (!m.json || !m.json.payload) return null;
    const h = Object.fromEntries((m.json.payload.headers || []).map(x => [x.name.toLowerCase(), x.value]));
    return { id: mid, from: sender(h.from), subject: h.subject || '(No subject)', at: +m.json.internalDate || 0, text: bodyText(m.json.payload).slice(0, 20000) };
  }
  async function say(text) {
    const t = String(text).toLowerCase();
    if (!/\b(e-?mails?|inbox|gmail)\b/.test(t)) return null;
    if (!tokens) return id && secret ? 'Open Gmail in Apps and click Connect Gmail first.' : 'Gmail isn\'t set up yet. The README, under Gmail, has the one-time steps.';
    const { messages } = await inbox(15);
    const un = messages.filter(m => m.unread);
    if (!un.length) return 'No new emails in the last week.';
    return `You have ${un.length} unread email${un.length > 1 ? 's' : ''}. ${un.slice(0, 3).map(m => `From ${m.from}: ${m.subject}.`).join(' ')}${un.length > 3 ? ' The rest are in the Gmail app.' : ''}`;
  }
  return {
    configured: () => !!(id && secret), ready: () => !!tokens,
    loginUrl() {
      const verifier = b64url(crypto.randomBytes(48)), state = b64url(crypto.randomBytes(16));
      pending = { verifier, state };
      return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirect, scope: SCOPE, access_type: 'offline', prompt: 'consent', state, code_challenge: b64url(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256' });
    },
    async finish(code, state) {
      if (!pending || state !== pending.state) throw new Error('That Google sign-in did not match. Click Connect Gmail again.');
      const { verifier } = pending; pending = null;
      await tokenCall({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier });
    },
    disconnect() { tokens = null; save(); cache.clear(); },
    inbox, message, say,
  };
}
