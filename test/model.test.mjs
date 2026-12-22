import test from 'node:test';
import assert from 'node:assert/strict';
import { newAnalysis, compute, historyOf, mergeHistory, multiplesOf, peerValues, checksOf, deriveScenario, shiftYear, bridgeOf, summaryOf, waccOf } from '../site/js/model.js';
import { buildYears, adrRatio, fiscalYear, normCurrency } from '../worker/src/yahoo.js';
import { annualValues, findCik, tickerList } from '../worker/src/sec.js';

const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t * Math.max(1, Math.abs(b)), `${a} er ikke ${b}`);
const yr = (y, revenue) => ({ end: `${y}-12-31`, revenue, ebit: revenue * 0.2, da: revenue * 0.05, capex: revenue * 0.06, cfo: revenue * 0.2, pretax: revenue * 0.2, tax: revenue * 0.05, interest: 10, netIncome: revenue * 0.15, nwc: revenue * 0.1, totalDebt: 200, sbc: 5 });
export const co = (o = {}) => ({ ticker: 'TST.OL', name: 'Test', price: 100, priceCurrency: 'NOK', priceDate: '2026-02-01', finCurrency: 'NOK', fx: 1, sector: 'Industrials', industry: 'X', usedSec: true, warnings: [], years: { 2022: yr(2022, 1000), 2023: yr(2023, 1100), 2024: yr(2024, 1210), 2025: yr(2025, 1331) }, latest: { totalDebt: 200, cash: 100, shares: 30, equity: 900 }, ttm: { date: '2025-12-31', ...yr(2025, 1331) }, ...o });
const make = (o) => newAnalysis(co(o), { rate: 0.04, exact: true }, '2026-02-01');

test('historikk: vekst, margin og FCFF regnet for hånd', () => {
  const y = historyOf(make()).at(-1);
  near(y.growth, 0.1); near(y.margin, 0.2); near(y.taxRate, 0.25);
  near(y.fcff, 1331 * 0.14 + 10 * 0.75 - 5);
});
test('overstyrte tall slår gjennom i verdien', () => {
  const a = make(), before = compute(a).res.base.perShare;
  a.overrides.bridge.totalDebt = 500;
  near(before - compute(a).res.base.perShare > 0 ? 1 : 0, 1);
  a.overrides.years[2019] = { revenue: 800 };
  assert.equal(historyOf(a)[0].year, 2019);
  assert.equal(historyOf(a)[1].growth, null); // 2020 og 2021 mangler
});
test('WACC bruker regnearket til leddet overstyres', () => {
  const a = make(); near(waccOf(a).rf, 0.04); near(waccOf(a).beta, 1); // ingen kurser ennå
  a.wacc.beta = 1.4; near(waccOf(a).ke, 0.04 + 1.4 * 0.05);
  a.wacc.override = 0.09; near(waccOf(a).used, 0.09);
});
test('scenarioer: bear < base < bull i begge moduser', () => {
  for (const mode of ['full', 'simple']) { const a = make(); a.mode = mode; const x = compute(a); assert.ok(x.res.bear.perShare < x.res.base.perShare && x.res.base.perShare < x.res.bull.perShare, mode); }
});
test('bull gir høyere margin også når marginen er negativ', () => { const a = make(); a.scen.base.margin = a.scen.base.margin.map(() => -0.1); assert.ok(deriveScenario(a.scen.base, 'bull').margin[0] > -0.1); });
test('kursen er løsningen i alle fem omvendte beregninger', () => { const x = compute(make()); for (const [k, r] of Object.entries(x.rev.base)) assert.ok(r.ok, k); });
test('banker får advarsel', () => { const a = make({ sector: 'Financial Services', industry: 'Banks—Regional' }); assert.ok(checksOf(a, compute(a)).some((c) => c.level === 'bad' && /bank/.test(c.text))); });
test('manglende regnskapstall krasjer ikke', () => {
  const a = make({ years: { 2025: { end: '2025-12-31', revenue: 100 } }, latest: { shares: 10 }, ttm: {} });
  const x = compute(a); checksOf(a, x); summaryOf(a, x);
  a.mode = 'simple'; const s = compute(a); assert.ok(Number.isNaN(s.res.base.perShare)); assert.equal(summaryOf(a, s).value, null); checksOf(a, s);
});
test('multipler og verdi fra sammenlignbare selskaper', () => {
  const a = make(), m = multiplesOf(a.company, bridgeOf(a));
  near(m.mcap, 3000); near(m.ev, 3100); near(m.pe, 3000 / (1331 * 0.15)); near(m.evEbitda, 3100 / (1331 * 0.25));
  a.peers = [co()]; for (const p of peerValues(a)) near(p.implied, 100); // identisk selskap må gi dagens kurs
});
test('SEC fyller hull, men avvises når omsetningen ikke stemmer', () => {
  const y = { 2024: { revenue: 100, ebit: 10 }, 2025: { revenue: 110 } };
  const ok = mergeHistory(y, { 2023: { revenue: 90 }, 2024: { revenue: 101, ebit: 9, cfo: 5 } });
  assert.deepEqual(Object.keys(ok.years), ['2023', '2024', '2025']); assert.equal(ok.years[2024].ebit, 10); assert.equal(ok.years[2024].cfo, 5);
  assert.deepEqual(Object.keys(mergeHistory(y, { 2023: { revenue: 9 }, 2024: { revenue: 10 } }).years), ['2024', '2025']);
});
test('Yahoo: feltvalg, fortegn og arbeidskapital', () => {
  const p = (v) => [{ date: '2025-12-31', v }];
  const y = buildYears({ annualOperatingRevenue: p(10), annualCapitalExpenditure: p(-3), annualEBIT: p(9), annualOperatingIncome: p(4), annualCurrentAssets: p(50), annualCurrentLiabilities: p(30), annualCashAndCashEquivalents: p(20), annualCurrentDebtAndCapitalLeaseObligation: p(5) })[2025];
  assert.equal(y.capex, 3); assert.equal(y.ebit, 4); assert.equal(y.nwc, 5);
});
test('regnskapsår rundt nyttår', () => { assert.equal(fiscalYear('2026-01-03'), 2025); assert.equal(fiscalYear('2026-01-31'), 2026); assert.equal(fiscalYear('2025-12-31'), 2025); });
test('depotbevis oppdages, vanlige aksjer røres ikke', () => {
  const b = { fx: 0.0305, shares: 25.93e9, debt: 1.07e12, cash: 4.1e12, yahooEvEbitda: 12.81, ebitda: 3.81e12 };
  assert.equal(adrRatio({ ...b, price: 342 }), 5); assert.equal(adrRatio({ ...b, price: 68 }), 1);
});
test('britiske pence', () => assert.deepEqual(normCurrency('GBp'), ['GBP', 100]));
test('SEC: bare hele år, og nyeste innlevering vinner', () => {
  const u = (o) => ({ form: '10-K', start: '2024-01-01', end: '2024-12-31', filed: '2025-02-01', val: 1, ...o });
  assert.deepEqual(annualValues({ units: { USD: [u(), u({ filed: '2026-02-01', val: 2 }), u({ start: '2024-10-01', val: 9 }), u({ form: '10-Q', filed: '2027-01-01', val: 9 })] } }, 'USD'), [{ end: '2024-12-31', v: 2 }]);
});
test('SEC: utenlandsk ticker må ha samme selskapsnavn', () => {
  const t = tickerList({"0":{"cik_str":1140625,"ticker":"EQNR","title":"EQUINOR ASA"},"1":{"cik_str":5,"ticker":"KOG","title":"Kodiak Oil"}});
  assert.equal(findCik(t, 'EQNR.OL', 'Equinor ASA'), '0001140625'); assert.equal(findCik(t, 'KOG.OL', 'Kongsberg Gruppen'), null); assert.equal(findCik(t, 'KOG', ''), '0000000005');
});
test('år kan flyttes over skuddår', () => { assert.equal(shiftYear('2024-02-29', 1), '2025-02-28'); assert.equal(shiftYear('2025-09-30', 2), '2027-09-30'); });
test('forslag: capex ender på 110 % av avskrivningene, og ferske kvartaler regnes om til helår', () => {
  const y = yr(2025, 1331); y.capex = 500;
  const a = make({ years: { 2024: yr(2024, 1210), 2025: y }, ttm: { ...yr(2025, 1331 * 1.1), date: '2026-07-01' } });
  near(a.scen.base.capex[9], a.scen.base.da[9] * 1.1, 1e-2); assert.ok(a.scen.base.capex[0] > 0.15);
  near(a.scen.base.growth[0], 0.21, 0.02);
});
test('feil antall aksjer og manglende driftsresultat varsles', () => {
  const a = make({ latest: { shares: 0.1, equity: 1 } }); assert.ok(checksOf(a, compute(a)).some((c) => /Antall aksjer/.test(c.text)));
  const b = make({ years: { 2025: { end: '2025-12-31', revenue: 100 } }, ttm: {} }), t = checksOf(b, compute(b)).map((c) => c.text).join(' ');
  assert.match(t, /plassholder/); assert.ok(!t.includes('∞'));
});
test('bransjevarsler treffer riktig type selskap', () => {
  const t = (sector, industry, o = {}) => { const a = make({ sector, industry, ...o }); return checksOf(a, compute(a)).map((c) => c.text).join('|'); };
  const F = 'Financial Services';
  for (const i of ['Banks—Regional', 'Insurance—Life', 'Financial Conglomerates', 'Capital Markets']) assert.match(t(F, i), /bank eller et finansselskap/, i);
  assert.doesNotMatch(t(F, 'Credit Services'), /bank eller et finansselskap/); assert.match(t(F, 'Credit Services'), /Visa/);
  assert.match(t(F, 'Asset Management'), /NAV/); assert.match(t('Industrials', 'Conglomerates'), /NAV/); assert.match(t('Healthcare', 'Biotechnology'), /Bioteknologi/);
  assert.match(t(null, null), /Fant ikke bransjen/); assert.match(t('Industrials', 'X', { price: 5000 }), /svært langt fra kursen/);
  assert.match(t('Industrials', 'X', { latest: { totalDebt: 1e6, shares: 30, equity: 900 } }), /null eller negativ/);
});
