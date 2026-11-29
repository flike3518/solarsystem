// Derives epoch-2026 orbital elements for the planetary satellites from JPL Horizons
// state vectors, keeping JPL's mean rates (sidereal period, apsidal and nodal
// precession) and reference planes (local Laplace plane or planet equator).
//
// Input:  src/data/satellites.json  (JPL SSD "Planetary Satellite Mean Elements"; run once on the original table)
// Output: src/data/satellites.json  (same records plus `epoch`, refit angles, a, e, i)
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as Astronomy from 'astronomy-engine';

const ROOT = new URL('..', import.meta.url).pathname;
const FILE = join(ROOT, 'src/data/satellites.json');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const EPOCH = 2461041.5; // 2026-01-01 00:00 TDB
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const EPS = 23.4392911 * D2R;
const PLANET = { Mars: 499, Jupiter: 599, Saturn: 699, Uranus: 799, Neptune: 899, Pluto: 999 };
const GM = { Mars: 42828.375, Jupiter: 126686531.9, Saturn: 37931206.2, Uranus: 5793951.3, Neptune: 6835099.5, Pluto: 869.6 };
const MOON_GM = { Charon: 105.88, Titan: 8978.14, Triton: 1428.5, Ganymede: 9887.83, Callisto: 7179.29, Io: 5959.92, Europa: 3202.74, Rhea: 153.94, Iapetus: 120.5, Titania: 226.9, Oberon: 205.3 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function state(code, center) {
  const params = new URLSearchParams({
    format: 'json', COMMAND: `'${code}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'", CENTER: `'500@${center}'`,
    TLIST: `'${EPOCH}'`, REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", VEC_TABLE: "'2'", OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'", VEC_LABELS: "'NO'",
  });
  for (let t = 0; t < 6; t++) {
    try {
      const r = (await (await fetch(`${API}?${params}`)).json()).result;
      const line = r.slice(r.indexOf('$$SOE') + 5, r.indexOf('$$EOE')).trim().split('\n')[0];
      return line.split(',').slice(2, 8).map(Number);
    } catch {
      await sleep(2000 * 2 ** t);
    }
  }
  throw new Error(`Horizons failed for ${code}`);
}

const eclToEqj = ([x, y, z]) => [x, Math.cos(EPS) * y - Math.sin(EPS) * z, Math.sin(EPS) * y + Math.cos(EPS) * z];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.hypot(...a);

function planeAxes(ra, dec) {
  const a = ra * D2R, d = dec * D2R;
  const node = [-Math.sin(a), Math.cos(a), 0];
  const pole = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  return [node, cross(pole, node), pole];
}

function elements(r, v, mu) {
  const h = cross(r, v);
  const rn = norm(r), vn = norm(v), hn = norm(h);
  const i = Math.acos(h[2] / hn);
  const nvec = [-h[1], h[0], 0];
  const nn = norm(nvec);
  const evec = r.map((ri, k) => ((vn * vn - mu / rn) * ri - dot(r, v) * v[k]) / mu);
  const e = norm(evec);
  const a = 1 / (2 / rn - (vn * vn) / mu);
  let node = nn > 1e-12 ? Math.atan2(nvec[1], nvec[0]) : 0;
  // argument of latitude of the periapsis and of the satellite
  const nUnit = nn > 1e-12 ? nvec.map((x) => x / nn) : [1, 0, 0];
  const q = cross(h.map((x) => x / hn), nUnit);
  const u = Math.atan2(dot(r, q), dot(r, nUnit));
  let w = e > 1e-9 ? Math.atan2(dot(evec, q), dot(evec, nUnit)) : 0;
  const nu = u - w;
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  const M = E - e * Math.sin(E);
  const wrap = (x) => ((x * R2D) % 360 + 360) % 360;
  return { a, e, i: i * R2D, node: wrap(node), w: wrap(w), M: wrap(M) };
}


async function series(code, center) {
  const params = new URLSearchParams({
    format: 'json', COMMAND: `'${code}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'", CENTER: `'500@${center}'`,
    START_TIME: "'1950-01-01'", STOP_TIME: "'2050-01-01'", STEP_SIZE: "'500'", REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'",
    VEC_TABLE: "'2'", OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'", VEC_LABELS: "'NO'",
  });
  for (let t = 0; t < 6; t++) {
    try {
      const r = (await (await fetch(`${API}?${params}`)).json()).result;
      return r.slice(r.indexOf('$$SOE') + 5, r.indexOf('$$EOE')).trim().split('\n').map((line) => {
        const p = line.split(',');
        return { jd: +p[0], s: p.slice(2, 8).map(Number) };
      });
    } catch {
      await sleep(2000 * 2 ** t);
    }
  }
  throw new Error(`Horizons series failed for ${code}`);
}

function quadfit(x, y) {
  // least squares y = a + b x + c x^2 (x scaled for conditioning)
  const S = 1e4;
  const X = x.map((v) => v / S);
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, t0 = 0, t1 = 0, t2 = 0;
  for (let k = 0; k < X.length; k++) {
    const u = X[k], y0 = y[k];
    s0 += 1; s1 += u; s2 += u * u; s3 += u * u * u; s4 += u * u * u * u;
    t0 += y0; t1 += y0 * u; t2 += y0 * u * u;
  }
  const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const A = [[s0, s1, s2], [s1, s2, s3], [s2, s3, s4]];
  const D = det3(A);
  const col = (j, v) => A.map((row, r) => row.map((x, c) => (c === j ? v[r] : x)));
  const a = det3(col(0, [t0, t1, t2])) / D, b = det3(col(1, [t0, t1, t2])) / D, c = det3(col(2, [t0, t1, t2])) / D;
  return { a, b: b / S, c: c / (S * S) };
}

function linfit(x, y) {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let k = 0; k < n; k++) { sxy += (x[k] - mx) * (y[k] - my); sxx += (x[k] - mx) ** 2; }
  const b = sxy / sxx;
  return { a: my - b * mx, b };
}

/** Strongest sinusoid in the residuals over periods 2–300 years (grid search + LSQ). */
function libration(t, res) {
  let best = { A: 0, T: 0, ph: 0, rms: Math.sqrt(res.reduce((a, b) => a + b * b, 0) / res.length) };
  for (let k = 0; k < 600; k++) {
    const T = 365.25 * 2 * Math.pow(150, k / 599);
    let ss = 0, cc = 0, sc = 0, ys = 0, yc = 0;
    for (let j = 0; j < t.length; j++) {
      const w = (2 * Math.PI * t[j]) / T, si = Math.sin(w), co = Math.cos(w);
      ss += si * si; cc += co * co; sc += si * co; ys += res[j] * si; yc += res[j] * co;
    }
    const det = ss * cc - sc * sc;
    const A = (ys * cc - yc * sc) / det, B = (yc * ss - ys * sc) / det;
    let r2 = 0;
    for (let j = 0; j < t.length; j++) { const w = (2 * Math.PI * t[j]) / T; r2 += (res[j] - A * Math.sin(w) - B * Math.cos(w)) ** 2; }
    const rms = Math.sqrt(r2 / t.length);
    if (rms < best.rms) best = { A: Math.hypot(A, B), T, ph: Math.atan2(B, A) * R2D, rms };
  }
  return best;
}

const sats = JSON.parse(await readFile(FILE, 'utf8'));
for (const [name, el] of Object.entries(sats)) {
  if (name === 'Moon' || !PLANET[el.planet]) continue;
  const bary = el.planet === 'Pluto' && name !== 'Charon';
  const center = bary ? 9 : PLANET[el.planet];
  const s = await state(el.code, center);
  const r = eclToEqj(s.slice(0, 3)), v = eclToEqj(s.slice(3, 6));
  let ra = el.poleRA, dec = el.poleDec;
  if (el.frame === 'ecliptic') { ra = 270; dec = 90 - 23.4392911; }
  else if (name === 'Triton') { ra = 299.36; dec = 43.46; } // Neptune–Triton invariable (Laplace) pole, IAU 2015
  else if (el.frame !== 'Laplace' || ra == null) {
    const ax = Astronomy.RotationAxis(Astronomy.Body[el.planet], Astronomy.MakeTime(EPOCH - 2451545 - 69.2 / 86400));
    ra = ax.ra * 15; dec = ax.dec;
  }
  const mu = GM[el.planet] + (bary ? 105.88 : MOON_GM[name] ?? 0);
  const solve = (rr, vv) => {
    const [X, Y, Z] = planeAxes(ra, dec);
    return elements([dot(rr, X), dot(rr, Y), dot(rr, Z)], [dot(vv, X), dot(vv, Y), dot(vv, Z)], mu);
  };
  let o = solve(r, v);
  // JPL refers Uranian satellites to the planet's positive (right-hand) pole: keep the table's sense.
  if ((o.i > 90) !== (el.i > 90)) { ra = (ra + 180) % 360; dec = -dec; o = solve(r, v); }
  const retro = o.i > 90;
  // Mean-longitude rate (and any long-period libration) fitted to a century of Horizons vectors.
  const ser = await series(el.code, center);
  const ts = [], lam = [], nodes = [], peris = [];
  const nTab = (retro ? -360 : 360) / el.P;
  let prev = null, acc = 0, nacc = 0, pacc = 0;
  for (const smp of ser) {
    const oe = solve(eclToEqj(smp.s.slice(0, 3)), eclToEqj(smp.s.slice(3, 6)));
    const l = retro ? oe.node - oe.w - oe.M : oe.node + oe.w + oe.M;
    const dt = smp.jd - EPOCH;
    const varpi = retro ? oe.node - oe.w : oe.node + oe.w;
    if (prev === null) { acc = l; nacc = oe.node; pacc = varpi; }
    else {
      const pred = acc + nTab * (dt - prev);
      acc = l + 360 * Math.round((pred - l) / 360);
      nacc = oe.node + 360 * Math.round((nacc - oe.node) / 360);
      pacc = varpi + 360 * Math.round((pacc - varpi) / 360);
    }
    prev = dt;
    ts.push(dt); lam.push(acc); nodes.push(nacc); peris.push(pacc);
  }
  // Model B: linear + libration; model C: quadratic + libration. Keep the better one.
  const rmsOf = (r) => Math.sqrt(r.reduce((a, b) => a + b * b, 0) / r.length);
  const lin = linfit(ts, lam);
  const resB = lam.map((y, k) => y - (lin.a + lin.b * ts[k]));
  const libB = libration(ts, resB);
  const quad = quadfit(ts, lam);
  const resC = lam.map((y, k) => y - (quad.a + quad.b * ts[k] + quad.c * ts[k] * ts[k]));
  const libC = libration(ts, resC);
  const useC = Math.min(libC.rms, rmsOf(resC)) < 0.7 * Math.min(libB.rms, rmsOf(resB));
  const fit = useC ? quad : { ...lin, c: 0 };
  const res = useC ? resC : resB;
  const tiltOk = Math.min(o.i, 180 - o.i) > 1.0;
  const nodeFit = tiltOk ? linfit(ts, nodes) : null;
  const periFit = o.e > 0.001 ? linfit(ts, peris) : null;
  const lib = useC ? libC : libB;
  void res;
  const useLib = lib.A > 0.3;
  const rmsLin = Math.sqrt(res.reduce((a, b) => a + b * b, 0) / res.length);
  Object.assign(el, {
    epoch: EPOCH, a: +o.a.toFixed(1), e: +o.e.toFixed(6), i: +o.i.toFixed(5), node: +o.node.toFixed(5), w: +o.w.toFixed(5), M: +o.M.toFixed(5),
    refPoleRA: +ra.toFixed(4), refPoleDec: +dec.toFixed(4), barycentric: bary,
    nLon: +fit.b.toFixed(9),
    lonAcc: Math.abs(fit.c) > 1e-12 ? +fit.c.toExponential(4) : 0,
    nNode: nodeFit ? +nodeFit.b.toExponential(6) : null,
    nPeri: periFit ? +periFit.b.toExponential(6) : null,
    libration: useLib ? { A: +lib.A.toFixed(3), T: +lib.T.toFixed(2), phase: +lib.ph.toFixed(2) } : null,
    source: 'JPL SSD mean elements; epoch angles and mean-longitude rate fitted to JPL Horizons (1950–2050)',
  });
  console.log(name.padEnd(10), nodeFit ? `node ${(nodeFit.b * 365.25).toFixed(3)}°/y` : '', 'acc', fit.c.toExponential(2), 'n', fit.b.toFixed(6), 'tab', nTab.toFixed(6), 'rms', rmsLin.toFixed(2), useLib ? `lib A=${lib.A.toFixed(2)}° T=${(lib.T / 365.25).toFixed(1)}y rms→${lib.rms.toFixed(2)}` : '');
  await sleep(250);
}
await writeFile(FILE, JSON.stringify(sats, null, 1) + '\n');
console.log('done');
