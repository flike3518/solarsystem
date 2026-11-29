// Positions and orientations of every body, as doubles in km in the world frame.
import * as Astronomy from 'astronomy-engine';
import { AU_KM, D2R, J2000 } from '../core/constants';
import { bodyFrame, cross, eclToWorld, eqjToWorld, norm, radecToEqj, type Vec3 } from '../core/frames';
import { helioElements, orbitalPosition, rotateToReference, eccentricAnomaly, type Elements } from '../core/kepler';
import type { BodyDef } from '../data/bodies';
import SATELLITES from '../data/satellites.json';

export interface SimTime {
  /** UT days since J2000 */
  ut: number;
  /** TT days since J2000 */
  tt: number;
  astro: Astronomy.AstroTime;
}

export function makeTime(ut: number): SimTime {
  const astro = new Astronomy.AstroTime(ut);
  return { ut, tt: astro.tt, astro };
}

export interface SatelliteElements {
  planet: string; frame: 'Laplace' | 'equatorial' | 'ecliptic';
  a: number; e: number; w: number; M: number; i: number; node: number; P: number;
  Papsis: number | null; Pnode: number | null; poleRA: number | null; poleDec: number | null;
  /** epoch of the angles (JD TDB); reference-plane pole actually used (deg) */
  epoch?: number; refPoleRA?: number; refPoleDec?: number;
  /** elements are relative to the Pluto–Charon barycentre rather than Pluto's centre */
  barycentric?: boolean;
  /** fitted mean-longitude rate (deg/day) and long-period libration of the mean longitude */
  nLon?: number;
  /** quadratic mean-longitude term (deg/day²), e.g. Phobos's tidal decay */
  lonAcc?: number;
  /** fitted nodal rate (deg/day) */
  nNode?: number | null;
  /** fitted rate of the longitude of periapsis ϖ = Ω ± ω (deg/day) */
  nPeri?: number | null;
  libration?: { A: number; T: number; phase: number } | null;
}
const SATS = SATELLITES as unknown as Record<string, SatelliteElements>;

export interface NotableRecord {
  sstr: string; kind: string; fullname: string; shortname: string; orbitClass: string; neo: boolean; pha: boolean; epoch: number;
  elements: { e: number; a: number | null; q: number | null; i: number; om: number; w: number; ma: number | null; tp: number | null; per: number | null; n: number | null };
  phys: Record<string, number | string | null>;
}

const ASTRO_BODY: Record<string, Astronomy.Body> = {
  Sun: Astronomy.Body.Sun, Mercury: Astronomy.Body.Mercury, Venus: Astronomy.Body.Venus, Earth: Astronomy.Body.Earth,
  Mars: Astronomy.Body.Mars, Jupiter: Astronomy.Body.Jupiter, Saturn: Astronomy.Body.Saturn, Uranus: Astronomy.Body.Uranus,
  Neptune: Astronomy.Body.Neptune, Pluto: Astronomy.Body.Pluto, Moon: Astronomy.Body.Moon,
};

const PLANET_BODY: Record<string, Astronomy.Body> = {
  Mars: Astronomy.Body.Mars, Jupiter: Astronomy.Body.Jupiter, Saturn: Astronomy.Body.Saturn, Uranus: Astronomy.Body.Uranus,
  Neptune: Astronomy.Body.Neptune, Pluto: Astronomy.Body.Pluto, Earth: Astronomy.Body.Earth,
};

/** Pluto/Charon mass ratio (Brozović & Jacobson 2024). */
const CHARON_FRACTION = 105.88 / (869.6 + 105.88);

function v3(v: { x: number; y: number; z: number }, s = AU_KM): Vec3 {
  return eqjToWorld(v.x * s, v.y * s, v.z * s);
}

/** Orientation of a reference plane given its pole (EQJ ra/dec, deg): x toward its node on the ICRF equator. */
function planeAxes(raDeg: number, decDeg: number): [Vec3, Vec3, Vec3] {
  const a = raDeg * D2R;
  const node: Vec3 = [-Math.sin(a), Math.cos(a), 0];
  const pole = radecToEqj(raDeg, decDeg);
  const q = cross(pole, node);
  return [node, q, pole];
}

const ECLIPTIC_POLE_RA = 270;
const ECLIPTIC_POLE_DEC = 90 - 23.4392911;

export class Ephemeris {
  private notable = new Map<string, Elements>();
  readonly notableRecords = new Map<string, NotableRecord>();

  setNotable(records: NotableRecord[]) {
    for (const r of records) {
      this.notableRecords.set(r.sstr, r);
      this.notable.set(r.sstr, helioElements(r.elements, r.epoch));
    }
  }

  keplerElements(ref: string): Elements | undefined {
    return this.notable.get(ref);
  }

  /** Position of `def` relative to its parent (km, world frame) at time t. */
  relPosition(def: BodyDef, t: SimTime): Vec3 {
    const o = def.orbit;
    switch (o.type) {
      case 'origin':
        return [0, 0, 0];
      case 'planet': {
        const v = v3(Astronomy.HelioVector(ASTRO_BODY[o.body], t.astro));
        return v;
      }
      case 'moon':
        return v3(Astronomy.GeoMoon(t.astro));
      case 'galilean': {
        let jm = this.jupiterMoonsCache;
        if (!jm || t.tt !== this.jupiterMoonsTT) {
          jm = Astronomy.JupiterMoons(t.astro);
          this.jupiterMoonsCache = jm;
          this.jupiterMoonsTT = t.tt;
        }
        const s = [jm.io, jm.europa, jm.ganymede, jm.callisto][o.index];
        return v3(s);
      }
      case 'satellite':
        return this.satellitePosition(o.name, t);
      case 'kepler': {
        const el = this.notable.get(o.ref);
        if (!el) return [0, 0, 0];
        const p = orbitalPosition(el, t.tt + J2000);
        return eclToWorld(p[0] * AU_KM, p[1] * AU_KM, p[2] * AU_KM);
      }
      default:
        return [0, 0, 0];
    }
  }

  private jupiterMoonsCache: Astronomy.JupiterMoonsInfo | null = null;
  private jupiterMoonsTT = NaN;

  /**
   * astronomy-engine models Pluto's system barycentre. Returns the offset from the
   * barycentre to Pluto's centre (km, world) so Pluto and Charon orbit it correctly.
   */
  plutoCenterOffset(t: SimTime): Vec3 {
    const c = this.satellitePosition('Charon', t);
    return [-c[0] * CHARON_FRACTION, -c[1] * CHARON_FRACTION, -c[2] * CHARON_FRACTION];
  }

  /** Mean-element satellite position relative to its planet centre (km, world). */
  satellitePosition(name: string, t: SimTime): Vec3 {
    const el = SATS[name];
    if (!el) return [0, 0, 0];
    const { M, node, peri, i } = this.satelliteAngles(el, t.tt);
    const E = eccentricAnomaly(M, el.e);
    const x = el.a * (Math.cos(E) - el.e);
    const y = el.a * Math.sqrt(1 - el.e * el.e) * Math.sin(E);
    const r = this.referenceToWorld(el, rotateToReference(x, y, i, node, peri), t);
    if (el.barycentric) {
      const off = this.plutoCenterOffset(t);
      return [r[0] - off[0], r[1] - off[1], r[2] - off[2]];
    }
    return r;
  }

  /** Orbit pole (angular momentum direction) and mean direction from planet to satellite, world frame. */
  satelliteMeanFrame(name: string, t: SimTime): { pole: Vec3; meanDir: Vec3; retrograde: boolean } | null {
    const el = SATS[name];
    if (!el) return null;
    const { M, node, peri, i } = this.satelliteAngles(el, t.tt);
    const lam = M + peri; // mean argument of latitude
    const r = rotateToReference(Math.cos(lam), Math.sin(lam), i, node, 0);
    // angular momentum direction = orbit-plane normal
    const ci = Math.cos(i), si = Math.sin(i), cO = Math.cos(node), sO = Math.sin(node);
    const nRef: Vec3 = [si * sO, -si * cO, ci];
    return { pole: norm(this.referenceToWorld(el, nRef, t)), meanDir: norm(this.referenceToWorld(el, r, t)), retrograde: el.i > 90 };
  }

  private satelliteAngles(el: SatelliteElements, tt: number) {
    const dt = tt - ((el.epoch ?? J2000) - J2000); // days since the element epoch (TDB ≈ TT)
    const retro = el.i > 90;
    const sgn = retro ? -1 : 1;
    const nodeRate = el.nNode ?? (el.Pnode ? (-sgn * 360) / (el.Pnode * 365.25) : 0);
    const periRate = el.nPeri != null ? sgn * (el.nPeri - nodeRate) : el.Papsis ? 360 / (el.Papsis * 365.25) : 0;
    const node = el.node + nodeRate * dt;
    const peri = el.w + periRate * dt;
    // Mean longitude rate fitted to Horizons (signed: negative for retrograde motion in the reference plane)
    const nLon = el.nLon ?? (sgn * 360) / el.P;
    let lib = (el.lonAcc ?? 0) * dt * dt;
    if (el.libration) {
      const { A, T, phase } = el.libration;
      // relative to the epoch, where the osculating angles are exact
      lib += A * (Math.sin((2 * Math.PI * dt) / T + phase * D2R) - Math.sin(phase * D2R));
    }
    const M = retro
      ? el.M + (nodeRate - periRate - nLon) * dt - lib
      : el.M + (nLon - nodeRate - periRate) * dt + lib;
    return { M: M * D2R, node: node * D2R, peri: peri * D2R, i: el.i * D2R };
  }

  private referenceToWorld(el: SatelliteElements, r: Vec3, t: SimTime): Vec3 {
    let ra: number, dec: number;
    if (el.refPoleRA != null && el.refPoleDec != null) {
      ra = el.refPoleRA; dec = el.refPoleDec;
    } else if (el.frame === 'ecliptic') {
      ra = ECLIPTIC_POLE_RA; dec = ECLIPTIC_POLE_DEC;
    } else if (el.frame === 'Laplace' && el.poleRA != null && el.poleDec != null) {
      ra = el.poleRA; dec = el.poleDec;
    } else {
      const ax = Astronomy.RotationAxis(PLANET_BODY[el.planet], t.astro);
      ra = ax.ra * 15; dec = ax.dec;
    }
    const [X, Y, Z] = planeAxes(ra, dec);
    const q: Vec3 = [
      X[0] * r[0] + Y[0] * r[1] + Z[0] * r[2],
      X[1] * r[0] + Y[1] * r[1] + Z[1] * r[2],
      X[2] * r[0] + Y[2] * r[1] + Z[2] * r[2],
    ];
    return eqjToWorld(q[0], q[1], q[2]);
  }

  /**
   * Earth's terrestrial frame: Greenwich apparent sidereal time on the true equator of date,
   * rotated back to J2000 through precession and nutation (polar motion neglected).
   */
  earthFrame(t: SimTime): [Vec3, Vec3, Vec3] {
    const g = Astronomy.SiderealTime(t.astro) * 15 * D2R;
    const rot = Astronomy.Rotation_EQD_EQJ(t.astro);
    const v = (x: number, y: number, z: number): Vec3 => {
      const q = Astronomy.RotateVector(rot, new Astronomy.Vector(x, y, z, t.astro));
      return eqjToWorld(q.x, q.y, q.z);
    };
    return [v(Math.cos(g), Math.sin(g), 0), v(-Math.sin(g), Math.cos(g), 0), v(0, 0, 1)];
  }

  /** Body-fixed axes (X: prime meridian, Y: 90°E, Z: north pole) in world coordinates. */
  orientation(def: BodyDef, t: SimTime): [Vec3, Vec3, Vec3] {
    const r = def.rotation;
    switch (r.type) {
      case 'astro': {
        if (r.body === 'Earth') return this.earthFrame(t);
        const ax = Astronomy.RotationAxis(ASTRO_BODY[r.body], t.astro);
        return bodyFrame(ax.ra * 15, ax.dec, ax.spin);
      }
      case 'iau':
        return bodyFrame(r.ra, r.dec, r.w0 + r.wd * t.tt);
      case 'locked': {
        const name = def.orbit.type === 'satellite' ? def.orbit.name : def.name;
        const f = this.satelliteMeanFrame(name, t);
        if (!f) return bodyFrame(0, 90, 0);
        const Z = f.retrograde ? ([-f.pole[0], -f.pole[1], -f.pole[2]] as Vec3) : f.pole;
        const X0: Vec3 = [-f.meanDir[0], -f.meanDir[1], -f.meanDir[2]];
        const Y = norm(cross(Z, X0));
        const X = cross(Y, Z);
        return [X, Y, Z];
      }
      case 'spin': {
        const w = (360 * t.tt * 24) / r.periodHours;
        return bodyFrame(r.ra ?? ECLIPTIC_POLE_RA, r.dec ?? ECLIPTIC_POLE_DEC, w % 360);
      }
    }
  }
}
