import { describe, expect, it } from 'vitest';
import { eccentricAnomaly, helioElements, orbitalPosition } from '../src/core/kepler';
import { bodyFrame, cross, dot, len } from '../src/core/frames';

describe('Kepler solver', () => {
  it('solves elliptic orbits to 1e-12 for all eccentricities', () => {
    for (const e of [0, 0.01, 0.2, 0.6, 0.9, 0.99, 0.999]) {
      for (let M = -10; M < 10; M += 0.37) {
        const E = eccentricAnomaly(M, e);
        const m = ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const back = (((E - e * Math.sin(E)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        expect(Math.abs(Math.sin(back) - Math.sin(m)) + Math.abs(Math.cos(back) - Math.cos(m))).toBeLessThan(1e-11);
      }
    }
  });
  it('solves hyperbolic orbits (e.g. 3I/ATLAS, e≈6.1)', () => {
    for (const e of [1.2, 3, 6.14]) {
      for (const M of [-50, -3, 0.1, 4, 80]) {
        const H = eccentricAnomaly(M, e);
        expect(Math.abs(e * Math.sinh(H) - H - M)).toBeLessThan(1e-9);
      }
    }
  });
  it('places an orbit at perihelion distance q at the time of perihelion', () => {
    // 1P/Halley (JPL SBDB): q = 0.5749 AU, tp = 1986-02-08
    const el = helioElements({ e: 0.96793, q: 0.57486, i: 162.19, om: 59.099, w: 112.24, tp: 2446469.97 }, 2439875.5);
    const p = orbitalPosition(el, 2446469.97);
    expect(Math.abs(len(p) - 0.57486)).toBeLessThan(1e-6);
  });
});

describe('IAU body frames', () => {
  it('are orthonormal and right-handed', () => {
    for (const [ra, dec, w] of [[0, 90, 0], [286.13, 63.87, 84.176], [257.311, -15.175, 203.81], [40.589, 83.537, 38.9]]) {
      const [X, Y, Z] = bodyFrame(ra, dec, w);
      for (const v of [X, Y, Z]) expect(Math.abs(len(v) - 1)).toBeLessThan(1e-12);
      expect(Math.abs(dot(X, Y)) + Math.abs(dot(Y, Z)) + Math.abs(dot(X, Z))).toBeLessThan(1e-12);
      const c = cross(X, Y);
      expect(dot(c, Z)).toBeGreaterThan(0.999999);
    }
  });
});
