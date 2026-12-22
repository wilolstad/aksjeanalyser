import test from 'node:test';
import assert from 'node:assert/strict';
import { history } from '../worker/src/sec.js';

const tickers = 'ABC|1|ABC';
const fact = (v) => JSON.stringify({ units: { USD: [{ form: '10-K', start: '2024-01-01', end: '2024-12-31', filed: '2025-02-01', val: v }] } });
const withFetch = async (fn, run) => { const old = globalThis.fetch; globalThis.fetch = async (u) => fn(String(u)); try { return await run(); } finally { globalThis.fetch = old; } };

test('ukjente begreper hoppes over', () => withFetch((u) => (/\/Revenues\.json/.test(u) ? new Response(fact(100)) : new Response('', { status: 404 })), async () => {
  assert.equal((await history('ABC', 'ABC Corp', 'USD', {}, tickers)).years[2024].revenue, 100);
}));
test('struping hos SEC blir en feil, ikke tomt regnskap', () => withFetch((u) => (new Response('', { status: 429 })), () => assert.rejects(history('ABC', 'ABC Corp', 'USD', {}, tickers), /begrenser/)));

test('selskapslisten lagres kompakt og finner riktig selskap', async () => {
  const { tickerList, findCik } = await import('../worker/src/sec.js');
  const list = tickerList({ 0: { cik_str: 1140625, ticker: 'EQNR', title: 'EQUINOR ASA' }, 1: { cik_str: 320193, ticker: 'aapl', title: 'Apple Inc.' }, 2: { cik_str: 5, ticker: 'KOG', title: 'Kodiak Oil' } });
  assert.equal(list, 'EQNR|1140625|EQUINOR\nAAPL|320193|APPLE\nKOG|5|KODIAK');
  assert.equal(findCik(list, 'EQNR.OL', 'Equinor ASA'), '0001140625');
  assert.equal(findCik(list, 'AAPL', 'Apple Inc.'), '0000320193');
  assert.equal(findCik(list, 'KOG.OL', 'Kongsberg Gruppen ASA'), null);
  assert.equal(findCik(list, 'APL', 'Apple'), null);
});

test('tom selskapsliste gir tydelig feil, ikke manglende data', async () => {
  const { history } = await import('../worker/src/sec.js');
  await assert.rejects(history('AAPL', 'Apple Inc.', 'USD', {}, ''), (e) => e.status === 503);
});

test('eurorenten leses fra Bundesbank, og tidsavbrudd blir en forklart feil', async (t) => {
  const { rate } = await import('../worker/src/rates.js');
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => new Response('BBK_ID;TIME_PERIOD;OBS_VALUE\r\nX;2026-12-22;3.31\r\n');
  const r = await rate('EUR');
  assert.ok(Math.abs(r.rate - 0.0331) < 1e-9);
  assert.equal(r.date, '2026-12-22');
  globalThis.fetch = async () => { throw new DOMException('timeout', 'TimeoutError'); };
  await assert.rejects(rate('EUR'), (e) => e.status === 504);
});

test('pund og yen får egen statsrente, ukjent valuta merkes som omtrentlig', async (t) => {
  const { rate } = await import('../worker/src/rates.js');
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (u) => (String(u).includes('oecd.')
    ? new Response(`REF_AREA,TIME_PERIOD,OBS_VALUE\nX,2026-10,${String(u).includes('/GBR.') ? 5.1 : 2.5}\nX,2026-09,9\nX,2026-11,\n`)
    : new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 5, regularMarketTime: 1766400000 } }] } })));
  const gbp = await rate('GBP');
  assert.ok(Math.abs(gbp.rate - 0.051) < 1e-9);
  assert.equal(gbp.date, '2026-10-01');
  assert.equal(gbp.exact, true);
  assert.ok(Math.abs((await rate('JPY')).rate - 0.025) < 1e-9);
  assert.equal((await rate('BRL')).exact, false);
  globalThis.fetch = async () => new Response('<html></html>');
  await assert.rejects(rate('GBP'), (e) => e.status >= 500);
});
