// Builds the star catalogue and constellation figures.
//
//   public/data/stars.bin            "ST01", uint32 N, then float32[N*5]: x, y, z (ICRS unit vector), V mag, B–V
//   public/data/star-names.json      proper names of the brighter stars: [{ n, i, m }]
//   public/data/constellations.json  { lines: [[x,y,z, x,y,z, ...]...], names: [{ n, d, p:[x,y,z] }] }
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, '.cache/sources/data');
const OUT = join(ROOT, 'public/data');
const MAG_LIMIT = 8.5;
const D2R = Math.PI / 180;

function unit(raDeg, decDeg) {
  const ra = raDeg * D2R, dec = decDeg * D2R;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

// Minimal CSV parser (quoted fields, no embedded newlines in HYG).
function parseLine(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

await mkdir(OUT, { recursive: true });
const csv = (await readFile(join(SRC, 'hyg_v42.csv'), 'utf8')).split(/\r?\n/);
const head = parseLine(csv[0]);
const col = Object.fromEntries(head.map((h, i) => [h, i]));
const stars = [];
for (let k = 1; k < csv.length; k++) {
  if (!csv[k]) continue;
  const r = parseLine(csv[k]);
  if (r[col.proper] === 'Sol') continue;
  const mag = +r[col.mag];
  if (!(mag <= MAG_LIMIT)) continue;
  const ci = r[col.ci] === '' ? 0.6 : +r[col.ci];
  stars.push({ v: unit(+r[col.ra] * 15, +r[col.dec]), mag, ci, name: r[col.proper], bayer: r[col.bayer], con: r[col.con] });
}
stars.sort((a, b) => a.mag - b.mag);
const buf = Buffer.alloc(8 + stars.length * 20);
buf.write('ST01', 0, 'ascii');
buf.writeUInt32LE(stars.length, 4);
const f = new Float32Array(buf.buffer, buf.byteOffset + 8, stars.length * 5);
const names = [];
stars.forEach((s, i) => {
  f.set([...s.v, s.mag, s.ci], i * 5);
  if (s.name && s.mag < 4.0) names.push({ n: s.name, i, m: +s.mag.toFixed(2) });
});
await writeFile(join(OUT, 'stars.bin'), buf);
await writeFile(join(OUT, 'star-names.json'), JSON.stringify(names));

// Constellations (d3-celestial uses [lon, lat] with lon = RA in degrees, -180..180).
const lines = JSON.parse(await readFile(join(SRC, 'constellations.lines.json'), 'utf8'));
const cn = JSON.parse(await readFile(join(SRC, 'constellations.json'), 'utf8'));
const segs = [];
for (const ft of lines.features) {
  for (const poly of ft.geometry.coordinates) {
    const flat = [];
    for (const [lon, lat] of poly) flat.push(...unit(lon < 0 ? lon + 360 : lon, lat).map((x) => +x.toFixed(5)));
    segs.push(flat);
  }
}
const cnames = cn.features.map((ft) => ({
  n: ft.properties.name,
  d: ft.id,
  p: unit(ft.geometry.coordinates[0] < 0 ? ft.geometry.coordinates[0] + 360 : ft.geometry.coordinates[0], ft.geometry.coordinates[1]).map((x) => +x.toFixed(5)),
}));
await writeFile(join(OUT, 'constellations.json'), JSON.stringify({ lines: segs, names: cnames }));
console.log(`stars ${stars.length} (≤ ${MAG_LIMIT}), named ${names.length}, constellation polylines ${segs.length}, names ${cnames.length}`);
