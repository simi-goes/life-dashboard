/* Small statistics helpers for the Time page explorer. Plain functions, no dependencies. */
const Stats = {};

Stats.mean = a => a.reduce((x, y) => x + y, 0) / a.length;
Stats.sd = a => { const m = Stats.mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1)); };

Stats.pearson = (x, y) => {
  const n = x.length; if (n < 3) return null;
  const mx = Stats.mean(x), my = Stats.mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
};

/* Average ranks, so ties share a rank. */
Stats.rank = a => {
  const idx = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]), r = new Array(a.length);
  for (let i = 0; i < idx.length;) {
    let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
};
Stats.spearman = (x, y) => Stats.pearson(Stats.rank(x), Stats.rank(y));

/* Approximate 95% t critical value; accurate enough for drawing a confidence band. */
Stats.tcrit = df => 1.96 + 2.4 / Math.max(1, df) + 4.5 / Math.max(1, df) ** 2;

/* Ordinary least squares with the pieces needed for a confidence band on the mean. */
Stats.ols = (x, y) => {
  const n = x.length, mx = Stats.mean(x), my = Stats.mean(y);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
  if (!sxx) return null;
  const slope = sxy / sxx, intercept = my - slope * mx;
  let sse = 0; for (let i = 0; i < n; i++) sse += (y[i] - (intercept + slope * x[i])) ** 2;
  const s = Math.sqrt(sse / Math.max(1, n - 2)), t = Stats.tcrit(n - 2);
  return {
    slope, intercept, n, mx, sxx, s, t,
    slopeCI: [slope - t * s / Math.sqrt(sxx), slope + t * s / Math.sqrt(sxx)],
    band: v => { const se = s * Math.sqrt(1 / n + (v - mx) ** 2 / sxx); return [intercept + slope * v - t * se, intercept + slope * v + t * se]; },
  };
};

/* 95% confidence interval for a correlation, by the Fisher z transform. */
Stats.fisherCI = (r, n) => {
  if (r === null || n < 4) return null;
  const z = Math.atanh(Math.max(-.999999, Math.min(.999999, r))), se = 1 / Math.sqrt(n - 3);
  return [Math.tanh(z - 1.96 * se), Math.tanh(z + 1.96 * se)];
};

Stats.rng = seed => () => {   // mulberry32: small, seedable, repeatable
  seed |= 0; seed = seed + 0x6D2B79F5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 4294967296;
};

/* Two-sided permutation p-value for a Pearson correlation: how often does shuffling y give a pattern at least this strong? */
Stats.permutationP = (x, y, iters = 2000, seed = 7) => {
  const r0 = Stats.pearson(x, y); if (r0 === null) return null;
  const rnd = Stats.rng(seed), yy = y.slice(), n = x.length;
  const mx = Stats.mean(x), my = Stats.mean(y);
  const dx = x.map(v => v - mx); let sxx = 0; dx.forEach(v => { sxx += v * v; });
  let syy = 0; y.forEach(v => { syy += (v - my) ** 2; });
  const denom = Math.sqrt(sxx * syy); let hits = 0;
  for (let it = 0; it < iters; it++) {
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [yy[i], yy[j]] = [yy[j], yy[i]]; }
    let sxy = 0; for (let i = 0; i < n; i++) sxy += dx[i] * (yy[i] - my);
    if (Math.abs(sxy / denom) >= Math.abs(r0) - 1e-12) hits++;
  }
  return (hits + 1) / (iters + 1);
};
