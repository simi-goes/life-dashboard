/* Places: overview tile and drill-down page (map + list). */
const Places = {};

// Natural Earth projection (Savric 2011 polynomial). Longitude/latitude in degrees.
Places.project = (lon, lat) => {
  const l = lon * Math.PI / 180, p = lat * Math.PI / 180, p2 = p * p, p4 = p2 * p2;
  return [l * (.8707 - .131979 * p2 + p4 * (-.013791 + p4 * (.003971 * p2 - .001529 * p4))),
    p * (1.007226 + p2 * (.015085 + p4 * (-.044475 + .028874 * p2 - .005916 * p4)))];
};

Places.tile = (S, w) => {
  const pl = w.places;
  if (!pl.length) return U.empty('No GPS-tagged activities in this window.');
  const countries = new Set(pl.map(p => p.country)).size;
  return `<div class="row">
      <div><div class="big">${pl.length}</div><div class="lbl">places</div></div>
      <div><div class="big">${countries}</div><div class="lbl">${countries === 1 ? 'country' : 'countries'}</div></div>
    </div><div data-mini="map"></div>`;
};

Places.mountTile = (S, w, root) => {
  const el = root.querySelector('[data-mini="map"]');
  if (el && w.places.length) Places.map(el, S, w, { mini: true });
};

Places.map = (el, S, w, o = {}) => {
  const MW = 900, MH = o.mini ? 230 : 460;
  const pts = w.places.map(p => ({ ...p, xy: Places.project(p.lon, p.lat) }));
  const xs = pts.map(p => p.xy[0]), ys = pts.map(p => p.xy[1]);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const padX = Math.max((x1 - x0) * .12, .14), padY = Math.max((y1 - y0) * .12, .14);
  x0 -= padX; x1 += padX; y0 -= padY; y1 += padY;
  const ar = MW / MH; let ww = x1 - x0, hh = y1 - y0;
  if (ww / hh < ar) { const nw = hh * ar; x0 -= (nw - ww) / 2; ww = nw; } else { const nh = ww / ar; y0 -= (nh - hh) / 2; hh = nh; }
  const sc = MW / ww, X = x => ((x - x0) * sc).toFixed(1), Y = y => ((y1 - y) * sc).toFixed(1);
  const hit = new Set(pts.map(p => p.country_id));
  let land = '';
  for (const f of S.world.features) {
    const polys = f.type === 'Polygon' ? [f.coordinates] : f.coordinates; let path = '', any = false;
    for (const poly of polys) for (const ring of poly) {
      let seg = '', inside = false;
      ring.forEach(([lo, la], i) => {
        const [px, py] = Places.project(lo, la);
        if (px > x0 - .3 && px < x1 + .3 && py > y0 - .3 && py < y1 + .3) inside = true;
        seg += (i ? 'L' : 'M') + X(px) + ' ' + Y(py);
      });
      if (inside) { path += seg + 'Z'; any = true; }
    }
    if (any) land += `<path d="${path}" fill="${hit.has(f.id) ? 'var(--hit)' : 'var(--land)'}" stroke="var(--bg)" stroke-width=".6"><title>${U.esc(f.name)}</title></path>`;
  }
  const placed = []; let dots = '', labels = '';
  pts.sort((a, b) => b.sessions - a.sessions).forEach(p => {
    const cx = +X(p.xy[0]), cy = +Y(p.xy[1]), r = (o.mini ? 3 : 4) + Math.sqrt(p.sessions) * (o.mini ? .7 : 1.1);
    const isNew = !o.mini && p.first_seen >= w.start && w.start > S.daily[0][0];
    const tip = `${p.place}, ${p.country}\n${p.sessions} sessions · ${U.num(p.hours)} h\nFirst logged ${U.dateLabel(p.first_seen)}${isNew ? ' (new in this window)' : ''}`;
    if (isNew) dots += `<circle cx="${cx}" cy="${cy}" r="${(r + 4).toFixed(1)}" fill="none" stroke="var(--fg)" stroke-width="1.5" stroke-dasharray="3 2.5" opacity=".7"/>`;
    dots += `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="var(--train)" fill-opacity=".85" stroke="var(--card)" stroke-width="1.5" ${o.mini ? '' : `data-pick="place|${U.esc(p.place)}" `}data-tip="${U.esc(tip)}"/>`;
    if (!o.mini) {
      const box = { x: cx + r + 3, y: cy - 7, w: p.place.length * 6.4 + 4, h: 14 };
      const clash = placed.some(b => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y) || box.x + box.w > MW;
      if (!clash) { placed.push(box); labels += `<text class="pl" x="${box.x.toFixed(1)}" y="${(cy + 4).toFixed(1)}">${U.esc(p.place)}</text>`; }
    }
  });
  el.innerHTML = `<svg viewBox="0 0 ${MW} ${MH}" role="img" aria-label="Map of places trained">${land}${dots}${labels}</svg>`;
};

Places.page = (S, w, view) => {
  const pl = w.places;
  view.innerHTML = `<a class="back" href="#">← Overview</a><h1>Places</h1>
    <p class="sub">${U.esc(w.label)} · outdoor activities with a GPS fix</p>`;
  if (!pl.length) { view.insertAdjacentHTML('beforeend', `<div class="card">${U.empty('No GPS-tagged activities in this window.')}</div>`); return; }
  const countries = [...new Set(pl.map(p => p.country))];
  const fresh = w.start > S.daily[0][0] ? pl.filter(p => p.first_seen >= w.start) : [];
  view.insertAdjacentHTML('beforeend', `<div class="kpis">
      ${kpi(pl.length, 'places')}
      ${kpi(countries.length, countries.length === 1 ? 'country' : 'countries')}
      ${kpi(fresh.length, 'new places', 'Places whose first logged activity falls in this window')}
      ${kpi(U.int(pl.reduce((a, p) => a + p.sessions, 0)), 'GPS-tagged sessions')}
    </div>
    <section class="card"><h2>Map</h2><p class="note">Dots are sized by sessions. Dashed rings are places first visited in this window. Positions are coarse on purpose.</p><div id="map"></div>${U.readout('place', 'Select a dot or a place in the list.')}</section>
    <div class="grid2">
      <section class="card"><h2>Most-trained places</h2><div id="top"></div></section>
      <section class="card"><h2>By country</h2><div id="byc"></div></section>
    </div>
    <p class="note">Places are grouped within about 30 km and drawn on a coarse grid. Routes and exact locations are never published. Pool and gym sessions have no location.</p>`);
  Places.map(U.$('#map', view), S, w);
  U.hbars(U.$('#top', view), pl.slice(0, 10).map(p => ({
    label: p.place, value: p.sessions, color: 'var(--train)', pick: 'place', text: `${p.sessions} · ${U.int(p.hours)} h`,
    tip: `${p.place}, ${p.country}\n${p.sessions} sessions · ${U.num(p.hours)} h`,
  })));
  const byC = {};
  pl.forEach(p => { (byC[p.country] ||= { n: 0, s: 0 }); byC[p.country].n++; byC[p.country].s += p.sessions; });
  U.hbars(U.$('#byc', view), Object.entries(byC).sort((a, b) => b[1].s - a[1].s).map(([c, v]) => ({
    label: c, value: v.s, color: 'var(--train)', pick: 'country', text: `${v.s} · ${v.n} ${v.n === 1 ? 'place' : 'places'}`, tip: `${c}: ${v.s} sessions in ${v.n} places`,
  })));
};
