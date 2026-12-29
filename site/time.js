/* Time: training and reading on one calendar. Teal is training, plum is reading. */
const Time = { mode: 'both' };

Time.pearson = (a, b) => {
  const n = a.length; if (n < 3) return null;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : null;
};

/* Everything the page needs for one window: per-day maps, per-week rows and the day split. */
Time.data = (S, w) => {
  const train = new Map();
  for (const [iso, row] of S.daily) if (U.inWin(iso, w)) train.set(iso, row.reduce((a, b) => a + b, 0));
  const read = Reading.inProgress(S, w);
  const fin = new Map();
  for (const b of S.books) if (U.inWin(b.finished, w)) { if (!fin.has(b.finished)) fin.set(b.finished, []); fin.get(b.finished).push(b); }
  const rStart = S.books.length ? S.books.reduce((m, b) => b.started < m ? b.started : m, S.books[0].started) : null;
  const hasReading = !!rStart && rStart <= w.end && fin.size + read.size > 0;

  const first = U.monday(U.parse(w.start)), last = U.monday(U.parse(w.end));
  const weeks = [];
  for (let d = first; d <= last; d = U.addDays(d, 7)) weeks.push({ week: U.iso(d), hours: 0, trainDays: 0, readDays: 0, books: [], tracked: !!rStart && U.iso(U.addDays(d, 6)) >= rStart });
  const at = iso => weeks[Math.floor((U.monday(U.parse(iso)) - first) / (7 * DAY))];
  train.forEach((h, iso) => { const k = at(iso); k.hours += h; if (h > 0) k.trainDays++; });
  read.forEach((n, iso) => { at(iso).readDays++; });
  fin.forEach((bs, iso) => at(iso).books.push(...bs));

  const split = { both: 0, train: 0, read: 0, none: 0 };
  if (hasReading) {
    for (let d = U.parse(w.start > rStart ? w.start : rStart); d <= U.parse(w.end); d = U.addDays(d, 1)) {
      const iso = U.iso(d), t = (train.get(iso) || 0) > 0, r = (read.get(iso) || 0) > 0;
      split[t && r ? 'both' : t ? 'train' : r ? 'read' : 'none']++;
    }
  }
  const trainDays = [...train.values()].filter(v => v > 0).length;
  return { train, read, fin, weeks, hasReading, rStart, split, trainDays, readDays: read.size };
};

Time.weekTip = k => `Week of ${U.dateLabel(k.week)}\nTraining: ${U.num(k.hours)} h on ${k.trainDays} ${k.trainDays === 1 ? 'day' : 'days'}` +
  (k.tracked ? `\nReading: a book on the go on ${k.readDays} ${k.readDays === 1 ? 'day' : 'days'}` : '') +
  (k.books.length ? '\nFinished: ' + k.books.map(b => Reading.short(b.title)).join(', ') : '');

/* ---------- overview tile ---------- */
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
  if (el) Time.weekly(el, Time.data(S, w), { mini: true });
};

/* ---------- weekly overlay: bars are training hours, the line is days with a book on the go ---------- */
Time.weekly = (el, D, o = {}) => {
  const mini = !!o.mini, W = 900, H = mini ? 100 : 270;
  const M = mini ? { l: 2, r: 2, t: 4, b: 2 } : { l: 40, r: 40, t: 24, b: 24 }, ph = H - M.t - M.b;
  const weeks = D.weeks, n = weeks.length, bw = (W - M.l - M.r) / n;
  const maxH = Math.max(4, Math.ceil(Math.max(...weeks.map(x => x.hours), 1) / 4) * 4);
  const X = i => M.l + (i + .5) * bw, Yh = v => H - M.b - v / maxH * ph, Yr = d => H - M.b - d / 7 * ph;
  let g = '';
  if (!mini) {
    for (let i = 0; i <= 4; i++) {
      const y = H - M.b - ph * i / 4;
      g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${M.l - 6}" y="${y + 4}" text-anchor="end" style="fill:var(--train)">${U.num(maxH * i / 4)}h</text>`;
    }
    if (D.hasReading) [0, 2, 4, 6].forEach(d => { g += `<text x="${W - M.r + 6}" y="${Yr(d) + 4}" style="fill:var(--read)">${d}d</text>`; });
  }
  weeks.forEach((k, i) => {
    const h = k.hours / maxH * ph;
    if (h > 0) g += `<rect x="${(M.l + i * bw + 1).toFixed(1)}" y="${(Yh(k.hours)).toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="var(--train)" opacity=".8"/>`;
    if (!mini && k.week.slice(8, 10) <= '07') g += `<text x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${U.monthShort(k.week.slice(0, 7))} ${k.week.slice(2, 4)}</text>`;
  });
  if (D.hasReading) {
    const pts = weeks.map((k, i) => k.tracked ? `${X(i).toFixed(1)},${Yr(k.readDays).toFixed(1)}` : null).filter(Boolean);
    g += `<polyline points="${pts.join(' ')}" fill="none" stroke="var(--read)" stroke-width="${mini ? 1.6 : 2.2}" stroke-linejoin="round" stroke-linecap="round" pointer-events="none"/>`;
    if (!mini) weeks.forEach((k, i) => {
      if (k.books.length) g += `<path d="M${X(i).toFixed(1)} 6 l4.5 5 l-4.5 5 l-4.5 -5Z" fill="var(--read)" pointer-events="none"/>`;
    });
  }
  if (!mini) weeks.forEach((k, i) => {
    g += `<rect class="ov" data-pick="wk|${k.week}" x="${(M.l + i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H - M.b}" data-tip="${U.esc(Time.weekTip(k))}"/>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly training hours with days spent reading">${g}</svg>`;
};

/* ---------- calendar: training as the fill, reading as a ring (in progress) and a dot (finished) ---------- */
Time.calendar = (el, w, D) => {
  const mode = Time.mode, first = U.monday(U.parse(w.start));
  const weeks = Math.floor((U.monday(U.parse(w.end)) - first) / (7 * DAY)) + 1;
  const left = 30, top = 18, W = 900, gap = 2, cell = Math.min(17, (W - left - 4) / weeks - gap), H = top + 7 * (cell + gap) + 4;
  const nz = [...D.train.values()].filter(v => v > 0).sort((a, b) => a - b);
  const q = p => nz.length ? nz[Math.min(nz.length - 1, Math.floor(p * nz.length))] : 1;
  const cuts = [q(.25), q(.5), q(.75)], pct = [0, 28, 52, 76, 100];
  const level = v => v <= 0 ? 0 : v <= cuts[0] ? 1 : v <= cuts[1] ? 2 : v <= cuts[2] ? 3 : 4;
  let g = '';
  ['Mon', 'Wed', 'Fri'].forEach((d, i) => { g += `<text x="0" y="${top + (i * 2) * (cell + gap) + cell - 2}" font-size="10">${d}</text>`; });
  for (let c = 0; c < weeks; c++) for (let r = 0; r < 7; r++) {
    const d = U.addDays(first, c * 7 + r), iso = U.iso(d);
    if (iso < w.start || iso > w.end) continue;
    const t = D.train.get(iso) || 0, rd = D.read.get(iso) || 0, fb = D.fin.get(iso);
    const x = left + c * (cell + gap), y = top + r * (cell + gap);
    let fill = 'var(--heat0)';
    if (mode !== 'reading' && t > 0) fill = `color-mix(in srgb, var(--train) ${pct[level(t)]}%, var(--heat0))`;
    if (mode === 'reading' && rd > 0) fill = `color-mix(in srgb, var(--read) ${fb ? 100 : 42}%, var(--heat0))`;
    const tip = `${U.dateLabel(iso)}\n${t > 0 ? 'Training: ' + U.num(t) + ' h' : 'No training'}` +
      `\n${rd ? 'Reading: ' + rd + (rd === 1 ? ' book' : ' books') + ' on the go' : 'No book on the go'}` +
      (fb ? '\nFinished: ' + fb.map(b => Reading.short(b.title)).join(', ') : '');
    g += `<rect x="${x.toFixed(1)}" y="${y}" width="${cell.toFixed(1)}" height="${cell.toFixed(1)}" rx="3" fill="${fill}" data-pick="day|${iso}" data-tip="${U.esc(tip)}"/>`;
    if (mode === 'both') {
      if (rd) g += `<rect x="${(x + 1).toFixed(1)}" y="${y + 1}" width="${(cell - 2).toFixed(1)}" height="${(cell - 2).toFixed(1)}" rx="2.5" fill="none" stroke="var(--read)" stroke-width="1.8" pointer-events="none"/>`;
      if (fb) g += `<circle cx="${(x + cell / 2).toFixed(1)}" cy="${(y + cell / 2).toFixed(1)}" r="${(cell * .21).toFixed(1)}" fill="var(--read)" stroke="var(--card)" stroke-width="1" pointer-events="none"/>`;
    }
    if (r === 0 && d.getUTCDate() <= 7) g += `<text x="${x.toFixed(1)}" y="11">${U.monthShort(iso.slice(0, 7))}</text>`;
  }
  const ramp = [1, 2, 3, 4].map(L => `<i style="width:12px;height:12px;border-radius:3px;margin:0 2px 0 0;background:color-mix(in srgb, var(--train) ${pct[L]}%, var(--heat0))"></i>`).join('');
  const key = {
    both: `<span>Training: less ${ramp} more</span><span><i style="background:none;border:1.8px solid var(--read);border-radius:3px;width:12px;height:12px"></i>book on the go</span><span><i style="background:var(--read);border-radius:50%;width:9px;height:9px"></i>finished a book</span>`,
    training: `<span>Less ${ramp} More</span>`,
    reading: `<span><i style="background:color-mix(in srgb, var(--read) 42%, var(--heat0));width:12px;height:12px;border-radius:3px"></i>book on the go</span><span><i style="background:var(--read);width:12px;height:12px;border-radius:3px"></i>finished a book</span>`,
  }[mode];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calendar of training and reading days">${g}</svg><div class="legend">${key}</div>`;
};

/* ---------- scatter: one dot per week ---------- */
Time.scatter = (el, D) => {
  const wk = D.weeks.filter(k => k.tracked && (k.hours > 0 || k.readDays > 0));
  const W = 560, H = 250, M = { l: 40, r: 10, t: 10, b: 38 }, pw = W - M.l - M.r, ph = H - M.t - M.b;
  const maxH = Math.max(4, Math.ceil(Math.max(...wk.map(k => k.hours), 1) / 2) * 2);
  const X = v => M.l + v / maxH * pw, Y = d => H - M.b - d / 7 * ph;
  let g = '';
  for (let d = 0; d <= 7; d += 1) g += `<line x1="${M.l}" x2="${W - M.r}" y1="${Y(d)}" y2="${Y(d)}" stroke="currentColor" opacity="${d % 7 ? .06 : .14}"/>` + (d % 2 === 0 ? `<text x="${M.l - 6}" y="${Y(d) + 4}" text-anchor="end">${d}</text>` : '');
  for (let i = 0; i <= 4; i++) g += `<text x="${X(maxH * i / 4)}" y="${H - 22}" text-anchor="middle">${U.num(maxH * i / 4)}</text>`;
  g += `<text x="${M.l + pw / 2}" y="${H - 6}" text-anchor="middle">hours trained that week</text><text x="10" y="${M.t + ph / 2}" transform="rotate(-90 10 ${M.t + ph / 2})" text-anchor="middle">days reading</text>`;
  wk.forEach(k => {
    const jit = ((U.hash(k.week) % 100) / 100 - .5) * .36;
    g += `<circle cx="${X(k.hours).toFixed(1)}" cy="${Y(k.readDays + jit).toFixed(1)}" r="4.5" fill="var(--fg)" fill-opacity=".5" stroke="var(--card)" stroke-width="1" data-pick="wk|${k.week}" data-tip="${U.esc(Time.weekTip(k))}"/>`;
  });
  const r = Time.pearson(wk.map(k => k.hours), wk.map(k => k.readDays));
  let verdict = 'Not enough weeks to say.';
  if (r !== null) {
    const a = Math.abs(r), strength = a < .15 ? '' : a < .3 ? 'weakly ' : a < .5 ? 'moderately ' : 'strongly ';
    verdict = a < .15 ? 'No clear link between how much I train in a week and how many days I spend reading.'
      : `Heavier training weeks are ${strength}associated with ${r < 0 ? 'fewer' : 'more'} days with a book on the go.`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter of weekly training hours against reading days">${g}</svg>
    <p class="note" style="margin-top:8px">${verdict} ${r !== null ? `Correlation ${r.toFixed(2)} across ${wk.length} weeks; it describes the pattern, not a cause. Dots are nudged vertically so they do not overlap.` : ''}</p>`;
};

/* ---------- page ---------- */
Time.page = (S, w, view) => {
  const D = Time.data(S, w), s = D.split;
  view.innerHTML = `<a class="back" href="#">← Overview</a><h1>Time</h1>
    <p class="sub">${U.esc(w.label)} · training and reading on the same calendar${w.partial ? ' (year to date)' : ''}</p>`;
  if (!D.trainDays && !D.hasReading) { view.insertAdjacentHTML('beforeend', `<div class="card">${U.empty('Nothing logged in this window.')}</div>`); return; }
  const span = (U.parse(w.end) - U.parse(w.start)) / DAY + 1;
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
    <section class="card"><h2>Week by week</h2>
      <p class="note">Bars are hours trained. ${D.hasReading ? 'The plum line is days in the week with a book on the go, and diamonds mark a week a book was finished.' : ''}</p>
      <div id="tw"></div>
      <div class="legend"><span><i style="background:var(--train)"></i>Hours trained</span>${D.hasReading ? '<span><i style="background:var(--read);height:3px;vertical-align:3px"></i>Days with a book on the go</span><span style="color:var(--read)">◆ book finished</span>' : ''}</div>
      ${U.readout('wk', 'Select a week to see both.')}</section>
    ${D.hasReading ? `<div class="grid2">
      <section class="card"><h2>Do heavy training weeks crowd out reading?</h2><p class="note">One dot per week. Select a dot and the same week lights up above.</p><div id="tsc"></div></section>
      <section class="card"><h2>How my days split</h2><p class="note">Every day since the first book was logged.</p><div id="tsp"></div></section>
    </div>` : ''}`);
  const cal = () => { Time.calendar(U.$('#tcal', view), w, D); U.pick.apply('day'); };
  cal();
  Time.weekly(U.$('#tw', view), D);
  if (D.hasReading) {
    const seg = U.$('#seg', view), sync = () => seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.m === Time.mode));
    sync();
    seg.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; Time.mode = b.dataset.m; sync(); cal(); });
    Time.scatter(U.$('#tsc', view), D);
    const tot = s.both + s.train + s.read + s.none, pc = n => Math.round(n / tot * 100);
    const rows = [['Both', s.both, 'var(--fg)'], ['Trained only', s.train, 'var(--train)'], ['Reading only', s.read, 'var(--read)'], ['Neither', s.none, 'var(--ink-line)']];
    U.hbars(U.$('#tsp', view), rows.map(([label, v, color]) => ({ label, value: v, color, pick: 'split', text: `${v} · ${pc(v)}%`, tip: `${label}: ${v} days (${pc(v)}%)` })));
  }
};
