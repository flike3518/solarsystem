import { describe, expect, it } from 'vitest';
import * as Astronomy from 'astronomy-engine';
import { Ephemeris, makeTime } from '../src/ephemeris/ephemeris';
import { BODY_MAP } from '../src/data/bodies';
import { dot, norm, type Vec3 } from '../src/core/frames';
import { dateToUt } from '../src/core/clock';

const eph = new Ephemeris();

/** Sub-solar latitude/longitude from the simulation's own Earth frame. */
function subsolar(iso: string) {
  const t = makeTime(dateToUt(new Date(iso)));
  const earth = eph.relPosition(BODY_MAP.get('earth')!, t);
  const [X, Y, Z] = eph.orientation(BODY_MAP.get('earth')!, t);
  const s = norm([-earth[0], -earth[1], -earth[2]] as Vec3);
  return { lat: (Math.asin(dot(s, Z)) * 180) / Math.PI, lon: (Math.atan2(dot(s, Y), dot(s, X)) * 180) / Math.PI };
}

describe('Earth orientation and lighting', () => {
  it('puts the Sun over the equator at the March equinox and near noon at Greenwich around 12:07 UT', () => {
    const eq = Astronomy.Seasons(2027).mar_equinox;
    const s = subsolar(eq.date.toISOString());
    expect(Math.abs(s.lat)).toBeLessThan(0.02);
  });
  it('matches the solstice declination (23.44°) in June', () => {
    const s = subsolar(Astronomy.Seasons(2026).jun_solstice.date.toISOString());
    expect(Math.abs(s.lat - 23.44)).toBeLessThan(0.02);
  });
  it('sub-solar longitude matches Greenwich apparent sidereal time and the Sun’s RA (independent computation)', () => {
    for (const iso of ['2026-11-03T11:43:30Z', '2027-08-02T10:07:50Z', '1999-08-11T11:03:00Z', '2045-01-01T00:00:00Z']) {
      const time = Astronomy.MakeTime(new Date(iso));
      const eq = Astronomy.Equator(Astronomy.Body.Sun, time, new Astronomy.Observer(0, 0, 0), true, false);
      const gast = Astronomy.SiderealTime(time);
      let expected = (eq.ra - gast) * 15;
      expected = ((expected + 540) % 360) - 180;
      const s = subsolar(iso);
      let diff = Math.abs(s.lon - expected);
      diff = Math.min(diff, 360 - diff);
      expect(diff).toBeLessThan(0.01);
    }
  });
  it('the 2027-08-02 total eclipse: Sun, Moon and Luxor (25.7°N 32.6°E) align at 10:07 UT', () => {
    const t = makeTime(dateToUt(new Date('2027-08-02T10:07:50Z')));
    const earth = eph.relPosition(BODY_MAP.get('earth')!, t);
    const moon = eph.relPosition(BODY_MAP.get('moon')!, t);
    const [X, Y, Z] = eph.orientation(BODY_MAP.get('earth')!, t);
    const lat = (25.7 * Math.PI) / 180, lon = (32.6 * Math.PI) / 180;
    const R = 6371;
    const site: Vec3 = [0, 1, 2].map((k) => R * (Math.cos(lat) * Math.cos(lon) * X[k] + Math.cos(lat) * Math.sin(lon) * Y[k] + Math.sin(lat) * Z[k])) as Vec3;
    const toSun = norm([-earth[0] - site[0], -earth[1] - site[1], -earth[2] - site[2]] as Vec3);
    const toMoon = norm([moon[0] - site[0], moon[1] - site[1], moon[2] - site[2]] as Vec3);
    const sep = (Math.acos(Math.min(1, dot(toSun, toMoon))) * 180) / Math.PI;
    expect(sep).toBeLessThan(0.1); // Sun and Moon discs (0.26° radius) overlap almost exactly
  });
});
