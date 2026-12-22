// DCF-motoren. Rene funksjoner uten nettleser eller nett, så alt kan testes.
// Alle satser er desimaltall (0.08 = 8 %), alle beløp i regnskapsvalutaen.
const DAY = 864e5;
export const yearsBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / (365.25 * DAY);
const nopat = (ebit, t) => (ebit > 0 ? ebit * (1 - t) : ebit);

export function costOfCapital({ rf, beta, erp, kd, taxDebt, equity, debt }) {
  const ke = rf + beta * erp;
  const v = equity + debt;
  const we = v > 0 ? equity / v : 1;
  return { ke, we, wd: 1 - we, kdAfter: kd * (1 - taxDebt), wacc: we * ke + (1 - we) * kd * (1 - taxDebt) };
}

// Kontantstrøm per prognoseår, før diskontering.
export function forecast(m) {
  const rows = [];
  if (m.mode === 'simple') {
    let f = m.simple.fcff0;
    for (let i = 0; i < m.n; i++) {
      const g = i < 5 ? m.simple.g1 : m.simple.g2;
      f *= 1 + g;
      rows.push({ g, fcff: f });
    }
    return rows;
  }
  const a = m.full;
  let rev = m.base.revenue;
  for (let i = 0; i < m.n; i++) {
    const prev = rev;
    rev = prev * (1 + a.growth[i]);
    const ebit = rev * a.margin[i];
    const da = rev * a.da[i];
    const capex = rev * a.capex[i];
    const dNwc = (rev - prev) * a.nwc[i];
    const sbc = rev * a.sbc[i];
    const np = nopat(ebit, a.tax[i]);
    // EBIT er allerede belastet med aksjebasert lønn. Uten fradrag legges den derfor tilbake.
    const sbcAdd = m.sbcDeduct ? 0 : sbc;
    rows.push({ g: a.growth[i], revenue: rev, ebit, tax: ebit - np, nopat: np, da, capex, dNwc, sbcAdd, ebitda: ebit + da, fcff: np + da - capex - dNwc + sbcAdd });
  }
  return rows;
}

export function value(m) {
  const w = m.wacc;
  const rows = forecast(m);
  // Hvor mye av prognosen som alt er passert på verdsettelsesdagen.
  const e = Math.max(0, yearsBetween(m.baseDate, m.valDate));
  let pv = 0;
  rows.forEach((r, i) => {
    const start = Math.max(0, i - e), end = i + 1 - e;
    r.portion = Math.max(0, Math.min(1, end - start));
    r.t = r.portion > 0 ? (m.midYear ? (start + end) / 2 : end) : 0;
    r.pv = (r.fcff * r.portion) / (1 + w) ** r.t;
    pv += r.pv;
  });
  const last = rows.at(-1);
  const tEnd = Math.max(0, m.n - e);
  // Med midtårsdiskontering kommer også de evige kontantstrømmene midt i året.
  const tG = m.midYear ? Math.max(0, tEnd - 0.5) : tEnd;
  const metric = m.mode === 'simple' ? last.fcff : last.ebitda;
  const g = m.terminal.g;
  const tvG = w > g ? (last.fcff * (1 + g)) / (w - g) : NaN;
  const tvM = metric * m.terminal.multiple;
  const pvG = tvG / (1 + w) ** tG;
  const pvM = tvM / (1 + w) ** tEnd;
  const gordon = m.terminal.method === 'gordon';
  const pvTv = gordon ? pvG : pvM;
  // Kontroll: hva sier den ene metoden om den andre?
  const impliedMultiple = metric > 0 ? (pvG * (1 + w) ** tEnd) / metric : NaN;
  const tvAsG = pvM * (1 + w) ** tG;
  const impliedG = last.fcff > 0 && tvAsG > 0 ? (tvAsG * w - last.fcff) / (tvAsG + last.fcff) : NaN;
  const b = m.bridge;
  const toShare = (ev) => ((ev - b.debt + b.cash + b.investments - b.minority - b.preferred) / b.shares) * b.fx;
  const ev = pv + pvTv;
  return {
    rows, pv, pvTv, tv: gordon ? tvG : tvM, ev, tvShare: ev > 0 ? pvTv / ev : NaN,
    equity: ev - b.debt + b.cash + b.investments - b.minority - b.preferred,
    perShare: toShare(ev), perShareGordon: toShare(pv + pvG), perShareMultiple: toShare(pv + pvM), impliedMultiple, impliedG,
  };
}

// Finn x der f(x) = 0. Leter etter fortegnsskifte og halverer.
export function solve(f, lo, hi, steps = 60) {
  let a = lo, fa = f(a);
  let first = fa, lastV = fa;
  for (let i = 1; i <= steps; i++) {
    const b = lo + ((hi - lo) * i) / steps;
    const fb = f(b);
    if (Number.isFinite(fa) && Number.isFinite(fb) && fa * fb <= 0) {
      let l = a, h = b, fl = fa;
      for (let k = 0; k < 80; k++) {
        const c = (l + h) / 2, fc = f(c);
        if (fl * fc <= 0) h = c; else { l = c; fl = fc; }
      }
      return { ok: true, value: (l + h) / 2 };
    }
    if (Number.isFinite(fb)) { lastV = fb; if (!Number.isFinite(first)) first = fb; }
    a = b; fa = fb;
  }
  return { ok: false, tooLow: first < 0 && lastV < 0 };
}

const same = (n, x) => Array(n).fill(x);
export const REVERSE = {
  fcfGrowth: { mode: 'simple', lo: -0.5, hi: 1, set: (m, x) => ({ ...m, simple: { ...m.simple, g1: x, g2: x } }) },
  revGrowth: { mode: 'full', lo: -0.4, hi: 1, set: (m, x) => ({ ...m, full: { ...m.full, growth: same(m.n, x) } }) },
  margin: { mode: 'full', lo: -0.5, hi: 1, set: (m, x) => ({ ...m, full: { ...m.full, margin: same(m.n, x) } }) },
  terminalG: { lo: -0.3, hi: null, set: (m, x) => ({ ...m, terminal: { ...m.terminal, method: 'gordon', g: x } }) },
  irr: { lo: null, hi: 1, set: (m, x) => ({ ...m, wacc: x }) },
};

export function reverse(kind, m, price) {
  const r = REVERSE[kind];
  const model = r.mode ? { ...m, mode: r.mode } : m;
  const lo = r.lo ?? (m.terminal.method === 'gordon' ? m.terminal.g + 0.0005 : 0.0005);
  const hi = r.hi ?? m.wacc - 0.0005;
  return solve((x) => value(r.set(model, x)).perShare - price, lo, hi, 200);
}

export function sensitivity(m, waccSteps, tSteps) {
  const key = m.terminal.method === 'gordon' ? 'g' : 'multiple';
  return waccSteps.map((dw) => tSteps.map((dt) =>
    value({ ...m, wacc: m.wacc + dw, terminal: { ...m.terminal, [key]: m.terminal[key] + dt } }).perShare));
}
