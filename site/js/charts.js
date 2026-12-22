import { esc, mill, money, DASH } from './fmt.js';

const nice = (max) => { const p = 10 ** Math.floor(Math.log10(max)); return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= max / 4) || p * 10; };

// Søyler: historisk mot anslått kontantstrøm.
export function fcffChart(items, W, unit) {
  const H = 250, L = 64, R = 8, T = 22, B = 28;
  const v = items.map((d) => d.v).filter(Number.isFinite);
  if (!v.length) return '<p class="muted">Ingen kontantstrøm å vise.</p>';
  const step = nice(Math.max(...v.map(Math.abs), 1));
  const hi = Math.max(0, Math.ceil(Math.max(...v) / step) * step), lo = Math.min(0, Math.floor(Math.min(...v) / step) * step);
  const y = (x) => T + ((hi - x) / (hi - lo || 1)) * (H - T - B);
  const band = (W - L - R) / items.length, bw = Math.min(24, band * 0.7);
  let s = '';
  for (let g = lo; g <= hi + step / 2; g += step) s += `<line x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}" class="${Math.abs(g) < step / 1e6 ? 'axis' : 'grid'}"/><text x="${L - 8}" y="${y(g) + 4}" text-anchor="end">${mill(g)}</text>`;
  items.forEach((d, i) => {
    const cx = L + band * (i + 0.5), x = cx - bw / 2;
    if (Number.isFinite(d.v)) {
      const y0 = y(0), y1 = y(d.v), h = Math.abs(y1 - y0), r = Math.min(4, h), dn = d.v < 0 ? 1 : -1;
      s += `<path class="${d.est ? 'est' : 'act'}" d="M${x},${y0} V${y1 - dn * r} Q${x},${y1} ${x + r},${y1} H${x + bw - r} Q${x + bw},${y1} ${x + bw},${y1 - dn * r} V${y0} Z"/>`;
      if (i === items.length - 1) s += `<text class="val" x="${Math.min(cx, W - R - 22)}" y="${y1 + (dn < 0 ? -6 : 14)}" text-anchor="middle">${mill(d.v)}</text>`;
    }
    if (band > 34 || i % 2 === items.length % 2 || band > 26) s += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${band > 46 ? d.label : "'" + String(d.label).slice(2)}</text>`;
    s += `<rect x="${L + band * i}" y="${T}" width="${band}" height="${H - T - B}" fill="transparent" tabindex="0" data-tip="${esc(d.label)}: ${mill(d.v)} ${esc(unit)}"/>`;
  });
  return `<div class="legend"><span><i class="k act"></i>Historisk</span><span><i class="k est"></i>Anslag</span></div><svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Fri kontantstrøm per år, historisk og anslått">${s}</svg>`;
}

// Verdiintervall per metode, med kursen som loddrett linje.
export function football(rows, price, cur) {
  const use = rows.filter((r) => Number.isFinite(r.lo) && Number.isFinite(r.hi) && r.lo != null && r.hi != null);
  if (!use.length) return '';
  const max = Math.min(Math.max(...use.map((r) => r.hi), price), price * 4) * 1.12, min = Math.max(0, Math.min(...use.map((r) => r.lo), price) * 0.75);
  const x = (v) => Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100));
  return `<div class="ff" role="table" aria-label="Verdi per aksje etter metode">${use.map((r) => `<div class="ff-row" role="row"><div class="ff-name" role="cell">${esc(r.name)}</div><div class="ff-lo num" role="cell">${money(r.lo)}</div><div class="ff-track" role="cell" tabindex="0" data-tip="${esc(r.name)}: ${money(r.lo)} til ${money(r.hi)} ${esc(cur)}${Number.isFinite(r.mid) ? `, midt ${money(r.mid)}` : ''}"><div class="ff-bar" style="left:${x(r.lo)}%;width:${Math.max(0.6, x(r.hi) - x(r.lo))}%"></div>${Number.isFinite(r.mid) ? `<div class="ff-mid" style="left:${x(r.mid)}%"></div>` : ''}<div class="ff-price" style="left:${x(price)}%"></div></div><div class="ff-hi num" role="cell">${money(r.hi)}</div></div>`).join('')}
  <div class="ff-row ff-foot"><div></div><div></div><div class="ff-axis"><span style="left:${Math.min(88, Math.max(12, x(price)))}%">Kurs ${money(price)} ${esc(cur)}</span></div><div></div></div></div>`;
}
export { DASH };
