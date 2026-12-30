/* Router, year selector and data loading. */
const S = { data: null, win: 'last12' };
const ROUTES = {
  home: null,
  time: { title: 'Time', mod: Time, has: w => w.training.sessions_total > 0 || w.reading.books_finished > 0 },
  training: { title: 'Training', mod: Training, has: w => w.training.sessions_total > 0 },
  reading: { title: 'Reading', mod: Reading, has: w => w.reading.books_finished > 0 },
  places: { title: 'Places', mod: Places, has: w => w.places.length > 0 },
};
const route = () => { const r = location.hash.slice(1); return ROUTES[r] ? r : 'home'; };
const curWin = () => S.windows.find(w => w.key === S.win) || S.windows[0];

function renderYears(r) {
  const el = U.$('#years');
  el.innerHTML = S.windows.map(w => {
    const empty = r !== 'home' && !ROUTES[r].has(w);
    return `<button type="button" data-k="${w.key}" class="${w.key === S.win ? 'on' : ''}${empty ? ' empty' : ''}"${empty ? ' title="No data in this window"' : ''}>${U.esc(w.label)}</button>`;
  }).join('');
}

function render() {
  if (!S.windows) return;   // data still loading
  const r = route(), w = curWin(), view = U.$('#view');
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.route === r));
  U.pick.reset();
  renderYears(r);
  document.title = (r === 'home' ? 'Life dashboard' : ROUTES[r].title + ' · Life dashboard');
  if (r === 'home') {
    view.innerHTML = `<h1>Overview</h1><p class="sub">${U.esc(w.label)}${w.partial ? ' (year to date)' : ''} · tap a section to dig in.</p><div class="home" id="home"></div>`;
    const home = U.$('#home');
    [['time', Time], ['training', Training], ['reading', Reading], ['places', Places]].forEach(([k, mod]) => {
      const a = document.createElement('a');
      a.className = 'tile' + (k === 'time' ? ' wide' : ''); a.href = '#' + k;
      a.innerHTML = `<h2>${ROUTES[k].title}<span>→</span></h2>${mod.tile(S, w)}`;
      home.appendChild(a);
      mod.mountTile(S, w, a);
    });
  } else {
    ROUTES[r].mod.page(S, w, view);
  }
}

U.pick.init(U.$('#view'));
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
U.$('#years').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  S.win = b.dataset.k;
  try { localStorage.setItem('life-dashboard-window', S.win); } catch (_) { /* optional */ }
  render();
});

Promise.all([fetch('data.json').then(r => r.json()), fetch('world.json').then(r => r.json())]).then(([d, world]) => {
  Object.assign(S, d, { world });
  S.daily = d.daily.map(r => [r[0], r.slice(1)]);   // [iso, [hours per group]]
  S.sess = d.sessions.map(([date, grp, sport, min, km, hr, kcal, hour, score, top], i) => ({ i, date, grp, sport, min, km, hr, kcal, hour, score, top }));
  S.so = new Map(d.standouts.map(x => [x.i, x]));
  try { const k = localStorage.getItem('life-dashboard-window'); if (k && S.windows.some(w => w.key === k)) S.win = k; } catch (_) { /* optional */ }
  render();
}).catch(err => { U.$('#view').innerHTML = `<div class="card">${U.empty('Could not load the data: ' + err.message)}</div>`; });
