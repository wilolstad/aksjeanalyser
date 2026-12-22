// Liten formelmotor for regnearket. Forstår norske og engelske funksjonsnavn,
// semikolon mellom argumenter og både komma og punktum som desimaltegn.
export class SheetError extends Error {}
const err = (c) => { throw new SheetError(c); };

export const colName = (i) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
export const colIndex = (s) => [...s.toUpperCase()].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const ref = (c, r) => colName(c) + (r + 1);
export const parseRef = (s) => { const m = /^\$?([A-Z]{1,2})\$?(\d+)$/i.exec(s); return m ? [colIndex(m[1]), +m[2] - 1] : null; };

export function parseInput(raw) {
  if (typeof raw === 'number') return raw;
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const m = /^([+-]?)([\d\s\u00a0.,]*\d[\d\s\u00a0.,]*)(%?)$/.exec(s.replace(/\u2212/g, '-').replace(/\s*%$/, '%'));
  if (m) {
    const n = parseNumber(m[2]);
    if (Number.isFinite(n)) return ((m[1] === '-' ? -1 : 1) * n) / (m[3] ? 100 : 1);
  }
  return s;
}

export function parseNumber(s) {
  let t = String(s).replace(/[\s\u00a0\u202f]/g, '').replace(/\u2212/g, '-');
  if (t.includes(',')) t = t.lastIndexOf('.') > t.lastIndexOf(',') ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(t) ? +t : NaN;
}

function lex(src) {
  const out = [];
  const re = /\s*(?:(\d+(?:[.,]\d+)?(?:[eE][+-]?\d+)?)|"((?:[^"]|"")*)"|(\$?[A-Za-z]{1,2}\$?\d+)(?![A-Za-z0-9_.(])|([A-Za-zÆØÅæøå][A-Za-zÆØÅæøå0-9_.]*)|(<>|<=|>=|[-+*/^&=<>%();:,]))/y;
  let i = 0;
  const s = src.trimEnd();
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) err('#FORMEL!');
    i = re.lastIndex;
    if (m[1] != null) out.push({ t: 'n', v: +m[1].replace(',', '.') });
    else if (m[2] != null) out.push({ t: 's', v: m[2].replace(/""/g, '"') });
    else if (m[3]) out.push({ t: 'r', v: m[3] });
    else if (m[4]) out.push({ t: 'f', v: m[4].toUpperCase() });
    else out.push({ t: 'o', v: m[5] });
  }
  return out;
}

export function parseFormula(src) {
  const k = lex(src);
  let i = 0;
  const is = (v) => k[i]?.t === 'o' && k[i].v === v;
  const eat = (v) => (is(v) ? (i++, true) : false);
  const need = (v) => eat(v) || err('#FORMEL!');
  const left = (next, ops) => () => { let a = next(); while (k[i]?.t === 'o' && ops.includes(k[i].v)) { const o = k[i++].v; a = ['b', o, a, next()]; } return a; };
  const prim = () => {
    const x = k[i++];
    if (!x) err('#FORMEL!');
    if (x.t === 'n' || x.t === 's') return ['v', x.v];
    if (x.t === 'r') {
      if (eat(':')) { const y = k[i++]; if (y?.t !== 'r') err('#FORMEL!'); return ['R', x.v, y.v]; }
      return ['c', x.v];
    }
    if (x.t === 'f') {
      if (['SANN', 'TRUE'].includes(x.v)) return ['v', true];
      if (['USANN', 'FALSE'].includes(x.v)) return ['v', false];
      need('(');
      const args = [];
      if (!eat(')')) { do args.push(expr()); while (eat(';') || eat(',')); need(')'); }
      return ['f', x.v, args];
    }
    if (x.v === '(') { const e = expr(); need(')'); return e; }
    err('#FORMEL!');
  };
  const post = () => { let a = prim(); while (eat('%')) a = ['b', '/', a, ['v', 100]]; return a; };
  // Som i Excel binder minus foran et tall sterkere enn ^.
  const unary = () => (eat('-') ? ['u', unary()] : eat('+') ? unary() : post());
  const pow = left(unary, ['^']);
  const mul = left(pow, ['*', '/']);
  const add = left(mul, ['+', '-']);
  const cat = left(add, ['&']);
  const expr = left(cat, ['=', '<>', '<', '>', '<=', '>=']);
  const e = expr();
  if (i < k.length) err('#FORMEL!');
  return e;
}

const nums = (args) => args.flat(Infinity).filter((x) => typeof x === 'number');
const sum = (a) => a.reduce((x, y) => x + y, 0);
const mean = (a) => (a.length ? sum(a) / a.length : err('#DIV/0!'));
const variance = (a, d) => { if (a.length <= d) err('#DIV/0!'); const m = mean(a); return sum(a.map((x) => (x - m) ** 2)) / (a.length - d); };
function pairs(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) err('#I/T');
  const p = a.map((x, i) => [x, b[i]]).filter(([x, y]) => typeof x === 'number' && typeof y === 'number');
  if (p.length < 2) err('#DIV/0!');
  return p;
}
const cov = (a, b, d) => { const p = pairs(a, b), mx = mean(p.map((x) => x[0])), my = mean(p.map((x) => x[1])); return sum(p.map(([x, y]) => (x - mx) * (y - my))) / (p.length - d); };
const div = (a, b) => (b === 0 ? err('#DIV/0!') : a / b);
const one = (x) => { if (Array.isArray(x)) err('#VERDI!'); if (x == null || x === '') return 0; if (typeof x === 'boolean') return +x; return typeof x === 'number' ? x : err('#VERDI!'); };
const corr = (a, b) => { const p = pairs(a, b); return div(cov(a, b, 0), Math.sqrt(variance(p.map((x) => x[0]), 0) * variance(p.map((x) => x[1]), 0))); };
const slope = (y, x) => { const p = pairs(x, y); return div(cov(x, y, 0), variance(p.map((q) => q[0]), 0)); };
const quant = (a, q) => { const s = nums([a]).sort((x, y) => x - y); if (!s.length) err('#NUM!'); const k = (s.length - 1) * q, f = Math.floor(k); return s[f] + (k - f) * ((s[f + 1] ?? s[f]) - s[f]); };

const FN = {
  SUM: (...a) => sum(nums(a)), AVERAGE: (...a) => mean(nums(a)), COUNT: (...a) => nums(a).length,
  MIN: (...a) => Math.min(...(nums(a).length ? nums(a) : [0])), MAX: (...a) => Math.max(...(nums(a).length ? nums(a) : [0])),
  MEDIAN: (...a) => quant(nums(a), 0.5), PRODUCT: (...a) => nums(a).reduce((x, y) => x * y, 1),
  'STDEV.S': (...a) => Math.sqrt(variance(nums(a), 1)), 'STDEV.P': (...a) => Math.sqrt(variance(nums(a), 0)),
  'VAR.S': (...a) => variance(nums(a), 1), 'VAR.P': (...a) => variance(nums(a), 0),
  'COVARIANCE.S': (a, b) => cov(a, b, 1), 'COVARIANCE.P': (a, b) => cov(a, b, 0),
  CORREL: corr, RSQ: (a, b) => corr(a, b) ** 2, SLOPE: slope,
  INTERCEPT: (y, x) => { const p = pairs(x, y); return mean(p.map((q) => q[1])) - slope(y, x) * mean(p.map((q) => q[0])); },
  GEOMEAN: (...a) => { const n = nums(a); if (!n.length || n.some((x) => x <= 0)) err('#NUM!'); return Math.exp(mean(n.map(Math.log))); },
  PERCENTILE: (a, q) => quant(a, one(q)), SQRT: (x) => Math.sqrt(one(x)), LN: (x) => Math.log(one(x)), LOG10: (x) => Math.log10(one(x)), EXP: (x) => Math.exp(one(x)),
  ABS: (x) => Math.abs(one(x)), POWER: (x, y) => one(x) ** one(y),
  ROUND: (x, d) => { const f = 10 ** one(d ?? 0), v = one(x); return (Math.sign(v) * Math.round(Math.abs(v) * f + 1e-9)) / f; },
  SUMPRODUCT: (a, b) => sum(pairs(a, b).map(([x, y]) => x * y)),
  NPV: (r, ...a) => sum(nums(a).map((x, i) => x / (1 + one(r)) ** (i + 1))),
};
const ALIAS = {
  SUMMER: 'SUM', GJENNOMSNITT: 'AVERAGE', ANTALL: 'COUNT', MAKS: 'MAX', STØRST: 'MAX', PRODUKT: 'PRODUCT',
  'STDAV.S': 'STDEV.S', STDAV: 'STDEV.S', STDEV: 'STDEV.S', 'STDAV.P': 'STDEV.P', STDEVP: 'STDEV.P', 'VARIANS.S': 'VAR.S', VARIANS: 'VAR.S', VAR: 'VAR.S', 'VARIANS.P': 'VAR.P', VARP: 'VAR.P',
  'KOVARIANS.S': 'COVARIANCE.S', 'KOVARIANS.P': 'COVARIANCE.P', KOVARIANS: 'COVARIANCE.P', COVAR: 'COVARIANCE.P', KORRELASJON: 'CORREL', RKVADRAT: 'RSQ', STIGNINGSTALL: 'SLOPE', SKJÆRINGSPUNKT: 'INTERCEPT',
  'GJENNOMSNITT.GEOMETRISK': 'GEOMEAN', PERSENTIL: 'PERCENTILE', ROT: 'SQRT', EKSP: 'EXP', OPPHØYD: 'POWER', 'OPPHØYD.I': 'POWER', AVRUND: 'ROUND', SUMMERPRODUKT: 'SUMPRODUCT', NNV: 'NPV',
};
export const FUNCTIONS = ['SUMMER', 'GJENNOMSNITT', 'MEDIAN', 'STDAV.S', 'VARIANS.S', 'KOVARIANS.S', 'KORRELASJON', 'RKVADRAT', 'STIGNINGSTALL', 'SKJÆRINGSPUNKT', 'ANTALL', 'MIN', 'MAKS', 'ROT', 'LN', 'EKSP', 'ABS', 'AVRUND', 'NNV', 'SUMMERPRODUKT', 'PERSENTIL', 'HVIS', 'HVISFEIL'];

// getRaw(c, r) gir det som står i cellen. Verdier regnes ut ved behov og huskes.
export function evaluator(getRaw) {
  const memo = new Map();
  const busy = new Set();
  const cell = (c, r) => {
    const id = ref(c, r);
    if (memo.has(id)) { const v = memo.get(id); if (v instanceof SheetError) throw v; return v; }
    if (busy.has(id)) err('#SIRKEL!');
    busy.add(id);
    let v;
    try {
      const raw = getRaw(c, r);
      v = typeof raw === 'string' && raw.startsWith('=') ? run(parseFormula(raw.slice(1))) : parseInput(raw);
      if (Array.isArray(v)) err('#VERDI!');
      if (typeof v === 'number' && !Number.isFinite(v)) err('#NUM!');
    } catch (e) {
      v = e instanceof SheetError ? e : new SheetError('#FEIL!');
    } finally { busy.delete(id); }
    memo.set(id, v);
    if (v instanceof SheetError) throw v;
    return v;
  };
  const run = (n) => {
    switch (n[0]) {
      case 'v': return n[1];
      case 'c': return cell(...parseRef(n[1].replace(/\$/g, '')));
      case 'R': {
        const [c1, r1] = parseRef(n[1]), [c2, r2] = parseRef(n[2]);
        const out = [];
        if ((Math.abs(c2 - c1) + 1) * (Math.abs(r2 - r1) + 1) > 50000) err('#REF!');
        for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) out.push(cell(c, r));
        return out;
      }
      case 'u': return -one(run(n[1]));
      case 'b': {
        const [, o, x, y] = n;
        const a = run(x), b = run(y);
        if (o === '&') return `${a ?? ''}${b ?? ''}`;
        if ('=<>='.includes(o) || o === '<=') {
          const p = a ?? 0, q = b ?? 0;
          return { '=': p === q, '<>': p !== q, '<': p < q, '>': p > q, '<=': p <= q, '>=': p >= q }[o];
        }
        const p = one(a), q = one(b);
        return { '+': () => p + q, '-': () => p - q, '*': () => p * q, '/': () => div(p, q), '^': () => p ** q }[o]();
      }
      case 'f': {
        const [, name, args] = n;
        if (name === 'HVIS' || name === 'IF') return run(args[0]) ? run(args[1]) : args[2] ? run(args[2]) : false;
        if (name === 'HVISFEIL' || name === 'IFERROR') { try { return run(args[0]); } catch { return run(args[1]); } }
        const f = FN[ALIAS[name] || name];
        if (!f) err('#NAVN?');
        const v = f(...args.map(run));
        return Number.isFinite(v) ? v : err('#NUM!');
      }
    }
    err('#FORMEL!');
  };
  return (c, r) => { try { return cell(c, r); } catch (e) { return e instanceof SheetError ? e : new SheetError('#FEIL!'); } };
}

// Flytter relative referanser når en formel kopieres.
export function shiftFormula(raw, dc, dr) {
  if (typeof raw !== 'string' || !raw.startsWith('=')) return raw;
  return raw.replace(/"(?:[^"]|"")*"|(\$?)([A-Za-z]{1,2})(\$?)(\d+)(?![A-Za-z0-9_.(])/g, (all, ac, c, ar, r, at, s) => {
    if (!c || /[A-Za-zÆØÅæøå0-9_.$]/.test(s[at - 1] || '')) return all;
    const nc = ac ? colIndex(c) : colIndex(c) + dc, nr = ar ? +r : +r + dr;
    return nc < 0 || nr < 1 ? '#REF!' : `${ac}${colName(nc)}${ar}${nr}`;
  });
}

// ---- Arket med kurser og CAPM ----
export const FREQ = { m: { name: 'Månedlig', per: 12 }, w: { name: 'Ukentlig', per: 52 }, d: { name: 'Daglig', per: 252 } };

// Slår sammen aksje og indeks på felles handelsdager og tar siste kurs i hver periode.
export function joinPrices(stock, index, freq, years, today) {
  const idx = new Map(index);
  const from = `${+today.slice(0, 4) - years}${today.slice(4)}`;
  const joined = stock.filter(([d]) => idx.has(d) && (freq === 'm' || d >= from)).map(([d, p]) => [d, p, idx.get(d)]);
  if (freq === 'd') return joined;
  const key = freq === 'm' ? (d) => d.slice(0, 7) : (d) => Math.floor((Date.parse(d) / 864e5 + 3) / 7);
  const out = new Map();
  for (const row of joined) out.set(key(row[0]), row);
  out.delete(key(today)); // pågående periode er ikke ferdig
  const rows = [...out.values()];
  return freq === 'm' ? rows.slice(-(years * 12 + 1)) : rows;
}

const F = { pct: 'pct', num: 'num', int: 'int', text: 'text', date: 'date' };
export function sheetTemplate(s) {
  const n = s.rows.length, last = n + 1;
  const D = `D3:D${last}`, E = `E3:E${last}`;
  const side = [
    ['CAPM', null, F.text],
    ['Perioder per år', FREQ[s.freq].per, F.int],
    ['Antall avkastninger', `=ANTALL(${D})`, F.int],
    ['Årlig avkastning, aksje', `=(B${last}/B2)^(H2/H3)-1`, F.pct],
    ['Årlig avkastning, indeks', `=(C${last}/C2)^(H2/H3)-1`, F.pct],
    ['Årlig volatilitet, aksje', `=STDAV.S(${D})*ROT(H2)`, F.pct],
    ['Årlig volatilitet, indeks', `=STDAV.S(${E})*ROT(H2)`, F.pct],
    ['Korrelasjon', `=KORRELASJON(${D};${E})`, F.num],
    ['Forklaringsgrad (R²)', `=RKVADRAT(${D};${E})`, F.pct],
    ['Beta, rå', `=STIGNINGSTALL(${D};${E})`, F.num],
    ['Beta, justert (Blume)', '=2/3*H10+1/3', F.num],
    [null, null],
    ['Risikofri rente', s.rf ?? null, F.pct],
    ['Markedets risikopremie', 0.05, F.pct],
    ['Egenkapitalkrav (CAPM)', '=H13+H11*H14', F.pct],
    ['Historisk meravkastning, indeks', '=H5-H13', F.pct],
  ];
  const head = ['Dato', s.ticker, s.indexName, 'Avk. aksje', 'Avk. indeks'];
  return {
    rowCount: Math.max(last + 20, 60), colCount: 14,
    raw(c, r) {
      if (c <= 4) {
        if (r === 0) return head[c];
        const row = s.rows[r - 1];
        if (!row) return null;
        if (c < 3) return row[c];
        return r === 1 ? null : `=${c === 3 ? 'B' : 'C'}${r + 1}/${c === 3 ? 'B' : 'C'}${r}-1`;
      }
      if (c === 6) return side[r]?.[0] ?? null;
      if (c === 7) return side[r]?.[1] ?? null;
      return null;
    },
    fmt(c, r) {
      if (c === 0) return F.date;
      if (c === 1 || c === 2) return F.num;
      if (c === 3 || c === 4) return F.pct;
      return c === 7 ? side[r]?.[2] : undefined;
    },
  };
}
export const LINKS = { beta: 'H11', rf: 'H13', erp: 'H14' };

export function openSheet(s) {
  const t = sheetTemplate(s);
  const raw = (c, r) => { const e = s.edits?.[ref(c, r)]; return e !== undefined ? e : t.raw(c, r); };
  return { ...t, raw, get: evaluator(raw), at(a) { const v = this.get(...parseRef(a)); return typeof v === 'number' ? v : NaN; } };
}
