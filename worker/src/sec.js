// Eldre regnskapsår fra SEC. Henter ett og ett begrep, fordi hele selskapsfilen er for tung for gratis Workers.
import { fiscalYear, finishYear, SourceError } from './yahoo.js';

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
  headers: { 'User-Agent': env.SEC_USER_AGENT || 'aksjeanalyser/1.0' }, signal: AbortSignal.timeout(15000), cf: { cacheTtl: ttl, cacheEverything: true },
});

const norm = (s) => s.toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim().split(/\s+/)[0];

// Tekstsøk i stedet for JSON.parse: filen er stor, og Workers har lite prosessortid.
export function findCik(text, ticker, name) {
  const [base, suffix] = ticker.toUpperCase().split('.');
  const m = text.match(new RegExp(`\\{[^{}]*"ticker":"${base.replace(/[^A-Z0-9-]/g, '')}"[^{}]*\\}`));
  if (!m) return null;
  const hit = JSON.parse(m[0]);
  if (suffix && norm(hit.title) !== norm(name || '')) return null;
  return String(hit.cik_str).padStart(10, '0');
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

export async function history(ticker, name, currency, env) {
  const tk = await get('https://www.sec.gov/files/company_tickers.json', env, 86400);
  if (!tk.ok) throw new SourceError(`SEC svarte med feil ${tk.status}.`);
  const cik = findCik(await tk.text(), ticker, name);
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
