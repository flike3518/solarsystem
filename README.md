# Solar System

A realistic, interactive simulation of the Solar System that runs in the browser. Every position, orientation, shadow and phase is computed for the displayed instant from real ephemerides and catalogues.

**Live site:** `https://flike3518.github.io/solarsystem/` (after GitHub Pages is enabled, see [Deploying](#deploying)).

## What's in it

| | |
|---|---|
| **Planets, Sun, Moon** | VSOP87 / ELP-MPP02 via [astronomy-engine](https://github.com/cosinekitty/astronomy). IAU 2015 rotation models. Earth uses Greenwich apparent sidereal time with precession and nutation. |
| **29 moons** | Galilean moons from astronomy-engine (L1.2 theory). The other moons use JPL SSD mean elements, with epoch angles, mean motions, nodal and apsidal rates and resonance librations (Mimas–Tethys 70.6 yr, …) fitted to a century of JPL Horizons vectors. |
| **1,590,000 asteroids & TNOs, 1,806 comets** | JPL Small-Body Database osculating elements, Kepler-propagated on the GPU every frame. 209k bright objects (H < 16) load at start; the full catalogue is a toggle. |
| **34 named small bodies** | Dwarf planets, mission targets, famous comets and the three interstellar objects ('Oumuamua, Borisov, 3I/ATLAS), including hyperbolic orbits. |
| **20 spacecraft** | JPL Horizons trajectories: Voyager 1/2, Pioneer 10/11, New Horizons, Cassini, Galileo, Juno, Parker Solar Probe, Ulysses, MESSENGER, Rosetta, Dawn, OSIRIS-REx/APEX, Lucy, Psyche, Europa Clipper, JUICE, BepiColombo, JWST. Each flyby and orbital tour is stored relative to its body, at high time resolution. |
| **Sky** | 61,816 stars from HYG v4.2 (to mag 8.5) with B−V colours, NASA SVS *Deep Star Maps 2020* Milky Way, constellation figures, ecliptic and equatorial grids. |
| **Textures** | Up to 8K (Solar System Scope, Cassini/Juno Jupiter, USGS/NASA/JPL moon mosaics). Tiered WebP (1K → 4K → 8K) streamed on demand by on-screen size and decoded off the main thread. |

### Rendering

- **Lighting:** physically based, with 1/r² sunlight and auto-exposure on the focused body.
  - Lommel–Seeliger regolith for airless bodies.
  - Minnaert limb darkening for the gas giants.
- **Earth:** day/night blend with city lights, ocean sun-glint (Fresnel), a cloud layer that casts shadows, a normal map and single-scattering Rayleigh + Mie atmospheres. Mars, Venus, Titan, Pluto, Triton and the giants have atmospheres too.
- **Eclipse shadows:** analytic umbra and penumbra from the Sun's real angular size. Examples:
  - solar eclipses on Earth
  - Galilean shadow transits on Jupiter
  - a reddened Moon during lunar eclipses
- **Saturn's rings:** textured and mapped to real radii (74,510–140,220 km). They are back-lit and forward-scattering, cast a shadow on the planet, and fall into the planet's shadow. Uranus and Neptune have procedural rings with their real radii.
- **Sun:** animated granulation, limb darkening, corona and glare.
- **Comets:** coma, an ion tail pointing away from the Sun, and a curved dust tail. Their activity scales with heliocentric distance.
- **Precision:** a floating origin keeps double-precision positions on the CPU, and a logarithmic depth buffer covers ranges from metres to 1,000 AU.
- **Orbit lines:** fading trails built from each body's osculating conic, so a line always passes exactly through its body.

### Interface

- Body navigator with search.
- Info cards with physical data and live values: distances, light-time, RA/Dec, constellation, magnitude and phase.
- Spacecraft encounter lists.
- **Events** panel (eclipses, oppositions, elongations, transits, equinoxes and solstices, lunar phases, spacecraft flybys). "Jump to" sets the time and frames the view.
- Time control from −10 to +10 years per second, and a date picker.
- Shareable URL hash (`#t=…&f=saturn&d=…`).
- Keyboard shortcuts, touch support, mobile layout.

## Accuracy (checked against JPL Horizons in `tests/`)

| Body | Error 1950 – 2050 |
|---|---|
| Planets (heliocentric direction) | < 0.01° |
| Moon, Io/Europa/Ganymede/Callisto | < 0.05° |
| Titan, Rhea, Iapetus, Charon, Triton, Uranian moons | < 0.6° |
| Mimas (strong Mimas–Tethys resonance) | < 4.3° |
| Earth sub-solar point vs sidereal time | < 0.01° |
| 2027-08-02 total eclipse | Moon and Sun aligned over Luxor at 10:07:50 UT, < 0.1° |
| Voyager 2 at Neptune / New Horizons at Pluto | closest-approach distance and time match the mission record |

## Running locally

```sh
npm ci
npm run dev        # http://localhost:5173/solarsystem/
npm test           # ephemeris, frames, Kepler and spacecraft tests
npm run build      # static site in dist/
```

Add `?quality=low|high|ultra` to the URL to force a texture tier (`ultra` = 8K, the default on desktops).

### Controls

| Input | Action |
|---|---|
| drag / one finger | orbit the focused body |
| right-drag / shift-drag | look around |
| wheel / pinch | zoom |
| click / tap | fly to a body |
| `0`–`9` | Sun, Mercury … Pluto |
| `space` | pause |
| `[` `]` | slower / faster (also reverse) |
| `N` | now |
| `/` | search |
| `O L M A K S C G` | orbits, labels, moons, asteroids, comets, spacecraft, constellations, grid |
| `E` | events |

## Rebuilding the data

The committed data under `public/` is generated by the scripts in `scripts/`. They need network access to `raw.githubusercontent.com` / `media.githubusercontent.com` (source textures and catalogues, pinned by commit and checked by sha256) and to `ssd.jpl.nasa.gov` / `ssd-api.jpl.nasa.gov`.

```sh
npm run assets:fetch        # pinned source files → .cache/sources (sha256-checked)
npm run assets:textures     # tiered WebP textures + manifest (needs Pillow, OpenEXR, numpy)
npm run assets:stars        # HYG stars + constellations
npm run assets:smallbodies  # JPL SBDB asteroids, comets, notable bodies
npm run assets:spacecraft   # JPL Horizons trajectories
npm run assets:fixtures     # JPL Horizons reference vectors for the tests
NODE_USE_ENV_PROXY=1 node scripts/build-satellites.mjs   # refit moon elements (run on the original JPL table)
```

## Deploying

`.github/workflows/deploy.yml` tests, builds and publishes `dist/` to GitHub Pages on every push to `main`:

1. Repository → Settings → Pages → *Build and deployment* → Source: **GitHub Actions**.
2. Merge this branch into `main`, or run the workflow manually.

For other hosts, build with `BASE=/ npm run build`.

## Project layout

```
src/
  core/        constants, reference frames, Kepler solver, clock
  ephemeris/   planets/moons/small bodies (ephemeris.ts), spacecraft trajectories
  data/        physical data for every body, fitted satellite elements
  render/      texture streaming, body meshes, shaders (surface, atmosphere, rings, Sun),
               orbit trails, sky, GPU small bodies, comet tails, labels
  camera/      orbit controls with fly-to transitions
  ui/          HUD, events, formatting
scripts/       data pipeline (sources pinned in sources.json / sources.lock.json)
tests/         Vitest suite + JPL Horizons fixtures
```

See [CREDITS.md](CREDITS.md) for data and imagery attribution.
