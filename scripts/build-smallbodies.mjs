// Builds the small-body catalogues from the NASA/JPL Small-Body Database (SBDB).
//
//   public/data/asteroids-core.bin     every asteroid with H < 16   (~210k, loaded at start)
//   public/data/asteroids-full-N.bin   all remaining asteroids     (~1.38M, loaded on demand)
//   public/data/comets.bin             all periodic + long-period comets with e < 1
//   public/data/notable.json           named dwarf planets, asteroids and comets with full elements
//
// Binary layout (little endian):
//   0  char[4]  magic "SB01"
//   4  uint32   count N
//   8  float64  reference epoch (JD TDB) for M0
//  16  float32[N*7]  a(AU), e, i, node, peri, M0 (radians, ecliptic J2000), H
//  ..  uint8[N]      orbit class index (see CLASSES)
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'public/data');
const API = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api';
const REF_EPOCH = 2461200.5; // 2026-Nov-21 TDB, the current MPC/JPL standard epoch
const K = 0.01720209895; // Gaussian gravitational constant (rad/day)
const D2R = Math.PI / 180;
export const CLASSES = ['MBA', 'IMB', 'OMB', 'MCA', 'AMO', 'APO', 'ATE', 'IEO', 'TJN', 'CEN', 'TNO', 'AST', 'JFc', 'HTC', 'ETc', 'CTc', 'JFC', 'COM', 'PAR', 'HYP'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function query(params) {
  const url = `${API}?${new URLSearchParams(params)}`;
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (e) {
      console.warn(`  retry (${e.message})`);
      await sleep(3000 * 2 ** i);
    }
  }
  throw new Error('SBDB query failed');
}

function pack(rows) {
  const n = rows.length;
  const buf = new ArrayBuffer(16 + n * 7 * 4 + n);
  const dv = new DataView(buf);
  dv.setUint8(0, 0x53); dv.setUint8(1, 0x42); dv.setUint8(2, 0x30); dv.setUint8(3, 0x31);
  dv.setUint32(4, n, true);
  dv.setFloat64(8, REF_EPOCH, true);
  const f = new Float32Array(buf, 16, n * 7);
  const c = new Uint8Array(buf, 16 + n * 7 * 4, n);
  rows.forEach((r, k) => {
    f.set(r.el, k * 7);
    c[k] = r.cls;
  });
  return Buffer.from(buf);
}

function wrap(x) {
  x %= 2 * Math.PI;
  return x < 0 ? x + 2 * Math.PI : x;
}

function asteroidRow(d) {
  const [a, e, i, om, w, ma, epoch, H, cls] = d;
  const A = +a, E = +e;
  if (!(A > 0) || !(E < 1)) return null;
  const n = K / Math.pow(A, 1.5);
  const M0 = wrap(+ma * D2R + n * (REF_EPOCH - +epoch));
  const ci = CLASSES.indexOf(cls);
  return { el: [A, E, +i * D2R, +om * D2R, +w * D2R, M0, H === null ? 18 : +H], cls: ci < 0 ? CLASSES.indexOf('AST') : ci };
}

async function asteroids() {
  const PAGE = 100000;
  const core = [];
  const rest = [];
  for (let from = 0; ; from += PAGE) {
    console.log(`asteroids ${from}…`);
    const j = await query({
      fields: 'a,e,i,om,w,ma,epoch,H,class',
      'sb-kind': 'a',
      'full-prec': 'true',
      sort: 'H',
      limit: String(PAGE),
      'limit-from': String(from),
    });
    for (const d of j.data) {
      const r = asteroidRow(d);
      if (!r) continue;
      (r.el[6] < 16 ? core : rest).push(r);
    }
    if (j.data.length < PAGE) break;
    await sleep(1000);
  }
  await writeFile(join(OUT, 'asteroids-core.bin'), pack(core));
  const parts = 4;
  const per = Math.ceil(rest.length / parts);
  for (let p = 0; p < parts; p++) {
    await writeFile(join(OUT, `asteroids-full-${p}.bin`), pack(rest.slice(p * per, (p + 1) * per)));
  }
  console.log(`core ${core.length}, extended ${rest.length}`);
  return { core: core.length, extended: rest.length, parts };
}

async function comets() {
  const j = await query({
    fields: 'full_name,e,q,tp,i,om,w,M1,class',
    'sb-kind': 'c',
    'full-prec': 'true',
  });
  const rows = [];
  for (const [name, e, q, tp, i, om, w, M1, cls] of j.data) {
    const E = +e;
    if (!(E < 1)) continue;
    const A = +q / (1 - E);
    const n = K / Math.pow(A, 1.5);
    const M0 = wrap(n * (REF_EPOCH - +tp));
    const ci = CLASSES.indexOf(cls);
    rows.push({ el: [A, E, +i * D2R, +om * D2R, +w * D2R, M0, M1 === null ? 15 : +M1], cls: ci < 0 ? CLASSES.indexOf('COM') : ci });
  }
  await writeFile(join(OUT, 'comets.bin'), pack(rows));
  console.log(`comets ${rows.length}`);
  return rows.length;
}

// Named objects that get their own selectable body, label and info panel.
const NOTABLE = [
  // dwarf planets & large TNOs
  ['1', 'dwarf'], ['136199', 'dwarf'], ['136108', 'dwarf'], ['136472', 'dwarf'], ['225088', 'dwarf'],
  ['50000', 'dwarf'], ['90377', 'dwarf'], ['90482', 'dwarf'], ['486958', 'tno'],
  // asteroids visited by spacecraft or otherwise famous
  ['4', 'asteroid'], ['2', 'asteroid'], ['3', 'asteroid'], ['10', 'asteroid'], ['16', 'asteroid'],
  ['433', 'asteroid'], ['25143', 'asteroid'], ['162173', 'asteroid'], ['101955', 'asteroid'],
  ['99942', 'asteroid'], ['65803', 'asteroid'], ['21', 'asteroid'], ['243', 'asteroid'],
  ['951', 'asteroid'], ['253', 'asteroid'], ['2867', 'asteroid'], ['52246', 'asteroid'],
  ['3548', 'asteroid'], ['617', 'asteroid'], ['624', 'asteroid'], ['2060', 'centaur'], ['5145', 'centaur'],
  // comets
  ['1P', 'comet'], ['2P', 'comet'], ['9P', 'comet'], ['19P', 'comet'], ['67P', 'comet'], ['81P', 'comet'],
  ['103P', 'comet'], ['109P', 'comet'], ['55P', 'comet'], ['12P', 'comet'], ['46P', 'comet'],
  ['21P', 'comet'], ['C/1995 O1', 'comet'], ['C/2020 F3', 'comet'], ['C/2023 A3', 'comet'],
  ['C/2013 A1', 'comet'], ['C/1996 B2', 'comet'], ['3I', 'interstellar'], ['1I', 'interstellar'], ['2I', 'interstellar'],
];

async function notable() {
  const out = [];
  for (const [sstr, kind] of NOTABLE) {
    const url = `https://ssd-api.jpl.nasa.gov/sbdb.api?${new URLSearchParams({ sstr, 'phys-par': '1', 'full-prec': '1' })}`;
    let j;
    for (let t = 0; t < 5; t++) {
      try {
        const r = await fetch(url);
        j = await r.json();
        break;
      } catch (e) {
        await sleep(2000 * 2 ** t);
      }
    }
    if (!j || !j.orbit) {
      console.warn(`  skip ${sstr}: ${j && (j.message || JSON.stringify(j.list || '').slice(0, 120))}`);
      continue;
    }
    const el = Object.fromEntries(j.orbit.elements.map((e) => [e.name, e.value === null ? null : +e.value]));
    const phys = Object.fromEntries((j.phys_par || []).map((p) => [p.name, isNaN(+p.value) ? p.value : +p.value]));
    out.push({
      sstr,
      kind,
      spkid: j.object.spkid,
      fullname: j.object.fullname,
      shortname: j.object.shortname,
      orbitClass: j.object.orbit_class && j.object.orbit_class.name,
      neo: j.object.neo,
      pha: j.object.pha,
      epoch: +j.orbit.epoch,
      elements: { e: el.e, a: el.a, q: el.q, i: el.i, om: el.om, w: el.w, ma: el.ma, tp: el.tp, per: el.per, n: el.n },
      phys: {
        H: phys.H ?? null,
        M1: phys.M1 ?? null,
        diameter: phys.diameter ?? null,
        extent: phys.extent ?? null,
        albedo: phys.albedo ?? null,
        rot_per: phys.rot_per ?? null,
        GM: phys.GM ?? null,
        density: phys.density ?? null,
        spec_T: phys.spec_T ?? null,
        spec_B: phys.spec_B ?? null,
      },
    });
    console.log(`  ${j.object.fullname}`);
    await sleep(400);
  }
  await writeFile(join(OUT, 'notable.json'), JSON.stringify(out));
  return out.length;
}

await mkdir(OUT, { recursive: true });
const what = process.argv[2] || 'all';
const meta = { source: 'NASA/JPL Small-Body Database (https://ssd.jpl.nasa.gov/tools/sbdb_query.html)', retrieved: new Date().toISOString(), refEpochJD: REF_EPOCH, classes: CLASSES };
if (what === 'all' || what === 'notable') meta.notable = await notable();
if (what === 'all' || what === 'comets') meta.comets = await comets();
if (what === 'all' || what === 'asteroids') meta.asteroids = await asteroids();
if (what === 'all') await writeFile(join(OUT, 'smallbodies-meta.json'), JSON.stringify(meta, null, 1));
console.log('done', meta);
