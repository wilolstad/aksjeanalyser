// Regnskap, kurser og søk fra Yahoo Finance (uoffisielt API, uten nøkkel).
const UA = { 'User-Agent': 'Mozilla/5.0' };
export class SourceError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

async function getJson(url, ttl = 3600) {
  let r;
  try {
    r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '300-599': 0 } } });
  } catch {
    throw new SourceError('Yahoo svarte ikke. Prøv igjen om litt.', 504);
  }
  if (r.status === 404) throw new SourceError('Fant ikke tickeren hos Yahoo.', 404);
  if (r.status === 429) throw new SourceError('Yahoo begrenser antall forespørsler akkurat nå. Prøv igjen om noen minutter.', 503);
  if (!r.ok) throw new SourceError(`Yahoo svarte med feil ${r.status}.`);
  return r.json();
}

const FIELDS = {
  revenue: ['TotalRevenue', 'OperatingRevenue'],
  ebit: ['OperatingIncome', 'EBIT'],
  ebitAll: ['EBIT'],
  da: ['ReconciledDepreciation'],
  cfo: ['OperatingCashFlow'],
  capex: ['CapitalExpenditure'],
  sbc: ['StockBasedCompensation'],
  pretax: ['PretaxIncome'],
  tax: ['TaxProvision'],
  interest: ['InterestExpense', 'InterestExpenseNonOperating'],
  netIncome: ['NetIncomeContinuousOperations', 'NetIncomeCommonStockholders'],
  totalDebt: ['TotalDebt'],
  cash: ['CashCashEquivalentsAndShortTermInvestments', 'CashAndCashEquivalents'],
  investments: ['InvestmentsAndAdvances'],
  minority: ['MinorityInterest'],
  preferred: ['PreferredStockEquity'],
  equity: ['StockholdersEquity'],
  currentAssets: ['CurrentAssets'],
  currentLiabilities: ['CurrentLiabilities'],
  currentDebt: ['CurrentDebtAndCapitalLeaseObligation'],
  shares: ['OrdinarySharesNumber'],
};
const FLOW = ['revenue', 'ebit', 'ebitAll', 'da', 'cfo', 'capex', 'sbc', 'pretax', 'tax', 'interest', 'netIncome'];
const STOCK = ['totalDebt', 'cash', 'investments', 'minority', 'preferred', 'equity', 'shares'];

// Regnskapsår som slutter de første dagene i januar hører til året før.
export const fiscalYear = (iso) => new Date(Date.parse(iso) - 10 * 864e5).getUTCFullYear();

export function parseSeries(json) {
  const out = {};
  for (const r of json?.timeseries?.result || []) {
    const k = r.meta?.type?.[0];
    const v = (r[k] || []).filter((x) => x?.reportedValue?.raw != null);
    if (v.length) out[k] = v.map((x) => ({ date: x.asOfDate, v: x.reportedValue.raw, cur: x.currencyCode }));
  }
  return out;
}

export function buildYears(s) {
  const years = {};
  for (const [field, names] of Object.entries(FIELDS)) {
    for (const n of names) {
      for (const p of s['annual' + n] || []) {
        const y = (years[fiscalYear(p.date)] ??= { end: p.date });
        y[field] ??= p.v;
      }
    }
  }
  for (const y of Object.values(years)) finishYear(y);
  return years;
}

export function finishYear(y) {
  if (y.capex != null) y.capex = Math.abs(y.capex);
  if (y.interest != null) y.interest = Math.abs(y.interest);
  if (y.currentAssets != null && y.currentLiabilities != null)
    y.nwc = y.currentAssets - (y.cash || 0) - (y.currentLiabilities - (y.currentDebt || 0));
  delete y.currentAssets; delete y.currentLiabilities; delete y.currentDebt;
  return y;
}

const MINOR = { GBp: ['GBP', 100], GBX: ['GBP', 100], ZAc: ['ZAR', 100], ILA: ['ILS', 100] };
export const normCurrency = (c) => MINOR[c] || [c, 1];

// Yahoo oppgir ordinære aksjer også for depotbevis (ADR). Yahoos egen EV/EBITDA avslører forholdstallet.
export function adrRatio({ price, fx, shares, debt, cash, yahooEvEbitda, ebitda }) {
  if (!(yahooEvEbitda > 0 && ebitda > 0 && shares > 0 && fx > 0)) return 1;
  const implied = yahooEvEbitda * ebitda - debt + cash;
  if (implied <= 0) return 1;
  const r = ((price / fx) * shares) / implied;
  if (r > 0.6 && r < 1.7) return 1;
  const known = [0.1, 0.2, 0.25, 0.5, 2, 3, 4, 5, 8, 10, 20, 25, 40, 50, 100];
  const best = known.reduce((a, b) => (Math.abs(Math.log(b / r)) < Math.abs(Math.log(a / r)) ? b : a));
  return Math.abs(Math.log(best / r)) < 0.3 ? best : 1;
}

const chartUrl = (t, q) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(t)}?${q}`;

export async function fxRate(from, to) {
  if (from === to) return 1;
  const j = await getJson(chartUrl(`${from}${to}=X`, 'range=5d&interval=1d'));
  const p = j.chart?.result?.[0]?.meta?.regularMarketPrice;
  if (!(p > 0)) throw new SourceError(`Fant ikke valutakurs ${from}/${to}.`);
  return p;
}

export async function search(q) {
  const j = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`);
  return (j.quotes || []).filter((x) => x.quoteType === 'EQUITY' && x.symbol)
    .map((x) => ({ ticker: x.symbol, name: x.longname || x.shortname || x.symbol, exchange: x.exchDisp || x.exchange, sector: x.sector, industry: x.industry }));
}

// Forslag til sammenlignbare selskaper. Yahoo gir «andre ser også på», som blander bransjer,
// så hver kandidat slås opp og beholdes bare hvis bransjen eller sektoren er den samme.
const nameKey = (s) => String(s || '').toUpperCase().replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).slice(0, 2).join(' ');
const WEEK = 7 * 86400;
const lookup = async (t) => {
  const j = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(t)}&quotesCount=4&newsCount=0`, WEEK);
  const x = (j.quotes || []).find((q) => q.symbol === t && q.quoteType === 'EQUITY');
  return x ? { ticker: t, name: x.longname || x.shortname || t, sector: x.sector, industry: x.industry } : null;
};
const alsoWatched = async (t) => {
  const j = await getJson(`https://query1.finance.yahoo.com/v6/finance/recommendationsbysymbol/${encodeURIComponent(t)}?count=20`, 86400);
  return (j.finance?.result?.[0]?.recommendedSymbols || []).map((x) => x.symbol);
};
export async function similar(ticker) {
  const own = await lookup(ticker);
  if (!own?.sector) return { industry: null, sector: null, same: [], near: [] };
  const key = nameKey(own.name);
  // Noteringen i USA gir ofte internasjonale konkurrenter, den lokale gir naboer på samme børs.
  const others = (await search(own.name).catch(() => [])).filter((x) => x.ticker !== ticker && nameKey(x.name) === key)
    .map((x) => x.ticker).sort((a, b) => a.includes('.') - b.includes('.')).slice(0, 1);
  const lists = await Promise.all([alsoWatched(ticker), ...others.map((t) => alsoWatched(t).catch(() => []))]);
  const found = await Promise.all([...new Set(lists.flat())].filter((t) => t !== ticker).slice(0, 40).map((t) => lookup(t).catch(() => null)));
  const seen = new Set([key]), uniq = found.filter((x) => x && !seen.has(nameKey(x.name)) && seen.add(nameKey(x.name)));
  const pick = (f) => uniq.filter(f).slice(0, 8).map(({ ticker: t, name }) => ({ ticker: t, name }));
  return { industry: own.industry, sector: own.sector, same: pick((x) => x.industry === own.industry), near: pick((x) => x.sector === own.sector && x.industry !== own.industry) };
}

export async function company(ticker) {
  const types = Object.values(FIELDS).flat().map((n) => 'annual' + n);
  for (const f of FLOW) types.push(...FIELDS[f].map((n) => 'trailing' + n));
  for (const f of STOCK) types.push(...FIELDS[f].map((n) => 'quarterly' + n));
  types.push('trailingEnterprisesValueEBITDARatio');
  const p2 = Math.floor(Date.now() / 1000);
  const [ts, ch, hits] = await Promise.all([
    getJson(`https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(ticker)}?type=${types.join(',')}&period1=1262304000&period2=${p2}`),
    getJson(chartUrl(ticker, 'range=5d&interval=1d'), 300),
    search(ticker).catch(() => []),
  ]);
  const meta = ch.chart?.result?.[0]?.meta;
  if (!meta?.regularMarketPrice) throw new SourceError('Fant ingen kurs for tickeren.', 404);
  const s = parseSeries(ts);
  const years = buildYears(s);
  if (!Object.keys(years).length) throw new SourceError('Yahoo har ikke regnskapstall for dette selskapet.', 404);

  const lastOf = (prefix, f) => {
    for (const n of FIELDS[f]) { const a = s[prefix + n]; if (a) return a.at(-1); }
    return null;
  };
  const latest = {};
  for (const f of STOCK) {
    const q = lastOf('quarterly', f), a = lastOf('annual', f);
    const best = q && (!a || q.date >= a.date) ? q : a;
    if (best) { latest[f] = best.v; if (f === 'totalDebt' || (f === 'cash' && !latest.date)) latest.date = best.date; }
  }
  const ttm = {};
  for (const f of FLOW) { const x = lastOf('trailing', f); if (x) { ttm[f] = x.v; if (f === 'revenue') ttm.date = x.date; } }
  if (ttm.capex != null) ttm.capex = Math.abs(ttm.capex);
  if (ttm.interest != null) ttm.interest = Math.abs(ttm.interest);

  const finCurrency = (s.annualOperatingRevenue || s.annualTotalRevenue || Object.values(s)[0]).at(-1).cur || meta.currency;
  const [priceCurrency, div] = normCurrency(meta.currency);
  const price = meta.regularMarketPrice / div;
  const fx = await fxRate(finCurrency, priceCurrency);
  const warnings = [];
  const adr = adrRatio({
    price, fx, shares: latest.shares, debt: latest.totalDebt || 0, cash: latest.cash || 0,
    yahooEvEbitda: s.trailingEnterprisesValueEBITDARatio?.at(-1).v, ebitda: (ttm.ebitAll ?? ttm.ebit) + ttm.da,
  });
  if (adr !== 1) {
    latest.shares /= adr;
    warnings.push(`Aksjen ser ut til å være et depotbevis (ADR) der ett bevis tilsvarer ${adr} ordinære aksjer. Antall aksjer er justert. Sjekk forholdstallet.`);
  }
  delete ttm.ebitAll;
  for (const y of Object.values(years)) delete y.ebitAll;
  const hit = hits.find((h) => h.ticker.toUpperCase() === ticker.toUpperCase());
  return {
    ticker: meta.symbol || ticker, name: meta.longName || hit?.name || ticker, exchange: meta.fullExchangeName,
    sector: hit?.sector || null, industry: hit?.industry || null,
    price, priceCurrency, priceDate: new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10),
    low52: meta.fiftyTwoWeekLow ? meta.fiftyTwoWeekLow / div : null, high52: meta.fiftyTwoWeekHigh ? meta.fiftyTwoWeekHigh / div : null,
    finCurrency, fx, years, latest, ttm, warnings,
  };
}

export async function prices(ticker) {
  const j = await getJson(chartUrl(ticker, 'range=10y&interval=1d'));
  const r = j.chart?.result?.[0];
  if (!r?.timestamp) throw new SourceError('Fant ingen historiske kurser.', 404);
  const adj = r.indicators.adjclose?.[0]?.adjclose || r.indicators.quote[0].close;
  const off = r.meta.gmtoffset || 0;
  const rows = [];
  r.timestamp.forEach((t, i) => {
    if (adj[i] > 0) rows.push([new Date((t + off) * 1000).toISOString().slice(0, 10), +adj[i].toFixed(4)]);
  });
  return { ticker: r.meta.symbol, name: r.meta.longName || ticker, currency: r.meta.currency, rows };
}
