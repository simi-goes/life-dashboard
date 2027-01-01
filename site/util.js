/* Shared helpers: formatting, dates, tooltip, and the charts used on more than one page. */
const U = {};
window.U = U;

const DAY = 86400000;
U.$ = (sel, el = document) => el.querySelector(sel);
U.esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
U.css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
U.int = n => Math.round(n).toLocaleString('en-GB');
U.num = n => (Math.round(n * 10) / 10).toLocaleString('en-GB', { maximumFractionDigits: 1 });
U.parse = iso => new Date(iso + 'T00:00:00Z');
U.iso = d => d.toISOString().slice(0, 10);
U.addDays = (d, n) => new Date(d.getTime() + n * DAY);
U.monday = d => U.addDays(d, -((d.getUTCDay() + 6) % 7));
U.monthShort = ym => new Date(ym + '-01T00:00:00Z').toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
U.dateLabel = iso => U.parse(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
U.hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

U.GROUP_LABEL = { swim: 'Swim', bike: 'Bike', indoor_bike: 'Indoor bike', run: 'Run', strength: 'Strength', triathlon: 'Triathlon', other: 'Other' };
U.groupColor = g => `var(--g-${g})`;

/* ---------- tooltip: any element with data-tip="text" ---------- */
(function () {
  const el = document.createElement('div');
  el.id = 'tip';
  document.body.appendChild(el);
  const move = e => {
    const pad = 12, w = el.offsetWidth, h = el.offsetHeight;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + w > innerWidth - 6) x = e.clientX - w - pad;
    if (y + h > innerHeight - 6) y = e.clientY - h - pad;
    el.style.left = Math.max(6, x) + 'px';
    el.style.top = Math.max(6, y) + 'px';
  };
  document.addEventListener('pointerover', e => {
    const t = e.target.closest('[data-tip]');
    if (!t) { el.classList.remove('on'); return; }
    el.textContent = t.getAttribute('data-tip');
    el.classList.add('on');
    move(e);
  });
  document.addEventListener('pointermove', e => { if (el.classList.contains('on')) move(e); });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('[data-tip]')) el.classList.remove('on'); });
  document.addEventListener('scroll', () => el.classList.remove('on'), { passive: true });
})();

/* ---------- selection ----------
   Elements carry data-pick="group|key". Click selects every element with that group and key
   (so a bar and a dot for the same week light up together); click again clears. The first
   selected element's data-tip fills the [data-readout="group"] panel, if the page has one. */
U.pick = (() => {
  const sel = {};
  let root = null;
  const split = s => { const i = s.indexOf('|'); return [s.slice(0, i), s.slice(i + 1)]; };
  const apply = g => {
    if (!root) return;
    const cur = sel[g] ?? null;
    let first = null;
    root.querySelectorAll('[data-pick]').forEach(el => {
      const [eg, ek] = split(el.dataset.pick);
      if (eg !== g) return;
      const on = cur !== null && ek === cur;
      el.classList.toggle('is-sel', on);
      el.classList.toggle('dim', cur !== null && !on);
      if (on && !first) first = el;
    });
    const ro = root.querySelector(`[data-readout="${g}"]`);
    if (!ro) return;
    ro.classList.toggle('on', !!first);
    if (!first) { ro.innerHTML = ro.dataset.ph || ''; return; }
    const [head, ...rest] = (first.dataset.tip || cur).split('\n');
    ro.innerHTML = `<b>${U.esc(head)}</b>${rest.length ? '<br>' + rest.map(U.esc).join('<br>') : ''}`;
  };
  return {
    init(el) {
      root = el;
      el.addEventListener('click', e => {
        const t = e.target.closest('[data-pick]');
        if (!t || !el.contains(t)) return;
        const [g, k] = split(t.dataset.pick);
        sel[g] = sel[g] === k ? null : k;
        apply(g);
      });
    },
    reset() { for (const g of Object.keys(sel)) delete sel[g]; },
    clear(g) { delete sel[g]; apply(g); },
    apply,
    current: g => sel[g] ?? null,
  };
})();
U.readout = (g, placeholder) => `<div class="readout" data-readout="${g}" data-ph="${U.esc(placeholder)}">${U.esc(placeholder)}</div>`;

/* ---------- data slices ---------- */
U.inWin = (iso, w) => iso >= w.start && iso <= w.end;

/* Weekly hours per group for a window, from the daily fact table. */
U.weekly = (S, w) => {
  const out = new Map();
  const first = U.monday(U.parse(w.start)), last = U.monday(U.parse(w.end));
  for (let d = first; d <= last; d = U.addDays(d, 7)) out.set(U.iso(d), { week: U.iso(d), g: {}, total: 0 });
  for (const [iso, row] of S.daily) {
    if (!U.inWin(iso, w)) continue;
    const wk = out.get(U.iso(U.monday(U.parse(iso))));
    S.groups.forEach((g, i) => { const h = row[i]; if (h) { wk.g[g] = (wk.g[g] || 0) + h; wk.total += h; } });
  }
  return [...out.values()];
};

/* ---------- stacked weekly bars ---------- */
U.weeklyChart = (el, weeks, groups, opt = {}) => {
  const W = 900, H = opt.mini ? 90 : 250, M = opt.mini ? { l: 2, r: 2, t: 4, b: 2 } : { l: 38, r: 8, t: 10, b: 24 };
  const step = opt.mini ? 1 : 2;
  const maxH = Math.max(step, Math.ceil(Math.max(...weeks.map(w => w.total), 1) / step) * step);
  const n = weeks.length, bw = (W - M.l - M.r) / n, ph = H - M.t - M.b;
  let g = '';
  if (!opt.mini) for (let i = 0; i <= 4; i++) {
    const y = H - M.b - ph * i / 4;
    g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${M.l - 6}" y="${y + 4}" text-anchor="end">${U.num(maxH * i / 4)}h</text>`;
  }
  weeks.forEach((w, i) => {
    let y = H - M.b;
    const x = M.l + i * bw + (opt.mini ? .5 : 1);
    const parts = [], mk = opt.marks && opt.marks.get(w.week);
    if (mk && mk.build) g += `<rect x="${(x - 1).toFixed(1)}" y="${M.t}" width="${(bw).toFixed(1)}" height="${ph}" fill="var(--build)" pointer-events="none"/>`;
    groups.forEach(grp => {
      const v = w.g[grp] || 0, h = v / maxH * ph;
      if (h <= 0) return;
      y -= h;
      g += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - (opt.mini ? 1 : 2)).toFixed(1)}" height="${h.toFixed(1)}" fill="${opt.mini ? 'var(--train)' : `var(--g-${grp})`}"${opt.mini ? ' opacity=".8"' : ''}/>`;
      parts.push(`${U.GROUP_LABEL[grp]}: ${U.num(v)} h`);
    });
    if (!opt.mini) g += `<rect class="ov" data-pick="wk|${w.week}" x="${x.toFixed(1)}" y="${M.t}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${ph}" data-tip="${U.esc('Week of ' + U.dateLabel(w.week) + '\n' + (parts.join('\n') || 'Rest') + '\nTotal: ' + U.num(w.total) + ' h' + (mk && mk.tip ? '\n' + mk.tip : ''))}"/>`;
    if (mk && mk.race) { const cx = x + (bw - 2) / 2; g += `<path d="M${cx.toFixed(1)} ${M.t - 1}l5.5 5.5-5.5 5.5-5.5-5.5z" fill="var(--fg)" stroke="var(--card)" stroke-width="1.2" pointer-events="none"/>`; }
    if (!opt.mini && w.week.slice(8, 10) <= '07') g += `<text x="${(M.l + (i + .5) * bw).toFixed(1)}" y="${H - 6}" text-anchor="middle">${U.monthShort(w.week.slice(0, 7))} ${w.week.slice(2, 4)}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly training hours">${g}</svg>`;
};

/* ---------- calendar heatmap (one cell per day) ---------- */
U.heatmap = (el, w, values, o) => {
  // values: Map iso -> number; o: {color, tip(iso, v), unit}
  const s = U.parse(w.start), e = U.parse(w.end), first = U.monday(s);
  const weeks = Math.floor((U.monday(e) - first) / (7 * DAY)) + 1;
  const left = 30, top = 18, W = 900, gap = 2;
  const cell = Math.min(17, (W - left - 4) / weeks - gap);
  const H = top + 7 * (cell + gap) + 4;
  const nz = [...values.values()].filter(v => v > 0).sort((a, b) => a - b);
  const q = p => nz.length ? nz[Math.min(nz.length - 1, Math.floor(p * nz.length))] : 1;
  const cuts = [q(.25), q(.5), q(.75)];
  const level = v => v <= 0 ? 0 : v <= cuts[0] ? 1 : v <= cuts[1] ? 2 : v <= cuts[2] ? 3 : 4;
  const pct = [0, 28, 52, 76, 100];
  let g = '';
  ['Mon', 'Wed', 'Fri'].forEach((d, i) => { g += `<text x="0" y="${top + (i * 2) * (cell + gap) + cell - 2}" font-size="10">${d}</text>`; });
  for (let c = 0; c < weeks; c++) {
    for (let r = 0; r < 7; r++) {
      const d = U.addDays(first, c * 7 + r), iso = U.iso(d);
      if (iso < w.start || iso > w.end) continue;
      const v = values.get(iso) || 0, L = level(v);
      const x = left + c * (cell + gap), y = top + r * (cell + gap);
      const fill = L === 0 ? 'var(--heat0)' : `color-mix(in srgb, ${o.color} ${pct[L]}%, var(--heat0))`;
      g += `<rect x="${x.toFixed(1)}" y="${y}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="3" fill="${fill}" data-pick="${o.group || 'day'}|${iso}" data-tip="${U.esc(o.tip(iso, v))}"/>`;
      if (r === 0 && d.getUTCDate() <= 7) g += `<text x="${x.toFixed(1)}" y="11">${U.monthShort(iso.slice(0, 7))}</text>`;
    }
  }
  const ramp = [0, 1, 2, 3, 4].map(L => {
    const bg = L ? `color-mix(in srgb, ${o.color} ${pct[L]}%, var(--heat0))` : 'var(--heat0)';
    return `<i style="width:12px;height:12px;border-radius:3px;margin:0 2px 0 0;background:${bg}"></i>`;
  }).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${U.esc(o.label || 'Calendar heatmap')}">${g}</svg>
    <div class="legend"><span>Less ${ramp} More</span></div>`;
};

/* ---------- horizontal bars ---------- */
U.hbars = (el, rows) => {
  // rows: [{label, value, color, text, tip}]
  const mx = Math.max(...rows.map(r => r.value), 1e-9);
  el.innerHTML = '<div class="bars">' + rows.map(r =>
    `<div class="r" data-pick="${r.pick || 'row'}|${U.esc(r.label)}" data-tip="${U.esc(r.tip || r.label)}"><span>${U.esc(r.label)}</span><span class="b"><i style="width:${(r.value / mx * 100).toFixed(1)}%;background:${r.color}"></i></span><span class="n">${U.esc(r.text)}</span></div>`).join('') + '</div>';
};

U.legend = (groups) => '<div class="legend">' + groups.map(g => `<span><i style="background:var(--g-${g})"></i>${U.GROUP_LABEL[g]}</span>`).join('') + '</div>';
U.empty = msg => `<div class="empty-state">${U.esc(msg)}</div>`;
