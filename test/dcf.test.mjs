import test from 'node:test';
import assert from 'node:assert/strict';
import { value, reverse, sensitivity, costOfCapital, forecast, solve } from '../site/js/dcf.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} er ikke ${b}`);
const fill = (x) => Array(15).fill(x);
const base = () => ({
  mode: 'simple', n: 10, valDate: '2025-12-31', baseDate: '2025-12-31', midYear: false, sbcDeduct: true, wacc: 0.1,
  terminal: { method: 'gordon', g: 0.03, multiple: 10 }, simple: { fcff0: 100, g1: 0.03, g2: 0.03 }, base: { revenue: 1000 },
  full: { growth: fill(0.05), margin: fill(0.2), tax: fill(0.25), da: fill(0.04), capex: fill(0.05), nwc: fill(0.1), sbc: fill(0.02) },
  bridge: { debt: 200, cash: 50, investments: 0, minority: 0, preferred: 0, shares: 10, fx: 1 },
});

test('konstant vekst gir samme svar som Gordon-formelen', () => {
  const r = value(base());
  near(r.ev, 103 / 0.07);
  near(r.perShare, (103 / 0.07 - 150) / 10);
});
test('midtårsdiskontering løfter verdien med et halvt års avkastning', () => near(value({ ...base(), midYear: true }).ev, (103 / 0.07) * 1.1 ** 0.5));
test('verdien vokser med avkastningskravet når tiden går og ingenting er utbetalt ennå', () => {
  // Halvveis i år 1: halve årets kontantstrøm gjenstår.
  const m = { ...base(), valDate: '2026-07-01', midYear: true };
  const r = value(m);
  near(r.rows[0].portion, 0.5, 0.01);
  near(r.rows[1].t, 1, 0.01);
});
test('år som er passert teller ikke med', () => {
  const r = value({ ...base(), valDate: '2027-06-30' });
  assert.equal(r.rows[0].portion, 0);
  assert.equal(r.rows[0].pv, 0);
});
test('full pro forma for år 1 regnet for hånd', () => {
  const [r] = forecast({ ...base(), mode: 'full' });
  // Omsetning 1050, EBIT 210, skatt 52,5, avskr. 42, capex 52,5, AK 5
  near(r.fcff, 210 - 52.5 + 42 - 52.5 - 5);
  near(r.ebitda, 252);
});
test('aksjebasert lønn legges bare tilbake når fradraget er slått av', () => near(forecast({ ...base(), mode: 'full', sbcDeduct: false })[0].fcff - forecast({ ...base(), mode: 'full' })[0].fcff, 21));
test('negativ EBIT gir ingen skatt', () => { const m = base(); m.mode = 'full'; m.full.margin = fill(-0.1); assert.equal(forecast(m)[0].tax, 0); });
test('implisitt multippel og vekst er hverandres speilbilde', () => {
  for (const mode of ['simple', 'full']) for (const midYear of [false, true]) {
    const m = { ...base(), mode, midYear };
    const r = value(m);
    const back = value({ ...m, terminal: { ...m.terminal, method: 'multiple', multiple: r.impliedMultiple } });
    near(back.perShare, r.perShare);
    near(back.impliedG, 0.03);
  }
});
test('terminalvekst over avkastningskravet gir ikke et tall', () => assert.ok(Number.isNaN(value({ ...base(), terminal: { method: 'gordon', g: 0.12, multiple: 10 } }).perShare)));
test('reverse DCF finner tilbake til det som ble lagt inn', () => {
  const m = { ...base(), midYear: true, simple: { fcff0: 100, g1: 0.08, g2: 0.08 } };
  near(reverse('fcfGrowth', m, value(m).perShare).value, 0.08);
  near(reverse('terminalG', m, value(m).perShare).value, 0.03);
  near(reverse('irr', m, value(m).perShare).value, 0.1);
  const f = { ...m, mode: 'full' };
  near(reverse('revGrowth', f, value(f).perShare).value, 0.05);
  near(reverse('margin', f, value(f).perShare).value, 0.2);
});
test('reverse DCF sier fra når ingen løsning finnes', () => {
  assert.equal(reverse('fcfGrowth', { ...base(), simple: { fcff0: -50, g1: 0, g2: 0 } }, 100).ok, false);
  assert.equal(solve((x) => x * x + 1, -1, 1).ok, false);
});
test('valuta regnes om til slutt', () => near(value({ ...base(), bridge: { ...base().bridge, fx: 10 } }).perShare, value(base()).perShare * 10));
test('WACC', () => {
  const w = costOfCapital({ rf: 0.04, beta: 1.2, erp: 0.05, kd: 0.06, taxDebt: 0.25, equity: 750, debt: 250 });
  near(w.ke, 0.1); near(w.wacc, 0.75 * 0.1 + 0.25 * 0.045);
});
test('sensitivitet: midten er basisverdien, høyere krav gir lavere verdi', () => {
  const s = sensitivity(base(), [-0.01, 0, 0.01], [-0.01, 0, 0.01]);
  near(s[1][1], value(base()).perShare);
  assert.ok(s[0][1] > s[1][1] && s[1][1] > s[2][1] && s[1][2] > s[1][1]);
});
