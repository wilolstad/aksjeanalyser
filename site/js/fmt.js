import { parseNumber } from './sheet.js';
const nf = (min, max) => { const f = new Intl.NumberFormat('nb-NO', { minimumFractionDigits: min, maximumFractionDigits: max }); return (x) => f.format(x).replace(/^-/, '\u2212'); };
const n0 = nf(0, 0), n1 = nf(1, 1), n2 = nf(2, 2), n4 = nf(0, 4);
const ok = (x) => typeof x === 'number' && Number.isFinite(x);
export const DASH = '–';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const mill = (x) => (ok(x) ? (Math.abs(x) < 1e7 && x !== 0 ? n1 : n0)(x / 1e6) : DASH);
export const pct = (x, d = 1) => (ok(x) ? (d === 0 ? n0 : d === 2 ? n2 : n1)(x * 100) + ' %' : DASH);
export const money = (x) => (ok(x) ? (Math.abs(x) >= 1000 ? n0 : Math.abs(x) >= 100 ? n1 : n2)(x) : DASH);
export const mult = (x) => (ok(x) ? n1(x) + 'x' : DASH);
export const dec = (x) => (ok(x) ? n2(x) : DASH);
export const general = (x) => (ok(x) ? n4(x) : DASH);
export const whole = (x) => (ok(x) ? n0(x) : DASH);
export const signed = (x) => (ok(x) ? (x > 0 ? '+' : '') + pct(x) : DASH);
export const date = (iso) => (iso ? new Date(iso).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : DASH);
// Tekst i et felt slik den skal redigeres
export const edit = { pct: (x) => (ok(x) ? String(Math.round(x * 1e4) / 1e2).replace('.', ',') : ''), num: (x) => (ok(x) ? String(Math.round(x * 1e4) / 1e4).replace('.', ',') : ''), mill: (x) => (ok(x) ? String(Math.round(x / 1e4) / 100).replace('.', ',') : '') };
export function parse(type, text) {
  const s = String(text).trim().replace(/%$/, '');
  if (!s) return null;
  const n = parseNumber(s);
  if (!Number.isFinite(n)) return undefined;
  return type === 'pct' ? n / 100 : type === 'mill' ? n * 1e6 : n;
}
