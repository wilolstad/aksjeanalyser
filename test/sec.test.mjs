import test from 'node:test';
import assert from 'node:assert/strict';
import { history } from '../worker/src/sec.js';

const tickers = '{"0":{"cik_str":1,"ticker":"ABC","title":"ABC Corp"}}';
const fact = (v) => JSON.stringify({ units: { USD: [{ form: '10-K', start: '2024-01-01', end: '2024-12-31', filed: '2025-02-01', val: v }] } });
const withFetch = async (fn, run) => { const old = globalThis.fetch; globalThis.fetch = async (u) => fn(String(u)); try { return await run(); } finally { globalThis.fetch = old; } };

test('ukjente begreper hoppes over', () => withFetch((u) => (u.includes('company_tickers') ? new Response(tickers) : /\/Revenues\.json/.test(u) ? new Response(fact(100)) : new Response('', { status: 404 })), async () => {
  assert.equal((await history('ABC', 'ABC Corp', 'USD', {})).years[2024].revenue, 100);
}));
test('struping hos SEC blir en feil, ikke tomt regnskap', () => withFetch((u) => (u.includes('company_tickers') ? new Response(tickers) : new Response('', { status: 429 })), () => assert.rejects(history('ABC', 'ABC Corp', 'USD', {}), /begrenser/)));
