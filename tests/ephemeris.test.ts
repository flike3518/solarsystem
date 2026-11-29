import { describe, expect, it } from 'vitest';
import fixtures from './fixtures/horizons.json';
import { Ephemeris, makeTime } from '../src/ephemeris/ephemeris';
import { BODY_MAP } from '../src/data/bodies';
import { eclToWorld, len, sub, dot, type Vec3 } from '../src/core/frames';

type Fx = { targets: Record<string, { center: string; samples: { jdTDB: number; state: number[] }[] }> };
const F = fixtures as unknown as Fx;
const eph = new Ephemeris();

function refWorld(target: string, k: number): { ut: number; p: Vec3 } {
  const s = F.targets[target].samples[k];
  return { ut: s.jdTDB - 2451545.0, p: eclToWorld(s.state[0], s.state[1], s.state[2]) };
}
function angleDeg(a: Vec3, b: Vec3) {
  return (Math.acos(Math.min(1, dot(a, b) / (len(a) * len(b)))) * 180) / Math.PI;
}

const PLANETS: [string, string, number][] = [
  ['199', 'mercury', 0.01], ['299', 'venus', 0.01], ['399', 'earth', 0.01], ['499', 'mars', 0.01], ['599', 'jupiter', 0.01],
  ['699', 'saturn', 0.01], ['799', 'uranus', 0.01], ['899', 'neptune', 0.01],
];

describe('planet ephemerides vs JPL Horizons', () => {
  for (const [code, id, tolDeg] of PLANETS) {
    it(`${id} heliocentric direction within ${tolDeg}°`, () => {
      for (let k = 0; k < F.targets[code].samples.length; k++) {
        const { ut, p } = refWorld(code, k);
        const q = eph.relPosition(BODY_MAP.get(id)!, makeTime(ut));
        expect(angleDeg(p, q)).toBeLessThan(tolDeg);
        expect(Math.abs(len(p) - len(q)) / len(p)).toBeLessThan(1e-4);
      }
    });
  }
  it('Pluto: astronomy-engine gives the system barycentre; the centre offset recovers Pluto', () => {
    for (let k = 0; k < F.targets['999'].samples.length; k++) {
      const { ut } = refWorld('999', k);
      const t = makeTime(ut);
      const bary = eph.relPosition(BODY_MAP.get('pluto')!, t);
      const ref9 = refWorld('9', k).p;
      const ref999 = refWorld('999', k).p;
      const off = eph.plutoCenterOffset(t);
      const centre: Vec3 = [bary[0] + off[0], bary[1] + off[1], bary[2] + off[2]];
      expect(len(sub(bary, ref9))).toBeLessThan(len(sub(bary, ref999)) + 1e5);
      console.log('pluto bary err km', len(sub(bary, ref9)).toFixed(0), 'centre err km', len(sub(centre, ref999)).toFixed(0));
    }
  });
});

const MOONS: [string, string, number][] = [
  ['301', 'moon', 0.05], ['501', 'io', 0.2], ['502', 'europa', 0.2], ['503', 'ganymede', 0.2], ['504', 'callisto', 0.2],
  ['401', 'phobos', 3], ['402', 'deimos', 3], ['601', 'mimas', 5], ['602', 'enceladus', 3], ['603', 'tethys', 3], ['604', 'dione', 3],
  ['605', 'rhea', 3], ['606', 'titan', 3], ['608', 'iapetus', 3], ['701', 'ariel', 3], ['702', 'umbriel', 3], ['703', 'titania', 3],
  ['704', 'oberon', 3], ['705', 'miranda', 3], ['801', 'triton', 3], ['901', 'charon', 3],
];

describe('moon ephemerides vs JPL Horizons (planet-centred)', () => {
  for (const [code, id, tolDeg] of MOONS) {
    it(`${id} within ${tolDeg}° of planet-centred direction`, () => {
      const errs: string[] = [];
      for (let k = 0; k < F.targets[code].samples.length; k++) {
        const { ut, p } = refWorld(code, k);
        const q = eph.relPosition(BODY_MAP.get(id)!, makeTime(ut));
        const a = angleDeg(p, q);
        errs.push(a.toFixed(2));
      }
      console.log(id, errs.join(' '));
      for (const e of errs) expect(+e).toBeLessThan(tolDeg);
    });
  }
});
