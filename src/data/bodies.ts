// Physical and descriptive data for the bodies in the simulation.
// Sources: NASA Planetary Fact Sheets (nssdc.gsfc.nasa.gov/planetary/factsheet),
// IAU WGCCRE 2015 radii and rotation, JPL SSD satellite physical parameters.
import type { Body as AstroBody } from 'astronomy-engine';

export type BodyKind = 'star' | 'planet' | 'dwarf' | 'moon' | 'asteroid' | 'comet' | 'spacecraft';
export type SurfaceKind = 'sun' | 'rocky' | 'earth' | 'gas' | 'icy' | 'venus' | 'titan';

export interface AtmosphereDef {
  /** thickness of the rendered shell above the surface (km) */
  height: number;
  /** Rayleigh scattering coefficients at sea level (1/km) and scale height (km) */
  rayleigh: [number, number, number];
  rayleighH: number;
  /** Mie scattering (1/km), scale height (km), anisotropy */
  mie: [number, number, number];
  mieH: number;
  mieG: number;
  /** overall intensity multiplier */
  intensity: number;
}

export interface RingBand { r: number; w: number; opacity: number; }
export interface RingDef {
  inner: number;
  outer: number;
  /** texture key in the manifest (Saturn) or procedural bands */
  texture?: string;
  bands?: RingBand[];
  color: [number, number, number];
  opacity: number;
}

export interface Facts {
  [label: string]: string;
}

export type RotationDef =
  | { type: 'astro'; body: string } // astronomy-engine RotationAxis (IAU 2015)
  | { type: 'iau'; ra: number; dec: number; w0: number; wd: number } // constant pole, W = w0 + wd·d
  | { type: 'locked' } // synchronous: prime meridian toward the parent, pole = orbit normal
  | { type: 'spin'; periodHours: number; ra?: number; dec?: number };

export type OrbitDef =
  | { type: 'origin' }
  | { type: 'planet'; body: string } // astronomy-engine HelioVector
  | { type: 'moon' } // astronomy-engine GeoMoon
  | { type: 'galilean'; index: 0 | 1 | 2 | 3 } // astronomy-engine JupiterMoons
  | { type: 'satellite'; name: string } // JPL SSD mean elements (src/data/satellites.json)
  | { type: 'kepler'; ref: string } // SBDB osculating elements (public/data/notable.json)
  | { type: 'spacecraft'; ref: string };

export interface BodyDef {
  id: string;
  name: string;
  kind: BodyKind;
  parent: string | null;
  /** equatorial radius, km */
  radius: number;
  /** polar radius, km (oblate bodies) */
  polarRadius?: number;
  /** tri-axial semi-axes a ≥ b ≥ c (km) for irregular bodies */
  radii?: [number, number, number];
  surface: SurfaceKind;
  /** fallback colour (sRGB 0..1) for untextured bodies and the distant point sprite */
  color: [number, number, number];
  /** geometric albedo, used for distant-point brightness */
  albedo: number;
  /** texture map names as listed in public/textures/manifest.json under the body's id */
  textures?: { color?: string; day?: string; night?: string; normal?: string; surface?: string };
  textureBody?: string;
  atmosphere?: AtmosphereDef;
  rings?: RingDef;
  rotation: RotationDef;
  orbit: OrbitDef;
  /** GM, km^3/s^2 */
  gm?: number;
  facts?: Facts;
  description?: string;
  /** label priority: lower shows first */
  rank: number;
}

const EARTH_ATM: AtmosphereDef = {
  height: 90,
  rayleigh: [5.802e-3, 13.558e-3, 33.1e-3],
  rayleighH: 8,
  mie: [3.996e-3, 3.996e-3, 3.996e-3],
  mieH: 1.2,
  mieG: 0.8,
  intensity: 1,
};

const P = (body: AstroBody | string): OrbitDef => ({ type: 'planet', body: String(body) });
const A = (body: string): RotationDef => ({ type: 'astro', body });

export const BODIES: BodyDef[] = [
  {
    id: 'sun', name: 'Sun', kind: 'star', parent: null, radius: 695700, surface: 'sun', color: [1, 0.95, 0.85], albedo: 1,
    textures: { color: 'color' }, rotation: A('Sun'), orbit: { type: 'origin' }, gm: 1.32712440018e11, rank: 0,
    description: 'A G2V main-sequence star holding 99.86% of the Solar System’s mass. Its photosphere (≈5,772 K) is mottled by convection granules and darkened toward the limb.',
    facts: {
      'Radius': '695,700 km (109 × Earth)', 'Mass': '1.989 × 10³⁰ kg', 'Mean density': '1.408 g/cm³', 'Surface gravity': '274 m/s²',
      'Escape velocity': '617.7 km/s', 'Rotation (equator)': '25.4 days', 'Photosphere': '5,772 K', 'Core': '≈15.7 million K',
      'Luminosity': '3.828 × 10²⁶ W', 'Age': '≈4.6 billion years', 'Spectral type': 'G2V',
    },
  },
  {
    id: 'mercury', name: 'Mercury', kind: 'planet', parent: 'sun', radius: 2440.53, polarRadius: 2438.26, surface: 'rocky', color: [0.62, 0.6, 0.58], albedo: 0.142,
    textures: { color: 'color' }, rotation: A('Mercury'), orbit: P('Mercury'), gm: 22031.86855, rank: 1,
    description: 'The smallest planet and closest to the Sun, locked in a 3:2 spin–orbit resonance. Its cratered surface swings from 430 °C by day to −180 °C at night.',
    facts: {
      'Diameter': '4,879 km', 'Mass': '3.30 × 10²³ kg (0.055 Earth)', 'Density': '5.43 g/cm³', 'Gravity': '3.7 m/s²', 'Escape velocity': '4.3 km/s',
      'Sidereal rotation': '58.65 days', 'Solar day': '175.9 days', 'Orbital period': '87.97 days', 'Semi-major axis': '0.387 AU (57.9 million km)',
      'Eccentricity': '0.206', 'Inclination': '7.0°', 'Axial tilt': '0.03°', 'Surface temp.': '−180 to 430 °C', 'Moons': '0',
    },
  },
  {
    id: 'venus', name: 'Venus', kind: 'planet', parent: 'sun', radius: 6051.8, surface: 'venus', color: [0.93, 0.86, 0.7], albedo: 0.689,
    textures: { color: 'color', surface: 'surface' }, rotation: A('Venus'), orbit: P('Venus'), gm: 324858.592, rank: 1,
    atmosphere: { height: 120, rayleigh: [2.2e-3, 3.0e-3, 3.6e-3], rayleighH: 15.9, mie: [9e-3, 8e-3, 5.5e-3], mieH: 6, mieG: 0.7, intensity: 0.55 },
    description: 'Shrouded in sulfuric-acid clouds over a 92-bar CO₂ atmosphere, Venus has the hottest surface of any planet (≈464 °C). It rotates backwards once every 243 days.',
    facts: {
      'Diameter': '12,104 km', 'Mass': '4.87 × 10²⁴ kg (0.815 Earth)', 'Density': '5.24 g/cm³', 'Gravity': '8.87 m/s²', 'Escape velocity': '10.4 km/s',
      'Sidereal rotation': '243.0 days (retrograde)', 'Solar day': '116.8 days', 'Orbital period': '224.7 days', 'Semi-major axis': '0.723 AU (108.2 million km)',
      'Eccentricity': '0.007', 'Inclination': '3.4°', 'Axial tilt': '177.4°', 'Surface temp.': '464 °C', 'Surface pressure': '92 bar', 'Moons': '0',
    },
  },
  {
    id: 'earth', name: 'Earth', kind: 'planet', parent: 'sun', radius: 6378.137, polarRadius: 6356.752, surface: 'earth', color: [0.35, 0.5, 0.75], albedo: 0.434,
    textures: { day: 'day', night: 'night', normal: 'normal' }, rotation: A('Earth'), orbit: P('Earth'), gm: 398600.435, rank: 1,
    atmosphere: EARTH_ATM,
    description: 'Our home: the only world known to host life, with liquid-water oceans covering 71% of its surface, a nitrogen–oxygen atmosphere and a protective magnetic field.',
    facts: {
      'Diameter': '12,756 km', 'Mass': '5.97 × 10²⁴ kg', 'Density': '5.51 g/cm³', 'Gravity': '9.81 m/s²', 'Escape velocity': '11.2 km/s',
      'Sidereal rotation': '23 h 56 m 4 s', 'Solar day': '24 h', 'Orbital period': '365.256 days', 'Semi-major axis': '1.000 AU (149.6 million km)',
      'Eccentricity': '0.0167', 'Inclination': '0.0°', 'Axial tilt': '23.44°', 'Mean temp.': '15 °C', 'Surface pressure': '1.014 bar', 'Moons': '1',
    },
  },
  {
    id: 'moon', name: 'Moon', kind: 'moon', parent: 'earth', radius: 1737.4, surface: 'rocky', color: [0.6, 0.58, 0.55], albedo: 0.12,
    textures: { color: 'color' }, rotation: A('Moon'), orbit: { type: 'moon' }, gm: 4902.8, rank: 2,
    description: 'Earth’s only natural satellite, probably formed from debris of a giant impact 4.5 billion years ago. Tidally locked, it always shows the same face, with slow librations.',
    facts: {
      'Diameter': '3,474.8 km', 'Mass': '7.35 × 10²² kg (0.0123 Earth)', 'Density': '3.34 g/cm³', 'Gravity': '1.62 m/s²', 'Escape velocity': '2.38 km/s',
      'Rotation': 'Synchronous (27.32 days)', 'Synodic month': '29.53 days', 'Mean distance': '384,400 km', 'Eccentricity': '0.0549', 'Inclination': '5.145° to ecliptic',
      'Surface temp.': '−173 to 127 °C',
    },
  },
  {
    id: 'mars', name: 'Mars', kind: 'planet', parent: 'sun', radius: 3396.19, polarRadius: 3376.2, surface: 'rocky', color: [0.8, 0.45, 0.3], albedo: 0.17,
    textures: { color: 'color' }, rotation: A('Mars'), orbit: P('Mars'), gm: 42828.375, rank: 1,
    atmosphere: { height: 70, rayleigh: [1.9e-3, 1.4e-3, 0.9e-3], rayleighH: 11.1, mie: [6.0e-3, 4.6e-3, 3.2e-3], mieH: 11, mieG: 0.65, intensity: 0.9 },
    description: 'A cold desert world with a thin CO₂ atmosphere, the tallest volcano (Olympus Mons) and the deepest canyon system (Valles Marineris) in the Solar System.',
    facts: {
      'Diameter': '6,792 km', 'Mass': '6.42 × 10²³ kg (0.107 Earth)', 'Density': '3.93 g/cm³', 'Gravity': '3.71 m/s²', 'Escape velocity': '5.03 km/s',
      'Sidereal rotation': '24 h 37 m', 'Solar day (sol)': '24 h 39 m', 'Orbital period': '687.0 days', 'Semi-major axis': '1.524 AU (228.0 million km)',
      'Eccentricity': '0.0934', 'Inclination': '1.85°', 'Axial tilt': '25.19°', 'Mean temp.': '−65 °C', 'Surface pressure': '0.006 bar', 'Moons': '2',
    },
  },
  {
    id: 'jupiter', name: 'Jupiter', kind: 'planet', parent: 'sun', radius: 71492, polarRadius: 66854, surface: 'gas', color: [0.8, 0.72, 0.62], albedo: 0.538,
    textures: { color: 'color' }, rotation: A('Jupiter'), orbit: P('Jupiter'), gm: 126686531.9, rank: 1,
    atmosphere: { height: 1500, rayleigh: [1.2e-4, 2.0e-4, 3.4e-4], rayleighH: 140, mie: [1.5e-4, 1.4e-4, 1.2e-4], mieH: 160, mieG: 0.7, intensity: 0.6 },
    rings: { inner: 122500, outer: 129000, color: [0.55, 0.45, 0.38], opacity: 0.04, bands: [{ r: 125750, w: 6500, opacity: 1 }] },
    description: 'The largest planet, a gas giant 2.5 times as massive as all the others combined. Its belts and zones are wind-sheared clouds of ammonia; the Great Red Spot is a storm larger than Earth.',
    facts: {
      'Diameter': '142,984 km (equatorial)', 'Mass': '1.898 × 10²⁷ kg (318 Earth)', 'Density': '1.33 g/cm³', 'Gravity': '24.8 m/s²', 'Escape velocity': '59.5 km/s',
      'Rotation (System III)': '9 h 55 m 30 s', 'Orbital period': '11.86 years', 'Semi-major axis': '5.20 AU (778.5 million km)', 'Eccentricity': '0.0489',
      'Inclination': '1.30°', 'Axial tilt': '3.13°', 'Cloud-top temp.': '−110 °C', 'Known moons': '95+', 'Rings': 'Faint (halo, main, gossamer)',
    },
  },
  {
    id: 'saturn', name: 'Saturn', kind: 'planet', parent: 'sun', radius: 60268, polarRadius: 54364, surface: 'gas', color: [0.86, 0.78, 0.6], albedo: 0.499,
    textures: { color: 'color' }, rotation: A('Saturn'), orbit: P('Saturn'), gm: 37931206.2, rank: 1,
    atmosphere: { height: 1500, rayleigh: [1.2e-4, 1.8e-4, 3.0e-4], rayleighH: 160, mie: [1.6e-4, 1.5e-4, 1.2e-4], mieH: 200, mieG: 0.7, intensity: 0.6 },
    rings: { inner: 74510, outer: 140220, texture: 'ring', color: [0.9, 0.85, 0.75], opacity: 1 },
    description: 'The least dense planet, famous for its brilliant rings of water-ice particles spanning 280,000 km yet mostly only ~10 m thick.',
    facts: {
      'Diameter': '120,536 km (equatorial)', 'Mass': '5.68 × 10²⁶ kg (95 Earth)', 'Density': '0.69 g/cm³', 'Gravity': '10.4 m/s²', 'Escape velocity': '35.5 km/s',
      'Rotation': '10 h 33 m 38 s', 'Orbital period': '29.46 years', 'Semi-major axis': '9.58 AU (1.43 billion km)', 'Eccentricity': '0.0565',
      'Inclination': '2.49°', 'Axial tilt': '26.73°', 'Cloud-top temp.': '−140 °C', 'Known moons': '274', 'Rings': 'D, C, B, A, F, G, E',
    },
  },
  {
    id: 'uranus', name: 'Uranus', kind: 'planet', parent: 'sun', radius: 25559, polarRadius: 24973, surface: 'gas', color: [0.65, 0.85, 0.9], albedo: 0.488,
    textures: { color: 'color' }, rotation: A('Uranus'), orbit: P('Uranus'), gm: 5793951.3, rank: 1,
    atmosphere: { height: 900, rayleigh: [3.0e-4, 5.5e-4, 9.0e-4], rayleighH: 50, mie: [5e-5, 5e-5, 5e-5], mieH: 60, mieG: 0.6, intensity: 0.7 },
    rings: {
      inner: 41800, outer: 51200, color: [0.42, 0.42, 0.44], opacity: 0.55,
      bands: [
        { r: 41837, w: 1.6, opacity: 0.3 }, { r: 42234, w: 2, opacity: 0.3 }, { r: 42571, w: 2.5, opacity: 0.3 }, { r: 44718, w: 7, opacity: 0.4 },
        { r: 45661, w: 8, opacity: 0.35 }, { r: 47176, w: 2, opacity: 0.2 }, { r: 47627, w: 2, opacity: 0.4 }, { r: 48300, w: 6.7, opacity: 0.4 },
        { r: 50023, w: 2, opacity: 0.1 }, { r: 51149, w: 58, opacity: 0.8 },
      ],
    },
    description: 'An ice giant tipped on its side (97.8° tilt), so each pole gets 42 years of continuous sunlight. Methane in its atmosphere absorbs red light, giving its pale cyan hue.',
    facts: {
      'Diameter': '51,118 km', 'Mass': '8.68 × 10²⁵ kg (14.5 Earth)', 'Density': '1.27 g/cm³', 'Gravity': '8.87 m/s²', 'Escape velocity': '21.3 km/s',
      'Rotation': '17 h 14 m (retrograde)', 'Orbital period': '84.0 years', 'Semi-major axis': '19.2 AU (2.87 billion km)', 'Eccentricity': '0.046',
      'Inclination': '0.77°', 'Axial tilt': '97.77°', 'Cloud-top temp.': '−195 °C', 'Known moons': '29', 'Rings': '13 narrow rings',
    },
  },
  {
    id: 'neptune', name: 'Neptune', kind: 'planet', parent: 'sun', radius: 24764, polarRadius: 24341, surface: 'gas', color: [0.35, 0.5, 0.95], albedo: 0.442,
    textures: { color: 'color' }, rotation: A('Neptune'), orbit: P('Neptune'), gm: 6835099.5, rank: 1,
    atmosphere: { height: 900, rayleigh: [2.5e-4, 5.0e-4, 1.1e-3], rayleighH: 50, mie: [5e-5, 5e-5, 5e-5], mieH: 60, mieG: 0.6, intensity: 0.7 },
    rings: {
      inner: 41000, outer: 63000, color: [0.4, 0.38, 0.36], opacity: 0.35,
      bands: [{ r: 41900, w: 2000, opacity: 0.06 }, { r: 53200, w: 113, opacity: 0.25 }, { r: 55200, w: 4000, opacity: 0.04 }, { r: 57200, w: 100, opacity: 0.06 }, { r: 62932, w: 35, opacity: 0.6 }],
    },
    description: 'The windiest planet (up to 2,100 km/h), a deep-blue ice giant found by mathematical prediction in 1846. Voyager 2 is the only spacecraft to have visited.',
    facts: {
      'Diameter': '49,528 km', 'Mass': '1.02 × 10²⁶ kg (17.1 Earth)', 'Density': '1.64 g/cm³', 'Gravity': '11.15 m/s²', 'Escape velocity': '23.5 km/s',
      'Rotation': '16 h 6 m', 'Orbital period': '164.8 years', 'Semi-major axis': '30.1 AU (4.5 billion km)', 'Eccentricity': '0.0097',
      'Inclination': '1.77°', 'Axial tilt': '28.32°', 'Cloud-top temp.': '−200 °C', 'Known moons': '16', 'Rings': '5 main rings, Adams ring arcs',
    },
  },
  {
    id: 'pluto', name: 'Pluto', kind: 'dwarf', parent: 'sun', radius: 1188.3, surface: 'icy', color: [0.85, 0.75, 0.62], albedo: 0.52,
    textures: { color: 'color' }, rotation: A('Pluto'), orbit: P('Pluto'), gm: 869.6, rank: 2,
    atmosphere: { height: 200, rayleigh: [1.0e-4, 2.4e-4, 5.6e-4], rayleighH: 50, mie: [2.0e-4, 2.0e-4, 2.0e-4], mieH: 50, mieG: 0.6, intensity: 0.8 },
    description: 'The largest known Kuiper Belt object. New Horizons revealed nitrogen-ice glaciers in the heart-shaped Sputnik Planitia, water-ice mountains and blue atmospheric hazes.',
    facts: {
      'Diameter': '2,376.6 km', 'Mass': '1.30 × 10²² kg (0.0022 Earth)', 'Density': '1.85 g/cm³', 'Gravity': '0.62 m/s²', 'Escape velocity': '1.21 km/s',
      'Rotation': '6.39 days (retrograde)', 'Orbital period': '247.9 years', 'Semi-major axis': '39.5 AU (5.9 billion km)', 'Eccentricity': '0.249',
      'Inclination': '17.1°', 'Axial tilt': '122.5°', 'Surface temp.': '−232 °C', 'Moons': '5',
    },
  },
];

// ---------------------------------------------------------------------------
// Moons (physical data: JPL SSD satellite physical parameters; IAU radii)
// ---------------------------------------------------------------------------
interface MoonSpec {
  id: string; name: string; parent: string; r: number | [number, number, number]; color: [number, number, number]; albedo: number;
  tex?: boolean; orbit?: OrbitDef; rotation?: RotationDef; surface?: SurfaceKind; gm?: number; disc?: string; desc?: string; atm?: AtmosphereDef; rank?: number;
}
const MOONS: MoonSpec[] = [
  { id: 'phobos', name: 'Phobos', parent: 'mars', r: [13.0, 11.4, 9.1], color: [0.45, 0.42, 0.4], albedo: 0.071, tex: true, gm: 0.0007087, disc: '1877, Asaph Hall', desc: 'The larger, inner Martian moon, spiralling inward by 1.8 m per century; it will break up or crash into Mars in ~50 million years. Dominated by the 9-km crater Stickney.' },
  { id: 'deimos', name: 'Deimos', parent: 'mars', r: [7.8, 6.0, 5.1], color: [0.5, 0.47, 0.44], albedo: 0.068, tex: true, gm: 0.0000962, disc: '1877, Asaph Hall', desc: 'The smaller, outer moon of Mars, a smooth dusty body probably captured from the asteroid belt or formed from impact debris.' },
  { id: 'io', name: 'Io', parent: 'jupiter', r: 1821.6, color: [0.95, 0.85, 0.45], albedo: 0.63, tex: true, orbit: { type: 'galilean', index: 0 }, gm: 5959.9, disc: '1610, Galileo Galilei', desc: 'The most volcanically active body known, with over 400 active volcanoes driven by tidal heating from Jupiter. Its surface is painted by sulfur compounds.' },
  { id: 'europa', name: 'Europa', parent: 'jupiter', r: 1560.8, color: [0.85, 0.8, 0.7], albedo: 0.67, tex: true, orbit: { type: 'galilean', index: 1 }, gm: 3202.7, disc: '1610, Galileo Galilei', desc: 'An ice-covered moon hiding a global saltwater ocean beneath its fractured crust — a prime target in the search for life (Europa Clipper).' },
  { id: 'ganymede', name: 'Ganymede', parent: 'jupiter', r: 2631.2, color: [0.6, 0.56, 0.5], albedo: 0.43, tex: true, orbit: { type: 'galilean', index: 2 }, gm: 9887.8, disc: '1610, Galileo Galilei', desc: 'The largest moon in the Solar System — bigger than Mercury — and the only one with its own magnetic field. A subsurface ocean likely lies beneath its ice.' },
  { id: 'callisto', name: 'Callisto', parent: 'jupiter', r: 2410.3, color: [0.4, 0.37, 0.33], albedo: 0.22, tex: true, orbit: { type: 'galilean', index: 3 }, gm: 7179.3, disc: '1610, Galileo Galilei', desc: 'The most heavily cratered body in the Solar System, with an ancient, geologically dead surface and a probable deep ocean.' },
  { id: 'amalthea', name: 'Amalthea', parent: 'jupiter', r: [125, 73, 64], color: [0.62, 0.32, 0.22], albedo: 0.09, gm: 0.138, disc: '1892, E. E. Barnard', desc: 'The reddest object in the Solar System, an irregular inner moon that sheds dust into Jupiter’s gossamer ring.' },
  { id: 'himalia', name: 'Himalia', parent: 'jupiter', r: 85, color: [0.45, 0.44, 0.42], albedo: 0.05, rotation: { type: 'spin', periodHours: 7.78 }, gm: 0.28, disc: '1904, C. D. Perrine', desc: 'The largest irregular moon of Jupiter, probably a captured asteroid on a distant, inclined orbit.' },
  { id: 'mimas', name: 'Mimas', parent: 'saturn', r: 198.2, color: [0.75, 0.74, 0.72], albedo: 0.96, tex: true, gm: 2.503, disc: '1789, William Herschel', desc: 'A small icy moon whose giant crater Herschel (130 km) gives it a “Death Star” look; it may harbour a young internal ocean.' },
  { id: 'enceladus', name: 'Enceladus', parent: 'saturn', r: 252.1, color: [0.95, 0.95, 0.95], albedo: 1.375, tex: true, gm: 7.211, disc: '1789, William Herschel', desc: 'The most reflective body in the Solar System. Geysers at its south pole vent ocean water into space, feeding Saturn’s E ring.' },
  { id: 'tethys', name: 'Tethys', parent: 'saturn', r: 531.1, color: [0.85, 0.85, 0.83], albedo: 1.229, tex: true, gm: 41.21, disc: '1684, G. D. Cassini', desc: 'An icy moon of very low density scarred by the vast Ithaca Chasma canyon and the 450-km impact basin Odysseus.' },
  { id: 'dione', name: 'Dione', parent: 'saturn', r: 561.4, color: [0.8, 0.79, 0.77], albedo: 0.998, tex: true, gm: 73.11, disc: '1684, G. D. Cassini', desc: 'Its trailing hemisphere is cut by bright ice cliffs hundreds of metres tall; it may hold a thin subsurface ocean.' },
  { id: 'rhea', name: 'Rhea', parent: 'saturn', r: 763.8, color: [0.78, 0.77, 0.75], albedo: 0.949, tex: true, gm: 153.9, disc: '1672, G. D. Cassini', desc: 'Saturn’s second-largest moon, a battered ball of ice and rock with a tenuous oxygen–carbon-dioxide exosphere.' },
  { id: 'titan', name: 'Titan', parent: 'saturn', r: 2574.7, color: [0.85, 0.62, 0.3], albedo: 0.22, tex: true, surface: 'titan', gm: 8978.1, disc: '1655, Christiaan Huygens',
    atm: { height: 600, rayleigh: [0.6e-3, 0.9e-3, 1.4e-3], rayleighH: 40, mie: [9e-3, 6.5e-3, 3.0e-3], mieH: 60, mieG: 0.6, intensity: 1.0 },
    desc: 'The only moon with a thick atmosphere (1.5 bar of nitrogen) and stable surface liquids: lakes and seas of methane and ethane. Huygens landed here in 2005.' },
  { id: 'hyperion', name: 'Hyperion', parent: 'saturn', r: [180, 133, 103], color: [0.65, 0.58, 0.5], albedo: 0.3, rotation: { type: 'spin', periodHours: 13 * 24 }, gm: 0.37, disc: '1848, Bond & Lassell', desc: 'A sponge-like, highly porous moon that tumbles chaotically along its orbit.' },
  { id: 'iapetus', name: 'Iapetus', parent: 'saturn', r: 734.5, color: [0.55, 0.5, 0.45], albedo: 0.6, tex: true, gm: 120.5, disc: '1671, G. D. Cassini', desc: 'A two-toned moon — its leading hemisphere is as dark as coal, its trailing one as bright as snow — with a 20-km-high equatorial ridge.' },
  { id: 'phoebe', name: 'Phoebe', parent: 'saturn', r: 106.5, color: [0.3, 0.29, 0.28], albedo: 0.1, rotation: { type: 'spin', periodHours: 9.274 }, gm: 0.5531, disc: '1899, W. H. Pickering', desc: 'A dark, retrograde captured body, likely a primitive Kuiper Belt object; it is the source of Saturn’s enormous Phoebe ring.' },
  { id: 'miranda', name: 'Miranda', parent: 'uranus', r: 235.8, color: [0.7, 0.7, 0.7], albedo: 0.32, tex: true, gm: 4.3, disc: '1948, Gerard Kuiper', desc: 'A patchwork of strange terrains (coronae) and Verona Rupes, the tallest known cliff in the Solar System (~20 km).' },
  { id: 'ariel', name: 'Ariel', parent: 'uranus', r: 578.9, color: [0.72, 0.72, 0.72], albedo: 0.53, tex: true, gm: 83.5, disc: '1851, William Lassell', desc: 'The brightest Uranian moon, with the youngest surface, criss-crossed by fault valleys.' },
  { id: 'umbriel', name: 'Umbriel', parent: 'uranus', r: 584.7, color: [0.45, 0.45, 0.45], albedo: 0.26, tex: true, gm: 85.1, disc: '1851, William Lassell', desc: 'The darkest of the large Uranian moons, ancient and heavily cratered, with the mysterious bright ring Wunda.' },
  { id: 'titania', name: 'Titania', parent: 'uranus', r: 788.4, color: [0.65, 0.63, 0.62], albedo: 0.35, tex: true, gm: 226.9, disc: '1787, William Herschel', desc: 'The largest moon of Uranus, with huge canyons hinting at past internal activity.' },
  { id: 'oberon', name: 'Oberon', parent: 'uranus', r: 761.4, color: [0.6, 0.57, 0.55], albedo: 0.31, tex: true, gm: 205.3, disc: '1787, William Herschel', desc: 'The outermost major Uranian moon, old and cratered, with dark material on crater floors.' },
  { id: 'puck', name: 'Puck', parent: 'uranus', r: 81, color: [0.35, 0.35, 0.35], albedo: 0.1, disc: '1985, Voyager 2', desc: 'The largest of Uranus’s small inner moons, discovered by Voyager 2.' },
  { id: 'triton', name: 'Triton', parent: 'neptune', r: 1353.4, color: [0.8, 0.75, 0.72], albedo: 0.72, tex: true, gm: 1428.5, disc: '1846, William Lassell',
    atm: { height: 60, rayleigh: [0.5e-4, 1.0e-4, 2.0e-4], rayleighH: 14, mie: [5e-5, 5e-5, 5e-5], mieH: 14, mieG: 0.6, intensity: 0.5 },
    desc: 'A captured Kuiper Belt object on a retrograde orbit, with nitrogen geysers and “cantaloupe” terrain. Tides will eventually tear it apart.' },
  { id: 'proteus', name: 'Proteus', parent: 'neptune', r: [218, 208, 201], color: [0.35, 0.34, 0.33], albedo: 0.096, disc: '1989, Voyager 2', desc: 'One of the darkest objects known and the second-largest Neptunian moon, discovered by Voyager 2.' },
  { id: 'charon', name: 'Charon', parent: 'pluto', r: 606, color: [0.6, 0.58, 0.56], albedo: 0.38, tex: true, gm: 105.9, disc: '1978, James Christy', desc: 'Half Pluto’s size, Charon and Pluto orbit a barycentre in open space and are mutually tidally locked. Its red pole, Mordor Macula, is stained by Pluto’s escaping gas.' },
  { id: 'nix', name: 'Nix', parent: 'pluto', r: [24.9, 16.6, 15.6], color: [0.7, 0.7, 0.7], albedo: 0.56, rotation: { type: 'spin', periodHours: 43.9 }, disc: '2005, Hubble Space Telescope', desc: 'A small, tumbling moon of Pluto with a reddish crater spotted by New Horizons.' },
  { id: 'hydra', name: 'Hydra', parent: 'pluto', r: [25.5, 18.1, 15.5], color: [0.75, 0.75, 0.75], albedo: 0.83, rotation: { type: 'spin', periodHours: 10.3 }, disc: '2005, Hubble Space Telescope', desc: 'Pluto’s outermost known moon, coated with nearly pure water ice; it spins very fast.' },
];

for (const m of MOONS) {
  const tri = Array.isArray(m.r);
  const radius = tri ? Math.cbrt((m.r as number[])[0] * (m.r as number[])[1] * (m.r as number[])[2]) : (m.r as number);
  BODIES.push({
    id: m.id, name: m.name, kind: 'moon', parent: m.parent, radius,
    radii: tri ? (m.r as [number, number, number]) : undefined,
    surface: m.surface ?? 'icy', color: m.color, albedo: m.albedo,
    textures: m.tex ? { color: 'color' } : undefined,
    rotation: m.rotation ?? { type: 'locked' },
    orbit: m.orbit ?? { type: 'satellite', name: m.name },
    gm: m.gm, atmosphere: m.atm, rank: m.rank ?? (radius > 500 ? 3 : 4),
    description: m.desc,
    facts: {
      'Mean radius': `${radius.toLocaleString('en-US', { maximumFractionDigits: 1 })} km`,
      ...(tri ? { 'Dimensions': (m.r as number[]).map((x) => (2 * x).toFixed(0)).join(' × ') + ' km' } : {}),
      ...(m.gm ? { 'Mass': `${(m.gm / 6.6743e-20).toExponential(2).replace('e+', ' × 10^')} kg` } : {}),
      'Geometric albedo': m.albedo.toFixed(2),
      ...(m.disc ? { 'Discovered': m.disc } : {}),
    },
  });
}

// ---------------------------------------------------------------------------
// Dwarf planets, asteroids and comets with their own body entries. Orbits come
// from public/data/notable.json (JPL SBDB); physical data is merged at load.
// ---------------------------------------------------------------------------
interface SmallSpec { id: string; sstr: string; name: string; kind: BodyKind; r: number | [number, number, number]; color: [number, number, number]; albedo: number; tex?: boolean; rotation?: RotationDef; desc?: string; rank?: number }
const SMALL: SmallSpec[] = [
  { id: 'ceres', sstr: '1', name: 'Ceres', kind: 'dwarf', r: [482.1, 482.1, 445.9], color: [0.55, 0.53, 0.5], albedo: 0.09, tex: true, rotation: { type: 'iau', ra: 291.418, dec: 66.764, w0: 170.65, wd: 952.1532 }, rank: 2,
    desc: 'The largest object in the asteroid belt and the only dwarf planet in the inner Solar System. Dawn found bright salt deposits (Occator crater) from a briny subsurface reservoir.' },
  { id: 'eris', sstr: '136199', name: 'Eris', kind: 'dwarf', r: 1163, color: [0.92, 0.92, 0.92], albedo: 0.96, rotation: { type: 'spin', periodHours: 378.9 }, rank: 2,
    desc: 'The most massive known dwarf planet, 27% heavier than Pluto. Its discovery in 2005 triggered the IAU’s 2006 definition of “planet”.' },
  { id: 'haumea', sstr: '136108', name: 'Haumea', kind: 'dwarf', r: [1161, 852, 513], color: [0.85, 0.85, 0.87], albedo: 0.66, rotation: { type: 'spin', periodHours: 3.9155 }, rank: 2,
    desc: 'An elongated, fast-spinning dwarf planet (one day = 3.9 hours) with a ring and two moons; its shape is set by its rapid rotation.' },
  { id: 'makemake', sstr: '136472', name: 'Makemake', kind: 'dwarf', r: [717, 717, 690], color: [0.85, 0.65, 0.5], albedo: 0.81, rotation: { type: 'spin', periodHours: 22.83 }, rank: 2,
    desc: 'A bright, reddish Kuiper Belt dwarf planet coated with methane ice, discovered just after Easter 2005.' },
  { id: 'gonggong', sstr: '225088', name: 'Gonggong', kind: 'dwarf', r: 615, color: [0.75, 0.45, 0.35], albedo: 0.14, rotation: { type: 'spin', periodHours: 22.4 }, rank: 3,
    desc: 'One of the reddest large trans-Neptunian objects, on a highly inclined, eccentric orbit.' },
  { id: 'quaoar', sstr: '50000', name: 'Quaoar', kind: 'dwarf', r: 555, color: [0.7, 0.5, 0.42], albedo: 0.12, rotation: { type: 'spin', periodHours: 17.68 }, rank: 3,
    desc: 'A large Kuiper Belt object with a ring far outside its Roche limit, challenging ring-formation theories.' },
  { id: 'sedna', sstr: '90377', name: 'Sedna', kind: 'dwarf', r: 497, color: [0.75, 0.4, 0.3], albedo: 0.32, rotation: { type: 'spin', periodHours: 10.27 }, rank: 3,
    desc: 'A detached object whose orbit stretches to ~1,000 AU; it takes about 11,000 years to circle the Sun.' },
  { id: 'orcus', sstr: '90482', name: 'Orcus', kind: 'dwarf', r: 455, color: [0.6, 0.6, 0.62], albedo: 0.23, rank: 3, desc: 'A plutino — the “anti-Pluto” — locked in 2:3 resonance with Neptune, with a large moon, Vanth.' },
  { id: 'arrokoth', sstr: '486958', name: 'Arrokoth', kind: 'asteroid', r: [18, 10, 5], color: [0.7, 0.4, 0.3], albedo: 0.21, rotation: { type: 'spin', periodHours: 15.92 }, rank: 4,
    desc: 'A pristine contact-binary Kuiper Belt object, the most distant world ever explored up close (New Horizons, 1 January 2019).' },
  { id: 'vesta', sstr: '4', name: 'Vesta', kind: 'asteroid', r: [286.3, 278.6, 223.2], color: [0.6, 0.58, 0.55], albedo: 0.42, tex: true, rotation: { type: 'iau', ra: 309.031, dec: 42.235, w0: 285.39, wd: 1617.3329428 }, rank: 3,
    desc: 'The brightest asteroid and second most massive. A giant impact at its south pole (Rheasilvia) launched the HED meteorites that reach Earth. Orbited by Dawn in 2011–12.' },
  { id: 'pallas', sstr: '2', name: 'Pallas', kind: 'asteroid', r: [284, 256, 226], color: [0.55, 0.55, 0.56], albedo: 0.15, rotation: { type: 'spin', periodHours: 7.813 }, rank: 3, desc: 'The third-largest asteroid, on a steeply inclined orbit (35°).' },
  { id: 'juno', sstr: '3', name: 'Juno', kind: 'asteroid', r: [160, 133, 100], color: [0.6, 0.57, 0.53], albedo: 0.24, rotation: { type: 'spin', periodHours: 7.21 }, rank: 4, desc: 'One of the largest stony (S-type) asteroids.' },
  { id: 'hygiea', sstr: '10', name: 'Hygiea', kind: 'asteroid', r: 217, color: [0.4, 0.4, 0.4], albedo: 0.07, rotation: { type: 'spin', periodHours: 13.83 }, rank: 4, desc: 'The fourth-largest asteroid, nearly spherical and a dwarf-planet candidate.' },
  { id: 'psyche', sstr: '16', name: 'Psyche', kind: 'asteroid', r: [139.5, 116, 94.5], color: [0.6, 0.6, 0.6], albedo: 0.15, rotation: { type: 'spin', periodHours: 4.196 }, rank: 4, desc: 'A metal-rich asteroid, possibly an exposed planetary core; NASA’s Psyche spacecraft arrives in 2029.' },
  { id: 'eros', sstr: '433', name: 'Eros', kind: 'asteroid', r: [17, 5.5, 5.5], color: [0.65, 0.58, 0.5], albedo: 0.25, rotation: { type: 'spin', periodHours: 5.27 }, rank: 5, desc: 'A peanut-shaped near-Earth asteroid; NEAR Shoemaker became the first craft to orbit and land on an asteroid here (2000–01).' },
  { id: 'bennu', sstr: '101955', name: 'Bennu', kind: 'asteroid', r: [0.283, 0.268, 0.25], color: [0.3, 0.3, 0.3], albedo: 0.044, rotation: { type: 'spin', periodHours: 4.296 }, rank: 5, desc: 'A rubble-pile carbonaceous asteroid sampled by OSIRIS-REx in 2020; the sample landed on Earth in 2023.' },
  { id: 'ryugu', sstr: '162173', name: 'Ryugu', kind: 'asteroid', r: [0.45, 0.45, 0.43], color: [0.3, 0.3, 0.3], albedo: 0.045, rotation: { type: 'spin', periodHours: 7.63 }, rank: 5, desc: 'A spinning-top-shaped C-type asteroid sampled by Japan’s Hayabusa2 (2019).' },
  { id: 'itokawa', sstr: '25143', name: 'Itokawa', kind: 'asteroid', r: [0.268, 0.147, 0.104], color: [0.55, 0.5, 0.45], albedo: 0.29, rotation: { type: 'spin', periodHours: 12.13 }, rank: 5, desc: 'A tiny rubble-pile asteroid, the first to have samples returned to Earth (Hayabusa, 2010).' },
  { id: 'apophis', sstr: '99942', name: 'Apophis', kind: 'asteroid', r: [0.2, 0.17, 0.15], color: [0.55, 0.5, 0.45], albedo: 0.35, rotation: { type: 'spin', periodHours: 30.56 }, rank: 5, desc: 'A 340-m near-Earth asteroid that will pass just 32,000 km from Earth on 13 April 2029 — closer than geostationary satellites.' },
  { id: 'didymos', sstr: '65803', name: 'Didymos', kind: 'asteroid', r: [0.41, 0.41, 0.38], color: [0.55, 0.5, 0.45], albedo: 0.15, rotation: { type: 'spin', periodHours: 2.26 }, rank: 5, desc: 'Binary asteroid whose moonlet Dimorphos was struck by NASA’s DART in 2022, the first test of planetary defence.' },
  { id: 'lutetia', sstr: '21', name: 'Lutetia', kind: 'asteroid', r: [60.5, 50.5, 37.5], color: [0.55, 0.55, 0.55], albedo: 0.19, rotation: { type: 'spin', periodHours: 8.17 }, rank: 5, desc: 'A large primitive asteroid imaged by Rosetta during a 2010 flyby.' },
  { id: 'ida', sstr: '243', name: 'Ida', kind: 'asteroid', r: [29.9, 12.7, 9.3], color: [0.6, 0.55, 0.5], albedo: 0.24, rotation: { type: 'spin', periodHours: 4.63 }, rank: 5, desc: 'The first asteroid found to have a moon (Dactyl), seen by Galileo in 1993.' },
  { id: 'chiron', sstr: '2060', name: 'Chiron', kind: 'asteroid', r: 108, color: [0.5, 0.5, 0.5], albedo: 0.16, rotation: { type: 'spin', periodHours: 5.92 }, rank: 5, desc: 'The first centaur discovered, orbiting between Saturn and Uranus and showing comet-like activity.' },
  { id: 'halley', sstr: '1P', name: '1P/Halley', kind: 'comet', r: [7.5, 4, 4], color: [0.25, 0.24, 0.22], albedo: 0.04, rotation: { type: 'spin', periodHours: 52.8 }, rank: 3, desc: 'The most famous periodic comet, returning every ~76 years; Giotto imaged its nucleus in 1986. Next perihelion: July 2061.' },
  { id: 'encke', sstr: '2P', name: '2P/Encke', kind: 'comet', r: 2.4, color: [0.25, 0.24, 0.22], albedo: 0.05, rotation: { type: 'spin', periodHours: 11 }, rank: 4, desc: 'The comet with the shortest known period (3.3 years), parent of the Taurid meteors.' },
  { id: '67p', sstr: '67P', name: '67P/Churyumov–Gerasimenko', kind: 'comet', r: [2.05, 1.5, 1.2], color: [0.22, 0.21, 0.2], albedo: 0.06, rotation: { type: 'spin', periodHours: 12.4 }, rank: 4, desc: 'Rosetta’s comet: orbited 2014–16, with the Philae lander touching down in November 2014.' },
  { id: 'tempel1', sstr: '9P', name: '9P/Tempel 1', kind: 'comet', r: [3.8, 2.5, 2.5], color: [0.25, 0.24, 0.22], albedo: 0.04, rotation: { type: 'spin', periodHours: 40.7 }, rank: 5, desc: 'Struck by Deep Impact’s copper impactor in 2005 to expose its interior.' },
  { id: 'swifttuttle', sstr: '109P', name: '109P/Swift–Tuttle', kind: 'comet', r: 13, color: [0.25, 0.24, 0.22], albedo: 0.04, rank: 5, desc: 'Parent of the Perseid meteor shower; at 26 km it is the largest object to repeatedly pass near Earth.' },
  { id: 'halebopp', sstr: 'C/1995 O1', name: 'C/1995 O1 (Hale–Bopp)', kind: 'comet', r: 30, color: [0.25, 0.24, 0.22], albedo: 0.04, rank: 4, desc: 'The “Great Comet of 1997”, visible to the naked eye for a record 18 months. Its huge nucleus (~60 km) will return in about 2,400 years.' },
  { id: 'neowise', sstr: 'C/2020 F3', name: 'C/2020 F3 (NEOWISE)', kind: 'comet', r: 2.5, color: [0.25, 0.24, 0.22], albedo: 0.04, rank: 4, desc: 'The brightest comet of the 2020s in the northern hemisphere, a summer-2020 sight with a long curved dust tail.' },
  { id: 'tsuchinshan', sstr: 'C/2023 A3', name: 'C/2023 A3 (Tsuchinshan–ATLAS)', kind: 'comet', r: 2.5, color: [0.25, 0.24, 0.22], albedo: 0.04, rank: 4, desc: 'A brilliant comet of October 2024, showing a rare anti-tail.' },
  { id: 'oumuamua', sstr: '1I', name: '1I/ʻOumuamua', kind: 'comet', r: [0.115, 0.111, 0.019], color: [0.6, 0.4, 0.35], albedo: 0.1, rotation: { type: 'spin', periodHours: 8.67 }, rank: 4, desc: 'The first known interstellar object (2017), elongated or disc-shaped, accelerating slightly without a visible coma.' },
  { id: 'borisov', sstr: '2I', name: '2I/Borisov', kind: 'comet', r: 0.5, color: [0.25, 0.24, 0.22], albedo: 0.04, rank: 4, desc: 'The first confirmed interstellar comet (2019), remarkably rich in carbon monoxide.' },
  { id: 'atlas3i', sstr: '3I', name: '3I/ATLAS', kind: 'comet', r: 2.5, color: [0.25, 0.24, 0.22], albedo: 0.04, rank: 4, desc: 'The third known interstellar object, discovered 1 July 2025 on a strongly hyperbolic orbit (e ≈ 6.1); it passed perihelion in October 2025.' },
];

for (const s of SMALL) {
  const tri = Array.isArray(s.r);
  const radius = tri ? Math.cbrt((s.r as number[])[0] * (s.r as number[])[1] * (s.r as number[])[2]) : (s.r as number);
  BODIES.push({
    id: s.id, name: s.name, kind: s.kind, parent: 'sun', radius, radii: tri ? (s.r as [number, number, number]) : undefined,
    surface: s.kind === 'comet' ? 'rocky' : s.albedo > 0.5 ? 'icy' : 'rocky', color: s.color, albedo: s.albedo,
    textures: s.tex ? { color: 'color' } : undefined,
    rotation: s.rotation ?? { type: 'spin', periodHours: 10 },
    orbit: { type: 'kepler', ref: s.sstr }, rank: s.rank ?? 4, description: s.desc,
  });
}

export const BODY_MAP = new Map(BODIES.map((b) => [b.id, b]));

/** Moons and children grouped by parent id. */
export function childrenOf(id: string): BodyDef[] {
  return BODIES.filter((b) => b.parent === id);
}
