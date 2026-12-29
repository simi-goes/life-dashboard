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
    ${kpi(U.int(t.sessions_total), 'sessions')}
    ${kpi(t.per_week.run, 'runs per week')}
    ${kpi(t.per_week.bike, 'rides per week', 'Outdoor and indoor rides')}
    ${kpi(t.per_week.swim, 'swims per week')}
    ${kpi(t.active_days, 'active days')}
    ${kpi(t.longest_streak_days, 'day longest streak', 'Consecutive days with at least one session')}
  </div>
  <section class="card"><h2>Weekly training hours</h2><p class="note">Hours per week by discipline. Tap a week for the breakdown.</p>
    <div id="wk"></div><div id="wkleg"></div>${U.readout('wk', 'Select a week to see its breakdown.')}</section>
  <section class="card"><h2>Every day, at a glance</h2><p class="note">Each square is a day, shaded by hours trained.</p><div id="cal"></div>${U.readout('day', 'Select a day to see what I did.')}</section>
  <div class="grid2">
    <section class="card"><h2>Where the hours went</h2><p class="note">Share of total time by discipline.</p><div id="mix"></div></section>
    <section class="card"><h2>Which days I train</h2><p class="note">Average hours per weekday.</p><div id="dow"></div>${U.readout('dow', 'Select a weekday.')}</section>
  </div>
  <section class="card"><h2>Year on year</h2><p class="note">Cumulative hours through each year. The year in view is in colour.</p><div id="yoy"></div>${U.readout('yoy', 'Select a line to compare a year.')}</section>`);

  const present = S.groups.filter(g => t.hours[g] > 0);
  U.weeklyChart(U.$('#wk', view), U.weekly(S, w), S.groups);
  U.$('#wkleg', view).innerHTML = U.legend(present);

  // calendar heatmap
  const vals = new Map();
  for (const [iso, row] of S.daily) if (U.inWin(iso, w)) vals.set(iso, row.reduce((a, b) => a + b, 0));
  U.heatmap(U.$('#cal', view), w, vals, {
    color: 'var(--train)', label: 'Daily training hours',
    tip: (iso, v) => `${U.dateLabel(iso)}\n${v > 0 ? U.num(v) + ' h trained' : 'Rest day'}`,
  });

  // discipline mix
  const total = Object.values(t.hours).reduce((a, b) => a + b, 0);
  U.hbars(U.$('#mix', view), present.map(g => ({
    label: U.GROUP_LABEL[g], value: t.hours[g], color: `var(--g-${g})`, pick: 'mix',
    text: `${U.int(t.hours[g])} h · ${Math.round(t.hours[g] / total * 100)}%`,
    tip: `${U.GROUP_LABEL[g]}: ${U.int(t.sessions[g])} sessions, ${U.num(t.hours[g])} h`,
  })).sort((a, b) => b.value - a.value));

  Training.weekdays(U.$('#dow', view), S, w);
  Training.yoy(U.$('#yoy', view), S, w);
};

Training.weekdays = (el, S, w) => {
  const sums = Array.from({ length: 7 }, () => ({}));
  for (const [iso, row] of S.daily) {
    if (!U.inWin(iso, w)) continue;
    const d = (U.parse(iso).getUTCDay() + 6) % 7;
    S.groups.forEach((g, i) => { if (row[i]) sums[d][g] = (sums[d][g] || 0) + row[i]; });
  }
  const weeks = ((U.parse(w.end) - U.parse(w.start)) / DAY + 1) / 7;
  const W = 420, H = 200, M = { l: 28, r: 4, t: 8, b: 22 }, ph = H - M.t - M.b, bw = (W - M.l - M.r) / 7;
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
      g += `<rect x="${(M.l + i * bw + 5).toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 10).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="var(--g-${grp})" data-pick="dow|${d}" data-tip="${U.esc(d + ' (average per week)\n' + parts.join('\n'))}"/>`;
    });
    g += `<text x="${(M.l + (i + .5) * bw).toFixed(1)}" y="${H - 6}" text-anchor="middle">${d}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Average hours by weekday">${g}</svg>`;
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
