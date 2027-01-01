/* Races: build-up weeks, race days and the Training-page card. Races come from data/races.csv. */
const Races = {};

const perWeek = p => p && p.days ? p.hours / (p.days / 7) : null;
Races.perWeek = perWeek;
Races.short = r => r.name.length > 22 ? r.name.slice(0, 21) + '…' : r.name;
Races.year = r => r.date.slice(0, 4);

/* Every day that belongs to a race: iso -> { phase: 'build' | 'race', race }. A build-up day goes to the nearest race after it. */
Races.phases = S => {
  if (Races._p && Races._p.S === S) return Races._p.m;
  const m = new Map();
  for (const r of S.races || []) {   // races arrive oldest first, so the nearest following race claims a day first
    for (let i = 1; i <= r.weeks * 7; i++) { const iso = U.iso(U.addDays(U.parse(r.date), -i)); if (!m.has(iso)) m.set(iso, { phase: 'build', race: r }); }
  }
  for (const r of S.races || []) m.set(r.date, { phase: 'race', race: r });
  Races._p = { S, m };
  return m;
};

Races.inWindow = (S, w) => (S.races || []).filter(r => r.date >= w.start && r.date <= w.end);

/* Hover text for a day that is part of a build-up or a race. */
Races.dayNote = (S, iso) => {
  const p = Races.phases(S).get(iso);
  if (!p) return '';
  if (p.phase === 'race') return `Race: ${p.race.name}${p.race.type ? ' (' + p.race.type + ')' : ''}`;
  const n = Math.ceil((U.parse(p.race.date) - U.parse(iso)) / DAY);
  return `Build-up: ${n === 1 ? 'the day before' : Math.ceil(n / 7) + (Math.ceil(n / 7) === 1 ? ' week' : ' weeks') + ' out from'} ${p.race.name}`;
};

/* Week (Monday) -> { build, race, tip }, for shading the weekly chart. */
Races.weekMarks = (S, w) => {
  const out = new Map();
  for (const [iso, p] of Races.phases(S)) {
    if (!U.inWin(iso, w)) continue;
    const wk = U.iso(U.monday(U.parse(iso)));
    const o = out.get(wk) || { build: false, race: false, tips: [] };
    if (p.phase === 'build') { o.build = true; const t = `Build-up for ${p.race.name}`; if (!o.tips.includes(t)) o.tips.push(t); }
    else { o.race = true; o.tips.unshift(`Race: ${p.race.name}`); }
    out.set(wk, o);
  }
  out.forEach(o => { o.tip = o.tips.join('\n'); });
  return out;
};

Races.fmtMin = m => m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`;
const pct = v => (v >= 0 ? '+' : '−') + Math.abs(Math.round(v * 100)) + '%';

/* ---------- Training page card ---------- */
Races.card = (S, w) => {
  if (!(S.races || []).length) {
    return `<section class="card"><h2>Races and build-ups</h2>
      <p class="note">Add the races you enter to <code>data/races.csv</code> (date, name, type, build-up weeks) and this card separates build-up training from maintenance and compares one build-up with the next.</p></section>`;
  }
  return `<section class="card" id="races"><h2>Races and build-ups</h2>
    <p class="note">Build-up is the weeks before a race; everything else is maintenance. The race day itself is left out of both.</p>
    <div id="race-kpis"></div>
    <h3>Build-ups compared</h3><p class="note">Hours per week, counting back from each race. Covers every race, whatever the year selector says.</p>
    <div id="race-plot"></div>
    <div id="race-list"></div>${U.readout('race', 'Select a line or a race to highlight it.')}</section>`;
};

Races.mount = (view, S, w) => {
  if (!(S.races || []).length) return;
  const ph = w.training.phase, b = perWeek(ph.build), m = perWeek(ph.maintenance);
  const all = perWeek(S.phase_all.maintenance);
  const tot = ph.build.hours + ph.maintenance.hours;
  U.$('#race-kpis', view).innerHTML = b === null
    ? `<p class="note" style="margin-top:0">No build-up weeks in this window${m !== null ? `. Maintenance averaged ${U.num(m)} h a week.` : '.'}</p>`
    : `<div class="kpis tight">
        ${kpi(U.num(b), 'h / week in build-up', `${ph.build.days} build-up days, ${U.num(ph.build.hours)} h`)}
        ${kpi(m === null ? '–' : U.num(m), 'h / week in maintenance', m === null ? '' : `${ph.maintenance.days} maintenance days, ${U.num(ph.maintenance.hours)} h`)}
        ${kpi(m ? pct(b / m - 1) : '–', 'build-up vs maintenance')}
        ${kpi(tot ? Math.round(ph.build.hours / tot * 100) + '%' : '–', 'of hours were build-up')}
      </div>`;
  Races.compare(U.$('#race-plot', view), S);
  Races.list(U.$('#race-list', view), S, all);
  U.pick.apply('race');
};

const raceTip = (r, all) => {
  const lines = [`${r.name}${r.type ? ' · ' + r.type : ''}`, U.dateLabel(r.date)];
  if (!r.weeks) return lines.concat('No build-up recorded').join('\n');
  if (r.avg !== null) lines.push(`${r.weeks_done} of ${r.weeks} build-up weeks: ${U.num(r.avg)} h/week, peak ${U.num(r.peak)} h`);
  if (r.avg !== null && all) lines.push(`${pct(r.avg / all - 1)} vs my maintenance average (${U.num(all)} h)`);
  return lines.join('\n');
};

Races.compare = (el, S) => {
  const rs = S.races.filter(r => r.weeks > 0 && r.weekly.some(x => x.state !== 'future'));
  if (!rs.length) { el.innerHTML = U.empty('No build-up weeks recorded yet.'); return; }
  const n = Math.max(...rs.map(r => r.weeks));
  const narrow = el.clientWidth > 0 && el.clientWidth < 560;   // phones: year labels only, the list below names the races
  const W = 900, H = 260, M = { l: 40, r: narrow ? 52 : 160, t: 12, b: 30 }, pw = W - M.l - M.r, ph = H - M.t - M.b;
  const mx = Math.max(4, Math.ceil(Math.max(...rs.flatMap(r => r.weekly.map(x => x.hours || 0))) / 4) * 4);
  const X = k => M.l + (n - 1 - k) / (n - 1 || 1) * pw;   // k = 0 is the last week, on the right
  const Y = v => H - M.b - v / mx * ph;
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = mx * i / 4; g += `<line x1="${M.l}" x2="${W - M.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="currentColor" opacity=".12"/><text x="${M.l - 6}" y="${Y(v) + 4}" text-anchor="end">${U.int(v)}h</text>`; }
  for (let k = 0; k < n; k += (n > 8 ? 3 : 1)) g += `<text x="${X(k).toFixed(1)}" y="${H - 12}" text-anchor="middle">${k + 1}</text>`;
  g += `<text x="${(M.l + pw / 2).toFixed(1)}" y="${H}" text-anchor="middle">weeks before the race</text>`;
  const newest = rs[rs.length - 1].id;
  const lab = {}; let prev = -1e9;
  const last = r => { const d = r.weekly.filter(x => x.hours !== null); return d[d.length - 1]; };
  [...rs].sort((a, b) => Y(last(a).hours) - Y(last(b).hours)).forEach(r => { lab[r.id] = Math.max(Y(last(r).hours), prev + 15); prev = lab[r.id]; });
  [...rs].sort((a, b) => (a.id === newest) - (b.id === newest)).forEach(r => {
    const on = r.id === newest, pts = r.weekly.filter(x => x.hours !== null);
    const d = pts.map(x => `${X(x.k).toFixed(1)},${Y(x.hours).toFixed(1)}`).join(' ');
    g += `<polyline class="ln" data-pick="race|${r.id}" points="${d}" fill="none" stroke="${on ? 'var(--train)' : 'var(--ink-line)'}" stroke-width="${on ? 3 : 1.6}" stroke-linejoin="round" opacity="${on ? 1 : .85}" data-tip="${U.esc(raceTip(r, perWeek(S.phase_all.maintenance)))}"/>`;
    g += `<text class="${on ? 'v' : ''}" x="${(X(pts[pts.length - 1].k) + 8).toFixed(1)}" y="${(lab[r.id] + 4).toFixed(1)}" font-weight="${on ? 700 : 400}">${narrow ? '' : U.esc(r.name.length > 17 ? r.name.slice(0, 16) + '…' : r.name) + ' '}’${Races.year(r).slice(2)}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly training hours in the build-up to each race">${g}</svg>`;
};

Races.list = (el, S, all) => {
  const rows = [...S.races].reverse();
  el.innerHTML = `<div class="so-list">${rows.map(r => {
    let line;
    if (!r.weeks) line = 'No build-up recorded';
    else if (r.avg === null) line = `${r.weeks}-week build-up starts ${U.dateLabel(r.start)}`;
    else {
      const bits = [`${r.weeks_done} of ${r.weeks} weeks`, `${U.num(r.avg)} h/week`, `peak ${U.num(r.peak)} h`, `longest session ${Races.fmtMin(r.longest_min)}`];
      line = bits.join(' · ');
    }
    const vs = r.avg !== null && all ? `<div class="so-why">${pct(r.avg / all - 1)} vs my maintenance average of ${U.num(all)} h/week</div>` : '';
    const up = r.upcoming ? `<div class="so-why">Upcoming: ${Math.ceil((U.parse(r.date) - U.parse(S.as_of)) / DAY)} days to go</div>` : '';
    return `<div class="so-row" data-pick="race|${r.id}" data-tip="${U.esc(raceTip(r, all))}">
      <i class="so-dot race" style="background:var(--fg)"></i>
      <div><b>${U.dateLabel(r.date)} · ${U.esc(r.name)}</b>${r.type ? ` <span class="so-line" style="display:inline">· ${U.esc(r.type)}</span>` : ''}
        <div class="so-line">${U.esc(line)}</div>${vs}${up}</div></div>`;
  }).join('')}</div>`;
};
