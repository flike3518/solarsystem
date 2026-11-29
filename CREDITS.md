# Credits & data sources

The source code is in this repository; the data and imagery it redistributes remain under their own licences, listed below. Every source file is pinned by repository commit and sha256 in `scripts/sources.json` / `scripts/sources.lock.json`.

## Ephemerides & catalogues

| Data | Source | Licence / terms |
|---|---|---|
| Planet, Sun & Moon positions, rotation models, eclipse/event searches | [astronomy-engine](https://github.com/cosinekitty/astronomy) by Don Cross (VSOP87, ELP/MPP02, IAU WGCCRE 2015) | MIT |
| Satellite mean elements | [JPL Solar System Dynamics – Planetary Satellite Mean Elements](https://ssd.jpl.nasa.gov/sats/elem/) | NASA/JPL, public |
| Satellite epoch elements, rates & librations (fitted), test reference vectors, spacecraft trajectories | [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/) | NASA/JPL, public |
| Asteroid, TNO and comet orbits; physical parameters of named bodies | [JPL Small-Body Database](https://ssd.jpl.nasa.gov/tools/sbdb_query.html) | NASA/JPL, public |
| Stars (V ≤ 8.5, B−V) | [HYG Database v4.2](https://github.com/astronexus/HYG-Database), David Nash (via the `tiagohm/nebulosa.data` mirror) | CC BY-SA 4.0 — the derived `public/data/stars.bin` and `star-names.json` are shared under the same licence |
| Constellation lines & names | [d3-celestial](https://github.com/ofrohn/d3-celestial), Olaf Frohn | BSD-3-Clause |
| Physical facts | [NASA Planetary Fact Sheets](https://nssdc.gsfc.nasa.gov/planetary/factsheet/), IAU WGCCRE 2015 report | public |

## Imagery

| Texture | Source | Licence |
|---|---|---|
| Sun, Mercury, Venus (clouds & surface), Earth (day, night, clouds, normal, specular), Moon, Mars, Saturn + rings, Uranus, Neptune | [Solar System Scope](https://www.solarsystemscope.com/textures/), based on NASA imagery (files obtained via the `nickparia/universe-explorer`, `Sachin-Malaghan/AstroVerse` and `justinfeatherstone/featherstoneplesciafarhat_3210_final` mirrors) | CC BY 4.0 |
| Jupiter | Cassini/Juno merged global map, [The Planetary Society](https://www.planetary.org/space-images/merged-cassini-and-juno) (Björn Jónsson) | CC BY |
| Io, Titan, Triton, Phobos | USGS Astrogeology Science Center global mosaics (Galileo/Voyager, Cassini ISS, Voyager 2, Viking) | Public domain |
| Mimas, Enceladus, Tethys, Dione, Rhea, Iapetus | NASA/JPL-Caltech/Space Science Institute colour maps (PIA18434–PIA18439) | Public domain |
| Miranda, Ariel, Umbriel, Titania, Oberon | Paul Schenk / Lunar and Planetary Institute / USRA | Public domain |
| Europa, Callisto | John van Vliet (Celestia Motherlode) | CC |
| Ganymede | Celestia Motherlode | Public domain |
| Charon | New Horizons team (USGS) | NASA |
| Pluto | NASA/JPL PIA11707 colour map | Public domain |
| Deimos | P. Stooke, *Small Bodies Maps v3.0*, NASA PDS | Public domain |
| Ceres, Vesta | NASA/JPL-Caltech/UCLA/MPS/DLR/IDA (Dawn) | NASA |
| Moon/small-body texture collection | [CosmoScout VR](https://github.com/cosmoscout/cosmoscout-vr) `csp-simple-bodies` (DLR), see `planet-texture-credits.md` there | CC0 for the collection; per-file credits as above |
| Milky Way | [NASA/Goddard SVS — Deep Star Maps 2020](https://svs.gsfc.nasa.gov/4851) (Gaia DR2, ESA/Gaia/DPAC), Milky Way layer, obtained via the `pzarzycki/artemis-2` mirror | Public domain (NASA) |

## Software

- [three.js](https://threejs.org) (MIT), [Vite](https://vitejs.dev) (MIT), [Vitest](https://vitest.dev) (MIT)
- Simplex noise GLSL by Ashima Arts / Stefan Gustavson (MIT)
