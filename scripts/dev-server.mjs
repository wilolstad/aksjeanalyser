// Kjører den samme Worker-koden lokalt, med SQLite i stedet for Cloudflare D1.
// /auth/dev finnes bare her, aldri i den publiserte Workeren.
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import worker from '../worker/src/index.js';
import { sessionToken } from '../worker/src/auth.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +(process.env.PORT || 8788);
await mkdir(path.join(root, '.local'), { recursive: true });
const db = new DatabaseSync(process.env.DEV_DB || path.join(root, '.local/dev.sqlite'));
db.exec(readFileSync(path.join(root, 'worker/schema.sql'), 'utf8'));
const DB = {
  prepare(sql) {
    const st = db.prepare(sql);
    const api = (args) => ({
      bind: (...a) => api(a),
      all: async () => ({ results: st.all(...args) }),
      first: async () => st.get(...args) ?? null,
      run: async () => st.run(...args),
    });
    return api([]);
  },
};
const env = { DB, OWNER_ID: '1', SITE_URL: `http://localhost:${PORT}/`, SESSION_SECRET: randomBytes(32).toString('hex') };
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  try {
    if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) { res.writeHead(403); return res.end(); }
    const url = new URL(req.url, env.SITE_URL);
    if (url.pathname === '/auth/dev') {
      res.writeHead(302, { Location: `/#token=${await sessionToken(env)}` });
      return res.end();
    }
    if (/^\/(api|auth)\//.test(url.pathname)) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const r = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env);
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    const site = path.join(root, 'site');
    const file = path.join(site, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(site + path.sep)) throw new Error('utenfor');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': `${MIME[path.extname(file)] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Finnes ikke');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Klar på http://localhost:${PORT}  (logg inn: /auth/dev)`));
