// Eldre regnskapsår fra SEC. Henter ett og ett begrep, fordi hele selskapsfilen er for tung for gratis Workers.
import { fiscalYear, finishYear, SourceError } from './yahoo.js';
import { TICKERS } from './sec-tickers.js';

const CONCEPTS = {
  'us-gaap': {
    revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
    ebit: ['OperatingIncomeLoss'],
    da: ['DepreciationDepletionAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'DepreciationAndAmortization'],
    cfo: ['NetCashProvidedByUsedInOperatingActivities'],
    capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
    sbc: ['ShareBasedCompensation'],
    pretax: ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'],
    tax: ['IncomeTaxExpenseBenefit'],
    interest: ['InterestExpense', 'InterestExpenseNonoperating'],
    netIncome: ['NetIncomeLoss'],
    equity: ['StockholdersEquity'],
  },
  'ifrs-full': {
    revenue: ['Revenue', 'RevenueFromContractsWithCustomers'],
    ebit: ['ProfitLossFromOperatingActivities'],
    da: ['DepreciationAmortisationAndImpairmentLossReversalOfImpairmentLossRecognisedInProfitOrLoss', 'DepreciationAndAmortisationExpense', 'AdjustmentsForDepreciationAndAmortisationExpense'],
    cfo: ['CashFlowsFromUsedInOperatingActivities'],
    capex: ['PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities', 'PurchaseOfPropertyPlantAndEquipmentIntangibleAssetsOtherThanGoodwillInvestmentPropertyAndOtherNoncurrentAssets'],
    pretax: ['ProfitLossBeforeTax'],
    tax: ['IncomeTaxExpenseContinuingOperations'],
    interest: ['InterestExpense', 'FinanceCosts'],
    netIncome: ['ProfitLoss'],
    equity: ['EquityAttributableToOwnersOfParent'],
  },
};

const get = (url, env, ttl) => fetch(url, {
  headers: { 'User-Agent': env.SEC_USER_AGENT || 'aksjeanalyser/1.0' }, signal: AbortSignal.timeout(15000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '404': ttl, '400-403': 0, '405-599': 0 } },
});

const norm = (s) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().split(/\s+/)[0];

// Listen har én linje per selskap: TICKER|CIK|FØRSTE ORD I NAVNET. Den ligger fast i koden (npm run tickers),
// fordi SEC ofte avviser nedlasting av den fra delte skyadresser.
export const tickerList = (json) => Object.values(json).map((x) => `${x.ticker.toUpperCase()}|${x.cik_str}|${norm(x.title)}`).join('\n');

export function findCik(list, ticker, name) {
  const [base, suffix] = ticker.toUpperCase().split('.');
  const text = `\n${list}\n`, at = text.indexOf(`\n${base}|`);
  if (at < 0) return null;
  const [, cik, title] = text.slice(at + 1, text.indexOf('\n', at + 1)).split('|');
  if (suffix && title !== norm(name || '')) return null;
  return cik.padStart(10, '0');
}

export function annualValues(json, currency) {
  const best = {};
  for (const x of json?.units?.[currency] || []) {
    if (!/^(10-K|20-F|40-F|10-KT)/.test(x.form || '')) continue;
    if (x.start) {
      const days = (Date.parse(x.end) - Date.parse(x.start)) / 864e5;
      if (days < 340 || days > 385) continue;
    }
    if (!best[x.end] || x.filed > best[x.end].filed) best[x.end] = x;
  }
  return Object.values(best).map((x) => ({ end: x.end, v: x.val }));
}

export async function history(ticker, name, currency, env, tickers = TICKERS) {
  if (!tickers) throw new SourceError('Selskapslisten fra SEC mangler.', 503);
  const cik = findCik(tickers, ticker, name);
  if (!cik) return { years: {} };
  for (const tax of currency === 'USD' ? ['us-gaap', 'ifrs-full'] : ['ifrs-full', 'us-gaap']) {
    const years = {};
    const one = async (field, tag) => {
      const r = await get(`https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/${tax}/${tag}.json`, env, 86400);
      // 404 betyr at selskapet ikke bruker begrepet. Alt annet er en feil og må ikke se ut som manglende tall.
      if (r.status === 404) return { field, vals: [] };
      if (!r.ok) throw new SourceError(r.status === 429 ? 'SEC begrenser antall forespørsler akkurat nå.' : `SEC svarte med feil ${r.status}.`, 503);
      return { field, vals: annualValues(await r.json(), currency) };
    };
    const rev = await Promise.all(CONCEPTS[tax].revenue.map((t) => one('revenue', t)));
    if (!rev.some((r) => r.vals.length)) continue;
    const jobs = Object.entries(CONCEPTS[tax]).filter(([f]) => f !== 'revenue').flatMap(([f, tags]) => tags.map((t) => [f, t]));
    const rest = [];
    // SEC tillater ti forespørsler i sekundet.
    for (let i = 0; i < jobs.length; i += 4) {
      await new Promise((ok) => setTimeout(ok, 500));
      rest.push(...(await Promise.all(jobs.slice(i, i + 4).map(([f, t]) => one(f, t)))));
    }
    const ends = new Set(rev.flatMap((r) => r.vals.map((v) => v.end)));
    for (const { field, vals } of [...rev, ...rest])
      for (const v of vals) {
        if (!ends.has(v.end)) continue;
        const y = (years[fiscalYear(v.end)] ??= { end: v.end });
        y[field] ??= v.v;
      }
    Object.values(years).forEach(finishYear);
    return { years };
  }
  return { years: {} };
}
