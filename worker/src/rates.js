// Tiårs statsrente i valutaen regnskapet føres i.
import { SourceError } from './yahoo.js';
const get = async (u, headers = {}) => {
  let r;
  try {
    r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0', ...headers }, signal: AbortSignal.timeout(12000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 21600, '300-599': 0 } } });
  } catch { throw new SourceError('Rentekilden svarte ikke.', 504); }
  if (!r.ok) throw new SourceError(`Rentekilden svarte med feil ${r.status}.`);
  return r;
};
const SRC = {
  USD: async () => {
    const m = (await (await get('https://query1.finance.yahoo.com/v8/finance/chart/%5ETNX?range=5d&interval=1d')).json()).chart.result[0].meta;
    return { rate: m.regularMarketPrice / 100, date: new Date(m.regularMarketTime * 1000).toISOString().slice(0, 10), source: 'USA 10 år (Yahoo)' };
  },
  NOK: async () => {
    const row = (await (await get('https://data.norges-bank.no/api/data/GOVT_GENERIC_RATES/B.10Y.GBON?format=csv&lastNObservations=1')).text()).trim().split('\n').at(-1).split(';');
    return { rate: +row.at(-1) / 100, date: row.at(-2), source: 'Norge 10 år (Norges Bank)' };
  },
  EUR: async () => {
    const [h, d] = (await (await get('https://api.statistiken.bundesbank.de/rest/data/BBSIS/D.I.ZST.ZI.EUR.S1311.B.A604.R10XX.R.A.A._Z._Z.A?lastNObservations=1', { Accept: 'application/vnd.sdmx.data+csv' })).text()).trim().split(/\r?\n/).map((l) => l.split(';'));
    return { rate: +d[h.indexOf('OBS_VALUE')] / 100, date: d[h.indexOf('TIME_PERIOD')], source: 'Tyskland 10 år (Bundesbank)' };
  },
  SEK: async () => {
    const j = await (await get('https://api.riksbank.se/swea/v1/Observations/Latest/SEGVB10YC')).json();
    return { rate: j.value / 100, date: j.date, source: 'Sverige 10 år (Riksbanken)' };
  },
};
SRC.DKK = async () => { const r = await SRC.EUR(); return { ...r, source: r.source + ', brukt for DKK siden kronen er låst til euro' }; };

// Valutaer uten egen kilde over: OECDs tiårsrenter. Månedssnitt, siste publiserte måned.
const OECD = { GBP: ['GBR', 'Storbritannia'], JPY: ['JPN', 'Japan'], CHF: ['CHE', 'Sveits'], CAD: ['CAN', 'Canada'], AUD: ['AUS', 'Australia'], NZD: ['NZL', 'New Zealand'], KRW: ['KOR', 'Sør-Korea'], PLN: ['POL', 'Polen'], ILS: ['ISR', 'Israel'], ZAR: ['ZAF', 'Sør-Afrika'], MXN: ['MEX', 'Mexico'] };
for (const [currency, [code, land]] of Object.entries(OECD)) {
  SRC[currency] = async () => {
    const from = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 7);
    const url = `https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_FINMARK,4.0/${code}.M.IRLT.PA.....?startPeriod=${from}&dimensionAtObservation=AllDimensions&format=csvfile`;
    const [h, ...rows] = (await (await get(url)).text()).trim().split(/\r?\n/).map((l) => l.split(','));
    const t = h.indexOf('TIME_PERIOD'), v = h.indexOf('OBS_VALUE');
    const last = rows.filter((x) => /^\d{4}-\d\d$/.test(x[t]) && Number.isFinite(parseFloat(x[v]))).sort((a, b) => a[t].localeCompare(b[t])).at(-1);
    if (!last) throw new SourceError('Fant ingen rente hos OECD.');
    return { rate: parseFloat(last[v]) / 100, date: `${last[t]}-01`, source: `${land} 10 år, månedssnitt (OECD)` };
  };
}

export async function rate(currency) {
  if (SRC[currency]) {
    const r = await SRC[currency]();
    if (Number.isFinite(r.rate)) return { ...r, exact: true };
  }
  const r = await SRC.USD();
  return { ...r, exact: false };
}
