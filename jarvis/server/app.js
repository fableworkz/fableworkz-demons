// HTTP routes for the Jarvis page. Kept separate from server.js so tests can run it with a fake broker.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { readVersion } from './update.js';
import { answer } from './ask.js';

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};

export function createApp({ engine, root, lights = null }) {
  const version = readVersion(root); // the page reloads itself when this changes after an update
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      // Approving places orders, so only this page may POST. Browsers always send Origin on POST;
      // a request from another website open in your browser carries that site's origin and is refused.
      if (req.method === 'POST' && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.origin || '')) {
        return send(res, 403, { error: 'Request refused: not from the Jarvis page.' });
      }
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        return send(res, 200, fs.readFileSync(path.join(root, 'index.html')), 'text/html; charset=utf-8');
      }
      if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, { ...engine.summary(), version });
      if (req.method === 'GET' && url.pathname === '/api/report') return send(res, 200, engine.report());
      if (req.method === 'POST' && url.pathname === '/api/lights') {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 2000) throw new Error('Too long.'); }
        const { text } = JSON.parse(body || '{}');
        const r = lights ? await lights.handle(String(text || '')) : null;
        return send(res, 200, r || { ok: false, notLights: true });
      }
      if (req.method === 'POST' && url.pathname === '/api/ask') { // everyday questions, answered from what Jarvis knows
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 2000) throw new Error('Too long.'); }
        const { text } = JSON.parse(body || '{}');
        return send(res, 200, { say: answer(String(text || ''), engine.summary()) });
      }
      const m = url.pathname.match(/^\/api\/proposals\/([\w-]+)\/(approve|reject)$/);
      if (req.method === 'POST' && m) {
        const p = m[2] === 'approve' ? await engine.approve(m[1]) : engine.reject(m[1]);
        return send(res, 200, p);
      }
      send(res, 404, { error: 'Not found' });
    } catch (e) {
      send(res, 400, { error: e.message });
    }
  });
}
