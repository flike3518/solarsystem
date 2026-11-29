import { GAUSS_K, D2R } from './constants';
import type { Vec3 } from './frames';

/** Solves Kepler's equation for elliptic (e<1) or hyperbolic (e>1) orbits. */
export function eccentricAnomaly(M: number, e: number): number {
  if (e < 1) {
    // reduce to [-π, π] and use safeguarded Newton (bisection fallback) — robust up to e → 1
    const twoPi = 2 * Math.PI;
    const k = Math.round(M / twoPi);
    const m = M - k * twoPi;
    let lo = -Math.PI, hi = Math.PI;
    let E = e < 0.8 ? m + e * Math.sin(m) : m < 0 ? -Math.PI * 0.5 : Math.PI * 0.5;
    for (let it = 0; it < 60; it++) {
      const f = E - e * Math.sin(E) - m;
      if (Math.abs(f) < 1e-14) break;
      if (f > 0) hi = E; else lo = E;
      let next = E - f / (1 - e * Math.cos(E));
      if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
      E = next;
    }
    return E + k * twoPi;
  }
  // hyperbolic: M = e sinh H - H
  let H = Math.asinh(M / e);
  for (let it = 0; it < 60; it++) {
    const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1);
    H -= d;
    if (Math.abs(d) < 1e-13) break;
  }
  return H;
}

export interface Elements {
  /** semi-major axis (AU for heliocentric, km for satellites); negative for hyperbolic */
  a: number;
  e: number;
  /** radians */
  i: number;
  node: number;
  peri: number;
  /** mean anomaly at epoch, radians */
  M0: number;
  /** epoch (JD TDB) */
  epoch: number;
  /** mean motion, rad/day */
  n: number;
}

/** Heliocentric elements from SBDB-like inputs (degrees, AU, JD). Handles e ≥ 1 via q and tp. */
export function helioElements(el: { e: number; a?: number | null; q?: number | null; i: number; om: number; w: number; ma?: number | null; tp?: number | null }, epoch: number): Elements {
  const e = el.e;
  let a: number;
  if (e < 1) a = el.a ?? (el.q as number) / (1 - e);
  else a = (el.q as number) / (1 - e); // negative
  const n = GAUSS_K / Math.pow(Math.abs(a), 1.5);
  let M0: number;
  if (el.tp != null) M0 = n * (epoch - el.tp);
  else M0 = (el.ma ?? 0) * D2R;
  return { a, e, i: el.i * D2R, node: el.om * D2R, peri: el.w * D2R, M0, epoch, n };
}

/** Position in the reference plane of the elements (x toward the node reference direction), units of a. */
export function orbitalPosition(el: Elements, jd: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const M = el.M0 + el.n * (jd - el.epoch);
  return positionFromAnomaly(el, M, out);
}

export function positionFromAnomaly(el: Elements, M: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const e = el.e;
  let x: number, y: number;
  if (e < 1) {
    const E = eccentricAnomaly(M, e);
    x = el.a * (Math.cos(E) - e);
    y = el.a * Math.sqrt(1 - e * e) * Math.sin(E);
  } else {
    const H = eccentricAnomaly(M, e);
    const a = el.a; // negative
    x = a * (Math.cosh(H) - e);
    y = -a * Math.sqrt(e * e - 1) * Math.sinh(H);
  }
  return rotateToReference(x, y, el.i, el.node, el.peri, out);
}

export function rotateToReference(x: number, y: number, i: number, node: number, peri: number, out: Vec3 = [0, 0, 0]): Vec3 {
  const cO = Math.cos(node), sO = Math.sin(node);
  const cw = Math.cos(peri), sw = Math.sin(peri);
  const ci = Math.cos(i), si = Math.sin(i);
  const px = cO * cw - sO * sw * ci, py = sO * cw + cO * sw * ci, pz = sw * si;
  const qx = -cO * sw - sO * cw * ci, qy = -sO * sw + cO * cw * ci, qz = cw * si;
  out[0] = x * px + y * qx;
  out[1] = x * py + y * qy;
  out[2] = x * pz + y * qz;
  return out;
}

/** Orbital period in days (Infinity for open orbits). */
export function periodDays(el: Elements): number {
  return el.e < 1 ? (2 * Math.PI) / el.n : Infinity;
}
