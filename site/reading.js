/* Reading: overview tile and drill-down page (bookshelf, monthly bars, histogram, calendar). */
const Reading = {};

Reading.short = t => t.split(/[:(]/)[0].trim();
Reading.firstAuthor = a => a.split(',')[0].trim();
Reading.booksIn = (S, w) => S.books.filter(b => U.inWin(b.finished, w));

/* Days with a book in progress, as Map iso -> number of books, for the days inside the window. */
Reading.inProgress = (S, w) => {
  const vals = new Map();
  for (const b of S.books) {
    if (b.finished < w.start || b.started > w.end) continue;
    for (let d = U.parse(b.started); d <= U.parse(b.finished); d = U.addDays(d, 1)) {
      const iso = U.iso(d); if (U.inWin(iso, w)) vals.set(iso, (vals.get(iso) || 0) + 1);
    }
  }
  return vals;
};

Reading.tile = (S, w) => {
  const r = w.reading;
  if (!r.books_finished) return U.empty('No reading data in this window.');
  return `<div class="row">
      <div><div class="big">${r.books_finished}</div><div class="lbl">books finished</div></div>
      <div><div class="big">${r.median_days_to_finish}</div><div class="lbl">days to finish (median)</div></div>
    </div><div data-mini="shelf"></div>`;
};

Reading.mountTile = (S, w, root) => {
  const el = root.querySelector('[data-mini="shelf"]');
  if (!el) return;
  const books = Reading.booksIn(S, w), W = 900, H = 170, n = books.length, med = Reading.medianPages(S), gap = 6;
  const dims = books.map(b => Reading.dims(b, med).w);
  const k = Math.min(.6, (W - 8 - gap * (n - 1)) / dims.reduce((a, b) => a + b, 0));
  let g = '', x = 4;
  books.forEach((b, i) => {
    const bw = Math.max(4, dims[i] * k);
    g += `<rect x="${x.toFixed(1)}" y="${H - 8 - 140}" width="${bw.toFixed(1)}" height="140" rx="2" fill="none" stroke="currentColor" stroke-opacity=".6" stroke-width="3"/>`;
    x += bw + gap;
  });
  g += `<line x1="0" x2="${W}" y1="${H - 7}" y2="${H - 7}" stroke="currentColor" stroke-opacity=".4" stroke-width="2.5"/>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Books read, in order" style="color:var(--read)">${g}</svg>`;
};

Reading.page = (S, w, view) => {
  const r = w.reading, books = Reading.booksIn(S, w);
  view.innerHTML = `<a class="back" href="#">← Overview</a><h1>Reading</h1>
    <p class="sub">${U.esc(w.label)} · books finished ${U.dateLabel(w.start)} to ${U.dateLabel(w.end)}${w.partial ? ' (year to date)' : ''}</p>`;
  if (!r.books_finished) { view.insertAdjacentHTML('beforeend', `<div class="card">${U.empty('No reading data in this window. The StoryGraph export starts in 2023.')}</div>`); return; }
  const authors = new Set(books.map(b => Reading.firstAuthor(b.author)).filter(Boolean)).size;
  const hasPages = S.books.some(b => b.pages);
  view.insertAdjacentHTML('beforeend', `<div class="kpis">
    ${kpi(r.books_finished, 'books finished')}
    ${kpi(r.median_days_to_finish, 'days to finish (median)')}
    ${kpi(r.fastest_days + ' d', 'fastest read')}
    ${kpi(r.slowest_days + ' d', 'slowest read')}
    ${kpi(authors, 'different authors')}
    ${kpi(S.reading_extra.to_read, 'on the to-read list', 'All time, from StoryGraph')}
  </div>
  <section class="card"><h2>The shelf</h2>
    <p class="note">Every book finished in this window, oldest first. ${hasPages ? 'Width follows page count.' : 'Spines share one width for now; width will follow page count once pages are added to <code>data/book_pages.csv</code>.'} Tap a spine for details.</p>
    <div class="fmtkey"><span><i style="border-width:2.5px"></i>hardcover</span><span><i></i>paperback</span><span><i style="border-style:dashed"></i>digital</span><span><i style="border-style:dotted"></i>audio</span></div>
    <div id="wall"></div>${U.readout('book', 'Select a book to see its details.')}</section>
  <section class="card"><h2>Books per month</h2><p class="note">Lighter bars are partial months within the window.</p><div id="mo"></div>${U.readout('mo', 'Select a month.')}</section>
  <div class="grid2">
    <section class="card"><h2>How long a book takes me</h2><p class="note">Days from first to last reading session.</p><div id="hist"></div>${U.readout('bin', 'Select a bar.')}</section>
    <section class="card"><h2>Formats</h2><p class="note">How I read, by format.</p><div id="fmt"></div></section>
  </div>
  <section class="card"><h2>Days with a book on the go</h2><p class="note">Shaded by how many books were in progress that day.</p><div id="cal"></div>${U.readout('rday', 'Select a day.')}</section>`);

  Reading.shelf(U.$('#wall', view), S, books);
  let rz; removeEventListener('resize', Reading._rz);
  addEventListener('resize', Reading._rz = () => { clearTimeout(rz); rz = setTimeout(() => { const wall = U.$('#wall'); if (wall) Reading.shelf(wall, S, books); }, 120); });
  Reading.monthly(U.$('#mo', view), w, r.monthly);
  Reading.histogram(U.$('#hist', view), books);
  U.hbars(U.$('#fmt', view), Object.entries(r.formats).map(([f, n]) => ({
    label: f[0].toUpperCase() + f.slice(1), value: n, color: 'var(--read)', pick: 'fmt',
    text: `${n} · ${Math.round(n / r.books_finished * 100)}%`, tip: `${f}: ${n} books`,
  })));
  U.heatmap(U.$('#cal', view), w, Reading.inProgress(S, w), {
    color: 'var(--read)', label: 'Days with a book in progress', group: 'rday',
    tip: (iso, v) => `${U.dateLabel(iso)}\n${v ? v + (v === 1 ? ' book' : ' books') + ' in progress' : 'No book on the go'}`,
  });
};

Reading.medianPages = S => {
  const p = S.books.map(b => b.pages).filter(Boolean).sort((a, b) => a - b);
  return p.length ? p[Math.floor(p.length / 2)] : null;
};

/* Outline spine: width follows page count where known, otherwise a fixed width; height is uniform. */
Reading.dims = (b, med) => {
  const pages = b.pages || med;
  return { w: pages ? Math.round(Math.min(72, Math.max(24, 18 + pages / 9))) : 36, h: 176 };
};

Reading.shelf = (wall, S, books) => {
  const med = Reading.medianPages(S), avail = wall.clientWidth - 8;
  const rows = []; let row = [], used = 0;
  books.forEach((b, i) => {
    const d = Reading.dims(b, med);
    if (used + d.w + 5 > avail && row.length) { rows.push(row); row = []; used = 0; }
    row.push({ b, i, d }); used += d.w + 5;
  });
  if (row.length) rows.push(row);
  let lastLabel = '';
  wall.innerHTML = rows.map(rw => {
    const m = rw[0].b.finished.slice(0, 7), label = `${U.monthShort(m)} ${m.slice(0, 4)}`;
    const show = label !== lastLabel; lastLabel = label;
    return `<div class="shelf">${show ? `<span class="mo">${label}</span>` : ''}${rw.map(({ b, i, d }) => {
      const tip = `${b.title}\n${Reading.firstAuthor(b.author) || 'Unknown author'}\n${b.format} · ${b.days} ${b.days === 1 ? 'day' : 'days'}${b.pages ? ' · ' + b.pages + ' pages' : ''}\nfinished ${U.dateLabel(b.finished)}`;
      return `<button class="spine f-${U.esc(b.format)}" data-pick="book|${i}" style="--w:${d.w}px;--h:${d.h}px" data-tip="${U.esc(tip)}" aria-label="${U.esc(b.title)}"><span class="t">${b.format === 'audio' ? '♫ ' : ''}${U.esc(Reading.short(b.title))}</span></button>`;
    }).join('')}</div>`;
  }).join('');
  U.pick.apply('book');
};

Reading.monthly = (el, w, monthly) => {
  const W = 900, H = 210, M = { l: 30, r: 6, t: 14, b: 24 }, ph = H - M.t - M.b;
  const mx = Math.max(4, Math.max(...monthly.map(m => m.books)) + 1), n = monthly.length, bw = (W - M.l - M.r) / n;
  let g = '';
  for (let i = 0; i <= 4; i++) { const y = H - M.b - ph * i / 4; g += `<line x1="${M.l}" x2="${W - M.r}" y1="${y}" y2="${y}" stroke="currentColor" opacity=".12"/><text x="${M.l - 6}" y="${y + 4}" text-anchor="end">${Math.round(mx * i / 4)}</text>`; }
  monthly.forEach((m, i) => {
    const partial = (i === 0 && w.start.slice(8) !== '01') || (i === n - 1 && w.partial);
    const h = m.books / mx * ph, x = M.l + i * bw + 6, cx = M.l + (i + .5) * bw;
    g += `<rect x="${x.toFixed(1)}" y="${(H - M.b - h).toFixed(1)}" width="${(bw - 12).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="var(--read)" opacity="${partial ? .45 : 1}" data-pick="mo|${m.month}" data-tip="${U.esc(U.monthShort(m.month) + ' ' + m.month.slice(0, 4) + ': ' + m.books + (m.books === 1 ? ' book' : ' books') + (partial ? ' (partial month)' : ''))}"/>`;
    if (m.books) g += `<text class="v" x="${cx.toFixed(1)}" y="${(H - M.b - h - 4).toFixed(1)}" text-anchor="middle">${m.books}</text>`;
    g += `<text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${U.monthShort(m.month)}${n > 12 && (i === 0 || m.month.endsWith('-01')) ? ' ' + m.month.slice(2, 4) : ''}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Books finished per month">${g}</svg>`;
};

Reading.histogram = (el, books) => {
  const bins = [['1 day', 1, 1], ['2 days', 2, 2], ['3-4', 3, 4], ['5-7', 5, 7], ['8-14', 8, 14], ['15-30', 15, 30], ['31+', 31, 1e9]];
  const counts = bins.map(([, a, b]) => books.filter(x => x.days >= a && x.days <= b).length);
  const W = 420, H = 200, M = { l: 26, r: 4, t: 14, b: 38 }, ph = H - M.t - M.b, bw = (W - M.l - M.r) / bins.length;
  const mx = Math.max(...counts, 1);
  let g = '';
  counts.forEach((c, i) => {
    const h = c / mx * ph, x = M.l + i * bw + 4;
    g += `<rect x="${x.toFixed(1)}" y="${(H - M.b - h).toFixed(1)}" width="${(bw - 8).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="var(--read)" data-pick="bin|${bins[i][0]}" data-tip="${U.esc(bins[i][0] + ': ' + c + (c === 1 ? ' book' : ' books'))}"/>`;
    if (c) g += `<text class="v" x="${(x + (bw - 8) / 2).toFixed(1)}" y="${(H - M.b - h - 4).toFixed(1)}" text-anchor="middle">${c}</text>`;
    g += `<text x="${(x + (bw - 8) / 2).toFixed(1)}" y="${H - 22}" text-anchor="middle">${bins[i][0].replace(' days', '').replace(' day', '')}</text>`;
  });
  g += `<text x="${W / 2}" y="${H - 6}" text-anchor="middle">days to finish</text>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Distribution of days to finish a book">${g}</svg>`;
};
