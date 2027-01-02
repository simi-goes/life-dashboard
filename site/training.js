/* Training: overview tile and drill-down page. */
const Training = {};

Training.tile = (S, w) => {
  const t = w.training;
  if (!t.sessions_total) return U.empty('No training data in this window.');
  return `<div class="row">
      <div><div class="big">${U.int(t.hours_total)}</div><div class="lbl">hours trained</div></div>
      <div><div class="big">${t.per_week.run}</div><div class="lbl">runs / week</div></div>
      <div><div class="big">${t.per_week.bike}</div><div class="lbl">rides / week</div></div>
      <div><div class="big">${t.per_week.swim}</div><div class="lbl">swims / week</div></div>
    </div><div data-mini="weekly"></div>`;
};

Training.mountTile = (S, w, root) => {
  const el = root.querySelector('[data-mini="weekly"]');
  if (el) U.weeklyChart(el, U.weekly(S, w), S.groups, { mini: true });
};

const kpi = (v, l, tip) => `<div class="kpi"${tip ? ` data-tip="${U.esc(tip)}"` : ''}><div class="big">${v}</div><div class="lbl">${l}</div></div>`;
Training.kpi = kpi;

Training.page = (S, w, view) => {
  const t = w.training;
  view.innerHTML = `<a class="back" href="#">← Overview</a><h1>Training</h1>
    <p class="sub">${U.esc(w.label)} · ${U.dateLabel(w.start)} to ${U.dateLabel(w.end)}${w.partial ? ' (year to date)' : ''}</p>`;
  if (!t.sessions_total) { view.insertAdjacentHTML('beforeend', `<div class="card">${U.empty('No training data in this window.')}</div>`); return; }

  view.insertAdjacentHTML('beforeend', `<div class="kpis">
    ${kpi(U.int(t.hours_total), 'hours trained')}
    ${kpi(t.per_week.run, 'runs per week')}
    ${kpi(t.per_week.bike, 'rides per week', 'Outdoor and indoor rides')}
    ${kpi(t.per_week.swim, 'swims per week')}
  </div>
  <div class="grid2 wide">
    <section class="card"><h2>Weekly training hours</h2><p class="note">Hours per week by discipline. Tap a week for the breakdown.</p>
      <div id="wk"></div><div id="wkleg"></div>${U.readout('wk', 'Select a week to see its breakdown.')}</section>
    <section class="card"><h2>Where the hours went</h2><p class="note">Share of total time by discipline.</p><div id="mix"></div></section>
  </div>
  <section class="card" id="when"><h2>When I train</h2><p class="note" id="when-note"></p>
    <div class="seg" role="group" aria-label="View"></div><div id="when-body"></div><div id="when-leg"></div>${U.readout('when', 'Select a bar or a square for the detail.')}</section>
  <section class="card" id="standouts"><h2>Standout sessions</h2>
    <p class="note">Sessions that were unusually long, far or fast for their sport, judged against my own history (speed against sessions of similar distance). Each dot is a session; the dashed line marks a standout.</p>
    <div id="so-filter"></div><div id="so-plot"></div><div id="so-list"></div>${U.readout('so', 'Select a dot or a session in the list.')}</section>`);

  const present = S.groups.filter(g => t.hours[g] > 0);
  const marks = Races.weekMarks(S, w);
  U.weeklyChart(U.$('#wk', view), U.weekly(S, w), S.groups, { marks });
  U.$('#wkleg', view).innerHTML = U.legend(present) + ([...marks.values()].length
    ? `<div class="legend" style="margin-top:4px"><span><i class="swatch-build"></i>build-up week</span><span><i class="swatch-race"></i>race</span></div>` : '');

  // discipline mix
  const total = Object.values(t.hours).reduce((a, b) => a + b, 0);
  U.hbars(U.$('#mix', view), present.map(g => ({
    label: U.GROUP_LABEL[g], value: t.hours[g], color: `var(--g-${g})`, pick: 'mix',
    text: `${U.int(t.hours[g])} h · ${Math.round(t.hours[g] / total * 100)}%`,
    tip: `${U.GROUP_LABEL[g]}: ${U.int(t.sessions[g])} sessions, ${U.num(t.hours[g])} h`,
  })).sort((a, b) => b.value - a.value));

  Training.when(view, S, w, present);
  Training.standouts(view, S, w);
};

Training.weekdays = (el, S, w) => {
  const sums = Array.from({ length: 7 }, () => ({}));
  for (const [iso, row] of S.daily) {
    if (!U.inWin(iso, w)) continue;
    const d = (U.parse(iso).getUTCDay() + 6) % 7;
    S.groups.forEach((g, i) => { if (row[i]) sums[d][g] = (sums[d][g] || 0) + row[i]; });
  }
  const weeks = ((U.parse(w.end) - U.parse(w.start)) / DAY + 1) / 7;
  const W = 900, H = 230, M = { l: 30, r: 4, t: 8, b: 24 }, ph = H - M.t - M.b, bw = (W - M.l - M.r) / 7;
  const totals = sums.map(o => Object.values(o).reduce((a, b) => a + b, 0) / weeks);
  const mx = Math.max(1, Math.ceil(Math.max(...totals) * 2) / 2);
  let g = '';
  for (let i = 0; i <= 2; i++) { const y = H - M.b - ph * i / 2; g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${M.l - 4}" y="${y + 4}" text-anchor="end">${U.num(mx * i / 2)}</text>`; }
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => {
    let y = H - M.b; const parts = [];
    S.groups.forEach(grp => {
      const v = (sums[i][grp] || 0) / weeks, h = v / mx * ph;
      if (h <= 0) return;
      y -= h; parts.push(`${U.GROUP_LABEL[grp]}: ${U.num(v)} h`);
      g += `<rect x="${(M.l + i * bw + 5).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 10).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="var(--g-${grp})" data-pick="when|d${i}" data-tip="${U.esc(d + ' (average per week)\n' + parts.join('\n'))}"/>`;
    });
    g += `<text x="${(M.l + (i + .5) * bw).toFixed(1)}" y="${H - 6}" text-anchor="middle">${d}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average hours by weekday">${g}</svg>`;
  const names = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'], top = totals.indexOf(Math.max(...totals));
  return `Average hours per weekday across the weeks in this window. ${names[top]} are my biggest day, at ${U.num(totals[top])} h on average.`;
};

Training.yoy = (el, S, w) => {
  const years = S.years.filter(y => S.windows.find(x => x.key === String(y)).training.hours_total >= 20);
  const hi = w.key === 'last12' ? S.as_of.slice(0, 4) : w.key;
  const W = 900, H = 260, M = { l: 40, r: 70, t: 12, b: 24 }, pw = W - M.l - M.r, ph = H - M.t - M.b;
  const series = years.map(y => {
    let c = 0; const pts = [[0, 0]];
    const start = Date.UTC(y, 0, 1);
    for (const [iso, row] of S.daily) {
      if (!iso.startsWith(String(y))) continue;
      c += row.reduce((a, b) => a + b, 0);
      pts.push([(U.parse(iso) - start) / DAY + 1, c]);
    }
    return { y: String(y), pts, end: c };
  });
  const mx = Math.ceil(Math.max(...series.map(s => s.end), 1) / 100) * 100;
  const X = d => M.l + d / 366 * pw, Y = v => H - M.b - v / mx * ph;
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = mx * i / 4, y = Y(v); g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${M.l - 6}" y="${y + 4}" text-anchor="end">${U.int(v)}h</text>`; }
  for (let m = 0; m < 12; m++) g += `<text x="${X(Date.UTC(2021, m, 1) / DAY - Date.UTC(2021, 0, 1) / DAY)}" y="${H - 6}">${U.monthShort('2021-' + String(m + 1).padStart(2, '0'))}</text>`;
  // end-of-line labels: push apart so they never overlap
  const ly = {}; let prev = -1e9;
  [...series].sort((a, b) => Y(a.end) - Y(b.end)).forEach(s => { ly[s.y] = Math.max(Y(s.end), prev + 14); prev = ly[s.y]; });
  series.sort((a, b) => (a.y === hi) - (b.y === hi)).forEach(s => {
    const on = s.y === hi, pts = s.pts.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
    const last = s.pts[s.pts.length - 1];
    g += `<polyline class="ln" data-pick="yoy|${s.y}" points="${pts}" fill="none" stroke="${on ? 'var(--train)' : 'var(--ink-line)'}" stroke-width="${on ? 3 : 1.5}" opacity="${on ? 1 : .8}" stroke-linejoin="round" data-tip="${U.esc(s.y + ': ' + U.int(s.end) + ' h in total')}"/>`;
    g += `<text class="${on ? 'v' : ''}" x="${(X(last[0]) + 6).toFixed(1)}" y="${(ly[s.y] + 4).toFixed(1)}" font-weight="${on ? 700 : 400}">${s.y} · ${U.int(s.end)}h</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative training hours by year">${g}</svg>`;
};

/* ---------- time of day ---------- */
const pad2 = n => String(n).padStart(2, '0');

Training.hours = (el, S, w, present) => {
  const bh = w.training.by_hour, tot = Array.from({ length: 24 }, (_, h) => present.reduce((a, g) => a + bh[g][h], 0));
  const all = tot.reduce((a, b) => a + b, 0);
  if (!all) { el.innerHTML = U.empty('No start times in this window.'); return ''; }
  const share = (a, b) => Math.round(tot.slice(a, b).reduce((x, y) => x + y, 0) / all * 100);
  const peak = tot.indexOf(Math.max(...tot));
  const note = `Hour each session started, in local time (gym and pool sessions assumed UK time). Busiest hour: ${pad2(peak)}:00. ${share(0, 9)}% of sessions start before 9am, ${share(9, 17)}% between 9am and 5pm and ${share(17, 24)}% from 5pm.`;
  const W = 900, H = 230, M = { l: 30, r: 4, t: 8, b: 24 }, ph = H - M.t - M.b, bw = (W - M.l - M.r) / 24;
  const mx = Math.max(2, Math.ceil(Math.max(...tot) / 5) * 5);
  let g = '';
  for (let i = 0; i <= 2; i++) { const y = H - M.b - ph * i / 2; g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${M.l - 4}" y="${y + 4}" text-anchor="end">${U.int(mx * i / 2)}</text>`; }
  for (let h = 0; h < 24; h++) {
    let y = H - M.b; const parts = [];
    present.forEach(grp => {
      const v = bh[grp][h]; if (!v) return;
      const hh = v / mx * ph; y -= hh; parts.push(`${U.GROUP_LABEL[grp]}: ${v}`);
      g += `<rect x="${(M.l + h * bw + 2).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${hh.toFixed(1)}" rx="2" fill="var(--g-${grp})" data-pick="when|h${h}" data-tip="${U.esc(`${pad2(h)}:00 to ${pad2(h)}:59\n${tot[h]} ${tot[h] === 1 ? 'session' : 'sessions'}\n` + parts.slice().reverse().join('\n'))}"/>`;
    });
    if (h % 3 === 0) g += `<text x="${(M.l + (h + .5) * bw).toFixed(1)}" y="${H - 6}" text-anchor="middle">${pad2(h)}</text>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sessions by start hour">${g}</svg>`;
  return note;
};

/* weekday by hour: one square per slot, shaded by how many sessions started then */
Training.whenGrid = (el, S, w) => {
  const cnt = Array.from({ length: 7 }, () => Array(24).fill(0)), by = {};
  S.sess.forEach(x => {
    if (x.hour == null || !U.inWin(x.date, w)) return;
    const d = (U.parse(x.date).getUTCDay() + 6) % 7, k = d + '-' + x.hour;
    cnt[d][x.hour]++; by[k] = by[k] || {}; by[k][x.grp] = (by[k][x.grp] || 0) + 1;
  });
  const mx = Math.max(...cnt.flat());
  if (!mx) { el.innerHTML = U.empty('No start times in this window.'); return ''; }
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], full = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const W = 900, H = 230, M = { l: 34, r: 4, t: 4, b: 24 }, cw = (W - M.l - M.r) / 24, ch = (H - M.t - M.b) / 7;
  let g = '';
  days.forEach((d, i) => {
    g += `<text x="${M.l - 6}" y="${(M.t + (i + .5) * ch + 4).toFixed(1)}" text-anchor="end">${d}</text>`;
    for (let h = 0; h < 24; h++) {
      const v = cnt[i][h], fill = v ? `color-mix(in srgb, var(--train) ${Math.round(22 + Math.sqrt(v / mx) * 78)}%, var(--heat0))` : 'var(--heat0)';
      const parts = S.groups.filter(grp => (by[i + '-' + h] || {})[grp]).map(grp => `${U.GROUP_LABEL[grp]}: ${by[i + '-' + h][grp]}`);
      g += `<rect x="${(M.l + h * cw + 1).toFixed(1)}" y="${(M.t + i * ch + 1).toFixed(1)}" width="${(cw - 2).toFixed(1)}" height="${(ch - 2).toFixed(1)}" rx="3" fill="${fill}" data-pick="when|c${i}-${h}" data-tip="${U.esc(`${full[i]}s, ${pad2(h)}:00 to ${pad2(h)}:59\n` + (v ? `${v} ${v === 1 ? 'session' : 'sessions'}\n` + parts.join('\n') : 'Nothing started then'))}"/>`;
    }
  });
  for (let h = 0; h < 24; h += 3) g += `<text x="${(M.l + (h + .5) * cw).toFixed(1)}" y="${H - 6}" text-anchor="middle">${pad2(h)}</text>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Sessions by weekday and start hour">${g}</svg>`;
  let bd = 0, bh = 0; cnt.forEach((r, d) => r.forEach((v, h) => { if (v > cnt[bd][bh]) { bd = d; bh = h; } }));
  return `Each square is a weekday and start hour, shaded by the number of sessions. My most common slot is ${full[bd]}s at ${pad2(bh)}:00 (${cnt[bd][bh]} sessions).`;
};

/* one card, three views of when I train */
Training.whenView = 'days';
Training.when = (view, S, w, present) => {
  const views = [['days', 'Weekdays'], ['hours', 'Time of day'], ['grid', 'Both']];
  const seg = U.$('#when .seg', view), body = U.$('#when-body', view);
  const draw = () => {
    seg.innerHTML = views.map(([k, l]) => `<button type="button" data-v="${k}" class="${k === Training.whenView ? 'on' : ''}">${l}</button>`).join('');
    const fn = { days: Training.weekdays, hours: Training.hours, grid: Training.whenGrid }[Training.whenView];
    U.$('#when-note', view).textContent = fn(body, S, w, present) || '';
    const ramp = [1, 2, 3, 4].map(L => `<i style="width:12px;height:12px;border-radius:3px;margin:0 2px 0 0;background:color-mix(in srgb, var(--train) ${[22, 46, 70, 100][L - 1]}%, var(--heat0))"></i>`).join('');
    U.$('#when-leg', view).innerHTML = Training.whenView === 'grid' ? `<div class="legend"><span>fewer ${ramp} more sessions</span></div>` : U.legend(present);
    U.pick.clear('when');
  };
  seg.onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.v === Training.whenView) return; Training.whenView = b.dataset.v; draw(); };
  draw();
};

/* ---------- standout sessions ---------- */
Training.fmtMin = m => { m = Math.round(m); return m >= 60 ? `${Math.floor(m / 60)}h ${pad2(m % 60)}m` : `${m} min`; };
Training.pace = s => {
  if (!s.km || s.min < 5) return '';
  const kmh = s.km / (s.min / 60), sec = x => `${Math.floor(x / 60)}:${pad2(Math.round(x) % 60)}`;
  if (s.grp === 'run') return sec(3600 / kmh) + ' /km';
  if (s.grp === 'swim') return sec(360 / kmh) + ' /100m';
  if (s.grp === 'bike') return kmh.toFixed(1) + ' km/h';
  return '';
};
Training.sessionLine = s => [Training.fmtMin(s.min), s.km ? U.num(s.km) + ' km' : '', Training.pace(s), s.hr ? s.hr + ' bpm' : ''].filter(Boolean).join(' · ');
Training.soFilter = 'all';

Training.standouts = (view, S, w) => {
  const inWin = S.sess.filter(s => U.inWin(s.date, w) && s.score !== null);
  const groups = S.groups.filter(g => inWin.some(s => s.grp === g));
  const f = groups.includes(Training.soFilter) ? Training.soFilter : 'all';
  const shown = inWin.filter(s => f === 'all' || s.grp === f), thr = S.standout_z;
  const flt = U.$('#so-filter', view);
  flt.innerHTML = `<div class="seg" role="group" aria-label="Sport">${['all', ...groups].map(g => `<button type="button" data-g="${g}" class="${g === f ? 'on' : ''}">${g === 'all' ? 'All sports' : U.GROUP_LABEL[g]}</button>`).join('')}</div>`;
  flt.onclick = e => { const b = e.target.closest('button'); if (!b) return; Training.soFilter = b.dataset.g; U.pick.clear('so'); Training.standouts(view, S, w); };

  const label = s => s.sport;
  const tip = s => {
    const so = S.so.get(s.i);
    return `${U.dateLabel(s.date)} · ${label(s)}\n${Training.sessionLine(s)}` + (so ? '\n' + so.why.map(x => x.text).join('\n') : '\nNothing unusual for this sport');
  };
  const plot = U.$('#so-plot', view);
  if (!shown.length) { plot.innerHTML = U.empty('Nothing to score in this window.'); U.$('#so-list', view).innerHTML = ''; return; }
  const W = 900, H = 250, M = { l: 62, r: 10, t: 10, b: 24 }, pw = W - M.l - M.r, ph = H - M.t - M.b;
  const lo = -1.5, hi = Math.max(5, Math.ceil(Math.max(...shown.map(s => s.score)) + .5));
  const t0 = U.parse(w.start).getTime(), t1 = U.parse(w.end).getTime();
  const X = d => M.l + (U.parse(d).getTime() - t0) / (t1 - t0 || 1) * pw, Y = v => M.t + (hi - Math.max(lo, v)) / (hi - lo) * ph;
  let g = `<line x1="${M.l}" x2="${W - M.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="currentColor" opacity=".2"/><text x="${M.l - 6}" y="${Y(0) + 4}" text-anchor="end">typical</text>
    <line x1="${M.l}" x2="${W - M.r}" y1="${Y(thr)}" y2="${Y(thr)}" stroke="currentColor" stroke-dasharray="4 4" opacity=".45"/><text x="${M.l - 6}" y="${Y(thr) + 4}" text-anchor="end" class="v">standout</text>`;
  const s0 = U.parse(w.start);
  for (let d = new Date(Date.UTC(s0.getUTCFullYear(), s0.getUTCMonth() + (s0.getUTCDate() > 1 ? 1 : 0), 1)); d <= U.parse(w.end); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    const iso = U.iso(d);
    g += `<text x="${X(iso).toFixed(1)}" y="${H - 6}">${U.monthShort(iso.slice(0, 7))}${iso.slice(5, 7) === '01' ? ' ' + iso.slice(2, 4) : ''}</text>`;
  }
  const dot = (s, big) => `<circle cx="${X(s.date).toFixed(1)}" cy="${Y(s.score).toFixed(1)}" r="${big ? 6 : 3.2}" fill="var(--g-${s.grp})" fill-opacity="${big ? 1 : .5}" stroke="var(--card)" stroke-width="${big ? 1.5 : .5}" data-pick="so|${s.i}" data-tip="${U.esc(tip(s))}"/>`;
  shown.filter(s => !S.so.has(s.i)).forEach(s => { g += dot(s, false); });
  shown.filter(s => S.so.has(s.i)).forEach(s => { g += dot(s, true); });
  plot.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Each session scored by how unusual it was for its sport">${g}</svg>`;

  const top = shown.filter(s => S.so.has(s.i)).sort((a, b) => b.score - a.score).slice(0, 8);
  U.$('#so-list', view).innerHTML = top.length ? `<div class="so-list">${top.map(s => {
    const so = S.so.get(s.i);
    return `<div class="so-row" data-pick="so|${s.i}" data-tip="${U.esc(tip(s))}">
      <i class="so-dot" style="background:var(--g-${s.grp})"></i>
      <div><b>${U.dateLabel(s.date)} · ${U.esc(label(s))}</b><div class="so-line">${U.esc(Training.sessionLine(s))}</div>
        ${so.why.slice(0, 2).map(x => `<div class="so-why">${U.esc(x.text)}</div>`).join('')}</div>
      <span class="so-score" data-tip="How unusual: 0 is typical for this sport, ${thr} or more is a standout">${s.score.toFixed(1)}</span></div>`;
  }).join('')}</div>` : `<p class="note" style="margin-top:12px">No standout sessions in this window${f === 'all' ? '' : ' for ' + U.GROUP_LABEL[f].toLowerCase()}.</p>`;
  U.pick.apply('so');
};
