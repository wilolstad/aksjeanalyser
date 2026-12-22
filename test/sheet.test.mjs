import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluator, parseRef, parseInput, parseNumber, shiftFormula, joinPrices, openSheet, SheetError, colName, colIndex, LINKS } from '../site/js/sheet.js';

const calc = (cells, a = 'Z1') => evaluator((c, r) => cells[colName(c) + (r + 1)] ?? null)(...parseRef(a));
const f = (x, cells = {}) => calc({ ...cells, Z1: x });
const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) < t, `${a} er ikke ${b}`);

test('regnerekkefølge', () => { assert.equal(f('=2+3*4^2'), 50); assert.equal(f('=(2+3)*4'), 20); assert.equal(f('=-2^2'), 4); assert.equal(f('=2^3^2'), 64); assert.equal(f('=10-2-3'), 5); });
test('norsk desimalkomma og prosent', () => { near(f('=1,5+2.5'), 4); near(f('=50%*8'), 4); near(parseInput('12,5 %'), 0.125); assert.equal(parseInput('1 234,5'), 1234.5); assert.equal(parseInput('Tekst'), 'Tekst'); assert.equal(parseInput('2024-01-31'), '2024-01-31'); });
test('tall med tusenskille', () => { assert.equal(parseNumber('1.234.567,8'), 1234567.8); assert.equal(parseNumber('1,234.5'), 1234.5); assert.equal(parseNumber('−3,2'), -3.2); assert.ok(Number.isNaN(parseNumber('abc'))); });
test('norske og engelske funksjoner gir samme svar', () => {
  const c = { A1: 1, A2: 2, A3: 4, B1: 2, B2: 4, B3: 9 };
  for (const [n, e] of [['=GJENNOMSNITT(A1:A3)', '=AVERAGE(A1:A3)'], ['=STDAV.S(A1:A3)', '=STDEV.S(A1:A3)'], ['=STIGNINGSTALL(B1:B3;A1:A3)', '=SLOPE(B1:B3,A1:A3)']]) near(f(n, c), f(e, c));
  near(f('=STIGNINGSTALL(B1:B3;A1:A3)', c), 16.5 / 7);
  near(f('=KOVARIANS.S(A1:A3;B1:B3)/VARIANS.S(A1:A3)', c), 16.5 / 7);
  near(f('=STDAV.S(A1:A3)', c), Math.sqrt(7 / 3));
});
test('tomme celler og tekst hoppes over i områder', () => assert.equal(f('=GJENNOMSNITT(A1:A4)', { A1: 2, A3: 'x', A4: 4 }), 3));
test('feil vises som feil', () => {
  for (const [x, code] of [['=1/0', '#DIV/0!'], ['=TULL(1)', '#NAVN?'], ['=1+', '#FORMEL!'], ['=Z1', '#SIRKEL!'], ['="a"*2', '#VERDI!']]) { const v = f(x); assert.ok(v instanceof SheetError, x); assert.equal(v.message, code); }
  assert.equal(f('=HVISFEIL(1/0;7)'), 7);
});
test('HVIS og sammenligning', () => { assert.equal(f('=HVIS(2>1;"ja";"nei")'), 'ja'); assert.equal(f('=HVIS(2<=1;1;0)'), 0); });
test('kopiering flytter relative referanser', () => {
  assert.equal(shiftFormula('=B3/B2-1', 1, 1), '=C4/C3-1');
  assert.equal(shiftFormula('=$B$3*B3+LOG10(A1)&"B3"', 1, 0), '=$B$3*C3+LOG10(B1)&"B3"');
});
test('kolonnenavn', () => { for (const i of [0, 25, 26, 51, 52]) assert.equal(colIndex(colName(i)), i); });

const days = (n, fn) => Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2020, 0, 1) + i * 864e5).toISOString().slice(0, 10), fn(i)]);
test('månedlig: siste kurs per måned, uten inneværende måned', () => {
  const s = days(400, (i) => 100 + i), x = days(400, (i) => 200 + i).filter((_, i) => i !== 30);
  const r = joinPrices(s, x, 'm', 5, '2021-02-03');
  assert.equal(r[0][0], '2020-01-30'); // 31. januar mangler i indeksen
  assert.equal(r.at(-1)[0], '2021-01-31');
  assert.equal(r.length, 13);
});
test('5 år månedlig gir 60 avkastninger', () => assert.equal(joinPrices(days(2500, (i) => 1 + i), days(2500, (i) => 1 + i), 'm', 5, '2026-11-04').length, 61));
test('arket finner kjent beta og CAPM', () => {
  let s = 100, x = 100;
  const rows = Array.from({ length: 61 }, (_, i) => { const m = Math.sin(i) / 20; if (i) { x *= 1 + m; s *= 1 + 1.5 * m + 0.002; } return ['2020-01-01', s, x]; });
  const sh = openSheet({ rows, freq: 'm', ticker: 'T', indexName: 'I', rf: 0.04, edits: {} });
  near(sh.at('H10'), 1.5); near(sh.at(LINKS.beta), 4 / 3); near(sh.at('H15'), 0.04 + (4 / 3) * 0.05);
  near(sh.at('H4'), (s / 100) ** (1 / 5) - 1); assert.equal(sh.at('H3'), 60);
  const e = openSheet({ rows, freq: 'm', ticker: 'T', indexName: 'I', rf: 0.04, edits: { H11: '=H10' } });
  near(e.at(LINKS.beta), 1.5);
});
