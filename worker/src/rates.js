// Tiårs statsrente i valutaen regnskapet føres i.
import { SourceError } from './yahoo.js';
const get = async (u) => {
  const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(12000), cf: { cacheTtl: 21600, cacheEverything: true } });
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
    const [h, d] = (await (await get('https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y?format=csvdata&lastNObservations=1')).text()).trim().split('\n').map((l) => l.split(','));
    return { rate: +d[h.indexOf('OBS_VALUE')] / 100, date: d[h.indexOf('TIME_PERIOD')], source: 'Eurosonen AAA 10 år (ESB)' };
  },
  SEK: async () => {
    const j = await (await get('https://api.riksbank.se/swea/v1/Observations/Latest/SEGVB10YC')).json();
    return { rate: j.value / 100, date: j.date, source: 'Sverige 10 år (Riksbanken)' };
  },
};
SRC.DKK = async () => { const r = await SRC.EUR(); return { ...r, source: r.source + ', brukt for DKK siden kronen er låst til euro' }; };

export async function rate(currency) {
  if (SRC[currency]) {
    const r = await SRC[currency]();
    if (Number.isFinite(r.rate)) return { ...r, exact: true };
  }
  const r = await SRC.USD();
  return { ...r, exact: false };
}
