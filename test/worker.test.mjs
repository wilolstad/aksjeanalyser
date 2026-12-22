import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker/src/index.js';
import { sessionToken, signToken, callback } from '../worker/src/auth.js';

const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8'));
const DB = { prepare: (q) => { const s = db.prepare(q); const f = (a) => ({ bind: (...x) => f(x), all: async () => ({ results: s.all(...a) }), first: async () => s.get(...a) ?? null, run: async () => s.run(...a) }); return f([]); } };
const env = { DB, OWNER_ID: '42', SITE_URL: 'https://eier.github.io/aksjeanalyser/', SESSION_SECRET: 'x'.repeat(40), GITHUB_CLIENT_ID: 'c', GITHUB_CLIENT_SECRET: 's' };
const id = '11111111-2222-4333-8444-555555555555';
const call = async (method, p, { token, body } = {}) => { const r = await worker.fetch(new Request('https://api.test' + p, { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, body: body && JSON.stringify(body) }), env); return [r.status, await r.json(), r]; };
const doc = (published) => ({ published, summary: { name: 'Test' }, data: { id, hemmelig: 1 } });
const token = await sessionToken(env);

test('besøkende kan verken lagre, slette eller hente data', async () => {
  for (const [m, p] of [['PUT', `/api/analyses/${id}`], ['DELETE', `/api/analyses/${id}`], ['GET', '/api/company?ticker=AAPL'], ['GET', '/api/search?q=a'], ['GET', '/api/similar?ticker=AAPL'], ['GET', '/api/prices?ticker=AAPL'], ['GET', '/api/history?ticker=AAPL'], ['GET', '/api/rate?currency=USD']])
    assert.equal((await call(m, p, { body: m === 'PUT' ? doc(true) : undefined }))[0], 401, `${m} ${p}`);
});
test('forfalskede, utløpte og feil type token avvises', async () => {
  const bad = [token.slice(0, -2) + 'AA', await signToken({ kind: 'session', id: '42', exp: Date.now() - 1 }, env.SESSION_SECRET), await signToken({ kind: 'session', id: '7', exp: Date.now() + 1e6 }, env.SESSION_SECRET), await signToken({ kind: 'state', id: '42', exp: Date.now() + 1e6 }, env.SESSION_SECRET), await signToken({ kind: 'session', id: '42', exp: Date.now() + 1e6 }, 'y'.repeat(40))];
  for (const t of bad) assert.equal((await call('PUT', `/api/analyses/${id}`, { token: t, body: doc(true) }))[0], 401);
});
test('utkast er bare synlige for eieren, publiserte for alle', async () => {
  assert.equal((await call('PUT', `/api/analyses/${id}`, { token, body: doc(false) }))[0], 200);
  assert.equal((await call('GET', `/api/analyses/${id}`))[0], 404);
  assert.deepEqual((await call('GET', '/api/analyses'))[1], []);
  assert.equal((await call('GET', '/api/analyses', { token }))[1].length, 1);
  await call('PUT', `/api/analyses/${id}`, { token, body: doc(true) });
  assert.equal((await call('GET', `/api/analyses/${id}`))[1].hemmelig, 1);
  assert.equal((await call('GET', '/api/analyses'))[1][0].name, 'Test');
  assert.equal((await call('DELETE', `/api/analyses/${id}`, { token }))[0], 200);
  assert.equal((await call('GET', `/api/analyses/${id}`, { token }))[0], 404);
});
test('ugyldig id, ticker og innhold avvises', async () => {
  assert.equal((await call('GET', '/api/analyses/abc'))[0], 400);
  assert.equal((await call('GET', '/api/company?ticker=' + encodeURIComponent('../x'), { token }))[0], 400);
  assert.equal((await call('PUT', `/api/analyses/${id}`, { token, body: { data: { id: 'annen' }, summary: {} } }))[0], 400);
});
test('bare siden selv får lese svarene fra nettleseren', async () => assert.equal((await call('GET', '/api/me'))[2].headers.get('Access-Control-Allow-Origin'), 'https://eier.github.io'));
test('GitHub-innlogging: riktig konto slipper inn, andre ikke', async () => {
  const state = await signToken({ kind: 'state', nonce: 'n1', exp: Date.now() + 1e5 }, env.SESSION_SECRET);
  const run = (uid, cookie = 'oauth_nonce=n1') => callback(new Request(`https://api.test/auth/callback?code=k&state=${state}`, { headers: { Cookie: cookie } }), env, async (u) => new Response(JSON.stringify(String(u).includes('access_token') ? { access_token: 't' } : { id: uid })));
  const ok = await run(42); assert.equal(ok.status, 302); assert.match(ok.headers.get('Location'), /^https:\/\/api\.test\/#token=/);
  assert.equal((await run(43)).status, 403); assert.equal((await run(42, 'oauth_nonce=feil')).status, 400); assert.equal((await run(42, '')).status, 400);
});

test('den offentlige siden kan ikke sende innlogging eller lagre på tvers av adresser', async () => {
  const r = await worker.fetch(new Request(`https://api.test/api/analyses/${id}`, { method: 'OPTIONS', headers: { Origin: 'https://eier.github.io', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization' } }), env);
  assert.equal(r.headers.get('Access-Control-Allow-Headers'), null);
  assert.equal(r.headers.get('Access-Control-Allow-Methods'), 'GET');
});

test('en gammel fane kan ikke overskrive nyere endringer eller gjenopprette en slettet analyse', async () => {
  const nid = '22222222-2222-4333-8444-555555555555';
  const put = (base, x) => call('PUT', `/api/analyses/${nid}`, { token, body: { base, published: false, summary: { name: 'T' }, data: { id: nid, x } } });
  const first = (await put(null, 1))[1].updated;
  await new Promise((r) => setTimeout(r, 5));
  const second = await put(first, 2);
  assert.equal(second[0], 200);
  assert.equal((await put(first, 3))[0], 409);
  assert.equal((await call('GET', `/api/analyses/${nid}`, { token }))[1].x, 2);
  await call('DELETE', `/api/analyses/${nid}`, { token });
  assert.equal((await put(second[1].updated, 4))[0], 409);
  assert.equal((await call('GET', `/api/analyses/${nid}`, { token }))[0], 404);
});
test('forslag til lignende selskaper siles på bransje og tar ikke med selskapet selv', async (t) => {
  const { similar } = await import('../worker/src/yahoo.js');
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  const Q = { 'EQNR.OL': ['Equinor ASA', 'Energy', 'Integrated'], EQNR: ['Equinor ASA', 'Energy', 'Integrated'], SHEL: ['Shell plc', 'Energy', 'Integrated'], 'SHEL.L': ['Shell plc', 'Energy', 'Integrated'], 'AKRBP.OL': ['Aker BP ASA', 'Energy', 'E&P'], 'DNB.OL': ['DNB Bank ASA', 'Financial Services', 'Banks'] };
  const quote = (s) => ({ symbol: s, quoteType: 'EQUITY', longname: Q[s][0], sector: Q[s][1], industry: Q[s][2] });
  globalThis.fetch = async (u) => {
    const url = new URL(u), q = url.searchParams.get('q');
    if (url.pathname.includes('recommendations')) return new Response(JSON.stringify({ finance: { result: [{ recommendedSymbols: (url.pathname.endsWith('EQNR.OL') ? ['DNB.OL', 'AKRBP.OL', 'EQNR'] : ['SHEL', 'SHEL.L']).map((symbol) => ({ symbol })) }] } }));
    return new Response(JSON.stringify({ quotes: q === 'Equinor ASA' ? ['EQNR.OL', 'EQNR'].map(quote) : Q[q] ? [quote(q)] : [] }));
  };
  const r = await similar('EQNR.OL');
  assert.deepEqual(r.same.map((x) => x.ticker), ['SHEL']);
  assert.deepEqual(r.near.map((x) => x.ticker), ['AKRBP.OL']);
});
