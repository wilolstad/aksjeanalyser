import { call, get, loginUrl, logout } from './api.js';
import * as M from './model.js';
import { SCEN, SCEN_NAME } from './model.js';
import { joinPrices, FREQ, LINKS, parseRef } from './sheet.js';
import { SheetView } from './sheetview.js';
import { fcffChart, football } from './charts.js';
import { esc, mill, pct, money, mult, dec, signed, date, edit, parse, DASH, whole } from './fmt.js';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
let current = '', owner = false, a = null, x = null, tab = 'sum', dirty = false, view = null, busy = false, priceCache = {}, lastCell = {};
const fin = Number.isFinite;

let toastTimer;
function toast(text, isErr = false) {
  const t = $('#toast'); t.textContent = text; t.className = isErr ? 'err' : ''; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, isErr ? 7000 : 3000);
}
async function guard(fn) {
  if (busy) return;
  busy = true; document.body.style.cursor = 'progress';
  try { await fn(); } catch (e) {
    if (e.status === 401 && owner) { owner = false; account(); }
    if (!e.status) console.error(e);
    toast(e.message, true);
  } finally { busy = false; document.body.style.cursor = ''; }
}
function account() {
  $('#account').innerHTML = owner ? '<button class="link" data-do="logout">Logg ut</button>' : `<a class="small muted" href="${loginUrl()}">Logg inn</a>`;
}

// ---- Autolagring ----
let rev = 0, saveTimer, chain = Promise.resolve(), saveError = '', conflict = false;
const statusText = () => saveError || (dirty ? 'Lagrer …' : a?.published ? 'Lagret, synlig for alle' : 'Lagret som utkast');
function showStatus() { const s = $('#status'); if (s) { s.textContent = statusText(); s.className = saveError ? 'small bad' : 'small muted'; } }
function later(ms) { clearTimeout(saveTimer); saveTimer = setTimeout(() => (busy ? later(400) : persist().catch(() => {})), ms); }
function touch() { dirty = true; rev++; if (!conflict) later(1200); showStatus(); }
// Lagringer går alltid etter hverandre, så en gammel aldri kan overskrive en ny.
const persist = () => { clearTimeout(saveTimer); return (chain = chain.catch(() => {}).then(saveNow)); };
async function saveNow() {
  const an = a, r0 = rev;
  if (!an || !dirty) return;
  const { published, updated, ...data } = an;
  try {
    const r = await call(`/api/analyses/${an.id}`, { method: 'PUT', body: { base: updated || null, published: !!published, summary: M.summaryOf(an, M.compute(an)), data } });
    an.updated = r.updated;
    if (a !== an) return;
    saveError = '';
    if (rev === r0) dirty = false; else later(1200);
  } catch (e) {
    if (a === an) {
      saveError = `Ikke lagret. ${e.status === 401 ? 'Innloggingen er utløpt. Logg inn i en ny fane, så lagres det herfra.' : e.message}`;
      conflict = e.status === 409;
      if (![400, 409, 413].includes(e.status)) later(10000);
    }
    throw e;
  } finally { showStatus(); }
}

// ---- Felter ----
const inp = (path, type, val, { auto = false, cls = '', label = '' } = {}) => {
  if (!owner) return type === 'pct' ? pct(val) : type === 'mill' ? mill(val) : dec(val);
  return `<input class="in ${auto ? 'auto' : ''} ${cls}" inputmode="decimal" data-set="${path}" data-type="${type}" value="${edit[type](val)}" aria-label="${esc(label || path)}">`;
};
const sel = (path, opts, val, label) => (owner ? `<select data-set="${path}" data-type="text" aria-label="${esc(label)}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : esc(opts.find(([v]) => String(v) === String(val))?.[1] ?? val));
const seg = (name, opts, val) => `<span class="seg" role="group">${opts.map(([v, t]) => `<button data-seg="${name}" data-v="${v}" aria-pressed="${v === val}">${t}</button>`).join('')}</span>`;

// ---- Oversikt ----
async function overview() {
  a = null; document.title = 'Aksjeanalyser';
  const list = await get('/api/analyses');
  app.innerHTML = `<h1>Aksjeanalyser</h1><p class="muted" style="margin-top:6px;max-width:65ch">Hva er selskapet verdt, og hva må skje for at dagens kurs skal gi mening? Åpne en analyse for å se regnskap, antakelser og utregning.</p>
  ${owner ? '<div class="search"><input id="q" type="search" placeholder="Ny analyse: søk etter selskap eller ticker" aria-label="Søk etter selskap" autocomplete="off"><div class="hits" hidden></div></div>' : ''}
  <div class="sec wrap">${list.length ? `<table class="list"><thead><tr><th>Selskap</th><th>Syn</th><th>Verdi per aksje</th><th>Kurs</th><th>Oppside</th><th>Innpriset FCF-vekst</th><th>Kursdato</th>${owner ? '<th></th>' : ''}</tr></thead><tbody>${list.map((r) => {
    const up = r.value == null ? NaN : r.value / r.price - 1;
    return `<tr data-open="${r.id}"><td><a href="#/a/${r.id}">${esc(r.name)}</a> <span class="muted small">${esc(r.ticker)}</span> ${r.published ? '' : '<span class="tag">Utkast</span>'}</td><td>${r.rec ? `<span class="tag rec-${esc(r.rec)}">${esc(r.rec)}</span>` : DASH}</td><td>${money(r.value)} ${esc(r.currency)}</td><td>${money(r.price)}</td><td class="${up > 0 ? 'good' : up < 0 ? 'bad' : ''}">${signed(up)}</td><td>${r.implied == null ? DASH : pct(r.implied) + ' i året'}</td><td>${date(r.priceDate)}</td>${owner ? `<td><button class="link danger" data-do="delete" data-id="${r.id}" data-name="${esc(r.name)}">Slett</button></td>` : ''}</tr>`;
  }).join('')}</tbody></table>` : `<p class="muted">${owner ? 'Du har ingen analyser ennå. Søk opp et selskap for å starte.' : 'Ingen analyser er publisert ennå.'}</p>`}</div>`;
  if (owner) searchBox($('.search'), (t) => create(t));
}
function searchBox(box, pick) {
  const q = $('input', box), hits = $('.hits', box);
  let timer, seq = 0;
  q.addEventListener('input', () => {
    clearTimeout(timer);
    const n = ++seq;
    if (q.value.trim().length < 2) { hits.hidden = true; return; }
    timer = setTimeout(async () => {
      try {
        const r = await get('/api/search', { q: q.value.trim() });
        if (n !== seq) return;
        hits.innerHTML = r.length ? r.map((h) => `<button data-t="${esc(h.ticker)}"><span><b>${esc(h.name)}</b></span><span class="muted">${esc(h.ticker)} · ${esc(h.exchange)}</span></button>`).join('') : '<p class="muted" style="padding:10px 14px">Ingen treff.</p>';
        hits.hidden = false;
      } catch (e) { toast(e.message, true); }
    }, 250);
  });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('button', hits)?.click(); } if (e.key === 'Escape') hits.hidden = true; });
  hits.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (b) { hits.hidden = true; pick(b.dataset.t); } });
}

// ---- Henting ----
async function fetchCompany(ticker, old) {
  const c = await get('/api/company', { ticker });
  const sec = await get('/api/history', { ticker: c.ticker, name: c.name, currency: c.finCurrency }).catch((e) => ({ years: old?.years || {}, error: e.message }));
  const m = M.mergeHistory(c.years, sec.years);
  return { ...c, years: m.years, usedSec: m.usedSec, historyError: sec.error || null };
}
async function loadPrices(an) {
  const s = an.sheet, load = async (t) => (priceCache[t] ??= await get('/api/prices', { ticker: t }));
  const [st, ix] = await Promise.all([load(an.company.ticker), load(s.index)]);
  const rows = joinPrices(st.rows, ix.rows, s.freq, +s.years, today());
  if (rows.length < 4) throw new Error('For få felles handelsdager mellom aksjen og indeksen.');
  s.rows = rows; s.indexName = M.INDEXES[s.index] || ix.name;
}
const create = (ticker) => guard(async () => {
  app.innerHTML = `<p class="muted pad">Henter regnskap og kurser for ${esc(ticker)} …</p>`;
  try {
    const c = await fetchCompany(ticker);
    const rate = await get('/api/rate', { currency: c.finCurrency }).catch(() => null);
    const an = M.newAnalysis(c, rate, today());
    priceCache = {};
    await loadPrices(an).catch((e) => toast(`Regnskapet er hentet, men ikke kursene: ${e.message}`, true));
    a = an; touch(); tab = 'sum'; view = null;
    current = `#/a/${a.id}`; history.replaceState(null, '', current);
    render();
  } catch (e) { await overview(); throw e; }
});

// ---- Analyse ----
const TABS = [['sum', 'Sammendrag'], ['acc', 'Regnskap'], ['dcf', 'DCF'], ['rev', 'Omvendt DCF'], ['wacc', 'Avkastningskrav'], ['mult', 'Multipler']];
const REV = {
  fcfGrowth: ['Vekst i fri kontantstrøm', 'Fast årlig vekst gjennom hele prognosen, med enkel modell'],
  revGrowth: ['Omsetningsvekst', 'Fast årlig vekst, med marginene dine låst'],
  margin: ['EBIT-margin', 'Fast margin alle år, med veksten din låst'],
  terminalG: ['Langsiktig vekst', 'Evig vekst etter prognosen, med Gordon Growth'],
  irr: ['Forventet avkastning (IRR)', 'Årlig avkastning på hele selskapet hvis antakelsene dine stemmer'],
};

function render() {
  if (!a) return;
  x = M.compute(a);
  const c = a.company, s = a.active, r = x.res[s], cur = c.priceCurrency, imp = x.rev[s].fcfGrowth;
  document.title = `${c.name} · Aksjeanalyser`;
  const keep = document.activeElement?.dataset?.set, scrolls = [...app.querySelectorAll('[data-keep]')].map((e) => [e.dataset.keep, e.scrollLeft]);
  app.innerHTML = `<div class="head"><div><h1>${esc(c.name)}</h1><p class="muted" style="margin-top:4px">${esc([c.ticker, c.exchange, c.industry].filter(Boolean).join(' · '))}${a.notes.rec ? ` <span class="tag rec-${esc(a.notes.rec)}">${esc(a.notes.rec)}</span>` : ''} ${owner && !a.published ? '<span class="tag">Utkast</span>' : ''}</p></div>
  ${owner ? `<div class="row"><span id="status" role="status" class="small ${saveError ? 'bad' : 'muted'}">${esc(statusText())}</span><button data-do="refresh">Hent nye tall</button><button data-do="publish">${a.published ? 'Avpubliser' : 'Publiser'}</button><button class="danger" data-do="delete" data-id="${a.id}" data-name="${esc(c.name)}">Slett</button></div>` : ''}</div>
  <div class="hero"><div><div class="k">Verdi per aksje, vektet</div><div class="v">${money(x.weighted)} <small>${esc(cur)}</small></div><div class="small muted">${SCEN.map((k) => `${SCEN_NAME[k]} ${money(x.res[k].perShare)}`).join(' · ')}</div></div>
  <div><div class="k">Kurs ${date(c.priceDate)}</div><div class="v">${money(c.price)} <small>${esc(cur)}</small></div></div>
  <div><div class="k">Oppside</div><div class="v ${x.upside > 0 ? 'good' : 'bad'}">${signed(x.upside)}</div></div>
  <div><div class="k">Markedet priser inn</div><div class="v">${imp.ok ? pct(imp.value) : DASH}</div><div class="small muted">årlig FCF-vekst i ${a.n} år</div></div></div>
  <div class="bar"><div class="tabs" role="tablist">${TABS.map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${t}</button>`).join('')}</div>
  <div class="row" style="padding:6px 0">${seg('mode', [['full', 'Full pro forma'], ['simple', 'Enkel FCF']], a.mode)}${seg('active', SCEN.map((k) => [k, SCEN_NAME[k]]), s)}</div></div>
  <div id="view">${{ sum: vSum, acc: vAcc, dcf: vDcf, rev: vRev, wacc: vWacc, mult: vMult }[tab](r)}</div>`;
  if (tab === 'wacc') {
    view ??= new SheetView({
      readonly: !owner, getSheet: () => x.sheet,
      onEdit: (ch) => {
        const old = {};
        for (const [k, v] of Object.entries(ch)) { old[k] = a.sheet.edits[k]; if (v === undefined) delete a.sheet.edits[k]; else a.sheet.edits[k] = v; }
        touch(); x = M.compute(a); queueMicrotask(updateAroundSheet);
        return old;
      },
    });
    view.mount($('#grid'));
  }
  if (tab === 'mult' && owner && $('.search')) searchBox($('.search'), addPeer);
  for (const [k, v] of scrolls) { const e = $(`[data-keep="${k}"]`); if (e) e.scrollLeft = v; }
  if (keep) { const e = $(`[data-set="${CSS.escape(keep)}"]`); e?.focus({ preventScroll: true }); if (e?.classList.contains('in')) e.select(); }
}
// Oppdaterer alt rundt regnearket uten å bygge selve rutenettet på nytt.
function updateAroundSheet() {
  const g = $('#grid'), hero = $('.hero');
  if (!g || !hero) return;
  const box = $('#wacc-box'); if (box) box.innerHTML = waccBox();
  const v = hero.querySelectorAll('.v'), imp = x.rev[a.active].fcfGrowth;
  v[0].innerHTML = `${money(x.weighted)} <small>${esc(a.company.priceCurrency)}</small>`;
  v[2].textContent = signed(x.upside); v[2].className = `v ${x.upside > 0 ? 'good' : 'bad'}`; v[3].textContent = imp.ok ? pct(imp.value) : DASH;
  hero.querySelector('.small').textContent = SCEN.map((k) => `${SCEN_NAME[k]} ${money(x.res[k].perShare)}`).join(' · ');
  const b = $('[data-do=save]'); if (b) { b.disabled = false; b.previousElementSibling.previousElementSibling.previousElementSibling.textContent = 'Ikke lagret'; }
}

function vSum(r) {
  const h = M.historyOf(a), c = a.company, cur = c.priceCurrency, W = Math.max(320, Math.min(app.clientWidth - 56 > 844 ? (app.clientWidth - 96) / 2 : app.clientWidth - 32, 620));
  const lastY = h.at(-1)?.year ?? +c.priceDate.slice(0, 4);
  const items = [...h.map((y) => ({ label: y.year, v: y.fcff })), ...r.rows.map((y, i) => ({ label: lastY + i + 1, v: y.fcff, est: true }))];
  const s = M.sensitivityOf(a, a.active, x.w), flat = s.grid.flat().filter(fin), pv = M.peerValues(a);
  const rows = [{ name: '52 ukers kurs', lo: c.low52, hi: c.high52 }, { name: 'DCF, bear til bull', lo: x.res.bear.perShare, mid: x.res.base.perShare, hi: x.res.bull.perShare }, { name: 'DCF, sensitivitet', lo: Math.min(...flat), mid: r.perShare, hi: Math.max(...flat) }, ...pv.filter((p) => ['pe', 'evEbitda'].includes(p.k) && p.count > 1).map((p) => ({ name: p.name, lo: p.lo, mid: p.implied, hi: p.hi }))];
  const checks = M.checksOf(a, x), N = a.notes;
  const note = (k, t, ph) => (owner ? `<div><label for="n-${k}">${t}</label><textarea id="n-${k}" data-set="notes.${k}" data-type="text" placeholder="${ph}">${esc(N[k])}</textarea></div>` : N[k] ? `<div><h3>${t}</h3><p class="note">${esc(N[k])}</p></div>` : '');
  return `<div class="cols sec"><section><h2>Verdi etter metode</h2><p class="muted small">Per aksje i ${esc(cur)}. Svart strek er midtpunktet.</p>${football(rows, c.price, cur)}</section>
  <section><h2>Fri kontantstrøm til selskapet</h2><p class="muted small">Mill. ${esc(c.finCurrency)}, ${SCEN_NAME[a.active].toLowerCase()}-scenario</p>${fcffChart(items, W, `mill. ${c.finCurrency}`)}</section></div>
  <div class="cols sec"><section class="notes"><h2>Konklusjon</h2>${owner ? `<div class="row" style="margin-top:12px"><label style="margin:0">Syn</label>${sel('notes.rec', [['', 'Ikke satt'], ['Kjøp', 'Kjøp'], ['Hold', 'Hold'], ['Selg', 'Selg']], N.rec, 'Syn')}</div>` : ''}
  ${note('conclusion', 'Kort oppsummert', 'Hva mener du, og hvorfor?')}${note('case', 'Investeringscase', 'Hva driver verdien? Hva ser markedet ikke?')}${note('assumptions', 'Begrunnelse for antakelsene', 'Hvorfor akkurat denne veksten og marginen?')}${note('risks', 'Risiko', 'Hva må gå galt for at du tar feil?')}
  ${!owner && !['conclusion', 'case', 'assumptions', 'risks'].some((k) => N[k]) ? '<p class="muted">Ingen tekst er skrevet ennå.</p>' : ''}</section>
  <section><h2>Rimelighetssjekk</h2>${checks.length ? `<ul class="checks">${checks.map((k) => `<li class="lv-${k.level}"><b>${{ bad: 'Problem', warn: 'Sjekk', info: 'Merk' }[k.level]}</b><span>${esc(k.text)}</span></li>`).join('')}</ul>` : '<p class="muted">Ingen varsler.</p>'}</section></div>`;
}

function vAcc() {
  const h = M.historyOf(a), c = a.company, b = M.bridgeOf(a), ttm = M.ttmOf(a);
  const cell = (y, k) => { const o = a.overrides.years[y.year]?.[k]; return owner ? inp(`overrides.years.${y.year}.${k}`, 'mill', y[k], { auto: o === undefined, cls: 'wide', label: `${k} ${y.year}` }) : mill(y[k]); };
  const calc = (t, f, cls = 'sub') => `<tr class="${cls}"><th>${t}</th>${h.map((y) => `<td>${f(y)}</td>`).join('')}<td>${ttm && f(ttm, true) || ''}</td></tr>`;
  const br = [['totalDebt', 'Rentebærende gjeld', b.debt], ['cash', 'Kontanter og plasseringer', b.cash], ['investments', 'Andre finansielle investeringer', b.investments], ['minority', 'Minoritetsinteresser', b.minority], ['preferred', 'Preferanseaksjer', b.preferred], ['shares', 'Antall aksjer (mill.)', b.shares]];
  return `<section class="sec"><div class="row between"><h2>Regnskap</h2>${owner ? '<button data-do="addyear">Legg til eldre år</button>' : ''}</div><p class="muted">Mill. ${esc(c.finCurrency)}. ${owner ? 'Du kan skrive over alle tall. Tøm feltet for å få tilbake det hentede tallet.' : ''}</p>
  <div class="wrap" data-keep="acc"><table class="sheet-t"><thead><tr><th></th>${h.map((y) => `<th>${y.year}</th>`).join('')}<th>${ttm ? 'Siste 12 md.' : ''}</th></tr></thead><tbody>
  ${M.HIST_FIELDS.map(([k, t]) => `<tr><th>${t}</th>${h.map((y) => `<td>${cell(y, k)}</td>`).join('')}<td>${ttm && ttm[k] != null ? mill(ttm[k]) : ''}</td></tr>`).join('')}
  ${calc('Omsetningsvekst', (y, t) => (t ? '' : pct(y.growth)))}${calc('EBIT-margin', (y) => pct(y.ebit / y.revenue))}${calc('Effektiv skattesats', (y) => pct(y.taxRate))}${calc('Fri kontantstrøm til selskapet (FCFF)', (y) => mill(y.fcff), 'tot')}</tbody></table></div>
  <p class="muted small" style="margin-top:10px">FCFF = kontantstrøm fra drift, minus investeringer, pluss renter etter skatt${a.sbcDeduct ? ', minus aksjebasert lønn' : ''}. Kilde: Yahoo Finance${c.usedSec ? ' og SEC' : ''}.</p></section>
  <section class="sec" style="max-width:640px"><h2>Fra selskapsverdi til aksjeverdi</h2><p class="muted small">Siste balanse, ${date(c.latest.date)}. Mill. ${esc(c.finCurrency)}.</p><table class="kv"><tbody>${br.map(([k, t, v]) => `<tr><th>${t}</th><td>${inp(`overrides.bridge.${k}`, 'mill', v, { auto: a.overrides.bridge[k] === undefined, cls: 'wide', label: t })}</td></tr>`).join('')}<tr><th>Valutakurs ${esc(c.finCurrency)}/${esc(c.priceCurrency)}</th><td>${dec(c.fx)}</td></tr></tbody></table></section>`;
}

function controls() {
  const s = a.active, S = a.scen[s], full = a.mode === 'full', mk = full ? 'mFull' : 'mSimple';
  return `<div class="cols sec"><section><h2>Forutsetninger</h2><table class="kv"><tbody>
  <tr><th>Prognoseperiode (5 til 15 år)</th><td>${owner ? `<input class="in" type="number" min="5" max="15" data-set="n" data-type="num" value="${a.n}" aria-label="År">` : `${a.n} år`}</td></tr>
  <tr><th>Avkastningskrav (WACC)</th><td>${pct(x.w.used, 2)} ${a.wacc.override != null ? '<span class="muted small">egen</span>' : ''}</td></tr>
  <tr><th>Terminalverdi</th><td>${sel('terminal', [['gordon', 'Gordon Growth'], ['multiple', 'Exit-multippel']], a.terminal, 'Terminalmetode')}</td></tr>
  <tr><th>Langsiktig vekst</th><td>${inp(`scen.${s}.gT`, 'pct', S.gT, { label: 'Langsiktig vekst' })}</td></tr>
  <tr><th>Exit-multippel (${full ? 'EV/EBITDA' : 'EV/FCF'})</th><td>${inp(`scen.${s}.${mk}`, 'num', S[mk], { label: 'Exit-multippel' })}</td></tr>
  <tr><th>Diskonter midt i året</th><td>${owner ? `<input type="checkbox" data-set="midYear" data-type="bool" ${a.midYear ? 'checked' : ''} aria-label="Midt i året">` : a.midYear ? 'Ja' : 'Nei'}</td></tr>
  <tr><th>Trekk fra aksjebasert lønn</th><td>${owner ? `<input type="checkbox" data-set="sbcDeduct" data-type="bool" ${a.sbcDeduct ? 'checked' : ''} aria-label="Trekk fra aksjebasert lønn">` : a.sbcDeduct ? 'Ja' : 'Nei'}</td></tr>
  <tr><th>Sannsynlighet, ${SCEN_NAME[s].toLowerCase()}</th><td>${inp(`probs.${s}`, 'pct', a.probs[s], { label: 'Sannsynlighet' })}</td></tr></tbody></table>
  ${owner && s !== 'base' ? `<p class="small muted" style="margin-top:8px">${a.touched[s] ? `Scenarioet er endret for hånd. <button class="link" data-do="rederive">Lag på nytt fra base</button>` : 'Lages automatisk fra base til du endrer et tall her.'}</p>` : ''}${owner && s === 'base' && a.touched.base ? '<p class="small muted" style="margin-top:8px"><button class="link" data-do="resetbase">Tilbakestill til forslag fra historikken</button></p>' : ''}</section>`;
}
function result(r) {
  const b = M.bridgeOf(a), c = a.company, line = (t, v, cls = '') => `<tr class="${cls}"><th>${t}</th><td>${v}</td></tr>`, neg = (v) => (v ? '\u2212' + mill(v) : mill(0));
  const g = a.terminal === 'gordon';
  return `<section><h2>Resultat, ${SCEN_NAME[a.active].toLowerCase()}</h2><table class="kv"><tbody>${line('Nåverdi av prognosen', mill(r.pv))}${line(`Nåverdi av terminalverdien (${pct(r.tvShare, 0)})`, mill(r.pvTv))}${line(`Selskapsverdi, mill. ${esc(c.finCurrency)}`, mill(r.ev), 'tot')}${line('Rentebærende gjeld', neg(b.debt))}${line('Kontanter og investeringer', mill(b.cash + b.investments))}${line('Minoriteter og preferanseaksjer', neg(b.minority + b.preferred))}${line('Egenkapitalverdi', mill(r.equity), 'tot')}${line(`Verdi per aksje, ${esc(c.priceCurrency)}`, money(r.perShare), 'tot')}</tbody></table>
  <table class="kv" style="margin-top:14px"><tbody>${line(`Gordon Growth${g ? ' (brukes)' : ''}`, `${money(r.perShareGordon)} <span class="muted small">tilsvarer ${mult(r.impliedMultiple)} ${a.mode === 'full' ? 'EBITDA' : 'FCF'}</span>`)}${line(`Exit-multippel${g ? '' : ' (brukes)'}`, `${money(r.perShareMultiple)} <span class="muted small">tilsvarer ${pct(r.impliedG)} evig vekst</span>`)}</tbody></table></section></div>`;
}
function vDcf(r) {
  const s = a.active, S = a.scen[s], h = M.historyOf(a), hist = h.slice(-4), y0 = h.at(-1)?.year ?? 0, c = a.company;
  let table;
  if (a.mode === 'full') {
    const A = (k, t, hk) => `<tr><th>${t}${owner ? `<button class="fillb" data-fill="${k}" title="Kopierer sist valgte celle i raden til resten av årene">Fyll</button>` : ''}</th>${hist.map((y) => `<td class="sub">${pct(y[hk])}</td>`).join('')}${r.rows.map((_, i) => `<td class="${i ? '' : 'fc'}">${inp(`scen.${s}.${k}.${i}`, 'pct', S[k][i], { label: `${t} ${y0 + i + 1}` })}</td>`).join('')}</tr>`;
    const C = (t, hf, f, cls = '') => `<tr class="${cls}"><th>${t}</th>${hist.map((y) => `<td class="sub">${hf(y)}</td>`).join('')}${r.rows.map((y, i) => `<td class="${i ? '' : 'fc'}">${f(y)}</td>`).join('')}</tr>`;
    const no = () => '';
    table = `<table class="sheet-t"><thead><tr><th>Mill. ${esc(c.finCurrency)}</th>${hist.map((y) => `<th>${y.year}</th>`).join('')}${r.rows.map((_, i) => `<th class="${i ? '' : 'fc'}">${y0 + i + 1}E</th>`).join('')}</tr></thead><tbody>
    ${A('growth', 'Omsetningsvekst', 'growth')}${C('Omsetning', (y) => mill(y.revenue), (y) => mill(y.revenue))}${A('margin', 'EBIT-margin', 'margin')}${C('EBIT', (y) => mill(y.ebit), (y) => mill(y.ebit))}${A('tax', 'Skattesats', 'taxRate')}${C('EBIT etter skatt', no, (y) => mill(y.nopat))}
    ${A('da', 'Avskrivninger, % av omsetning', 'daPct')}${C('Avskrivninger', (y) => mill(y.da), (y) => mill(y.da))}${A('capex', 'Capex, % av omsetning', 'capexPct')}${C('Capex', (y) => mill(y.capex), (y) => mill(y.capex))}${A('nwc', 'Arbeidskapital, % av økt omsetning', 'nwcPct')}${C('Økt arbeidskapital', no, (y) => mill(y.dNwc))}
    ${a.sbcDeduct ? '' : A('sbc', 'Aksjebasert lønn, % av omsetning', 'sbcPct')}${C('Fri kontantstrøm (FCFF)', (y) => mill(y.fcff), (y) => mill(y.fcff), 'tot')}${C('Andel av året som gjenstår', no, (y) => pct(y.portion, 0), 'sub')}${C('Nåverdi', no, (y) => mill(y.pv))}</tbody></table>`;
  } else {
    const f = M.startFcff(a, h);
    table = `<table class="kv" style="max-width:640px;margin-bottom:20px"><tbody><tr><th>Startpunkt</th><td>${sel('fcfSource', [['last', 'Siste regnskapsår'], ['ttm', 'Siste tolv måneder'], ['avg3', 'Snitt siste 3 år'], ['own', 'Eget tall']], a.fcfSource, 'Startpunkt')}</td></tr>
    <tr><th>Fri kontantstrøm i startåret, mill. ${esc(c.finCurrency)}</th><td>${a.fcfSource === 'own' ? inp('fcfOwn', 'mill', a.fcfOwn, { cls: 'wide', label: 'Egen FCF' }) : mill(f.v)}</td></tr>
    <tr><th>Vekst år 1 til 5</th><td>${inp(`scen.${s}.g1`, 'pct', S.g1, { label: 'Vekst år 1 til 5' })}</td></tr>${a.n > 5 ? `<tr><th>Vekst år 6 til ${a.n}</th><td>${inp(`scen.${s}.g2`, 'pct', S.g2, { label: 'Vekst senere år' })}</td></tr>` : ''}</tbody></table>
    <table class="sheet-t"><thead><tr><th>Mill. ${esc(c.finCurrency)}</th>${r.rows.map((_, i) => `<th>År ${i + 1}</th>`).join('')}</tr></thead><tbody><tr><th>Vekst</th>${r.rows.map((y) => `<td>${pct(y.g)}</td>`).join('')}</tr><tr class="tot"><th>Fri kontantstrøm (FCFF)</th>${r.rows.map((y) => `<td>${mill(y.fcff)}</td>`).join('')}</tr><tr class="sub"><th>Andel av året som gjenstår</th>${r.rows.map((y) => `<td>${pct(y.portion, 0)}</td>`).join('')}</tr><tr><th>Nåverdi</th>${r.rows.map((y) => `<td>${mill(y.pv)}</td>`).join('')}</tr></tbody></table>`;
  }
  const se = M.sensitivityOf(a, s, x.w), P = c.price, tf = a.terminal === 'gordon' ? (v) => pct(v) : mult;
  return `<section class="sec"><h2>Prognose</h2>${owner ? '<p class="muted small">Blå tall er dine antakelser. Svarte tall er utregnet. Forslagene bygger på historikken, og investeringene trappes mot 110 % av avskrivningene.</p>' : ''}<div class="wrap" data-keep="dcf">${table}</div></section>${controls()}${result(r)}
  <section class="sec" style="max-width:760px"><h2>Sensitivitet</h2><p class="muted small">Verdi per aksje i ${esc(c.priceCurrency)}. Grønt er over dagens kurs, rødt er under.</p><div class="wrap"><table class="sens"><thead><tr><th>WACC \\ ${a.terminal === 'gordon' ? 'vekst' : 'multippel'}</th>${se.term.map((t) => `<th>${tf(t)}</th>`).join('')}</tr></thead><tbody>${se.grid.map((row, i) => `<tr><th>${pct(se.wacc[i], 2)}</th>${row.map((v, j) => `<td class="${fin(v) ? (v >= P ? 'up' : 'down') : ''} ${i === 2 && j === 2 ? 'mid' : ''}">${money(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}

function vRev() {
  const s = a.active, R = x.rev[s], S = a.scen[s], w = x.w, hc = M.histCagr(a), hf = M.histCagr(a, 'fcff'), h = M.historyOf(a);
  const mg = h.map((y) => y.margin).filter(fin), avg = mg.reduce((p, q) => p + q, 0) / mg.length;
  const cmp = {
    fcfGrowth: `Historisk FCF-vekst: ${pct(hf.short)} (3 år), ${pct(hf.long)} (hele perioden). Du bruker ${pct(S.g1)} og ${pct(S.g2)}.`,
    revGrowth: `Historisk omsetningsvekst: ${pct(hc.short)} (3 år), ${pct(hc.long)} (hele perioden).`,
    margin: `Historisk snitt er ${pct(avg)}, høyeste er ${pct(Math.max(...mg))}.`,
    terminalG: `Du bruker ${pct(S.gT)}. Risikofri rente er ${pct(w.rf)}, og vekst over det er vanskelig å forsvare.`,
    irr: R.irr.ok ? `Avkastningskravet ditt er ${pct(w.used)}. Med dagens gjeldsandel tilsvarer dette ca. ${pct((R.irr.value - w.wd * w.kdAfter) / w.we)} for aksjonærene.` : '',
  };
  return `<section class="sec"><h2>Hva må være sant for at kursen på ${money(a.company.price)} ${esc(a.company.priceCurrency)} er riktig?</h2><p class="muted">Hver beregning finner ett tall og holder resten av ${SCEN_NAME[s].toLowerCase()}-antakelsene fast. Avkastningskravet er ${pct(w.used, 2)}.</p>
  <div class="rv">${Object.entries(REV).map(([k, [t, d]]) => `<div><h3>${t}</h3><div class="v">${R[k].ok ? pct(R[k].value) : 'Ingen løsning'}</div><p class="small muted">${d}.</p><p class="small" style="margin-top:4px">${R[k].ok ? cmp[k] : R[k].tooLow ? 'Selv de mest optimistiske verdiene forklarer ikke kursen med de andre antakelsene dine.' : 'Kursen er lavere enn verdien selv med svært svake tall, eller så mangler det tall i regnskapet.'}</p></div>`).join('')}</div></section>`;
}

function waccBox() {
  const w = x.w, W = a.wacc;
  const link = (k, t, type, v) => `<tr><th>${t}</th><td>${inp(`wacc.${k}`, type, v, { auto: W[k] == null, label: t })}</td><td class="src">${W[k] == null ? `Fra regnearket, celle ${LINKS[k]}` : owner ? `Skrevet inn. <button class="link" data-relink="${k}">Koble til arket</button>` : 'Skrevet inn'}</td></tr>`;
  const auto = (k, t, v, src) => `<tr><th>${t}</th><td>${inp(`wacc.${k}`, 'pct', v, { auto: W[k] == null, label: t })}</td><td class="src">${W[k] == null ? src : owner ? `Skrevet inn. <button class="link" data-relink="${k}">Bruk forslag</button>` : 'Skrevet inn'}</td></tr>`;
  return `<table class="kv"><tbody>${link('rf', 'Risikofri rente', 'pct', w.rf)}${link('beta', 'Beta', 'num', w.beta)}${link('erp', 'Markedets risikopremie', 'pct', w.erp)}<tr class="tot"><th>Egenkapitalkrav</th><td>${pct(w.ke, 2)}</td><td class="src">Risikofri rente + beta × risikopremie</td></tr>
  ${auto('kd', 'Lånerente før skatt', w.kd, 'Rentekostnad delt på gjeld, innenfor rimelige grenser')}${auto('taxDebt', 'Skattefradrag på renter', w.taxDebt, 'Effektiv skattesats, maks 25 %')}${auto('we', 'Egenkapitalandel', w.we, 'Markedsverdi mot gjeld')}<tr class="tot"><th>Beregnet WACC</th><td>${pct(w.calculated, 2)}</td><td class="src"></td></tr>
  <tr><th>Egen WACC</th><td>${owner ? inp('wacc.override', 'pct', W.override, { label: 'Egen WACC' }) : pct(W.override)}</td><td class="src">${W.override == null ? 'Tomt felt betyr at beregnet WACC brukes' : 'Brukes i stedet for beregnet WACC'}</td></tr></tbody></table>`;
}
function vWacc() {
  const s = a.sheet, idx = Object.entries(M.INDEXES);
  if (!M.INDEXES[s.index]) idx.push([s.index, s.indexName || s.index]);
  return `<section class="sec" style="max-width:860px"><h2>Avkastningskrav</h2><p class="muted small">${a.rate ? `Risikofri rente: ${esc(a.rate.source)}, ${date(a.rate.date)}. ` : ''}Risikopremien på 5 % er en vanlig standardantakelse.</p><div id="wacc-box">${waccBox()}</div></section>
  <section class="sec"><h2>Regneark</h2><p class="muted">Kursene er justert for utbytte og splitter. ${owner ? `Skriv formler som i Excel. Beta, rente og risikopremie hentes fra ${LINKS.beta}, ${LINKS.rf} og ${LINKS.erp}, så endringer der slår rett inn i verdien.` : ''}</p>
  <div class="row">${sel('sheet.index', [...idx, ...(owner ? [['+', 'Annen indeks …']] : [])], s.index, 'Indeks')}${sel('sheet.freq', Object.entries(FREQ).map(([k, v]) => [k, v.name]), s.freq, 'Hyppighet')}${sel('sheet.years', [[1, '1 år'], [2, '2 år'], [3, '3 år'], [5, '5 år'], [10, '10 år']], s.years, 'Periode')}
  ${owner ? `<span class="grow"></span><label class="small">Send valgt celle til <select id="sendto" aria-label="Send valgt celle til"><option value="">Velg</option><option value="beta">Beta</option><option value="rf">Risikofri rente</option><option value="erp">Risikopremie</option></select></label><button data-do="resetsheet">Tilbakestill ark</button>` : ''}</div><div id="grid"></div></section>`;
}

function vMult() {
  const pv = M.peerValues(a), own = M.ownMultiples(a), cur = a.company.priceCurrency, f = (k, v) => mult(v);
  const row = (name, t, m, i) => `<tr><td>${esc(name)} <span class="muted small">${esc(t)}</span></td>${M.MULT.map(([k]) => `<td>${f(k, m[k])}</td>`).join('')}${owner ? `<td>${i == null ? '' : `<button class="link danger" data-unpeer="${i}">Fjern</button>`}</td>` : ''}</tr>`;
  return `<section class="sec"><h2>Multipler mot lignende selskaper</h2><p class="muted">Basert på siste tolv måneder. ${owner ? 'Velg 3 til 5 selskaper med lignende virksomhet, vekst og marginer. Da blir medianen til å stole på.' : ''}</p>
  ${owner && a.peers.length < 5 ? `<div id="similar">${similarBox()}</div>` : ''}
  ${owner && a.peers.length < 5 ? '<div class="search" style="margin:0 0 18px"><input type="search" placeholder="Legg til selskap" aria-label="Legg til selskap" autocomplete="off"><div class="hits" hidden></div></div>' : ''}
  <div class="wrap"><table><thead><tr><th>Selskap</th>${M.MULT.map(([, n]) => `<th>${n}</th>`).join('')}${owner ? '<th></th>' : ''}</tr></thead><tbody>${row(a.company.name, a.company.ticker, own)}${a.peers.map((p, i) => row(p.name, p.ticker, M.multiplesOf(p), i)).join('')}
  ${a.peers.length ? `<tr class="tot"><td><b>Median, uten ${esc(a.company.name)}</b></td>${pv.map((p) => `<td><b>${mult(p.median)}</b></td>`).join('')}${owner ? '<td></td>' : ''}</tr><tr><td><b>Verdi per aksje, ${esc(cur)}</b></td>${pv.map((p) => `<td><b>${money(p.implied)}</b></td>`).join('')}${owner ? '<td></td>' : ''}</tr><tr><td>Mot dagens kurs</td>${pv.map((p) => `<td>${p.implied == null ? DASH : signed(p.implied / a.company.price - 1)}</td>`).join('')}${owner ? '<td></td>' : ''}</tr>` : ''}</tbody></table></div>${a.peers.length ? '' : '<p class="muted" style="margin-top:14px">Ingen selskaper å sammenligne med ennå.</p>'}</section>`;
}
const similarCache = {};
function similarBox() {
  const t = a.company.ticker, s = similarCache[t];
  if (!s) {
    similarCache[t] = { loading: true };
    get('/api/similar', { ticker: t }).then((r) => { similarCache[t] = r; }, (e) => { similarCache[t] = { error: e.message }; })
      .then(() => { const el = $('#similar'); if (el && a?.company.ticker === t) el.innerHTML = similarBox(); });
  }
  if (!s || s.loading) return '<p class="muted small">Finner lignende selskaper …</p>';
  if (s.error) return `<p class="muted small">Fant ikke forslag: ${esc(s.error)}</p>`;
  const has = new Set(a.peers.map((p) => p.ticker));
  const list = (title, l) => { const v = l.filter((x) => !has.has(x.ticker)); return v.length ? `<div class="sugg"><span class="small muted">${esc(title)}</span>${v.map((x) => `<button data-addpeer="${esc(x.ticker)}" title="${esc(x.ticker)}">+ ${esc(x.name)}</button>`).join('')}</div>` : ''; };
  return list(`Samme bransje (${s.industry})`, s.same) + (s.same.length < 5 ? list(`Samme sektor (${s.sector})`, s.near) : '') || '<p class="muted small">Ingen forslag for dette selskapet. Søk dem opp selv.</p>';
}
const addPeer = (t) => guard(async () => {
  if (t === a.company.ticker || a.peers.some((p) => p.ticker === t)) throw Object.assign(new Error('Selskapet er allerede med.'), { status: 400 });
  const c = await get('/api/company', { ticker: t });
  const last = Object.entries(c.years).at(-1);
  a.peers.push({ ticker: c.ticker, name: c.name, price: c.price, priceCurrency: c.priceCurrency, priceDate: c.priceDate, finCurrency: c.finCurrency, fx: c.fx, latest: c.latest, ttm: c.ttm, years: { [last[0]]: last[1] } });
  touch(); render();
});

// ---- Endringer ----
async function setValue(path, v) {
  const keys = path.split('.');
  if (path === 'n') { if (v == null) return; v = Math.round(M.clip(v, 5, 15)); }
  if (path.startsWith('scen.') || path.startsWith('probs.')) { if (v == null) return; if (keys[0] === 'probs') v = M.clip(v, 0, 1); }
  let prev;
  if (keys[0] === 'sheet') {
    prev = { ...a.sheet };
    if (path === 'sheet.index' && v === '+') {
      v = (prompt('Yahoo-ticker for indeksen eller indeksfondet, for eksempel ^GDAXI') || '').trim().toUpperCase();
      if (!v) return render();
    }
    if (path === 'sheet.years') v = +v;
  }
  let o = a;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  const k = keys.at(-1);
  if (v == null && keys[0] === 'overrides') { delete o[k]; if (keys[1] === 'years' && !Object.keys(o).length && !a.company.years[keys[2]]) delete a.overrides.years[keys[2]]; }
  else o[k] = v;
  if (keys[0] === 'scen') a.touched[keys[1]] = true;
  if (['n', 'overrides'].includes(keys[0]) && !a.touched.base) a.scen.base = M.defaultBase(a);
  if (['n', 'overrides'].includes(keys[0]) || keys[1] === 'base') M.refreshScenarios(a);
  touch();
  if (prev) await guard(async () => { try { await loadPrices(a); } catch (e) { a.sheet = prev; render(); throw e; } });
  if (keys[0] === 'notes' && k !== 'rec') return;
  render();
}
const ACTIONS = {
  logout: () => guard(async () => { if (dirty) await persist().catch(() => {}); if (dirty && !confirm('Du har endringer som ikke er lagret. Vil du logge ut likevel?')) return; logout(); dirty = false; location.hash = '#/'; location.reload(); }),
  publish: () => guard(async () => { a.published = !a.published; touch(); try { await persist(); toast(a.published ? 'Publisert. Alle med lenken kan se analysen, også endringer du gjør senere.' : 'Analysen er skjult for andre.'); } catch (e) { a.published = !a.published; throw e; } finally { render(); } }),
  refresh: () => guard(async () => {
    const c = await fetchCompany(a.company.ticker, a.company);
    const rate = await get('/api/rate', { currency: c.finCurrency }).catch(() => a.rate);
    a.company = c; a.rate = rate; priceCache = {};
    await loadPrices(a).catch((e) => toast(`Kursene i regnearket ble ikke oppdatert: ${e.message}`, true));
    if (!a.touched.base) a.scen.base = M.defaultBase(a);
    M.refreshScenarios(a); touch(); render(); toast('Regnskap og kurser er oppdatert. Antakelsene du har skrevet inn, er beholdt.');
  }),
  addyear() { const h = M.historyOf(a), y = h[0].year - 1; const v = prompt(`Omsetning i ${y}, i mill. ${a.company.finCurrency}`); if (!v) return; const n = parse('mill', v); if (!(n > 0)) return toast('Skriv omsetningen som et tall.', true); a.overrides.years[y] = { revenue: n, end: M.shiftYear(h[0].end, -1) }; if (!a.touched.base) a.scen.base = M.defaultBase(a); M.refreshScenarios(a); touch(); render(); },
  rederive() { a.touched[a.active] = false; M.refreshScenarios(a); touch(); render(); },
  resetbase() { a.touched.base = false; a.scen.base = M.defaultBase(a); M.refreshScenarios(a); touch(); render(); },
  resetsheet() { if (!Object.keys(a.sheet.edits).length || !confirm('Vil du fjerne alt du har skrevet i regnearket?')) return; a.sheet.edits = {}; view = null; touch(); render(); },
  delete: (b) => { if (confirm(`Vil du slette analysen av ${b.dataset.name}? Den kan ikke hentes tilbake.`)) guard(async () => {
    clearTimeout(saveTimer); await chain.catch(() => {}); clearTimeout(saveTimer);
    await call(`/api/analyses/${b.dataset.id}`, { method: 'DELETE' });
    dirty = false; saveError = ''; current = '#/'; history.replaceState(null, '', current); await overview(); toast('Slettet.');
  }); },
};
app.addEventListener('focusin', (e) => { const m = /^scen\.\w+\.(\w+)\.(\d+)$/.exec(e.target.dataset?.set || ''); if (m) lastCell[m[1]] = +m[2]; });
app.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'sendto') {
    const k = t.value, cell = view.selected(); t.value = '';
    if (!k) return;
    if (!fin(x.sheet.at(cell))) return toast(`Celle ${cell} inneholder ikke et tall.`, true);
    if (cell !== LINKS[k]) view.apply({ [LINKS[k]]: `=${cell}` });
    a.wacc[k] = null; touch(); render(); return toast(`${cell} er koblet til WACC.`);
  }
  if (!t.dataset.set) return;
  const type = t.dataset.type;
  const v = type === 'bool' ? t.checked : type === 'text' ? t.value : parse(type, t.value);
  if (v === undefined) { t.classList.add('bad'); return toast('Skriv et tall, for eksempel 7,5.', true); }
  // Vent til fokus har flyttet seg, så Tab går til neste felt.
  setTimeout(() => setValue(t.dataset.set, v), 0);
});
app.addEventListener('input', (e) => { if (e.target.tagName === 'TEXTAREA') { setValue(e.target.dataset.set, e.target.value); } });
app.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList?.contains('in')) e.target.blur(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest('button, [data-open]');
  if (!e.target.closest('.search')) document.querySelectorAll('.hits').forEach((h) => { h.hidden = true; });
  if (!b) return;
  const d = b.dataset;
  if (d.do) return ACTIONS[d.do](b);
  if (d.open) { if (!e.target.closest('a')) location.hash = `#/a/${d.open}`; return; }
  if (d.tab) { tab = d.tab; return render(); }
  if (d.seg) { a[d.seg] = d.v; if (d.seg === 'mode' && owner) touch(); return render(); }
  if (d.relink) { a.wacc[d.relink] = null; touch(); return render(); }
  if (d.addpeer) return addPeer(d.addpeer);
  if (d.unpeer) { a.peers.splice(+d.unpeer, 1); touch(); return render(); }
  if (d.fill) { const arr = a.scen[a.active][d.fill], i = lastCell[d.fill] ?? 0; arr.fill(arr[i], i); a.touched[a.active] = true; if (a.active === 'base') M.refreshScenarios(a); touch(); return render(); }
});
const tip = $('#tip');
const showTip = (e) => { const t = e.target.closest?.('[data-tip]'); if (!t) { tip.hidden = true; return; } tip.textContent = t.dataset.tip; tip.hidden = false; const r = t.getBoundingClientRect(), px = e.clientX ?? r.left + r.width / 2, py = e.clientY ?? r.top; tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, px - tip.offsetWidth / 2)) + 'px'; tip.style.top = Math.max(8, py - tip.offsetHeight - 12) + 'px'; };
document.addEventListener('mousemove', showTip); document.addEventListener('focusin', showTip);
document.addEventListener('visibilitychange', () => { if (document.hidden && dirty && !busy) persist().catch(() => {}); });
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (a && tab === 'sum' && document.activeElement?.tagName !== 'TEXTAREA') render(); }, 150); });


async function route() {
  const id = /^#\/a\/([0-9a-f-]{36})$/.exec(location.hash)?.[1];
  if (id && a?.id === id) return;
  if (dirty) await persist().catch(() => {});
  if (dirty && !confirm('Du har endringer som ikke er lagret. Vil du forlate analysen?')) { history.replaceState(null, '', current); return; }
  clearTimeout(saveTimer); dirty = conflict = false; saveError = ''; current = location.hash;
  try {
    if (!id) return await overview();
    app.innerHTML = '<p class="muted pad">Laster …</p>';
    a = await get(`/api/analyses/${id}`); tab = 'sum'; view = null; priceCache = {}; render();
  } catch (e) { if (!e.status) console.error(e); app.innerHTML = `<div class="pad"><h1>Noe gikk galt</h1><p class="muted" style="margin:8px 0 16px">${esc(e.message)}</p><a class="btn" href="#/">Til oversikten</a></div>`; }
}
addEventListener('hashchange', route);
owner = await get('/api/me').then((r) => r.owner).catch(() => false);
account();
await route();
