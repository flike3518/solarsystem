// Screen-space thick lines with per-vertex "phase" used for fading trails.
import * as THREE from 'three';
import type { Vec3 } from '../core/frames';
import { cross, dot, len } from '../core/frames';

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 instanceStart;
attribute vec3 instanceEnd;
attribute float phaseStart;
attribute float phaseEnd;
uniform vec2 uResolution;
uniform float uWidth;
varying float vPhase;
varying float vSide;
void main() {
  vec4 s = modelViewMatrix * vec4(instanceStart, 1.0);
  vec4 e = modelViewMatrix * vec4(instanceEnd, 1.0);
  float nearZ = -1e-4;
  if (s.z > nearZ && e.z > nearZ) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  if (s.z > nearZ) s = mix(s, e, (s.z - nearZ) / (s.z - e.z));
  if (e.z > nearZ) e = mix(e, s, (e.z - nearZ) / (e.z - s.z));
  vec4 cs = projectionMatrix * s;
  vec4 ce = projectionMatrix * e;
  vec2 ns = cs.xy / cs.w, ne = ce.xy / ce.w;
  vec2 dir = (ne - ns) * uResolution;
  float L = length(dir);
  dir = L > 1e-6 ? dir / L : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec4 c = position.x < 0.5 ? cs : ce;
  c.xy += nrm * position.y * (uWidth + 1.0) / uResolution * c.w;
  gl_Position = c;
  vPhase = mix(phaseStart, phaseEnd, position.x);
  vSide = position.y;
  #include <logdepthbuf_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uOpacity;
uniform float uHead;
uniform float uMinAlpha;
uniform float uFuture;
uniform float uFutureSpan;
uniform float uFadeSpan;
uniform float uWidth;
varying float vPhase;
varying float vSide;
void main() {
  #include <logdepthbuf_fragment>
  float a;
  float age = uHead - vPhase;
  if (age < 0.0) a = -age < uFutureSpan ? uFuture : 0.0;
  else a = mix(1.0, uMinAlpha, pow(clamp(age / uFadeSpan, 0.0, 1.0), 0.7));
  if (a <= 0.0) discard;
  // anti-aliased edge: the quad is one pixel wider than the line
  float px = abs(vSide) * (uWidth + 1.0);
  float edge = clamp(uWidth * 0.5 + 0.5 - px * 0.5, 0.0, 1.0);
  float alpha = a * uOpacity * edge;
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;

const QUAD = new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 0, 1, 0]);

export class TrailLine {
  /** shared by every line: drawing-buffer size in pixels */
  static readonly resolution = { value: new THREE.Vector2(1, 1) };
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private pos: Float32Array;
  private ph: Float32Array;
  private posBuf: THREE.InstancedInterleavedBuffer;
  private phBuf: THREE.InstancedInterleavedBuffer;
  private geo: THREE.InstancedBufferGeometry;
  count = 0;

  constructor(readonly capacity: number, color: THREE.ColorRepresentation, width = 1.5) {
    this.pos = new Float32Array(capacity * 3);
    this.ph = new Float32Array(capacity);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
    this.posBuf = new THREE.InstancedInterleavedBuffer(this.pos, 3, 1);
    this.posBuf.setUsage(THREE.DynamicDrawUsage);
    this.phBuf = new THREE.InstancedInterleavedBuffer(this.ph, 1, 1);
    this.phBuf.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('instanceStart', new THREE.InterleavedBufferAttribute(this.posBuf, 3, 0));
    this.geo.setAttribute('instanceEnd', new THREE.InterleavedBufferAttribute(this.posBuf, 3, 3));
    this.geo.setAttribute('phaseStart', new THREE.InterleavedBufferAttribute(this.phBuf, 1, 0));
    this.geo.setAttribute('phaseEnd', new THREE.InterleavedBufferAttribute(this.phBuf, 1, 1));
    this.geo.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: 1 },
        uHead: { value: 1 },
        uMinAlpha: { value: 0.08 },
        uFuture: { value: 0.18 },
        uFutureSpan: { value: 1e9 },
        uFadeSpan: { value: 1 },
        uWidth: { value: width },
        uResolution: TrailLine.resolution,
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 6;
  }

  /** Sets points (n ≤ capacity) as xyz triples relative to the line's origin, with per-point phases. */
  set(points: ArrayLike<number>, phases: ArrayLike<number>, n: number) {
    n = Math.min(n, this.capacity);
    for (let k = 0; k < n * 3; k++) this.pos[k] = points[k];
    for (let k = 0; k < n; k++) this.ph[k] = phases[k];
    this.count = n;
    this.geo.instanceCount = Math.max(0, n - 1);
    this.posBuf.needsUpdate = true;
    this.phBuf.needsUpdate = true;
  }

  setLast(x: number, y: number, z: number) {
    if (this.count < 1) return;
    const k = (this.count - 1) * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.posBuf.needsUpdate = true;
  }

  /** Places the line origin (render space). */
  place(x: number, y: number, z: number, scale = 1) {
    this.mesh.matrix.makeScale(scale, scale, scale).setPosition(x, y, z);
    this.mesh.matrixWorld.copy(this.mesh.matrix);
  }

  get uniforms() {
    return this.material.uniforms;
  }
}

/**
 * Orbit trail built from the osculating conic of the current state vector, so it
 * passes exactly through the body. Sampled uniformly in eccentric anomaly.
 */
export class OrbitTrail {
  readonly line: TrailLine;
  private lastM = NaN;
  private lastFrame = -1e9;
  private buf: Float32Array;
  private phases: Float32Array;
  period = Infinity;

  constructor(readonly n: number, color: THREE.ColorRepresentation, width = 1.4) {
    this.line = new TrailLine(n + 1, color, width);
    this.buf = new Float32Array((n + 1) * 3);
    this.phases = new Float32Array(n + 1);
  }

  /** r: position relative to parent (km), v: velocity (km/s), mu: GM (km³/s²). */
  update(r: Vec3, v: Vec3, mu: number, frame: number, force = false) {
    const rn = len(r), vn = len(v);
    const h = cross(r, v);
    const hn = len(h);
    if (hn < 1e-9 || rn < 1e-9) return;
    const evec: Vec3 = [0, 0, 0];
    const rv = dot(r, v);
    for (let k = 0; k < 3; k++) evec[k] = ((vn * vn - mu / rn) * r[k] - rv * v[k]) / mu;
    let e = len(evec);
    const energy = vn * vn / 2 - mu / rn;
    const a = -mu / (2 * energy);
    let P: Vec3;
    if (e < 1e-7) { P = [r[0] / rn, r[1] / rn, r[2] / rn]; e = 0; }
    else P = [evec[0] / e, evec[1] / e, evec[2] / e];
    const hu: Vec3 = [h[0] / hn, h[1] / hn, h[2] / hn];
    const Q = cross(hu, P);
    // current anomaly
    const nu = Math.atan2(dot(r, Q), dot(r, P));
    const n = this.n;
    if (e < 1) {
      const E0 = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
      const M0 = E0 - e * Math.sin(E0);
      this.period = (2 * Math.PI * Math.sqrt(a * a * a / mu)) / 86400;
      const moved = Math.abs((((M0 - this.lastM) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
      if (!force && moved < Math.PI / n && frame - this.lastFrame < 45) {
        this.line.setLast(r[0], r[1], r[2]);
        return;
      }
      this.lastM = M0;
      this.lastFrame = frame;
      const b = a * Math.sqrt(1 - e * e);
      for (let k = 0; k <= n; k++) {
        const E = E0 - 2 * Math.PI + (2 * Math.PI * k) / n;
        const x = a * (Math.cos(E) - e), y = b * Math.sin(E);
        this.buf[k * 3] = x * P[0] + y * Q[0];
        this.buf[k * 3 + 1] = x * P[1] + y * Q[1];
        this.buf[k * 3 + 2] = x * P[2] + y * Q[2];
        const M = E - e * Math.sin(E);
        this.phases[k] = 1 - (M0 - M) / (2 * Math.PI);
      }
      this.buf[n * 3] = r[0]; this.buf[n * 3 + 1] = r[1]; this.buf[n * 3 + 2] = r[2];
      this.phases[n] = 1;
      this.line.set(this.buf, this.phases, n + 1);
      this.line.uniforms.uHead.value = 1;
      this.line.uniforms.uFadeSpan.value = 1;
    } else {
      // open orbit: show the branch from far in the past to far in the future
      this.period = Infinity;
      if (!force && frame - this.lastFrame < 20) {
        this.line.setLast(r[0], r[1], r[2]);
        return;
      }
      this.lastFrame = frame;
      const H0 = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2));
      const M0 = e * Math.sinh(H0) - H0;
      const aa = Math.abs(a);
      const Hmax = Math.acosh(Math.min(1e6, (1 + 3.0e10 / aa) / e)); // ~200 AU
      const span = Hmax * 2;
      const half = Math.floor(n * Math.max(0.05, Math.min(0.95, (H0 + Hmax) / span)));
      for (let k = 0; k <= n; k++) {
        const H = k <= half ? -Hmax + ((H0 + Hmax) * k) / Math.max(half, 1) : H0 + ((Hmax - H0) * (k - half)) / Math.max(n - half, 1);
        const x = aa * (e - Math.cosh(H)), y = aa * Math.sqrt(e * e - 1) * Math.sinh(H);
        this.buf[k * 3] = x * P[0] + y * Q[0];
        this.buf[k * 3 + 1] = x * P[1] + y * Q[1];
        this.buf[k * 3 + 2] = x * P[2] + y * Q[2];
        const M = e * Math.sinh(H) - H;
        this.phases[k] = 1 + (M - M0) / Math.max(Math.abs(M0) + 20, 20);
      }
      this.line.set(this.buf, this.phases, n + 1);
      this.line.uniforms.uHead.value = 1;
      this.line.uniforms.uFadeSpan.value = 1;
    }
  }
}
