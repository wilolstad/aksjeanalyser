// Fra hentede tall til en ferdig analyse: standardantakelser, scenarioer, kontroller og sammendrag.
import { value, reverse, costOfCapital, sensitivity, yearsBetween } from './dcf.js';
import { openSheet, LINKS } from './sheet.js';

export const LEN = 15;
export const SCEN = ['bear', 'base', 'bull'];
export const SCEN_NAME = { bear: 'Bear', base: 'Base', bull: 'Bull' };
export const ROWS = ['growth', 'margin', 'tax', 'da', 'capex', 'nwc', 'sbc'];
export const HIST_FIELDS = [
  ['revenue', 'Omsetning'], ['ebit', 'Driftsresultat (EBIT)'], ['da', 'Avskrivninger'], ['pretax', 'Resultat før skatt'], ['tax', 'Skattekostnad'], ['interest', 'Rentekostnad'], ['netIncome', 'Årsresultat'],
  ['cfo', 'Kontantstrøm fra drift'], ['capex', 'Investeringer (capex)'], ['sbc', 'Aksjebasert lønn'], ['nwc', 'Arbeidskapital'], ['totalDebt', 'Rentebærende gjeld'], ['cash', 'Kontanter og plasseringer'], ['equity', 'Egenkapital'],
];
const INDEXES = {
  'OSEBX.OL': 'Oslo Børs (OSEBX)', '^SP500TR': 'S&P 500 med utbytte', URTH: 'MSCI World (URTH)', 'EXSA.DE': 'STOXX Europe 600 (EXSA)', '^OMXSBGI': 'Stockholm (OMXSBGI)', '^OMXC25': 'København (OMXC25)',
  'ISF.L': 'FTSE 100 (ISF)', 'XIC.TO': 'Toronto (XIC)', '1306.T': 'TOPIX (1306)', '2800.HK': 'Hang Seng (2800)',
};
export { INDEXES };
const SUFFIX = { OL: 'OSEBX.OL', ST: '^OMXSBGI', CO: '^OMXC25', L: 'ISF.L', TO: 'XIC.TO', T: '1306.T', HK: '2800.HK' };
for (const s of ['DE', 'PA', 'AS', 'MI', 'MC', 'BR', 'HE', 'LS', 'VI', 'SW', 'IR', 'F']) SUFFIX[s] = 'EXSA.DE';
export const defaultIndex = (ticker) => { const s = ticker.split('.')[1]; return s ? SUFFIX[s.toUpperCase()] || 'URTH' : '^SP500TR'; };

export const clip = (x, a, b) => Math.min(b, Math.max(a, x));
const fin = Number.isFinite;
const num = (x) => typeof x === 'number' && Number.isFinite(x);
const avg = (a) => { const v = a.filter(num); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
const median = (a) => { const v = a.filter(num).sort((x, y) => x - y); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const fill = (x) => Array(LEN).fill(x);
const r4 = (x) => Math.round(x * 1e4) / 1e4;

// SEC fyller bare hull, og bare når omsetningen stemmer med Yahoo i år begge har.
export function mergeHistory(years, sec) {
  const out = structuredClone(years);
  const common = Object.keys(years).filter((y) => num(years[y].revenue) && num(sec[y]?.revenue));
  const ok = common.length > 0 && common.every((y) => Math.abs(sec[y].revenue / years[y].revenue - 1) < 0.05);
  if (ok) for (const [y, v] of Object.entries(sec)) out[y] = { ...v, ...out[y] };
  for (const y of Object.keys(out)) if (!num(out[y].revenue)) delete out[y];
  const keep = Object.keys(out).map(Number).sort((a, b) => a - b).slice(-10);
  return { years: Object.fromEntries(keep.map((y) => [y, out[y]])), usedSec: ok };
}

export const shiftYear = (iso, n) => { const y = +iso.slice(0, 4) + n; return iso.slice(5) === '02-29' ? `${y}-02-28` : `${y}${iso.slice(4)}`; };

// Regnskapet med egne overstyringer og utregnede nøkkeltall.
export function historyOf(a) {
  const keys = [...new Set([...Object.keys(a.company.years), ...Object.keys(a.overrides.years)])].map(Number).sort((x, y) => x - y);
  const out = keys.map((year) => ({ year, ...a.company.years[year], ...a.overrides.years[year] }));
  out.forEach((y, i) => {
    const p = out[i - 1]?.year === y.year - 1 ? out[i - 1] : null;
    y.growth = p && p.revenue > 0 && num(y.revenue) ? y.revenue / p.revenue - 1 : null;
    y.margin = y.revenue > 0 && num(y.ebit) ? y.ebit / y.revenue : null;
    y.taxRate = y.pretax > 0 && num(y.tax) ? y.tax / y.pretax : null;
    y.fcf = num(y.cfo) && num(y.capex) ? y.cfo - y.capex : null;
    const t = clip(y.taxRate ?? 0.25, 0, 0.8);
    // Fri kontantstrøm til hele selskapet: renter etter skatt legges tilbake, aksjebasert lønn trekkes fra.
    y.fcff = y.fcf == null ? null : y.fcf + (y.interest || 0) * (1 - t) - (a.sbcDeduct ? y.sbc || 0 : 0);
    for (const k of ['da', 'capex', 'nwc', 'sbc']) y[k + 'Pct'] = y.revenue > 0 && num(y[k]) ? y[k] / y.revenue : null;
  });
  return out;
}

export function ttmOf(a) {
  const t = a.company.ttm;
  if (!t?.date || !num(t.revenue)) return null;
  const rate = t.pretax > 0 && num(t.tax) ? clip(t.tax / t.pretax, 0, 0.8) : 0.25;
  const fcf = num(t.cfo) && num(t.capex) ? t.cfo - t.capex : null;
  return { ...t, taxRate: rate, fcff: fcf == null ? null : fcf + (t.interest || 0) * (1 - rate) - (a.sbcDeduct ? t.sbc || 0 : 0) };
}

export function startFcff(a, h = historyOf(a)) {
  const last = h.at(-1);
  const ttm = ttmOf(a);
  if (a.fcfSource === 'own') return { v: a.fcfOwn, date: last?.end };
  if (a.fcfSource === 'ttm' && num(ttm?.fcff)) return { v: ttm.fcff, date: ttm.date };
  if (a.fcfSource === 'avg3') return { v: avg(h.slice(-3).map((y) => y.fcff)), date: last?.end };
  return { v: last?.fcff ?? null, date: last?.end };
}

export function bridgeOf(a) {
  const l = a.company.latest, o = a.overrides.bridge;
  const get = (k) => o[k] ?? l[k] ?? 0;
  return { debt: get('totalDebt'), cash: get('cash'), investments: get('investments'), minority: get('minority'), preferred: get('preferred'), shares: get('shares'), fx: a.company.fx };
}

const cagr = (h, k, n) => {
  const v = h.slice(-(n + 1)).filter((y) => num(y[k]));
  if (v.length < 2 || !(v[0][k] > 0) || !(v.at(-1)[k] > 0)) return null;
  return (v.at(-1)[k] / v[0][k]) ** (1 / (v.at(-1).year - v[0].year)) - 1;
};
export const histCagr = (a, k = 'revenue') => { const h = historyOf(a); return { short: cagr(h, k, 3), long: cagr(h, k, 10) }; };

const isCommodity = (c) => /Energy|Basic Materials/i.test(c.sector || '');

export function defaultBase(a) {
  const h = historyOf(a), last3 = h.slice(-3), last = h.at(-1), ttm = ttmOf(a);
  const gT = 0.02;
  // Snitt av kort og lang historikk, så ett topp- eller bunnår ikke styrer forslaget alene.
  // Kvartaler rapportert etter årsregnskapet inngår også, regnet om til helårsvekst.
  const fresh = ttm && last?.end && ttm.date > last.end && last.revenue > 0;
  const recent = fresh ? clip((ttm.revenue / last.revenue) ** (1 / Math.max(0.25, yearsBetween(last.end, ttm.date))) - 1, -0.3, 0.4) : null;
  // Råvareselskaper: historisk vekst speiler prisen, så etter år 1 foreslås bare langsiktig vekst.
  const c = isCommodity(a.company) ? gT : clip(avg([cagr(h, 'revenue', 3), cagr(h, 'revenue', 10), recent]) ?? 0.03, -0.05, 0.2);
  const g0 = recent ?? c;
  const growth = Array.from({ length: LEN }, (_, i) => r4(i === 0 ? g0 : i >= a.n ? gT : clip(c, -0.05, 0.15) + ((gT - clip(c, -0.05, 0.15)) * i) / Math.max(1, a.n - 1)));
  const mAvg = avg(last3.map((y) => y.margin)) ?? 0.1;
  const margin = fill(r4(mAvg));
  if (fresh && num(ttm.ebit)) margin[0] = r4(ttm.ebit / ttm.revenue);
  const pct = (k, d) => r4(avg(last3.map((y) => y[k])) ?? d);
  // Investeringene trappes mot 110 % av avskrivningene, som er nok til å holde moderat vekst i gang.
  const da = pct('daPct', 0.04), cx = pct('capexPct', 0.05);
  const capex = Array.from({ length: LEN }, (_, i) => r4(cx + (da * 1.1 - cx) * Math.min(1, i / Math.max(1, a.n - 1))));
  return {
    g1: r4(clip(c, 0, 0.15)), g2: r4((clip(c, 0, 0.15) + gT) / 2), growth, margin,
    tax: fill(r4(clip(median(last3.map((y) => y.taxRate)) ?? 0.25, 0, 0.8))),
    da: fill(da), capex, nwc: fill(r4(clip(avg(last3.map((y) => y.nwcPct)) ?? 0.05, 0, 0.3))), sbc: fill(pct('sbcPct', 0)),
    gT, mSimple: 15, mFull: r4(defaultMultiple(a)),
  };
}
const defaultMultiple = (a) => { const e = ownMultiples(a).evEbitda; return num(e) && e > 0 ? Math.round(clip(e, 2, 15) * 10) / 10 : 10; };

export function deriveScenario(base, kind) {
  const s = kind === 'bull' ? 1 : -1;
  const b = structuredClone(base);
  const add = (x, d) => r4(x + s * d);
  b.g1 = add(b.g1, 0.03); b.g2 = add(b.g2, 0.015); b.gT = add(b.gT, 0.005);
  b.growth = b.growth.map((x) => add(x, 0.02));
  b.margin = b.margin.map((x) => r4(x + s * Math.abs(x) * 0.15));
  b.mSimple = Math.round(b.mSimple * (1 + s * 0.2) * 10) / 10;
  b.mFull = Math.round(b.mFull * (1 + s * 0.2) * 10) / 10;
  return b;
}
export function refreshScenarios(a) {
  for (const k of ['bear', 'bull']) if (!a.touched[k]) a.scen[k] = deriveScenario(a.scen.base, k);
}

export function newAnalysis(company, rate, today) {
  const a = {
    v: 1, id: crypto.randomUUID(), created: today, company, overrides: { years: {}, bridge: {} },
    mode: 'full', n: 10, midYear: true, sbcDeduct: true, fcfSource: 'last', fcfOwn: null, terminal: 'gordon',
    active: 'base', probs: { bear: 0.25, base: 0.5, bull: 0.25 }, touched: {}, scen: {},
    wacc: { rf: null, beta: null, erp: null, kd: null, taxDebt: null, we: null, override: null }, rate,
    sheet: { index: defaultIndex(company.ticker), indexName: '', freq: 'm', years: 5, rows: [], edits: {} },
    peers: [], notes: { case: '', assumptions: '', risks: '', conclusion: '', rec: '' },
  };
  a.scen.base = defaultBase(a);
  refreshScenarios(a);
  return a;
}

export const sheetOf = (a) => openSheet({ ...a.sheet, ticker: a.company.ticker, indexName: a.sheet.indexName || a.sheet.index, rf: a.rate?.rate });

// Hvert ledd er enten koblet til regnearket (null) eller skrevet inn for hånd.
export function waccOf(a, sheet = sheetOf(a)) {
  const w = a.wacc, b = bridgeOf(a), h = historyOf(a), last = h.at(-1);
  const link = (k, d) => { const v = w[k] ?? sheet.at(LINKS[k]); return Number.isFinite(v) ? v : d; };
  const rf = link('rf', a.rate?.rate ?? 0.04), beta = link('beta', 1), erp = link('erp', 0.05);
  const equity = ((a.company.price * b.shares) / b.fx) || 0;
  const implied = last?.interest > 0 && last?.totalDebt > 0 ? last.interest / last.totalDebt : null;
  const auto = { kd: r4(clip(implied ?? rf + 0.015, rf + 0.005, rf + 0.06)), taxDebt: r4(clip(median(h.slice(-3).map((y) => y.taxRate)) ?? 0.25, 0, 0.25)), we: equity + b.debt > 0 ? equity / (equity + b.debt) : 1 };
  const kd = w.kd ?? auto.kd, taxDebt = w.taxDebt ?? auto.taxDebt, we = clip(w.we ?? auto.we, 0, 1);
  const c = costOfCapital({ rf, beta, erp, kd, taxDebt, equity: we, debt: 1 - we });
  return { rf, beta, erp, kd, taxDebt, ...c, auto, calculated: c.wacc, used: w.override ?? c.wacc, equity };
}

export function inputsFor(a, scen, w = waccOf(a), mode = a.mode) {
  const s = a.scen[scen], h = historyOf(a), last = h.at(-1);
  const f0 = startFcff(a, h);
  return {
    mode, n: a.n, midYear: a.midYear, sbcDeduct: a.sbcDeduct, wacc: w.used, valDate: a.company.priceDate, baseDate: (mode === 'simple' ? f0.date : last?.end) || a.company.priceDate,
    base: { revenue: last?.revenue ?? NaN }, simple: { fcff0: f0.v ?? NaN, g1: s.g1, g2: s.g2 }, full: Object.fromEntries(ROWS.map((k) => [k, s[k]])),
    terminal: { method: a.terminal, g: s.gT, multiple: mode === 'simple' ? s.mSimple : s.mFull }, bridge: bridgeOf(a),
  };
}

export function compute(a) {
  const sheet = sheetOf(a), w = waccOf(a, sheet), res = {}, other = {};
  const alt = a.mode === 'simple' ? 'full' : 'simple';
  for (const k of SCEN) { res[k] = value(inputsFor(a, k, w)); }
  other.base = value(inputsFor(a, 'base', w, alt));
  const probSum = SCEN.reduce((s, k) => s + (a.probs[k] || 0), 0);
  const weighted = SCEN.reduce((s, k) => s + (a.probs[k] || 0) * res[k].perShare, 0) / probSum;
  const price = a.company.price;
  const rev = {};
  for (const scen of SCEN) { const m = inputsFor(a, scen, w); rev[scen] = Object.fromEntries(['fcfGrowth', 'revGrowth', 'margin', 'terminalG', 'irr'].map((k) => [k, reverse(k, m, price)])); }
  return { sheet, w, res, other, probSum, weighted, price, rev, upside: weighted / price - 1 };
}

export function sensitivityOf(a, scen, w) {
  const m = inputsFor(a, scen, w);
  const dw = [-0.01, -0.005, 0, 0.005, 0.01];
  const dt = a.terminal === 'gordon' ? [-0.01, -0.005, 0, 0.005, 0.01] : [-4, -2, 0, 2, 4].map((x) => (x * m.terminal.multiple) / 20);
  return { wacc: dw.map((d) => m.wacc + d), term: dt.map((d) => (a.terminal === 'gordon' ? m.terminal.g : m.terminal.multiple) + d), grid: sensitivity(m, dw, dt) };
}

// ---- Multipler ----
export function multiplesOf(c, bridge) {
  const l = c.latest, ttm = c.ttm || {};
  const last = Object.values(c.years).at(-1) || {};
  const t = num(ttm.revenue) ? ttm : last;
  const b = bridge || { debt: l.totalDebt || 0, cash: l.cash || 0, investments: l.investments || 0, minority: l.minority || 0, preferred: l.preferred || 0, shares: l.shares, fx: c.fx };
  const mcap = (c.price * b.shares) / b.fx;
  const ev = mcap + b.debt - b.cash - b.investments + b.minority + b.preferred;
  const ebitda = num(t.ebit) && num(t.da) ? t.ebit + t.da : null;
  const d = (x, y) => (num(x) && num(y) && y > 0 && x > 0 ? x / y : null);
  return { mcap, ev, pe: d(mcap, t.netIncome), evEbitda: d(ev, ebitda), evEbit: d(ev, t.ebit), evSales: d(ev, t.revenue), pb: d(mcap, l.equity), base: { netIncome: t.netIncome, ebitda, ebit: t.ebit, revenue: t.revenue, equity: l.equity }, b };
}
export const ownMultiples = (a) => multiplesOf(a.company, bridgeOf(a));
export const MULT = [['pe', 'P/E', 'netIncome', false], ['evEbitda', 'EV/EBITDA', 'ebitda', true], ['evEbit', 'EV/EBIT', 'ebit', true], ['evSales', 'EV/omsetning', 'revenue', true], ['pb', 'P/B', 'equity', false]];
export function peerValues(a) {
  const own = ownMultiples(a), peers = a.peers.map((p) => multiplesOf(p));
  return MULT.map(([k, name, metric, isEv]) => {
    const v = peers.map((p) => p[k]).filter(num);
    const toShare = (x) => { const m = own.base[metric]; if (!num(x) || !(m > 0)) return null; const b = own.b; const eq = isEv ? x * m - b.debt + b.cash + b.investments - b.minority - b.preferred : x * m; return (eq / b.shares) * b.fx; };
    const med = median(v);
    return { k, name, own: own[k], median: med, implied: toShare(med), lo: v.length ? toShare(Math.min(...v)) : null, hi: v.length ? toShare(Math.max(...v)) : null, count: v.length };
  });
}

// ---- Rimelighetssjekk ----
export function checksOf(a, x) {
  const out = [], add = (level, text) => out.push({ level, text });
  const h = historyOf(a), last = h.at(-1), c = a.company, r = x.res.base, s = a.scen.base, w = x.w;
  const p1 = (v) => (v * 100).toLocaleString('nb-NO', { maximumFractionDigits: 1 }) + ' %';
  const bank = /Financial/i.test(c.sector || '') && /Bank|Insurance|Capital Markets|Mortgage|Financial Conglomerates/i.test(c.industry || '');
  if (bank) add('bad', 'Dette er en bank eller et finansselskap. Gjeld er råvaren deres, så fri kontantstrøm og WACC gir lite mening. Bruk heller P/B mot egenkapitalavkastning eller en utbyttemodell.');
  if (/Credit Services/i.test(c.industry || '')) add('warn', 'Betalings- og kredittselskap: modellen passer for kortnettverk som Visa, men ikke for selskaper som selv låner ut penger.');
  if (/Conglomerates|Asset Management/i.test(c.industry || '') && !bank) add('warn', 'Eier selskapet først og fremst andre selskaper, bør det verdsettes på substansverdi (NAV) og ikke på kontantstrøm.');
  if (/Biotechnology/i.test(c.industry || '')) add('warn', 'Bioteknologi: verdien ligger ofte i produkter som ikke selges ennå. Historikken sier da lite om fremtiden.');
  if (!c.sector) add('warn', 'Fant ikke bransjen. Bransjevarslene er derfor ikke sjekket, for eksempel om dette er en bank.');
  if (r.perShare <= 0) add('bad', 'Modellen gir null eller negativ aksjeverdi. Antakelsene, som ofte bygger på år med tap, må endres før verdien kan brukes.');
  else if (r.perShare > c.price * 2.5 || r.perShare < c.price * 0.4) add('warn', 'Verdien ligger svært langt fra kursen. Feil i tallene eller antakelsene er mer sannsynlig enn at markedet bommer så mye.');
  if (/Real Estate/i.test(c.sector || '')) add('warn', 'Eiendomsselskaper verdsettes vanligvis på substansverdi (NAV). Bruk denne modellen som et supplement.');
  if (isCommodity(c)) add('warn', 'Råvareselskap: prisen på råvaren styrer resultatet mer enn en jevn vekstrate. Forslaget bruker derfor bare langsiktig vekst etter år 1. Sjekk hvilken pris marginene dine forutsetter.');
  for (const t of c.warnings || []) add('warn', t);
  if (c.historyError) add('warn', `Eldre regnskap ble ikke hentet: ${c.historyError} Prøv «Hent nye tall» om noen minutter.`);
  else if (!c.usedSec) add('info', 'Regnskapet dekker bare årene Yahoo har. Eldre år kan legges inn under Regnskap.');
  if (!a.rate) add('warn', `Klarte ikke å hente statsrenten for ${c.finCurrency}. 4 % er brukt i stedet. Skriv inn riktig risikofri rente under Avkastningskrav.`);
  if (a.rate && !a.rate.exact) add('warn', `Fant ingen statsrente for ${c.finCurrency}. Amerikansk rente er brukt. Skriv inn riktig risikofri rente under Avkastningskrav.`);
  if (!Number.isFinite(r.perShare)) add('bad', 'Verdien kan ikke regnes ut. Vanlige årsaker er manglende tall i regnskapet eller terminalvekst på nivå med avkastningskravet.');
  if (r.tvShare > 0.75) add('warn', `Terminalverdien er ${p1(r.tvShare)} av selskapsverdien. Verdien hviler mest på det som skjer etter prognosen.`);
  if (a.terminal === 'gordon' && s.gT > w.rf) add('warn', `Terminalveksten (${p1(s.gT)}) er høyere enn risikofri rente (${p1(w.rf)}). Da vokser selskapet til slutt raskere enn økonomien.`);
  if (a.terminal === 'multiple' && r.impliedG > w.rf) add('warn', `Exit-multippelen forutsetter ${p1(r.impliedG)} evig vekst. Det er høyere enn risikofri rente.`);
  if (w.used < 0.055) add('warn', `Avkastningskravet er lavt (${p1(w.used)}). Beta fra historiske kurser blir ofte for lav for aksjer som svinger lite med indeksen.`);
  if (w.used > 0.15) add('warn', `Avkastningskravet er høyt (${p1(w.used)}).`);
  if (/Auto Manufacturers|Farm & Heavy/i.test(c.industry || '')) add('warn', 'Produsenter av biler og maskiner har ofte et eget finansselskap. Gjelden der hører til utlån og kunder, og bør holdes utenfor. Sjekk tallet under Regnskap.');
  if (!h.some((y) => num(y.margin))) add('bad', 'Driftsresultat mangler i regnskapet. Marginen på 10 % er bare en plassholder.');
  const pe = ownMultiples(a).pe;
  if (pe != null && pe < 1.5) add('bad', `P/E er ${pe.toLocaleString('nb-NO', { maximumFractionDigits: 2 })}. Antall aksjer er trolig feil, for eksempel fordi selskapet har flere aksjeklasser. Rett det under Regnskap.`);
  const r2 = x.sheet.at('H9');
  if (a.wacc.beta == null && a.wacc.override == null && r2 < 0.15) add('warn', `Beta er usikker: indeksen forklarer bare ${p1(r2)} av svingningene i aksjen.`);
  if (a.mode === 'full') {
    const g = (r.rows.at(-1).revenue / last.revenue) ** (1 / a.n) - 1, hc = cagr(h, 'revenue', 10);
    if (num(hc) && g > Math.max(hc, 0.02) + 0.05) add('warn', `Omsetningen vokser ${p1(g)} i året i prognosen, mot ${p1(hc)} historisk.`);
    const best = Math.max(...h.map((y) => y.margin).filter(num));
    if (fin(best) && s.margin[a.n - 1] > best + 0.01) add('warn', `EBIT-marginen ender på ${p1(s.margin[a.n - 1])}. Den har aldri vært over ${p1(best)}.`);
    if (s.capex[a.n - 1] < s.da[a.n - 1] * 0.9 && s.gT > 0) add('warn', 'Investeringene er lavere enn avskrivningene i siste år. Et selskap som skal vokse evig, må minst erstatte det som slites ut.');
    if (s.capex[a.n - 1] > s.da[a.n - 1] * 1.6) add('info', 'Investeringene er langt høyere enn avskrivningene helt til siste år. Det trekker terminalverdien ned. Vurder å trappe dem ned mot slutten.');
  } else {
    const f = startFcff(a, h).v, m3 = avg(h.slice(-3).map((y) => y.fcff));
    if (num(f) && num(m3) && Math.abs(f - m3) > 0.3 * Math.abs(m3)) add('warn', `Startåret avviker ${p1(f / m3 - 1)} fra snittet for de siste tre årene. Vurder snitt eller siste tolv måneder.`);
    if (f <= 0) add('bad', 'Fri kontantstrøm er negativ i startåret. Den enkle modusen fungerer ikke da. Bruk full pro forma.');
  }
  const jump = h.slice(-3).filter((y) => num(y.growth) && Math.abs(y.growth) > 0.25).sort((p, q) => Math.abs(q.growth) - Math.abs(p.growth))[0];
  if (jump) add('warn', `Omsetningen endret seg ${p1(jump.growth)} i ${jump.year}. Sjekk om det skyldes oppkjøp, salg eller omarbeidede tall, for da er historisk vekst en dårlig rettesnor.`);
  if (last && Date.parse(c.priceDate) - Date.parse(last.end) > 300 * 864e5 && a.mode === 'simple' && a.fcfSource === 'last') add('info', `Siste årsregnskap er fra ${last.end}. Siste tolv måneder kan være et bedre utgangspunkt.`);
  if (bridgeOf(a).investments > 0.1 * Math.abs(r.equity)) add('info', 'Finansielle investeringer utgjør en stor del av verdien. Sett dem til 0 hvis resultatet fra dem alt ligger i driftsresultatet.');
  if (Math.abs(x.probSum - 1) > 0.001) add('warn', `Sannsynlighetene summerer til ${p1(x.probSum)}. Verdien er skalert til 100 %.`);
  if (!(x.res.bear.perShare <= x.res.base.perShare && x.res.base.perShare <= x.res.bull.perShare)) add('warn', 'Scenarioene ligger ikke i rekkefølgen bear, base, bull.');
  if (x.res.bear.equity < 0) add('info', 'I bear-scenarioet er gjelden større enn selskapsverdien. Aksjeverdien vises da som negativ, men taket på tapet er kursen.');
  const alt = x.other.base.perShare;
  if (Number.isFinite(alt) && r.perShare > 0 && Math.abs(alt / r.perShare - 1) > 0.5) add('info', 'Enkel og full modell gir svært ulik verdi. Finn ut hvilken antakelse som skaper forskjellen.');
  return out;
}

export function summaryOf(a, x) {
  const ok = (v) => (Number.isFinite(v) ? v : null);
  return { ticker: a.company.ticker, name: a.company.name, currency: a.company.priceCurrency, price: a.company.price, priceDate: a.company.priceDate, value: ok(x.weighted), bear: ok(x.res.bear.perShare), bull: ok(x.res.bull.perShare), implied: x.rev.base.fcfGrowth.ok ? x.rev.base.fcfGrowth.value : null, rec: a.notes.rec || '' };
}
