import { login, callback, isOwner } from './auth.js';
import { company, prices, search, similar, SourceError } from './yahoo.js';
import { history } from './sec.js';
import { rate } from './rates.js';

const TICKER = /^[A-Za-z0-9.^=&-]{1,20}$/;
const ID = /^[0-9a-f-]{36}$/;
const MAX_BYTES = 1_800_000; // D1 tillater 2 MB per rad

async function route(request, env) {
  const url = new URL(request.url);
  const p = url.pathname;
  const q = (k) => (url.searchParams.get(k) || '').trim();
  const method = request.method;
  const owner = await isOwner(request, env);
  const deny = () => [401, { error: 'Du må være logget inn som eier.' }];
  const ticker = () => { const t = q('ticker').toUpperCase(); if (!TICKER.test(t)) throw new SourceError('Ugyldig ticker.', 400); return t; };

  if (p === '/api/me') return [200, { owner }];

  if (p === '/api/analyses' && method === 'GET') {
    const { results } = await env.DB.prepare(`SELECT id, published, summary, updated FROM analyses ${owner ? '' : 'WHERE published = 1'} ORDER BY updated DESC`).all();
    return [200, results.map((r) => ({ id: r.id, published: !!r.published, updated: r.updated, ...JSON.parse(r.summary) }))];
  }
  const m = /^\/api\/analyses\/([^/]+)$/.exec(p);
  if (m) {
    const id = m[1];
    if (!ID.test(id)) return [400, { error: 'Ugyldig id.' }];
    if (method === 'GET') {
      const row = await env.DB.prepare('SELECT data, published, updated FROM analyses WHERE id = ?').bind(id).first();
      if (!row || (!row.published && !owner)) return [404, { error: 'Fant ikke analysen.' }];
      return [200, { ...JSON.parse(row.data), published: !!row.published, updated: row.updated }];
    }
    if (!owner) return deny();
    if (method === 'PUT') {
      const text = await request.text();
      if (new TextEncoder().encode(text).length > MAX_BYTES) return [413, { error: 'Analysen er for stor til å lagres.' }];
      let b;
      try { b = JSON.parse(text); } catch { return [400, { error: 'Ugyldig innhold.' }]; }
      if (!b?.data || typeof b.data !== 'object' || b.data.id !== id || !b.summary) return [400, { error: 'Ugyldig innhold.' }];
      // Autolagring fra en gammel fane skal verken overskrive nyere endringer eller gjenopprette noe som er slettet.
      if (b.base) {
        const row = await env.DB.prepare('SELECT updated FROM analyses WHERE id = ?').bind(id).first();
        if (row?.updated !== b.base) return [409, { error: row ? 'Analysen er endret i et annet vindu. Last siden på nytt for å se den nyeste.' : 'Analysen er slettet i et annet vindu.' }];
      }
      const updated = new Date().toISOString();
      await env.DB.prepare('INSERT INTO analyses (id, published, summary, data, updated) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET published = excluded.published, summary = excluded.summary, data = excluded.data, updated = excluded.updated')
        .bind(id, b.published === true ? 1 : 0, JSON.stringify(b.summary), JSON.stringify(b.data), updated).run();
      return [200, { updated }];
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM analyses WHERE id = ?').bind(id).run();
      return [200, { ok: true }];
    }
  }

  if (/^\/api\/(search|similar|company|history|prices|rate)$/.test(p) && method === 'GET') {
    if (!owner) return deny();
    if (p === '/api/search') return [200, q('q') ? await search(q('q').slice(0, 60)) : []];
    if (p === '/api/similar') return [200, await similar(ticker())];
    if (p === '/api/company') return [200, await company(ticker())];
    if (p === '/api/prices') return [200, await prices(ticker())];
    if (p === '/api/rate') return [200, await rate(q('currency').slice(0, 3).toUpperCase())];
    if (p === '/api/history') return [200, await history(ticker(), q('name').slice(0, 100), q('currency').slice(0, 3).toUpperCase(), env)];
  }
  return [404, { error: 'Finnes ikke.' }];
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/auth/login') return login(request, env);
    if (pathname === '/auth/callback') return callback(request, env);
    const origin = new URL(env.SITE_URL).origin;
    const headers = {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': origin, Vary: 'Origin',
      // Den offentlige siden får bare lese. Innlogging og lagring virker bare fra serverens egen adresse.
      'Access-Control-Allow-Methods': 'GET',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    let status, body;
    try {
      [status, body] = await route(request, env);
    } catch (e) {
      if (!(e instanceof SourceError)) console.error(e);
      [status, body] = [e instanceof SourceError ? e.status : 500, { error: e instanceof SourceError ? e.message : 'Noe gikk galt på serveren.' }];
    }
    return new Response(JSON.stringify(body), { status, headers });
  },
};
