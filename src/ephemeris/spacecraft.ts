// Spacecraft trajectories from JPL Horizons (see scripts/build-spacecraft.mjs).
// States are ecliptic J2000 km & km/s, sampled adaptively; positions between
// samples use cubic Hermite interpolation with the stored velocities.
import { J2000 } from '../core/constants';
import { eclToWorld, type Vec3 } from '../core/frames';

export interface SegmentMeta { center: string; start: number; stop: number; offset: number; count: number }
export interface MissionMeta { id: string; name: string; horizonsId: string; color: string; start: number; stop: number; bytes: number; segments: SegmentMeta[] }

export interface Segment extends SegmentMeta {
  t: Float64Array;
  s: Float32Array;
}

export interface Encounter { center: string; jd: number; distance: number; tour: boolean; start: number; stop: number }

export class Spacecraft {
  segments: Segment[] = [];
  encounters: Encounter[] = [];
  loaded = false;
  constructor(readonly meta: MissionMeta) {}

  async load(base: string) {
    const buf = await (await fetch(`${base}data/spacecraft/${this.meta.id}.bin`)).arrayBuffer();
    this.segments = this.meta.segments.map((m) => ({
      ...m,
      t: new Float64Array(buf, m.offset, m.count),
      s: new Float32Array(buf, m.offset + m.count * 8, m.count * 6),
    }));
    // closest approach in every body-centred segment
    for (const seg of this.segments.slice(1)) {
      let best = Infinity, jd = 0;
      for (let k = 0; k < seg.count; k++) {
        const d = Math.hypot(seg.s[k * 6], seg.s[k * 6 + 1], seg.s[k * 6 + 2]);
        if (d < best) { best = d; jd = seg.t[k]; }
      }
      // long windows are orbital tours: report their start, plus the closest approach of the whole tour
      const tour = seg.stop - seg.start >= 60;
      this.encounters.push({ center: seg.center, jd: tour ? seg.start + 1 : jd, distance: best, tour, start: seg.start, stop: seg.stop });
    }
    this.encounters.sort((a, b) => a.jd - b.jd);
    this.loaded = true;
  }

  get base() {
    return this.segments[0];
  }

  /** Active segment at JD (TDB): a body-centred one if inside its window, else the base one. */
  segmentAt(jd: number): Segment | null {
    if (!this.loaded) return null;
    for (let k = 1; k < this.segments.length; k++) {
      const s = this.segments[k];
      if (jd >= s.start && jd <= s.stop) return s;
    }
    const b = this.segments[0];
    if (jd < b.start || jd > b.stop) return null;
    return b;
  }

  /** State relative to the segment centre (km, world axes). */
  stateAt(jd: number): { center: string; pos: Vec3; vel: Vec3 } | null {
    const seg = this.segmentAt(jd);
    if (!seg) return null;
    const { pos, vel } = interpolate(seg, jd);
    return { center: seg.center, pos: eclToWorld(...pos), vel: eclToWorld(...vel) };
  }
}

export function interpolate(seg: Segment, jd: number): { pos: Vec3; vel: Vec3 } {
  const t = seg.t;
  let lo = 0, hi = seg.count - 1;
  if (jd <= t[0]) hi = 1;
  else if (jd >= t[hi]) lo = hi - 1;
  else {
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (t[mid] > jd) hi = mid; else lo = mid;
    }
  }
  const s = seg.s;
  const dt = (t[hi] - t[lo]) * 86400;
  const u = Math.max(0, Math.min(1, (jd - t[lo]) / (t[hi] - t[lo])));
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const d00 = (6 * u2 - 6 * u) / dt, d10 = 3 * u2 - 4 * u + 1, d01 = (-6 * u2 + 6 * u) / dt, d11 = 3 * u2 - 2 * u;
  const pos: Vec3 = [0, 0, 0], vel: Vec3 = [0, 0, 0];
  const a = lo * 6, b = hi * 6;
  for (let k = 0; k < 3; k++) {
    pos[k] = h00 * s[a + k] + h10 * dt * s[a + 3 + k] + h01 * s[b + k] + h11 * dt * s[b + 3 + k];
    vel[k] = d00 * s[a + k] + d10 * s[a + 3 + k] + d01 * s[b + k] + d11 * s[b + 3 + k];
  }
  return { pos, vel };
}

/** Flattens a segment into world-axis points (relative to its centre) and time phases (days since J2000). */
export function segmentPolyline(seg: Segment, maxPoints = 200000): { pts: Float32Array; ph: Float32Array; n: number } {
  const step = Math.max(1, Math.ceil(seg.count / maxPoints));
  const n = Math.ceil(seg.count / step);
  const pts = new Float32Array(n * 3), ph = new Float32Array(n);
  let j = 0;
  for (let k = 0; k < seg.count; k += step, j++) {
    const w = eclToWorld(seg.s[k * 6], seg.s[k * 6 + 1], seg.s[k * 6 + 2]);
    pts[j * 3] = w[0]; pts[j * 3 + 1] = w[1]; pts[j * 3 + 2] = w[2];
    ph[j] = seg.t[k] - J2000;
  }
  return { pts, ph, n: j };
}
