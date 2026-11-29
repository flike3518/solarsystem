// Comet coma, ion tail (straight, anti-sunward) and dust tail (curved, lagging the orbit).
import * as THREE from 'three';
import { NOISE_GLSL } from './shaders/common';

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec2 st;   // s: 0..1 along the tail, t: -1..1 across
varying vec2 vSt;
void main() {
  vSt = st;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;
const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE_GLSL}
uniform vec3 uColor;
uniform float uIntensity;
uniform float uStreaks;
uniform float uSeed;
varying vec2 vSt;
void main() {
  #include <logdepthbuf_fragment>
  float s = vSt.x, t = vSt.y;
  float along = exp(-s * 2.6) * smoothstep(0.0, 0.03, s);
  float across = exp(-t * t * 3.0);
  float streak = 1.0 + uStreaks * snoise(vec3(t * 9.0, s * 2.0 + uSeed, uSeed));
  float a = along * across * max(streak, 0.0) * uIntensity;
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

const COMA_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vSt;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vSt);
  float a = (exp(-r * r * 6.0) + 0.25 * exp(-r * 2.5)) * uIntensity * (1.0 - smoothstep(0.85, 1.0, r));
  gl_FragColor = vec4(uColor * a, 1.0);
}
`;

const SEG = 48;

function strip() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 2 * 3), 3));
  const st = new Float32Array((SEG + 1) * 2 * 2);
  const idx: number[] = [];
  for (let k = 0; k <= SEG; k++) {
    st.set([k / SEG, -1, k / SEG, 1], k * 4);
    if (k < SEG) { const a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  g.setAttribute('st', new THREE.BufferAttribute(st, 2));
  g.setIndex(idx);
  return g;
}

function mat(frag: string, color: THREE.Color, streaks: number, seed: number) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: frag,
    uniforms: { uColor: { value: color }, uIntensity: { value: 0 }, uStreaks: { value: streaks }, uSeed: { value: seed } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

const v = new THREE.Vector3(), side = new THREE.Vector3(), dir = new THREE.Vector3(), lag = new THREE.Vector3(), view = new THREE.Vector3(), tan = new THREE.Vector3(), ax = new THREE.Vector3();

export class CometTail {
  readonly group = new THREE.Group();
  private ion: THREE.Mesh;
  private dust: THREE.Mesh;
  private coma: THREE.Mesh;
  constructor(seed: number, readonly sizeFactor: number) {
    this.ion = new THREE.Mesh(strip(), mat(FRAG, new THREE.Color(0.35, 0.6, 1.0), 0.8, seed));
    this.dust = new THREE.Mesh(strip(), mat(FRAG, new THREE.Color(1.0, 0.92, 0.78), 0.35, seed + 3.1));
    const cg = new THREE.PlaneGeometry(2, 2);
    cg.setAttribute('st', new THREE.BufferAttribute(new Float32Array([-1, 1, 1, 1, -1, -1, 1, -1]), 2));
    this.coma = new THREE.Mesh(cg, mat(COMA_FRAG, new THREE.Color(0.75, 0.95, 0.9), 0, 0));
    for (const m of [this.ion, this.dust, this.coma]) {
      m.frustumCulled = false;
      m.renderOrder = 8;
      this.group.add(m);
    }
  }

  /**
   * pos: nucleus (render space), sunDir: unit vector nucleus→Sun, vel: heliocentric velocity (km/s, world),
   * rAU: heliocentric distance, exposure: brightness multiplier.
   */
  update(pos: THREE.Vector3, sunDir: THREE.Vector3, vel: THREE.Vector3, rAU: number, exposure: number) {
    const act = Math.pow(Math.max(0, Math.min(1, (4.2 - rAU) / 3.4)), 1.6);
    this.group.visible = act > 0.002;
    if (!this.group.visible) return;
    const k = this.sizeFactor;
    const bright = Math.min(3, (act * 1.4) / Math.max(rAU * rAU, 0.08)) * Math.min(exposure, 4);
    // ion tail: straight away from the Sun
    const lenIon = 3.5e7 * act * k;
    this.build(this.ion, pos, dir.copy(sunDir).negate(), null, lenIon, lenIon * 0.018, lenIon * 0.05);
    (this.ion.material as THREE.ShaderMaterial).uniforms.uIntensity.value = bright * 0.55;
    // dust tail: curves back along the orbit (particles lag the nucleus)
    const lenDust = 1.6e7 * act * k;
    lag.copy(vel).normalize().negate();
    this.build(this.dust, pos, dir.copy(sunDir).negate(), lag, lenDust, lenDust * 0.05, lenDust * 0.22);
    (this.dust.material as THREE.ShaderMaterial).uniforms.uIntensity.value = bright * 0.8;
    // coma
    const rc = 1.5e5 * act * k + 2e4;
    view.copy(pos).normalize();
    side.set(0, 1, 0).cross(view).normalize();
    const up = new THREE.Vector3().crossVectors(view, side);
    const pa = this.coma.geometry.getAttribute('position') as THREE.BufferAttribute;
    const corners = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
    corners.forEach(([x, y], i) => pa.setXYZ(i, pos.x + (side.x * x + up.x * y) * rc, pos.y + (side.y * x + up.y * y) * rc, pos.z + (side.z * x + up.z * y) * rc));
    pa.needsUpdate = true;
    (this.coma.material as THREE.ShaderMaterial).uniforms.uIntensity.value = bright * 1.2;
  }

  private build(m: THREE.Mesh, pos: THREE.Vector3, axisIn: THREE.Vector3, bend: THREE.Vector3 | null, length: number, w0: number, w1: number) {
    const axis = ax.copy(axisIn);
    const pa = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k <= SEG; k++) {
      const s = k / SEG;
      v.copy(axis).multiplyScalar(length * s);
      if (bend) v.addScaledVector(bend, length * 0.45 * s * s);
      v.add(pos);
      // ribbon faces the camera (camera at the origin)
      view.copy(v).normalize();
      const tangent = tan.copy(axis);
      if (bend) tangent.addScaledVector(bend, 0.9 * s).normalize();
      side.crossVectors(tangent, view).normalize();
      const w = w0 + (w1 - w0) * s;
      pa.setXYZ(k * 2, v.x - side.x * w, v.y - side.y * w, v.z - side.z * w);
      pa.setXYZ(k * 2 + 1, v.x + side.x * w, v.y + side.y * w, v.z + side.z * w);
    }
    pa.needsUpdate = true;
    m.geometry.computeBoundingSphere();
  }
}
