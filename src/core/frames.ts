// Reference frames.
//
// Internally every position is a double-precision triple in kilometres in the
// "world" frame: ecliptic & mean equinox of J2000, mapped onto three.js axes as
//   world.x =  ecliptic.x   (toward the vernal equinox)
//   world.y =  ecliptic.z   (ecliptic north is "up")
//   world.z = -ecliptic.y
// This is a proper rotation, so handedness is preserved.
import { Matrix4, Vector3 } from 'three';
import { OBLIQUITY_J2000, D2R } from './constants';

export type Vec3 = [number, number, number];

const ce = Math.cos(OBLIQUITY_J2000);
const se = Math.sin(OBLIQUITY_J2000);

/** ICRS/EQJ (equatorial J2000) → world. */
export function eqjToWorld(x: number, y: number, z: number): Vec3 {
  // EQJ → ecliptic: rotate about x by +ε
  const ex = x;
  const ey = ce * y + se * z;
  const ez = -se * y + ce * z;
  return [ex, ez, -ey];
}

/** Ecliptic J2000 → world. */
export function eclToWorld(x: number, y: number, z: number): Vec3 {
  return [x, z, -y];
}

/** world → ecliptic J2000. */
export function worldToEcl(v: Vec3): Vec3 {
  return [v[0], -v[2], v[1]];
}

/** world → EQJ. */
export function worldToEqj(v: Vec3): Vec3 {
  const ex = v[0], ey = -v[2], ez = v[1];
  return [ex, ce * ey - se * ez, se * ey + ce * ez];
}

/** Matrix taking EQJ vectors into world (for meshes defined in EQJ, e.g. the sky). */
export const EQJ_TO_WORLD = new Matrix4().set(
  1, 0, 0, 0,
  0, -se, ce, 0,
  0, -ce, -se, 0,
  0, 0, 0, 1,
);

export const ECL_TO_WORLD = new Matrix4().set(
  1, 0, 0, 0,
  0, 0, 1, 0,
  0, -1, 0, 0,
  0, 0, 0, 1,
);

/** Unit vector (EQJ) from right ascension / declination in degrees. */
export function radecToEqj(raDeg: number, decDeg: number): Vec3 {
  const ra = raDeg * D2R, dec = decDeg * D2R;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

export function add(a: Vec3, b: Vec3): Vec3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
export function sub(a: Vec3, b: Vec3): Vec3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
export function scale(a: Vec3, s: number): Vec3 { return [a[0] * s, a[1] * s, a[2] * s]; }
export function len(a: Vec3): number { return Math.hypot(a[0], a[1], a[2]); }
export function dot(a: Vec3, b: Vec3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function norm(a: Vec3): Vec3 { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
export function toV3(a: Vec3, out = new Vector3()): Vector3 { return out.set(a[0], a[1], a[2]); }

/**
 * Body-fixed → world rotation from an IAU pole (EQJ ra/dec, degrees) and prime meridian angle W (degrees).
 * Body-fixed axes: +Z north pole, +X prime meridian on the equator, +Y = 90°E.
 * Returned as a column-major 3×3 [X Y Z] in world coordinates.
 */
export function bodyFrame(poleRaDeg: number, poleDecDeg: number, wDeg: number): [Vec3, Vec3, Vec3] {
  const a = poleRaDeg * D2R, d = poleDecDeg * D2R, w = wDeg * D2R;
  // Node of the body equator on the ICRF equator is at RA = a + 90°.
  const node: Vec3 = [-Math.sin(a), Math.cos(a), 0];
  const pole: Vec3 = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const q = cross(pole, node); // 90° east of the node, in the body equator
  const cw = Math.cos(w), sw = Math.sin(w);
  const X: Vec3 = [node[0] * cw + q[0] * sw, node[1] * cw + q[1] * sw, node[2] * cw + q[2] * sw];
  const Y = cross(pole, X);
  return [eqjToWorld(...X), eqjToWorld(...Y), eqjToWorld(...pole)];
}
