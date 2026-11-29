// Background sky: NASA SVS Deep Star Maps 2020 Milky Way + HYG catalogue stars,
// constellation figures and celestial grids. Everything is drawn around the camera
// (it is effectively at infinity) in the equatorial J2000 frame.
import * as THREE from 'three';
import { EQJ_TO_WORLD, ECL_TO_WORLD } from '../core/frames';
import type { TextureManager, ManagedTexture } from './textures';

export const SKY_R = 1e12; // km — beyond everything, inside the far plane

/** B–V colour index → linear RGB (Ballesteros 2012 temperature, then blackbody fit). */
export function bvToRgb(bv: number): [number, number, number] {
  bv = Math.max(-0.4, Math.min(2.0, bv));
  const T = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const t = T / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (x: number) => Math.pow(Math.max(0, Math.min(255, x)) / 255, 2.2);
  // white-balance to the Sun (T≈5772 K) so G stars look white
  return [c(r) / 1.0, c(g) / 0.84, c(b) / 0.72].map((x) => Math.min(1, x)) as [number, number, number];
}

const STAR_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float mag;
attribute vec3 color;
uniform float uBrightness;
uniform float uMagLimit;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  // relative flux vs a 0-mag star
  float f = pow(10.0, -0.4 * (mag - 0.0)) * uBrightness;
  float size = clamp(2.0 + 5.5 * pow(f, 0.33), 2.0, 22.0);
  float fade = smoothstep(uMagLimit + 0.5, uMagLimit - 0.5, mag);
  vAlpha = clamp(f * 2.2, 0.035, 1.0) * fade;
  vColor = color;
  gl_PointSize = size * uPixelRatio;
  #include <logdepthbuf_vertex>
}
`;

const STAR_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  // diffraction-limited core plus a soft halo
  float core = exp(-r2 * 14.0);
  float halo = exp(-r2 * 3.2) * 0.18;
  float spikes = (exp(-abs(d.x) * 40.0) + exp(-abs(d.y) * 40.0)) * exp(-r2 * 2.0) * 0.12 * smoothstep(0.6, 1.0, vAlpha);
  float i = (core + halo + spikes) * vAlpha;
  gl_FragColor = vec4(vColor * i * 1.6, 1.0);
}
`;

const MW_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;
const MW_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uMap;
uniform float uBrightness;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  vec3 c = texture2D(uMap, vUv).rgb;
  gl_FragColor = vec4(c * uBrightness, 1.0);
}
`;

function skySphere(ws = 128, hs = 64) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= hs; j++) {
    const v = j / hs;
    const dec = Math.PI / 2 - v * Math.PI;
    for (let i = 0; i <= ws; i++) {
      const ra = (i / ws) * 2 * Math.PI;
      pos.push(Math.cos(dec) * Math.cos(ra) * SKY_R, Math.cos(dec) * Math.sin(ra) * SKY_R, Math.sin(dec) * SKY_R);
      uv.push(0.5 - ra / (2 * Math.PI), v);
    }
  }
  for (let j = 0; j < hs; j++) for (let i = 0; i < ws; i++) {
    const a = j * (ws + 1) + i, b = a + ws + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export interface StarName { n: string; i: number; m: number }

export class Sky {
  readonly group = new THREE.Group();
  readonly stars: THREE.Points;
  readonly milkyWay: THREE.Mesh;
  readonly constellations: THREE.LineSegments;
  readonly eclipticGrid: THREE.LineSegments;
  readonly equatorGrid: THREE.LineSegments;
  private mwTex: ManagedTexture | null;
  starDirs: Float32Array = new Float32Array(0);
  starNames: StarName[] = [];
  constellationNames: { n: string; p: [number, number, number] }[] = [];

  constructor(tm: TextureManager) {
    this.group.matrixAutoUpdate = false;
    this.mwTex = tm.get('sky', 'milkyway', true);
    this.milkyWay = new THREE.Mesh(
      skySphere(),
      new THREE.ShaderMaterial({
        vertexShader: MW_VERT,
        fragmentShader: MW_FRAG,
        uniforms: { uMap: this.mwTex ? this.mwTex.uniform : { value: tm.black }, uBrightness: { value: 0.55 } },
        side: THREE.BackSide,
        depthWrite: false,
      }),
    );
    this.milkyWay.renderOrder = -10;
    this.milkyWay.frustumCulled = false;
    this.milkyWay.matrixAutoUpdate = false;
    this.milkyWay.matrix.copy(EQJ_TO_WORLD);

    this.stars = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        uniforms: { uBrightness: { value: 1 }, uMagLimit: { value: 8.5 }, uPixelRatio: { value: 1 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.stars.renderOrder = -9;
    this.stars.frustumCulled = false;
    this.stars.matrixAutoUpdate = false;
    this.stars.matrix.copy(EQJ_TO_WORLD);

    const lineMat = (c: number, o: number) => new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
    this.constellations = new THREE.LineSegments(new THREE.BufferGeometry(), lineMat(0x4a7ab8, 0.55));
    this.constellations.matrixAutoUpdate = false;
    this.constellations.matrix.copy(EQJ_TO_WORLD);
    this.constellations.renderOrder = -8;
    this.constellations.frustumCulled = false;
    this.constellations.visible = false;

    this.eclipticGrid = new THREE.LineSegments(gridGeometry(), lineMat(0x8a6a2a, 0.35));
    this.eclipticGrid.matrixAutoUpdate = false;
    this.eclipticGrid.matrix.copy(ECL_TO_WORLD);
    this.eclipticGrid.visible = false;
    this.eclipticGrid.frustumCulled = false;
    this.equatorGrid = new THREE.LineSegments(gridGeometry(), lineMat(0x2a6a8a, 0.35));
    this.equatorGrid.matrixAutoUpdate = false;
    this.equatorGrid.matrix.copy(EQJ_TO_WORLD);
    this.equatorGrid.visible = false;
    this.equatorGrid.frustumCulled = false;

    for (const o of [this.milkyWay, this.stars, this.constellations, this.eclipticGrid, this.equatorGrid]) {
      o.matrixWorld.copy(o.matrix);
      this.group.add(o);
    }
  }

  async load(base: string) {
    const [buf, names, con] = await Promise.all([
      fetch(`${base}data/stars.bin`).then((r) => r.arrayBuffer()),
      fetch(`${base}data/star-names.json`).then((r) => r.json()),
      fetch(`${base}data/constellations.json`).then((r) => r.json()),
    ]);
    const n = new DataView(buf).getUint32(4, true);
    const f = new Float32Array(buf, 8, n * 5);
    const pos = new Float32Array(n * 3), mag = new Float32Array(n), col = new Float32Array(n * 3);
    this.starDirs = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      for (let j = 0; j < 3; j++) {
        pos[k * 3 + j] = f[k * 5 + j] * SKY_R * 0.98;
        this.starDirs[k * 3 + j] = f[k * 5 + j];
      }
      mag[k] = f[k * 5 + 3];
      const c = bvToRgb(f[k * 5 + 4]);
      col.set(c, k * 3);
    }
    const g = this.stars.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starNames = names;
    const seg: number[] = [];
    for (const line of con.lines as number[][]) {
      for (let k = 0; k + 5 < line.length; k += 3) {
        seg.push(line[k] * SKY_R * 0.97, line[k + 1] * SKY_R * 0.97, line[k + 2] * SKY_R * 0.97);
        seg.push(line[k + 3] * SKY_R * 0.97, line[k + 4] * SKY_R * 0.97, line[k + 5] * SKY_R * 0.97);
      }
    }
    this.constellations.geometry.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
    this.constellationNames = con.names;
  }

  set milkyWayBrightness(v: number) {
    (this.milkyWay.material as THREE.ShaderMaterial).uniforms.uBrightness.value = v;
  }
  set starBrightness(v: number) {
    (this.stars.material as THREE.ShaderMaterial).uniforms.uBrightness.value = v;
  }
  setPixelRatio(pr: number) {
    (this.stars.material as THREE.ShaderMaterial).uniforms.uPixelRatio.value = pr;
  }
}

function gridGeometry() {
  const pts: number[] = [];
  const R = SKY_R * 0.96;
  const add = (lat: number, lon: number) => pts.push(R * Math.cos(lat) * Math.cos(lon), R * Math.cos(lat) * Math.sin(lon), R * Math.sin(lat));
  const D = Math.PI / 180;
  for (let lat = -75; lat <= 75; lat += 15) {
    for (let lon = 0; lon < 360; lon += 2) { add(lat * D, lon * D); add(lat * D, (lon + 2) * D); }
  }
  for (let lon = 0; lon < 360; lon += 15) {
    for (let lat = -88; lat < 88; lat += 2) { add(lat * D, lon * D); add((lat + 2) * D, lon * D); }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
}
