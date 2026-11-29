// Builds spacecraft trajectories from the NASA/JPL Horizons system.
//
// For every mission we download heliocentric state vectors (ecliptic J2000, km, km/s,
// TDB) at 1-day steps over the whole mission. We then find every planetary
// (and selected small-body) encounter and download body-centred vectors at fine
// steps for those windows, so flybys and orbits stay exact relative to the body
// they are drawn around. Every segment is thinned with a Hermite-aware
// Douglas–Peucker pass that keeps the interpolation error below a tolerance.
//
// Output: public/data/spacecraft/<id>.bin and public/data/spacecraft/index.json
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as Astronomy from 'astronomy-engine';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'public/data/spacecraft');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const AU = 149597870.7;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Horizons centre codes and encounter thresholds (km) used to cut body-centred windows.
const CENTERS = {
  sun: { code: '500@10' },
  mercury: { code: '500@199', body: 'Mercury', threshold: 6e5, step: '2m' },
  venus: { code: '500@299', body: 'Venus', threshold: 2.5e6, step: '5m' },
  earth: { code: '500@399', body: 'Earth', threshold: 3e6, step: '5m' },
  mars: { code: '500@499', body: 'Mars', threshold: 2.5e6, step: '5m' },
  jupiter: { code: '500@599', body: 'Jupiter', threshold: 5e7, step: '10m' },
  saturn: { code: '500@699', body: 'Saturn', threshold: 6e7, step: '10m' },
  uranus: { code: '500@799', body: 'Uranus', threshold: 3e7, step: '10m' },
  neptune: { code: '500@899', body: 'Neptune', threshold: 3e7, step: '10m' },
  pluto: { code: '500@999', body: 'Pluto', threshold: 5e6, step: '5m' },
  vesta: { code: '500@2000004', step: '10m' },
  ceres: { code: '500@2000001', step: '10m' },
  bennu: { code: '500@2101955', step: '10m' },
  '67p': { code: '500@1000012', step: '10m' },
  arrokoth: { code: '500@2486958', step: '5m' },
};

// Missions. `windows` adds small-body-centred segments that cannot be detected
// automatically (we only detect planets). Spans are first guesses; the coverage
// limits reported by Horizons are used to clip them.
const MISSIONS = [
  { id: 'voyager1', cmd: '-31', name: 'Voyager 1', start: '1977-09-05', stop: '2030-12-31', color: '#ffd27a' },
  { id: 'voyager2', cmd: '-32', name: 'Voyager 2', start: '1977-08-20', stop: '2030-12-31', color: '#ffb36b' },
  { id: 'pioneer10', cmd: '-23', name: 'Pioneer 10', start: '1972-03-03', stop: '2030-12-31', color: '#c9a7ff' },
  { id: 'pioneer11', cmd: '-24', name: 'Pioneer 11', start: '1973-04-06', stop: '2030-12-31', color: '#a7b8ff' },
  { id: 'newhorizons', cmd: '-98', name: 'New Horizons', start: '2006-01-19', stop: '2030-12-31', color: '#7affc8',
    windows: [{ center: 'arrokoth', start: '2018-12-28', stop: '2019-01-04', step: '2m' }] },
  { id: 'cassini', cmd: '-82', name: 'Cassini', start: '1997-10-15', stop: '2017-09-15', color: '#ffe27a' },
  { id: 'galileo', cmd: '-77', name: 'Galileo', start: '1989-10-19', stop: '2003-09-21', color: '#ff9f7a' },
  { id: 'juno', cmd: '-61', name: 'Juno', start: '2011-08-05', stop: '2025-12-31', color: '#ff7ad9' },
  { id: 'parker', cmd: '-96', name: 'Parker Solar Probe', start: '2018-08-12', stop: '2026-12-31', color: '#ff6a5c' },
  { id: 'ulysses', cmd: '-55', name: 'Ulysses', start: '1990-10-06', stop: '2009-06-30', color: '#9fe0ff' },
  { id: 'messenger', cmd: '-236', name: 'MESSENGER', start: '2004-08-03', stop: '2015-04-30', color: '#ffcf9f' },
  { id: 'rosetta', cmd: '-226', name: 'Rosetta', start: '2004-03-02', stop: '2016-09-30', color: '#7ad0ff',
    windows: [{ center: '67p', start: '2014-08-01', stop: '2016-09-30' }] },
  { id: 'dawn', cmd: '-203', name: 'Dawn', start: '2007-09-27', stop: '2018-10-31', color: '#b0ff7a',
    windows: [{ center: 'vesta', start: '2011-07-10', stop: '2012-09-10' }, { center: 'ceres', start: '2015-03-01', stop: '2018-10-31' }] },
  { id: 'osirisrex', cmd: '-64', name: 'OSIRIS-REx / APEX', start: '2016-09-08', stop: '2030-12-31', color: '#ff9fd0',
    windows: [{ center: 'bennu', start: '2018-12-01', stop: '2021-05-11' }] },
  { id: 'lucy', cmd: '-49', name: 'Lucy', start: '2021-10-16', stop: '2033-12-31', color: '#d8ff7a' },
  { id: 'psyche', cmd: '-255', name: 'Psyche', start: '2023-10-13', stop: '2029-12-31', color: '#ffd9a7' },
  { id: 'europaclipper', cmd: '-159', name: 'Europa Clipper', start: '2024-10-14', stop: '2034-12-31', color: '#7affff' },
  { id: 'juice', cmd: '-28', name: 'JUICE', start: '2023-04-14', stop: '2035-12-31', color: '#a7ffd9' },
  { id: 'bepicolombo', cmd: '-121', name: 'BepiColombo', start: '2018-10-20', stop: '2027-12-31', color: '#ffb0b0' },
  { id: 'jwst', cmd: '-170', name: 'James Webb Space Telescope', start: '2021-12-25', stop: '2030-12-31', color: '#ffe9a7', geocentric: true },
];

const STEP_DAYS = { '1m': 1 / 1440, '2m': 2 / 1440, '5m': 5 / 1440, '10m': 10 / 1440, '30m': 1 / 48, '1h': 1 / 24, '6h': 0.25, '1d': 1 };
const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };

function jdFromIso(s) {
  return Date.parse(s.length <= 10 ? s + 'T00:00:00Z' : s) / 86400000 + 2440587.5;
}
function parseCoverage(msg) {
  const m = msg.match(/(prior to|after) A\.D\. (\d{4})-([A-Z]{3})-(\d{2}) (\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!m) return null;
  const [, which, y, mon, d, hh, mm, ss] = m;
  const jd = Date.UTC(+y, MONTHS[mon] - 1, +d, +hh, +mm, Math.floor(+ss), (+ss % 1) * 1000) / 86400000 + 2440587.5;
  return { which, jd };
}

async function horizonsRaw(params) {
  const url = `${API}?${new URLSearchParams({ format: 'json', ...params })}`;
  for (let t = 0; t < 7; t++) {
    try {
      const res = await fetch(url);
      const txt = await res.text();
      if (res.status === 503 || res.status === 429) throw new Error(`HTTP ${res.status}`);
      return JSON.parse(txt);
    } catch (e) {
      const wait = 2500 * 2 ** t;
      console.warn(`    retry in ${wait / 1000}s (${e.message})`);
      await sleep(wait);
    }
  }
  throw new Error('Horizons failed');
}

// Returns [{jd, s:[x,y,z,vx,vy,vz]}], clipped to the target's coverage.
async function vectors(cmd, center, startJd, stopJd, step) {
  const stepDays = STEP_DAYS[step];
  const maxLines = 60000;
  const out = [];
  let cur = startJd;
  while (cur < stopJd - 1e-9) {
    const end = Math.min(stopJd, cur + stepDays * (maxLines - 1));
    const j = await horizonsRaw({
      COMMAND: `'${cmd}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'",
      CENTER: `'${center}'`, START_TIME: `'JD${cur.toFixed(6)}'`, STOP_TIME: `'JD${end.toFixed(6)}'`,
      STEP_SIZE: `'${step}'`, REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", VEC_TABLE: "'2'",
      OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'", VEC_LABELS: "'NO'", VEC_CORR: "'NONE'",
    });
    const text = j.result || j.error || '';
    const soe = text.indexOf('$$SOE');
    if (soe < 0) {
      const cov = parseCoverage(text);
      if (cov && cov.which === 'prior to' && cov.jd > cur) { cur = cov.jd + 1e-4; continue; }
      if (cov && cov.which === 'after') { if (cov.jd <= cur) break; stopJd = cov.jd - 1e-4; continue; }
      throw new Error(`Horizons: ${text.slice(-400)}`);
    }
    const body = text.slice(soe + 5, text.indexOf('$$EOE'));
    for (const line of body.trim().split('\n')) {
      const p = line.split(',');
      if (p.length < 8) continue;
      out.push({ jd: +p[0], s: p.slice(2, 8).map(Number) });
    }
    cur = end + stepDays * 0.5;
    await sleep(300);
  }
  return out;
}

async function coverage(cmd, center, startJd, stopJd) {
  // Ask for a tiny range at each end to learn the real coverage.
  let a = startJd, b = stopJd;
  for (let k = 0; k < 6; k++) {
    const j = await horizonsRaw({
      COMMAND: `'${cmd}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'", CENTER: `'${center}'`,
      START_TIME: `'JD${a.toFixed(6)}'`, STOP_TIME: `'JD${b.toFixed(6)}'`, STEP_SIZE: "'1'", VEC_TABLE: "'1'",
    });
    const text = j.result || j.error || '';
    if (text.includes('$$SOE')) return [a, b];
    const cov = parseCoverage(text);
    if (!cov) throw new Error(`coverage: ${text.slice(-300)}`);
    if (cov.which === 'prior to') a = cov.jd + 1 / 1440;
    else b = cov.jd - 1 / 1440;
    await sleep(300);
  }
  return [a, b];
}

// --- Hermite thinning -------------------------------------------------------
function hermite(p0, p1, dtSec, u) {
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
  return [0, 1, 2].map((k) => h00 * p0[k] + h10 * dtSec * p0[k + 3] + h01 * p1[k] + h11 * dtSec * p1[k + 3]);
}
function thin(samples, tolFn) {
  const n = samples.length;
  if (n <= 2) return samples;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    if (j - i < 2) continue;
    const a = samples[i], b = samples[j];
    const dt = (b.jd - a.jd) * 86400;
    let worst = -1, worstK = -1;
    for (let k = i + 1; k < j; k++) {
      const s = samples[k];
      const q = hermite(a.s, b.s, dt, (s.jd - a.jd) / (b.jd - a.jd));
      const err = Math.hypot(q[0] - s.s[0], q[1] - s.s[1], q[2] - s.s[2]);
      const ratio = err / tolFn(s.s);
      if (ratio > worst) { worst = ratio; worstK = k; }
    }
    // Also cap the span so long cruise arcs keep a sample at least every 60 days.
    if (worst > 1 || b.jd - a.jd > 60) {
      keep[worstK] = 1;
      stack.push([i, worstK], [worstK, j]);
    }
  }
  return samples.filter((_, k) => keep[k]);
}

// --- planet positions for encounter detection (ecliptic J2000, km) -----------
const ROT = Astronomy.Rotation_EQJ_ECL();
function planetEcl(body, jd) {
  const t = Astronomy.MakeTime(jd - 2451545.0);
  const v = Astronomy.HelioVector(body, t);
  const e = Astronomy.RotateVector(ROT, v);
  return [e.x * AU, e.y * AU, e.z * AU];
}

function windowsFor(helio, startJd, stopJd) {
  const wins = [];
  for (const [name, c] of Object.entries(CENTERS)) {
    if (!c.body) continue;
    let open = null;
    let last = -Infinity;
    for (const s of helio) {
      const p = planetEcl(c.body, s.jd);
      const d = Math.hypot(s.s[0] - p[0], s.s[1] - p[1], s.s[2] - p[2]);
      const near = d < c.threshold + 2.0e6;
      if (near) {
        if (open === null) open = s.jd;
        last = s.jd;
      } else if (open !== null && s.jd - last > 1.5) {
        wins.push({ center: name, start: Math.max(startJd, open - 1), stop: Math.min(stopJd, last + 1), step: c.step });
        open = null;
      }
    }
    if (open !== null) wins.push({ center: name, start: Math.max(startJd, open - 1), stop: Math.min(stopJd, last + 1), step: c.step });
  }
  return wins.filter((w) => w.stop - w.start > 0.05);
}

function encode(segments) {
  let bytes = 0;
  for (const s of segments) bytes += s.samples.length * 32;
  const buf = new ArrayBuffer(bytes);
  let off = 0;
  const meta = [];
  for (const seg of segments) {
    const n = seg.samples.length;
    const t = new Float64Array(buf, off, n);
    const st = new Float32Array(buf, off + n * 8, n * 6);
    seg.samples.forEach((s, k) => { t[k] = s.jd; st.set(s.s, k * 6); });
    meta.push({ center: seg.center, start: seg.samples[0].jd, stop: seg.samples[n - 1].jd, offset: off, count: n });
    off += n * 32;
  }
  return { buf: Buffer.from(buf), meta };
}

async function build(m) {
  console.log(`\n${m.name} (${m.cmd})`);
  const helioCenter = m.geocentric ? CENTERS.earth.code : CENTERS.sun.code;
  const [a, b] = await coverage(m.cmd, helioCenter, jdFromIso(m.start), jdFromIso(m.stop));
  console.log(`  coverage JD ${a.toFixed(3)} – ${b.toFixed(3)}`);
  const step = m.geocentric ? '6h' : '1d';
  const base = await vectors(m.cmd, helioCenter, a, b, step);
  console.log(`  base ${base.length} samples`);
  const segments = [];
  const baseCenter = m.geocentric ? 'earth' : 'sun';
  segments.push({ center: baseCenter, samples: thin(base, (s) => Math.max(m.geocentric ? 20 : 300, 1.5e-6 * Math.hypot(s[0], s[1], s[2]))) });
  if (!m.geocentric) {
    const wins = [...windowsFor(base, a, b), ...(m.windows || []).map((w) => ({ ...w, start: Math.max(a, jdFromIso(w.start)), stop: Math.min(b, jdFromIso(w.stop)), step: w.step || CENTERS[w.center].step }))];
    for (const w of wins) {
      const c = CENTERS[w.center];
      let fine;
      try {
        fine = await vectors(m.cmd, c.code, w.start, w.stop, w.step);
      } catch (e) {
        console.warn(`  window ${w.center} failed: ${e.message.slice(0, 160)}`);
        continue;
      }
      if (fine.length < 3) continue;
      const thinned = thin(fine, (s) => Math.max(1, 2e-5 * Math.hypot(s[0], s[1], s[2])));
      console.log(`  ${w.center} window ${(w.stop - w.start).toFixed(1)} d: ${fine.length} → ${thinned.length}`);
      segments.push({ center: w.center, samples: thinned });
    }
  }
  const { buf, meta } = encode(segments);
  await writeFile(join(OUT, `${m.id}.bin`), buf);
  console.log(`  wrote ${(buf.length / 1024).toFixed(0)} KB`);
  return { id: m.id, name: m.name, horizonsId: m.cmd, color: m.color, start: a, stop: b, bytes: buf.length, segments: meta };
}

await mkdir(OUT, { recursive: true });
const only = process.argv.slice(2);
let index = [];
try { index = JSON.parse(await readFile(join(OUT, 'index.json'), 'utf8')).missions; } catch { /* fresh */ }
for (const m of MISSIONS) {
  if (only.length && !only.includes(m.id)) continue;
  try {
    const r = await build(m);
    index = index.filter((x) => x.id !== r.id);
    index.push(r);
    index.sort((x, y) => MISSIONS.findIndex((q) => q.id === x.id) - MISSIONS.findIndex((q) => q.id === y.id));
    await writeFile(join(OUT, 'index.json'), JSON.stringify({ source: 'NASA/JPL Horizons (https://ssd.jpl.nasa.gov/horizons/)', frame: 'ECLIPJ2000, km, km/s, TDB', retrieved: new Date().toISOString(), missions: index }, null, 1));
  } catch (e) {
    console.error(`FAILED ${m.id}: ${e.message}`);
  }
}
console.log('done');
