// Rutenettet: bare synlige rader tegnes, så daglige kurser i ti år går raskt.
import { ref, parseRef, colName, shiftFormula, SheetError, FUNCTIONS } from './sheet.js';
import { esc, general, pct, dec, whole } from './fmt.js';

const RH = 26, HW = 46;
const WIDTH = [96, 92, 112, 92, 92, 32, 236, 104, 92, 92, 92, 92, 92, 92];
const X = WIDTH.reduce((a, w) => (a.push(a.at(-1) + w), a), [HW]);
let clip = null;

export class SheetView {
  constructor({ getSheet, onEdit, readonly }) {
    Object.assign(this, { getSheet, onEdit, readonly, sel: [7, 10], anchor: [7, 10], editing: null, undo: [], scroll: [0, 0] });
  }
  mount(el) {
    this.el = el;
    el.innerHTML = `<div class="fx"><output class="fx-ref"></output><input class="fx-in" aria-label="Formellinje" spellcheck="false" autocomplete="off" ${this.readonly ? 'readonly' : ''} list="fx-fn"></div>
      <div class="grid" tabindex="0" role="grid" aria-label="Regneark"><div class="grid-in"><div class="g-head"></div><div class="g-body"></div></div></div>
      <div class="g-foot"><span class="g-stat"></span><span class="muted">Funksjoner: ${FUNCTIONS.join(', ')}. Engelske navn virker også.</span></div>`;
    this.grid = el.querySelector('.grid'); this.body = el.querySelector('.g-body'); this.fx = el.querySelector('.fx-in');
    this.refresh();
    this.grid.scrollTo(...this.scroll);
    this.grid.addEventListener('scroll', () => { this.scroll = [this.grid.scrollLeft, this.grid.scrollTop]; this.draw(); });
    this.grid.addEventListener('mousedown', (e) => this.down(e));
    this.grid.addEventListener('mouseover', (e) => { if (this.drag && e.buttons & 1) this.over(e); });
    this.grid.addEventListener('mouseup', () => { this.drag = null; });
    this.grid.addEventListener('dblclick', () => { if (!this.editing) this.start(null); });
    this.grid.addEventListener('keydown', (e) => this.key(e));
    this.grid.addEventListener('copy', (e) => this.copy(e));
    this.grid.addEventListener('paste', (e) => this.paste(e));
    this.fx.addEventListener('focus', () => { if (!this.readonly && !this.editing) this.start(null, true); });
    this.fx.addEventListener('input', () => { if (this.editing) this.editing.value = this.fx.value; this.sync(); });
    this.fx.addEventListener('keydown', (e) => this.editKey(e));
    this.fx.addEventListener('blur', () => setTimeout(() => { if (this.editing?.fx && !this.keep) this.commit(0, 0, false); }, 0));
  }
  refresh() {
    this.sheet = this.getSheet();
    const s = this.sheet;
    this.el.querySelector('.grid-in').style.cssText = `height:${(s.rowCount + 1) * RH}px;width:${X[s.colCount]}px`;
    this.el.querySelector('.g-head').innerHTML = `<div class="g-c g-h" style="left:0;width:${HW}px"></div>` + Array.from({ length: s.colCount }, (_, c) => `<div class="g-c g-h" style="left:${X[c]}px;width:${WIDTH[c]}px">${colName(c)}</div>`).join('');
    this.draw();
  }
  box() { const [a, b] = [this.anchor, this.sel]; return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; }
  show(c, r) {
    const v = this.sheet.get(c, r), raw = this.sheet.raw(c, r);
    if (v instanceof SheetError) return [v.message, 'e'];
    if (v == null) return ['', ''];
    if (typeof v !== 'number') return [typeof v === 'boolean' ? (v ? 'SANN' : 'USANN') : String(v), this.sheet.fmt(c, r) === 'date' ? '' : 't'];
    const f = typeof raw === 'string' && /%\s*$/.test(raw) && !raw.startsWith('=') ? 'pct' : this.sheet.fmt(c, r);
    return [f === 'pct' ? pct(v, 2) : f === 'num' ? dec(v) : f === 'int' ? whole(v) : general(v), 'n'];
  }
  draw() {
    const s = this.sheet, r0 = Math.max(0, Math.floor(this.grid.scrollTop / RH) - 4), r1 = Math.min(s.rowCount, r0 + Math.ceil((this.grid.clientHeight || 480) / RH) + 9);
    const [a, b, c2, d] = this.box();
    let h = '';
    for (let r = r0; r < r1; r++) {
      h += `<div class="g-r" style="top:${r * RH}px"><div class="g-c g-h g-row" style="width:${HW}px">${r + 1}</div>`;
      for (let c = 0; c < s.colCount; c++) {
        const [txt, k] = this.show(c, r), raw = s.raw(c, r), on = c === this.sel[0] && r === this.sel[1];
        const input = typeof raw === 'number' || (raw != null && !String(raw).startsWith('=') && k === 'n');
        h += `<div class="g-c ${k ? 'g-' + k : ''} ${input && c > 4 ? 'g-i' : ''} ${r === 0 || (c === 6 && r === 0) ? 'g-b' : ''} ${c >= a && c <= c2 && r >= b && r <= d ? 'g-s' : ''} ${on ? 'g-on' : ''}" data-c="${c}" data-r="${r}" style="left:${X[c]}px;width:${WIDTH[c]}px">${esc(txt)}</div>`;
      }
      h += '</div>';
    }
    const inp = this.editing?.input;
    this.body.innerHTML = h;
    if (inp && !this.editing.fx) { this.keep = true; this.body.append(inp); inp.focus(); this.keep = false; }
    this.el.querySelector('.fx-ref').textContent = ref(...this.sel);
    if (!this.editing) { const raw = s.raw(...this.sel); this.fx.value = raw == null ? '' : typeof raw === 'number' ? String(raw).replace('.', ',') : raw; }
    const nums = [];
    if ((c2 - a + 1) * (d - b + 1) > 1) for (let r = b; r <= d; r++) for (let c = a; c <= c2; c++) { const v = s.get(c, r); if (typeof v === 'number') nums.push(v); }
    const sum = nums.reduce((x, y) => x + y, 0);
    this.el.querySelector('.g-stat').textContent = nums.length > 1 ? `Antall ${nums.length}   Snitt ${general(sum / nums.length)}   Sum ${general(sum)}` : '';
  }
  at(e) { const t = e.target.closest('[data-c]'); return t ? [+t.dataset.c, +t.dataset.r] : null; }
  insertable() { const e = this.editing; return e && e.value.startsWith('=') && (e.pick || /[=(;,:+\-*/^&<>]\s*$/.test(e.value)); }
  down(e) {
    const p = this.at(e);
    if (e.target === this.editing?.input || !p) return;
    if (this.editing) {
      if (this.insertable()) {
        e.preventDefault();
        const ed = this.editing;
        ed.pick ??= { base: ed.value };
        ed.pick.from = p; this.drag = 'pick'; this.pick(p);
        return;
      }
      this.commit(0, 0, false);
    }
    this.sel = p; if (!e.shiftKey) this.anchor = p;
    this.drag = 'sel';
    e.preventDefault(); this.grid.focus({ preventScroll: true }); this.draw();
  }
  over(e) { const p = this.at(e); if (!p) return; if (this.drag === 'pick') this.pick(p); else { this.sel = p; this.draw(); } }
  pick(p) {
    const ed = this.editing, a = ed.pick.from, same = a[0] === p[0] && a[1] === p[1];
    const lo = ref(Math.min(a[0], p[0]), Math.min(a[1], p[1])), hi = ref(Math.max(a[0], p[0]), Math.max(a[1], p[1]));
    ed.value = ed.pick.base + (same ? ref(...p) : `${lo}:${hi}`);
    ed.input.value = ed.value; this.fx.value = ed.value;
  }
  start(text, viaFx = false) {
    if (this.readonly) return;
    const raw = this.sheet.raw(...this.sel);
    const value = text ?? (raw == null ? '' : typeof raw === 'number' ? String(raw).replace('.', ',') : raw);
    const input = document.createElement('input');
    input.className = 'g-edit'; input.spellcheck = false; input.value = value; input.setAttribute('aria-label', `Rediger ${ref(...this.sel)}`);
    input.style.cssText = `left:${X[this.sel[0]]}px;top:${this.sel[1] * RH}px;min-width:${WIDTH[this.sel[0]] + 60}px`;
    this.editing = { cell: [...this.sel], input, value, fx: viaFx, pick: null };
    input.addEventListener('input', () => { this.editing.value = input.value; this.editing.pick = null; this.fx.value = input.value; });
    input.addEventListener('keydown', (e) => this.editKey(e));
    input.addEventListener('blur', () => { if (!this.keep && !this.drag) setTimeout(() => { if (this.editing?.input === input && document.activeElement !== input && document.activeElement !== this.fx) this.commit(0, 0, false); }, 0); });
    if (viaFx) return;
    this.keep = true; this.body.append(input); input.focus(); input.setSelectionRange(value.length, value.length); this.keep = false;
    this.fx.value = value;
  }
  sync() { if (this.editing) this.editing.pick = null; }
  editKey(e) {
    if (!this.editing) return;
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); this.commit(0, e.shiftKey ? -1 : 1); }
    else if (e.key === 'Tab') { e.preventDefault(); this.commit(e.shiftKey ? -1 : 1, 0); }
    else if (e.key === 'Escape') { e.preventDefault(); this.editing = null; this.draw(); this.grid.focus({ preventScroll: true }); }
  }
  commit(dc, dr, focus = true) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null; ed.input.remove();
    const old = this.sheet.raw(...ed.cell);
    const before = old == null ? '' : typeof old === 'number' ? String(old).replace('.', ',') : String(old);
    if (ed.value !== before) this.apply({ [ref(...ed.cell)]: ed.value.trim() });
    this.move(dc, dr); 
    if (focus) this.grid.focus({ preventScroll: true });
  }
  apply(changes) { const old = this.onEdit(changes); this.undo.push(old); if (this.undo.length > 50) this.undo.shift(); this.refresh(); }
  move(dc, dr, extend) {
    const s = this.sheet, p = [Math.min(s.colCount - 1, Math.max(0, this.sel[0] + dc)), Math.min(s.rowCount - 1, Math.max(0, this.sel[1] + dr))];
    this.sel = p; if (!extend) this.anchor = p;
    const top = p[1] * RH, g = this.grid;
    if (top < g.scrollTop) g.scrollTop = top; else if (top + 2 * RH > g.scrollTop + g.clientHeight) g.scrollTop = top + 2 * RH - g.clientHeight + 14;
    if (X[p[0]] - HW < g.scrollLeft) g.scrollLeft = X[p[0]] - HW; else if (X[p[0] + 1] > g.scrollLeft + g.clientWidth) g.scrollLeft = X[p[0] + 1] - g.clientWidth + 14;
    this.draw();
  }
  key(e) {
    if (this.editing) return;
    const big = e.metaKey || e.ctrlKey, k = e.key;
    const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], PageDown: [0, 16], PageUp: [0, -16] }[k];
    if (dir) { e.preventDefault(); const j = big ? 1e5 : 1; this.move(dir[0] * j, dir[1] * j, e.shiftKey); }
    else if (k === 'Tab' && !this.readonly) { const n = this.sel[0] + (e.shiftKey ? -1 : 1); if (n >= 0 && n < this.sheet.colCount) { e.preventDefault(); this.move(e.shiftKey ? -1 : 1, 0); } }
    else if (this.readonly) return;
    else if (k === 'Enter' || k === 'F2') { e.preventDefault(); this.start(null); }
    else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); const [a, b, c, d] = this.box(), ch = {}; for (let r = b; r <= d; r++) for (let x = a; x <= c; x++) if (this.sheet.raw(x, r) != null) ch[ref(x, r)] = ''; this.apply(ch); }
    else if (big && k.toLowerCase() === 'z') { e.preventDefault(); const u = this.undo.pop(); if (u) { this.onEdit(u); this.refresh(); } }
    else if (k === 'Dead') this.start(''); // f.eks. ^ på norsk tastatur: feltet tar over før tegnet er ferdig
    else if (k.length === 1 && !big) { e.preventDefault(); this.start(k); }
  }
  copy(e) {
    if (this.editing) return;
    const [a, b, c, d] = this.box(), raws = [], text = [];
    for (let r = b; r <= d; r++) { raws.push([]); text.push([]); for (let x = a; x <= c; x++) { raws.at(-1).push(this.sheet.raw(x, r)); const v = this.sheet.get(x, r); text.at(-1).push(typeof v === 'number' ? String(v).replace('.', ',') : v instanceof SheetError ? v.message : v ?? ''); } }
    const t = text.map((r) => r.join('\t')).join('\n');
    clip = { a, b, raws, t };
    e.clipboardData.setData('text/plain', t); e.preventDefault();
  }
  paste(e) {
    if (this.editing || this.readonly) return;
    e.preventDefault();
    const t = e.clipboardData.getData('text/plain').replace(/\r/g, ''), own = clip?.t === t;
    const src = own ? clip.raws : t.replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const [a, b, c, d] = this.box(), one = src.length === 1 && src[0].length === 1, ch = {};
    const H = one ? d - b + 1 : src.length, W = one ? c - a + 1 : Math.max(...src.map((r) => r.length));
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      const raw = src[one ? 0 : i][one ? 0 : j], x = a + j, r = b + i;
      if (x >= this.sheet.colCount || r >= this.sheet.rowCount) continue;
      ch[ref(x, r)] = own ? shiftFormula(raw, x - clip.a - (one ? 0 : j), r - clip.b - (one ? 0 : i)) ?? '' : raw ?? '';
    }
    this.apply(ch);
  }
  selected() { return ref(...this.sel); }
}
export { parseRef };
