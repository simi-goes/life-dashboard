/* Time: training and reading on one calendar, plus an explorer for how the two relate.
   Teal is training, plum is reading. */
const Time = { mode: 'both', ex: { x: 'hours', y: 'rd', period: 'week', lag: 0, scope: 'window' } };

/* Everything the calendar and the day split need for one window. */
Time.data = (S, w) => {
  const train = new Map();
  for (const [iso, row] of S.daily) if (U.inWin(iso, w)) train.set(iso, row.reduce((a, b) => a + b, 0));
  const read = Reading.inProgress(S, w);
  const fin = new Map();
  for (const b of S.books) if (U.inWin(b.finished, w)) { if (!fin.has(b.finished)) fin.set(b.finished, []); fin.get(b.finished).push(b); }
  const rStart = S.books.length ? S.books.reduce((m, b) => b.started < m ? b.started : m, S.books[0].started) : null;
  const hasReading = !!rStart && rStart <= w.end && fin.size + read.size > 0;
  const split = { both: 0, train: 0, read: 0, none: 0 };
  if (hasReading) {
    for (let d = U.parse(w.start > rStart ? w.start : rStart); d <= U.parse(w.end); d = U.addDays(d, 1)) {
      const iso = U.iso(d), t = (train.get(iso) || 0) > 0, r = (read.get(iso) || 0) > 0;
      split[t && r ? 'both' : t ? 'train' : r ? 'read' : 'none']++;
    }
  }
  return { train, read, fin, hasReading, rStart, split, trainDays: [...train.values()].filter(v => v > 0).length, readDays: read.size };
};

/* ---------- overview tile: the calendar in miniature ---------- */
Time.tile = (S, w) => {
  const D = Time.data(S, w);
  if (!D.trainDays && !D.hasReading) return U.empty('Nothing logged in this window.');
  return `<div class="row">
      <div><div class="big">${D.trainDays}</div><div class="lbl">days trained</div></div>
      ${D.hasReading ? `<div><div class="big">${D.readDays}</div><div class="lbl">days with a book on the go</div></div>
      <div><div class="big">${D.split.both}</div><div class="lbl">days doing both</div></div>` : ''}
    </div><div data-mini="time"></div>`;
};

Time.mountTile = (S, w, root) => {
  const el = root.querySelector('[data-mini="time"]');
  if (el) Time.calendar(el, w, Time.data(S, w), { mini: true, S });
};

/* ---------- calendar: training as the fill, reading as a ring (in progress) and a dot (finished) ---------- */
Time.calendar = (el, w, D, o = {}) => {
  const mini = !!o.mini, mode = mini ? 'both' : Time.mode, first = U.monday(U.parse(w.start));
  const weeks = Math.floor((U.monday(U.parse(w.end)) - first) / (7 * DAY)) + 1;
  const P = o.S ? Races.phases(o.S) : new Map();
  const inW = [...P.entries()].filter(([iso]) => U.inWin(iso, w));
  const anyBuild = inW.some(([, p]) => p.phase === 'build'), anyRace = inW.some(([, p]) => p.phase === 'race');
  const left = mini ? 2 : 30, top = mini ? 2 : (anyBuild ? 26 : 18), W = 900, gap = 2;
  const cell = Math.min(mini ? 30 : 17, (W - left - 4) / weeks - gap), H = top + 7 * (cell + gap) + 2;
  const nz = [...D.train.values()].filter(v => v > 0).sort((a, b) => a - b);
  const q = p => nz.length ? nz[Math.min(nz.length - 1, Math.floor(p * nz.length))] : 1;
  const cuts = [q(.25), q(.5), q(.75)], pct = [0, 28, 52, 76, 100];
  const level = v => v <= 0 ? 0 : v <= cuts[0] ? 1 : v <= cuts[1] ? 2 : v <= cuts[2] ? 3 : 4;
  let g = '';
  if (!mini && anyBuild) {   // a thin strip above the week columns that hold build-up days
    const wk = new Set(inW.filter(([, p]) => p.phase === 'build').map(([iso]) => U.iso(U.monday(U.parse(iso)))));
    for (let c = 0; c < weeks; c++) if (wk.has(U.iso(U.addDays(first, c * 7)))) g += `<rect x="${(left + c * (cell + gap)).toFixed(1)}" y="${top - 7}" width="${cell.toFixed(1)}" height="3.5" rx="1.5" fill="var(--fg)" opacity=".38" pointer-events="none"/>`;
  }
  if (!mini) ['Mon', 'Wed', 'Fri'].forEach((d, i) => { g += `<text x="0" y="${top + (i * 2) * (cell + gap) + cell - 2}" font-size="10">${d}</text>`; });
  for (let c = 0; c < weeks; c++) for (let r = 0; r < 7; r++) {
    const d = U.addDays(first, c * 7 + r), iso = U.iso(d);
    if (iso < w.start || iso > w.end) continue;
    const t = D.train.get(iso) || 0, rd = D.read.get(iso) || 0, fb = D.fin.get(iso);
    const x = left + c * (cell + gap), y = top + r * (cell + gap);
    let fill = 'var(--heat0)';
    if (mode !== 'reading' && t > 0) fill = `color-mix(in srgb, var(--train) ${pct[level(t)]}%, var(--heat0))`;
    if (mode === 'reading' && rd > 0) fill = `color-mix(in srgb, var(--read) ${fb ? 100 : 42}%, var(--heat0))`;
    const attrs = mini ? '' : ` data-pick="day|${iso}" data-tip="${U.esc(`${U.dateLabel(iso)}\n${t > 0 ? 'Training: ' + U.num(t) + ' h' : 'No training'}` +
      `\n${rd ? 'Reading: ' + rd + (rd === 1 ? ' book' : ' books') + ' on the go' : 'No book on the go'}` +
      (fb ? '\nFinished: ' + fb.map(b => Reading.short(b.title)).join(', ') : '') + (P.has(iso) ? '\n' + Races.dayNote(o.S, iso) : ''))}"`;
    g += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="${mini ? 2.5 : 3}" fill="${fill}"${attrs}/>`;
    if (mode === 'both') {
      if (rd) g += `<rect x="${(x + 1).toFixed(1)}" y="${(y + 1).toFixed(1)}" width="${(cell - 2).toFixed(1)}" height="${(cell - 2).toFixed(1)}" rx="2.5" fill="none" stroke="var(--read)" stroke-width="${mini ? 2.2 : 1.8}" pointer-events="none"/>`;
      if (fb) g += `<circle cx="${(x + cell / 2).toFixed(1)}" cy="${(y + cell / 2).toFixed(1)}" r="${(cell * .21).toFixed(1)}" fill="var(--read)" stroke="var(--card)" stroke-width="1" pointer-events="none"/>`;
    }
    const ph = P.get(iso);
    if (ph && ph.phase === 'race') { const cx = x + cell / 2, cy = y + cell / 2, s = cell * (mini ? .34 : .4); g += `<path d="M${cx.toFixed(1)} ${(cy - s).toFixed(1)}l${s.toFixed(1)} ${s.toFixed(1)}-${s.toFixed(1)} ${s.toFixed(1)}-${s.toFixed(1)}-${s.toFixed(1)}z" fill="var(--fg)" stroke="var(--card)" stroke-width="1.3" pointer-events="none"/>`; }
    if (!mini && r === 0 && d.getUTCDate() <= 7) g += `<text x="${x.toFixed(1)}" y="11">${U.monthShort(iso.slice(0, 7))}</text>`;
  }
  if (mini) { el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calendar of training and reading days" style="margin-top:6px">${g}</svg>`; return; }
  const ramp = [1, 2, 3, 4].map(L => `<i style="width:12px;height:12px;border-radius:3px;margin:0 2px 0 0;background:color-mix(in srgb, var(--train) ${pct[L]}%, var(--heat0))"></i>`).join('');
  const raceKey = (anyRace ? '<span><i class="swatch-race"></i>race</span>' : '') + (anyBuild ? '<span><i class="swatch-build"></i>build-up weeks (strip above)</span>' : '');
  const key = {
    both: `<span>Training: less ${ramp} more</span><span><i style="background:none;border:1.8px solid var(--read);border-radius:3px;width:12px;height:12px"></i>book on the go</span><span><i style="background:var(--read);border-radius:50%;width:9px;height:9px"></i>finished a book</span>`,
    training: `<span>Less ${ramp} More</span>`,
    reading: `<span><i style="background:color-mix(in srgb, var(--read) 42%, var(--heat0));width:12px;height:12px;border-radius:3px"></i>book on the go</span><span><i style="background:var(--read);width:12px;height:12px;border-radius:3px"></i>finished a book</span>`,
  }[mode] + raceKey;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calendar of training and reading days">${g}</svg><div class="legend">${key}</div>`;
};

/* ======================================================================================
   Explorer: pick any two measures, bucket by week or month, and see how they move together.
   ====================================================================================== */

/* One record per calendar day with everything the explorer can measure. Built once. */
Time.days = S => {
  if (Time._days && Time._days.S === S) return Time._days.v;
  const m = new Map(), get = iso => {
    let r = m.get(iso); if (!r) { r = { hrs: 0, run: 0, bike: 0, swim: 0, strength: 0, sess: 0, km: 0, rd: 0, fin: 0, pages: 0 }; m.set(iso, r); }
    return r;
  };
  for (const [iso, row] of S.daily) {
    const r = get(iso);
    S.groups.forEach((g, i) => {
      const h = row[i]; r.hrs += h;
      if (g === 'run') r.run += h; else if (g === 'bike' || g === 'indoor_bike') r.bike += h;
      else if (g === 'swim') r.swim += h; else if (g === 'strength') r.strength += h;
    });
  }
  for (const s of S.sess) { const r = get(s.date); r.sess++; if (s.km && ['run', 'bike', 'swim'].includes(s.grp)) r.km += s.km; }
  Reading.inProgress(S, { start: '0000-01-01', end: '9999-12-31' }).forEach((n, iso) => { get(iso).rd = 1; });
  const med = Reading.medianPages(S);
  for (const b of S.books) { const r = get(b.finished); r.fin++; r.pages += b.pages || med || 0; }
  const rStart = S.books.length ? S.books.reduce((a, b) => b.started < a ? b.started : a, S.books[0].started) : null;
  const first = [...m.keys()].sort()[0];
  Time._days = { S, v: { m, rStart, first, hasPages: S.books.some(b => b.pages) } };
  return Time._days.v;
};

Time.METRICS = [
  { id: 'hours', label: 'Hours trained', unit: 'h', kind: 'train', f: r => r.hrs },
  { id: 'run', label: 'Run hours', unit: 'h', kind: 'train', f: r => r.run },
  { id: 'bike', label: 'Bike hours (incl. indoor)', unit: 'h', kind: 'train', f: r => r.bike },
  { id: 'swim', label: 'Swim hours', unit: 'h', kind: 'train', f: r => r.swim },
  { id: 'strength', label: 'Strength hours', unit: 'h', kind: 'train', f: r => r.strength },
  { id: 'tdays', label: 'Days trained', unit: 'days', kind: 'train', discrete: true, f: r => r.hrs > 0 ? 1 : 0 },
  { id: 'sess', label: 'Sessions', unit: '', kind: 'train', discrete: true, f: r => r.sess },
  { id: 'km', label: 'Distance (run, ride, swim)', unit: 'km', kind: 'train', f: r => r.km },
  { id: 'rd', label: 'Days with a book on the go', unit: 'days', kind: 'read', discrete: true, f: r => r.rd },
  { id: 'fin', label: 'Books finished', unit: '', kind: 'read', discrete: true, f: r => r.fin },
  { id: 'pages', label: 'Pages finished', unit: 'pages', kind: 'read', f: r => r.pages, needsPages: true },
];
Time.metric = id => Time.METRICS.find(m => m.id === id);

Time.PRESETS = [
  { name: 'Does heavy training crowd out reading?', x: 'hours', y: 'rd', period: 'week', lag: 0 },
  { name: 'Does a reading week predict the next training week?', x: 'rd', y: 'hours', period: 'week', lag: 1 },
  { name: 'Do swim weeks replace run weeks?', x: 'swim', y: 'run', period: 'week', lag: 0 },
  { name: 'Does a big training month lead to a bigger reading month?', x: 'hours', y: 'fin', period: 'month', lag: 1 },
];

/* Period records over the chosen range, as [{key, label, x, y}] ready for stats and drawing. */
Time.series = (S, w) => {
  const ex = Time.ex, days = Time.days(S), X = Time.metric(ex.x), Y = Time.metric(ex.y);
  const needsRead = X.kind === 'read' || Y.kind === 'read';
  const from = ex.scope === 'all' ? days.first : w.start, to = ex.scope === 'all' ? S.as_of : (w.end < S.as_of ? w.end : S.as_of);
  const periods = [];
  if (ex.period === 'week') {
    for (let d = U.monday(U.parse(from)); U.iso(d) <= to; d = U.addDays(d, 7)) periods.push({ s: d, e: U.addDays(d, 6) });
  } else {
    const f = U.parse(from), end = U.parse(to).getTime();
    let y = f.getUTCFullYear(), mo = f.getUTCMonth();
    while (Date.UTC(y, mo, 1) <= end) { periods.push({ s: new Date(Date.UTC(y, mo, 1)), e: new Date(Date.UTC(y, mo + 1, 0)) }); if (mo === 11) { y++; mo = 0; } else mo++; }
  }
  const agg = (p, M) => {
    let tot = 0;
    for (let d = p.s; d <= p.e; d = U.addDays(d, 1)) { const r = days.m.get(U.iso(d)); if (r) tot += M.f(r); }
    return tot;
  };
  // Complete periods only, and reading measures only from the day the first book was logged.
  const rows = periods
    .filter(p => U.iso(p.e) <= S.as_of && (!needsRead || (days.rStart && U.iso(p.e) >= days.rStart)))
    .map(p => ({
      key: U.iso(p.s),
      label: ex.period === 'week' ? `Week of ${U.dateLabel(U.iso(p.s))}` : p.s.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      x: agg(p, X), y: agg(p, Y),
    }));
  if (!ex.lag) return rows;
  // Pair each period's first measure with the next period's second measure (periods are consecutive).
  return rows.slice(0, -1).map((r, i) => ({ ...r, yLabel: rows[i + 1].label, y: rows[i + 1].y }));
};

Time.niceTicks = (lo, hi, n = 5) => {
  const span = (hi - lo) || 1, raw = span / n, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag;
  const step = (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag, a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  const ticks = []; for (let v = a; v <= b + step / 1e6; v += step) ticks.push(+v.toFixed(8));
  return { ticks, lo: a, hi: b };
};

Time.scatter = (el, rows, X, Y) => {
  const W = 640, H = 340, M = { l: 52, r: 14, t: 12, b: 46 }, pw = W - M.l - M.r, ph = H - M.t - M.b;
  const xs = rows.map(r => r.x), ys = rows.map(r => r.y);
  const ax = Time.niceTicks(Math.min(0, ...xs), Math.max(...xs)), ay = Time.niceTicks(Math.min(0, ...ys), Math.max(...ys) + (Y.discrete ? .4 : 0));
  const px = v => M.l + (v - ax.lo) / (ax.hi - ax.lo) * pw, py = v => H - M.b - (v - ay.lo) / (ay.hi - ay.lo) * ph;
  const fmt = v => Number.isInteger(v) ? String(v) : U.num(v);
  const per = Time.ex.period;
  let g = '';
  ay.ticks.forEach(v => { g += `<line x1="${M.l}" x2="${W - M.r}" y1="${py(v).toFixed(1)}" y2="${py(v).toFixed(1)}" stroke="currentColor" opacity="${v === 0 ? .25 : .08}"/><text x="${M.l - 6}" y="${(py(v) + 4).toFixed(1)}" text-anchor="end">${fmt(v)}</text>`; });
  ax.ticks.forEach(v => { g += `<text x="${px(v).toFixed(1)}" y="${H - M.b + 16}" text-anchor="middle">${fmt(v)}</text>`; });
  g += `<text x="${M.l + pw / 2}" y="${H - 6}" text-anchor="middle" class="v">${U.esc(X.label)}${X.unit ? ' (' + X.unit + ')' : ''}${Time.ex.lag ? ', this ' + per : ''} →</text>`;
  g += `<text transform="rotate(-90 12 ${M.t + ph / 2})" x="12" y="${M.t + ph / 2}" text-anchor="middle" class="v">${U.esc(Y.label)}${Y.unit ? ' (' + Y.unit + ')' : ''}${Time.ex.lag ? ', next ' + per : ''} →</text>`;
  const fit = Stats.ols(xs, ys);
  if (fit) {
    const x0 = Math.min(...xs), x1 = Math.max(...xs), steps = 24, up = [], lo = [];
    for (let i = 0; i <= steps; i++) { const v = x0 + (x1 - x0) * i / steps, [a, b] = fit.band(v); up.push(`${px(v).toFixed(1)},${py(b).toFixed(1)}`); lo.unshift(`${px(v).toFixed(1)},${py(a).toFixed(1)}`); }
    g += `<polygon points="${up.concat(lo).join(' ')}" fill="var(--fg)" opacity=".07" pointer-events="none"/>`;
    g += `<line x1="${px(x0).toFixed(1)}" x2="${px(x1).toFixed(1)}" y1="${py(fit.intercept + fit.slope * x0).toFixed(1)}" y2="${py(fit.intercept + fit.slope * x1).toFixed(1)}" stroke="var(--fg)" stroke-width="1.6" stroke-dasharray="5 4" opacity=".7" pointer-events="none"/>`;
  }
  rows.forEach(r => {
    const jx = X.discrete ? ((U.hash(r.key + 'x') % 100) / 100 - .5) * .3 : 0, jy = Y.discrete ? ((U.hash(r.key + 'y') % 100) / 100 - .5) * .3 : 0;
    const tip = `${r.label}\n${X.label}: ${fmt(+r.x.toFixed(1))}${X.unit ? ' ' + X.unit : ''}\n${Y.label}${r.yLabel ? ' (' + r.yLabel.toLowerCase() + ')' : ''}: ${fmt(+r.y.toFixed(1))}${Y.unit ? ' ' + Y.unit : ''}`;
    g += `<circle cx="${px(r.x + jx).toFixed(1)}" cy="${py(r.y + jy).toFixed(1)}" r="4.5" fill="var(--fg)" fill-opacity=".5" stroke="var(--card)" stroke-width="1" data-pick="per|${r.key}" data-tip="${U.esc(tip)}"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter of ${U.esc(X.label)} against ${U.esc(Y.label)}">${g}</svg>`;
  return fit;
};

/* Plain-language reading of the numbers, with the caveats that matter. */
Time.stats = (rows, X, Y, fit) => {
  const n = rows.length, xs = rows.map(r => r.x), ys = rows.map(r => r.y);
  const r = Stats.pearson(xs, ys), rho = Stats.spearman(xs, ys), ci = Stats.fisherCI(r, n);
  const p = r === null ? null : Stats.permutationP(xs, ys);
  const per = Time.ex.period, unitY = Y.unit || Y.label.toLowerCase();
  let verdict;
  if (n < 12 || r === null) verdict = 'Too few periods, or no variation, to say anything reliable.';
  else if (p >= .05 || (ci[0] < 0 && ci[1] > 0)) verdict = `No reliable relationship. A pattern this strong turns up by chance in about ${Math.max(1, Math.round(p * 100))}% of shuffles.`;
  else {
    const a = Math.abs(r), strength = a < .3 ? 'weak' : a < .5 ? 'moderate' : 'strong';
    const scale = X.unit === 'km' ? 10 : X.unit === 'pages' ? 100 : 1;
    const per1 = X.unit === 'h' ? 'extra hour' : X.unit === 'km' ? 'extra 10 km' : X.unit === 'pages' ? 'extra 100 pages' : 'extra ' + (X.unit || 'unit');
    verdict = `A ${strength} link: ${per}s with more ${X.label.toLowerCase()} tend to have ${r > 0 ? 'more' : 'less'} ${Y.label.toLowerCase()}${Time.ex.lag ? ' the next ' + per : ''}. Each ${per1} goes with about ${U.num(Math.abs(fit.slope) * scale)} ${r > 0 ? 'more' : 'fewer'} ${unitY}.`;
  }
  const f2 = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
  return `<p class="verdict"><b>${verdict}</b></p>
    <div class="stat-row">
      <div class="stat" data-tip="Pearson correlation, from -1 to +1. Zero means no straight-line relationship."><div class="big">${r === null ? '–' : f2(r)}</div><div class="lbl">correlation${ci ? ` (95% range ${f2(ci[0])} to ${f2(ci[1])})` : ''}</div></div>
      <div class="stat" data-tip="Spearman works on ranks, so one extreme week cannot dominate."><div class="big">${rho === null ? '–' : f2(rho)}</div><div class="lbl">rank correlation</div></div>
      <div class="stat" data-tip="Share of random shuffles of the data that look at least this strong. Below 5% is usually called reliable."><div class="big">${p === null ? '–' : p < .001 ? '<0.001' : p.toFixed(3)}</div><div class="lbl">chance of this by luck</div></div>
      <div class="stat"><div class="big">${n}</div><div class="lbl">${per}s compared</div></div>
    </div>
    <p class="note" style="margin-top:10px">Neighbouring ${per}s are not independent (a busy ${per} is often followed by another), so the luck figure is on the optimistic side. A link is a pattern in my data, not proof that one causes the other.</p>`;
};

/* Heavy vs light: split the periods into thirds by the first measure and compare the second. */
Time.tiers = (el, rows, X, Y) => {
  if (rows.length < 9) { el.innerHTML = U.empty('Not enough periods to compare thirds.'); return; }
  const sorted = rows.slice().sort((a, b) => a.x - b.x), k = Math.floor(sorted.length / 3);
  const parts = [['Lowest third', sorted.slice(0, k)], ['Middle third', sorted.slice(k, sorted.length - k)], ['Highest third', sorted.slice(sorted.length - k)]];
  const fmt = v => U.num(v);
  U.hbars(el, parts.map(([label, part]) => {
    const ys = part.map(r => r.y), m = Stats.mean(ys), se = Stats.sd(ys) / Math.sqrt(ys.length);
    const lo = part[0].x, hi = part[part.length - 1].x;
    return {
      label, value: m, color: 'var(--read)', pick: 'tier', text: `${fmt(m)} ± ${fmt(se)}`,
      tip: `${label} of ${X.label.toLowerCase()} (${fmt(lo)} to ${fmt(hi)}${X.unit ? ' ' + X.unit : ''})\nAverage ${Y.label.toLowerCase()}: ${fmt(m)} ± ${fmt(se)}${Y.unit ? ' ' + Y.unit : ''}\n${part.length} ${Time.ex.period}s`,
    };
  }));
};

/* ---------- page ---------- */
Time.page = (S, w, view) => {
  const D = Time.data(S, w), s = D.split, days = Time.days(S);
  view.innerHTML = `<a class="back" href="#">← Overview</a><h1>Time</h1>
    <p class="sub">${U.esc(w.label)} · training and reading on the same calendar${w.partial ? ' (year to date)' : ''}</p>`;
  if (!D.trainDays && !D.hasReading) { view.insertAdjacentHTML('beforeend', `<div class="card">${U.empty('Nothing logged in this window.')}</div>`); return; }
  const span = (U.parse(w.end) - U.parse(w.start)) / DAY + 1, hasRead = !!days.rStart;
  const opt = (kind, sel) => Time.METRICS.filter(m => m.kind === kind && (!m.needsPages || days.hasPages))
    .map(m => `<option value="${m.id}"${m.id === sel ? ' selected' : ''}>${U.esc(m.label)}</option>`).join('');
  const sel = id => `<optgroup label="Training">${opt('train', id)}</optgroup>${hasRead ? `<optgroup label="Reading">${opt('read', id)}</optgroup>` : ''}`;
  const seg = (name, items) => `<div class="seg" data-seg="${name}" role="group">${items.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('')}</div>`;
  const ex = Time.ex;
  if (!hasRead) Object.assign(ex, { x: 'hours', y: 'run' });   // reading measures need reading data

  view.insertAdjacentHTML('beforeend', `<div class="kpis">
      ${kpi(D.trainDays, 'days trained', `${Math.round(D.trainDays / span * 100)}% of days in the window`)}
      ${D.hasReading ? kpi(D.readDays, 'days with a book on the go', 'Days between starting and finishing a book') : ''}
      ${D.hasReading ? kpi(s.both, 'days doing both') : ''}
      ${D.hasReading ? kpi(s.none, 'quiet days', 'Neither trained nor had a book on the go') : ''}
    </div>
    <section class="card"><h2>Every day, together</h2>
      <p class="note">Each square is a day. Fill is hours trained; the plum ring marks a book on the go and the dot a book finished.${D.hasReading ? '' : ' There is no reading data in this window.'}</p>
      ${D.hasReading ? `<div class="seg" id="seg" role="group" aria-label="Show"><button data-m="both">Both</button><button data-m="training">Training</button><button data-m="reading">Reading</button></div>` : ''}
      <div id="tcal"></div>${U.readout('day', 'Select a day to see both.')}</section>
    <section class="card" id="explorer"><h2>Explore a relationship</h2>
      <p class="note">Pick any two measures, bucket by week or month, and see whether they move together. One dot per period; the dashed line is the best straight-line fit with its 95% band.</p>
      ${hasRead ? `<div class="presets" id="presets">${Time.PRESETS.map((p, i) => `<button type="button" data-i="${i}">${U.esc(p.name)}</button>`).join('')}</div>` : ''}
      <div class="pick-row">
        <label>How does <select id="ex-x">${sel(ex.x)}</select></label>
        <label>relate to <select id="ex-y">${sel(ex.y)}</select>?</label>
      </div>
      <div class="ctrls">
        <span class="lbl">Bucket</span>${seg('period', [['week', 'Week'], ['month', 'Month']])}
        <span class="lbl">Timing</span>${seg('lag', [['0', 'Same period'], ['1', 'Next period']])}
        <span class="lbl">Range</span>${seg('scope', [['window', 'This window'], ['all', 'All time']])}
      </div>
      <div class="ex-grid"><div><div id="ex-plot"></div>${U.readout('per', 'Select a dot to see that period.')}</div><div id="ex-stats"></div></div>
    </section>
    <div class="grid2">
      <section class="card"><h2>Heavy versus light</h2><p class="note" id="tier-note"></p><div id="tiers"></div>${U.readout('tier', 'Select a bar.')}</section>
      ${D.hasReading ? `<section class="card"><h2>How my days split</h2><p class="note">Every day since the first book was logged.</p><div id="tsp"></div></section>` : ''}
    </div>`);

  const cal = () => { Time.calendar(U.$('#tcal', view), w, D, { S }); U.pick.apply('day'); };
  cal();
  if (D.hasReading) {
    const segm = U.$('#seg', view), sync = () => segm.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === Time.mode));
    sync();
    segm.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; Time.mode = b.dataset.m; sync(); cal(); });
    const tot = s.both + s.train + s.read + s.none, pc = n => Math.round(n / tot * 100);
    const rows = [['Both', s.both, 'var(--fg)'], ['Trained only', s.train, 'var(--train)'], ['Reading only', s.read, 'var(--read)'], ['Neither', s.none, 'var(--ink-line)']];
    U.hbars(U.$('#tsp', view), rows.map(([label, v, color]) => ({ label, value: v, color, pick: 'split', text: `${v} · ${pc(v)}%`, tip: `${label}: ${v} days (${pc(v)}%)` })));
  }

  // explorer
  const xSel = U.$('#ex-x', view), ySel = U.$('#ex-y', view);
  const syncSegs = () => view.querySelectorAll('[data-seg]').forEach(sg => sg.querySelectorAll('button').forEach(b => b.classList.toggle('on', String(ex[sg.dataset.seg]) === b.dataset.v)));
  const run = () => {
    U.pick.clear('per'); U.pick.clear('tier');   // the periods change, so old selections no longer mean anything
    xSel.value = ex.x; ySel.value = ex.y; syncSegs();
    const X = Time.metric(ex.x), Y = Time.metric(ex.y), rows = Time.series(S, w);
    const plot = U.$('#ex-plot', view), out = U.$('#ex-stats', view);
    U.$('#tier-note', view).textContent = `Periods split into thirds by ${X.label.toLowerCase()}, showing the average ${Y.label.toLowerCase()}${ex.lag ? ' one ' + ex.period + ' later' : ''}.`;
    if (rows.length < 4) {
      plot.innerHTML = U.empty('Not enough periods in this range. Try All time, or a different bucket.'); out.innerHTML = '';
      U.$('#tiers', view).innerHTML = ''; return;
    }
    const fit = Time.scatter(plot, rows, X, Y);
    out.innerHTML = fit ? Time.stats(rows, X, Y, fit) : '<p class="note">No variation in the first measure, so there is nothing to fit.</p>';
    Time.tiers(U.$('#tiers', view), rows, X, Y);
    U.pick.apply('per'); U.pick.apply('tier');
  };
  xSel.addEventListener('change', () => { ex.x = xSel.value; run(); });
  ySel.addEventListener('change', () => { ex.y = ySel.value; run(); });
  view.querySelectorAll('[data-seg]').forEach(sg => sg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    ex[sg.dataset.seg] = sg.dataset.seg === 'lag' ? +b.dataset.v : b.dataset.v; run();
  }));
  const presets = U.$('#presets', view);
  if (presets) presets.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    Object.assign(ex, Time.PRESETS[+b.dataset.i]); delete ex.name; run();
  });
  run();
};
