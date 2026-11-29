// Asteroids, trans-Neptunian objects and comets from JPL SBDB, propagated on the GPU.
// Each point solves Kepler's equation in the vertex shader every frame.
import * as THREE from 'three';
import { AU_KM } from '../core/constants';

export const CLASSES = ['MBA', 'IMB', 'OMB', 'MCA', 'AMO', 'APO', 'ATE', 'IEO', 'TJN', 'CEN', 'TNO', 'AST', 'JFc', 'HTC', 'ETc', 'CTc', 'JFC', 'COM', 'PAR', 'HYP'];
export const CLASS_NAMES: Record<string, string> = {
  MBA: 'Main belt', IMB: 'Inner main belt', OMB: 'Outer main belt', MCA: 'Mars-crosser', AMO: 'Amor (NEO)', APO: 'Apollo (NEO)', ATE: 'Aten (NEO)',
  IEO: 'Atira (NEO)', TJN: 'Jupiter trojan', CEN: 'Centaur', TNO: 'Trans-Neptunian', AST: 'Other', JFc: 'Jupiter-family comet', HTC: 'Halley-type comet',
  ETc: 'Encke-type comet', CTc: 'Chiron-type comet', JFC: 'Jupiter-family comet', COM: 'Comet', PAR: 'Parabolic comet', HYP: 'Hyperbolic comet',
};

// colours per class (sRGB-ish, kept subtle)
const CLASS_COLORS: Record<string, [number, number, number]> = {
  MBA: [0.62, 0.64, 0.7], IMB: [0.66, 0.66, 0.7], OMB: [0.58, 0.6, 0.7], MCA: [0.85, 0.6, 0.45], AMO: [1.0, 0.62, 0.3], APO: [1.0, 0.5, 0.3],
  ATE: [1.0, 0.42, 0.3], IEO: [1.0, 0.35, 0.35], TJN: [0.5, 0.85, 0.55], CEN: [0.9, 0.8, 0.45], TNO: [0.68, 0.58, 0.95], AST: [0.6, 0.6, 0.6],
  JFc: [0.45, 0.85, 1.0], HTC: [0.45, 0.85, 1.0], ETc: [0.45, 0.85, 1.0], CTc: [0.45, 0.85, 1.0], JFC: [0.45, 0.85, 1.0], COM: [0.45, 0.85, 1.0],
  PAR: [0.45, 0.85, 1.0], HYP: [0.45, 0.85, 1.0],
};

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 el0;  // a (AU), e, i, node
attribute vec4 el1;  // peri, M0, H, class
uniform float uDt;        // days since the catalogue epoch
uniform vec3 uCam;        // camera position relative to the Sun (world axes), AU
uniform float uPixelRatio;
uniform float uBrightness;
uniform float uSizeBoost;
uniform vec3 uColors[20];
uniform float uHighlight;  // class index to highlight, or -1
varying vec3 vColor;
varying float vAlpha;
const float K = 0.01720209895;
const float AU = ${AU_KM.toFixed(1)};
void main() {
  float a = el0.x, e = el0.y, inc = el0.z, node = el0.w, peri = el1.x;
  float n = K / (a * sqrt(a));
  float M = mod(el1.y + n * uDt, 6.28318530718);
  float E = e < 0.8 ? M : 3.14159265;
  for (int k = 0; k < 6; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
  float x = a * (cos(E) - e);
  float y = a * sqrt(1.0 - e * e) * sin(E);
  float cO = cos(node), sO = sin(node), cw = cos(peri), sw = sin(peri), ci = cos(inc), si = sin(inc);
  vec3 ecl = vec3(
    x * (cO * cw - sO * sw * ci) + y * (-cO * sw - sO * cw * ci),
    x * (sO * cw + cO * sw * ci) + y * (-sO * sw + cO * cw * ci),
    x * (sw * si) + y * (cw * si));
  vec3 world = vec3(ecl.x, ecl.z, -ecl.y);       // ecliptic → world axes
  vec3 rel = (world - uCam) * AU;               // km, camera-relative
  vec4 mv = modelViewMatrix * vec4(rel, 1.0);
  gl_Position = projectionMatrix * mv;
  // apparent brightness from absolute magnitude H, heliocentric & observer distance (no phase term)
  float rs = length(world);
  float d = max(length(world - uCam), 1e-4);
  float m = el1.z + 5.0 * log(rs * d) / log(10.0);
  float f = pow(10.0, -0.4 * (m - 12.0)) * uBrightness;
  int ci_ = int(el1.w + 0.5);
  vec3 c = uColors[ci_];
  float hl = (uHighlight >= 0.0 && abs(el1.w - uHighlight) < 0.5) ? 2.5 : 1.0;
  vColor = c;
  vAlpha = clamp(0.1 + 0.9 * pow(f, 0.35), 0.06, 1.0) * hl;
  gl_PointSize = clamp(1.3 + 1.4 * pow(f, 0.25), 1.3, 4.5) * uPixelRatio * uSizeBoost;
  #include <logdepthbuf_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  #include <logdepthbuf_fragment>
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;
  float i = exp(-r2 * 3.0) * vAlpha;
  gl_FragColor = vec4(vColor * i * 0.8, 1.0);
}
`;

export class SmallBodyLayer {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  refEpoch = 2461200.5;
  count = 0;
  private geo = new THREE.BufferGeometry();
  private parts: { el0: Float32Array; el1: Float32Array }[] = [];

  constructor(brightness = 1) {
    const colors = CLASSES.map((c) => new THREE.Color(...(CLASS_COLORS[c] ?? [0.6, 0.6, 0.6])));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uDt: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uPixelRatio: { value: 1 },
        uBrightness: { value: brightness },
        uSizeBoost: { value: 1 },
        uColors: { value: colors },
        uHighlight: { value: -1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.matrixAutoUpdate = false;
    this.points.renderOrder = 7;
  }

  /** Appends a catalogue file ("SB01" binary, see scripts/build-smallbodies.mjs). */
  add(buf: ArrayBuffer) {
    const dv = new DataView(buf);
    const n = dv.getUint32(4, true);
    this.refEpoch = dv.getFloat64(8, true);
    const f = new Float32Array(buf, 16, n * 7);
    const cls = new Uint8Array(buf, 16 + n * 28, n);
    const el0 = new Float32Array(n * 4), el1 = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) {
      el0[k * 4] = f[k * 7]; el0[k * 4 + 1] = f[k * 7 + 1]; el0[k * 4 + 2] = f[k * 7 + 2]; el0[k * 4 + 3] = f[k * 7 + 3];
      el1[k * 4] = f[k * 7 + 4]; el1[k * 4 + 1] = f[k * 7 + 5]; el1[k * 4 + 2] = f[k * 7 + 6]; el1[k * 4 + 3] = cls[k];
    }
    this.parts.push({ el0, el1 });
    this.rebuild();
  }

  private rebuild() {
    const total = this.parts.reduce((s, p) => s + p.el0.length / 4, 0);
    const el0 = new Float32Array(total * 4), el1 = new Float32Array(total * 4);
    let o = 0;
    for (const p of this.parts) { el0.set(p.el0, o * 4); el1.set(p.el1, o * 4); o += p.el0.length / 4; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(total * 3), 3));
    g.setAttribute('el0', new THREE.BufferAttribute(el0, 4));
    g.setAttribute('el1', new THREE.BufferAttribute(el1, 4));
    this.points.geometry.dispose();
    this.points.geometry = g;
    this.count = total;
  }

  update(jdTT: number, camHelioWorldKm: [number, number, number], pixelRatio: number) {
    const u = this.material.uniforms;
    u.uDt.value = jdTT - this.refEpoch;
    u.uCam.value.set(camHelioWorldKm[0] / AU_KM, camHelioWorldKm[1] / AU_KM, camHelioWorldKm[2] / AU_KM);
    u.uPixelRatio.value = pixelRatio;
  }
}
