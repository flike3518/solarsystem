// Downloads JPL Horizons reference state vectors used by the unit tests to
// verify the simulation's ephemerides (tests/fixtures/horizons.json).
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const EPOCHS = ['1950-01-01 00:00', '1990-07-15 12:00', '2000-01-01 12:00', '2026-11-29 00:00', '2050-06-15 06:00'];
const TARGETS = [
  ['199', '500@10'], ['299', '500@10'], ['399', '500@10'], ['499', '500@10'], ['599', '500@10'], ['699', '500@10'],
  ['799', '500@10'], ['899', '500@10'], ['999', '500@10'], ['9', '500@10'],
  ['301', '500@399'], ['401', '500@499'], ['402', '500@499'],
  ['501', '500@599'], ['502', '500@599'], ['503', '500@599'], ['504', '500@599'],
  ['601', '500@699'], ['602', '500@699'], ['603', '500@699'], ['604', '500@699'], ['605', '500@699'], ['606', '500@699'], ['608', '500@699'],
  ['701', '500@799'], ['702', '500@799'], ['703', '500@799'], ['704', '500@799'], ['705', '500@799'],
  ['801', '500@899'], ['901', '500@999'],
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(target, center) {
  const params = new URLSearchParams({
    format: 'json', COMMAND: `'${target}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'",
    CENTER: `'${center}'`, TLIST: EPOCHS.map((e) => `'${e}'`).join(' '), TLIST_TYPE: "'CAL'", TIME_TYPE: "'UT'",
    REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", VEC_TABLE: "'2'", OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'", VEC_LABELS: "'NO'",
  });
  for (let t = 0; t < 6; t++) {
    try {
      const j = await (await fetch(`${API}?${params}`)).json();
      const r = j.result;
      const body = r.slice(r.indexOf('$$SOE') + 5, r.indexOf('$$EOE')).trim().split('\n');
      return body.map((line) => {
        const p = line.split(',');
        return { jdTDB: +p[0], state: p.slice(2, 8).map(Number) };
      });
    } catch (e) {
      await sleep(2000 * 2 ** t);
    }
  }
  throw new Error(`failed ${target}`);
}

const out = { source: 'NASA/JPL Horizons', frame: 'ecliptic J2000, km, km/s', epochsUT: EPOCHS, targets: {} };
for (const [target, center] of TARGETS) {
  out.targets[target] = { center, samples: await get(target, center) };
  console.log(target, center);
  await sleep(300);
}
await mkdir(join(ROOT, 'tests/fixtures'), { recursive: true });
await writeFile(join(ROOT, 'tests/fixtures/horizons.json'), JSON.stringify(out, null, 1));
console.log('done');
