import * as THREE from 'three';
import { ECLIPSE_GLSL, RAY_GLSL } from './common';
import type { AtmosphereDef } from '../../data/bodies';

// Single-scattering Rayleigh + Mie atmosphere, ray-marched on a shell around the body.
// The march runs in the body's "spherical" space (oblateness removed) and the result
// is composited as  inscatter + transmittance × background.
const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${ECLIPSE_GLSL}
${RAY_GLSL}
uniform vec3 uCenter;        // body centre, render space
uniform mat3 uToSphere;      // render space → body space with oblateness removed
uniform float uRadius;       // surface radius (equatorial), km
uniform float uTop;          // top of atmosphere radius, km
uniform vec3 uBetaR;
uniform vec3 uBetaM;
uniform float uHR;
uniform float uHM;
uniform float uG;
uniform float uIntensity;
uniform float uSunIntensity;
varying vec3 vWorld;

const int STEPS = 12;
const int LSTEPS = 5;

vec2 density(float h) { return vec2(exp(-h / uHR), exp(-h / uHM)); }

void main() {
  #include <logdepthbuf_fragment>
  vec3 ro = uToSphere * (-uCenter);
  vec3 rd = normalize(uToSphere * normalize(vWorld));
  vec3 sunS = uToSphere * (uSunPos - uCenter);
  vec2 ta = raySphere(ro, rd, uTop);
  if (ta.x > ta.y || ta.y < 0.0) discard;
  vec2 tp = raySphere(ro, rd, uRadius);
  float t0 = max(ta.x, 0.0);
  float t1 = ta.y;
  bool hitsGround = tp.x < tp.y && tp.x > 0.0;
  if (hitsGround) t1 = min(t1, tp.x);
  float ds = (t1 - t0) / float(STEPS);
  vec2 odView = vec2(0.0);
  vec3 sumR = vec3(0.0), sumM = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * (t0 + ds * (float(i) + 0.5));
    float r = length(p);
    vec2 dens = density(r - uRadius) * ds;
    odView += dens;
    vec3 L = normalize(sunS - p);
    vec2 tl = raySphere(p, L, uTop);
    vec2 tg = raySphere(p, L, uRadius * 0.998);
    if (tg.x < tg.y && tg.x > 0.0) continue;    // sample in the planet's shadow
    float dl = tl.y / float(LSTEPS);
    vec2 odLight = vec2(0.0);
    for (int j = 0; j < LSTEPS; j++) {
      vec3 q = p + L * (dl * (float(j) + 0.5));
      odLight += density(length(q) - uRadius) * dl;
    }
    vec3 tau = uBetaR * (odView.x + odLight.x) + uBetaM * 1.1 * (odView.y + odLight.y);
    vec3 att = exp(-tau);
    sumR += dens.x * att;
    sumM += dens.y * att;
  }
  float mu = dot(rd, normalize(sunS - ro));
  float phaseR = 3.0 / (16.0 * 3.14159265) * (1.0 + mu * mu);
  float g2 = uG * uG;
  float phaseM = 3.0 / (8.0 * 3.14159265) * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * uG * mu, 1.5));
  vec3 inscatter = (sumR * uBetaR * phaseR + sumM * uBetaM * phaseM) * 3.14159 * uIntensity * uSunIntensity;
  // occlusion of the Sun by other bodies (eclipses darken the sky too)
  float umbra;
  vec3 rdw = normalize(vWorld);
  inscatter *= sunVisibility(rdw * max(dot(uCenter, rdw), 0.0), umbra);
  vec3 trans = exp(-(uBetaR * odView.x + uBetaM * 1.1 * odView.y));
  float T = hitsGround ? dot(trans, vec3(0.333)) : 1.0;
  gl_FragColor = vec4(inscatter, T);
}
`;

export function createAtmosphereMaterial(a: AtmosphereDef, radius: number) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uCenter: { value: new THREE.Vector3() },
      uToSphere: { value: new THREE.Matrix3() },
      uRadius: { value: radius },
      uTop: { value: radius + a.height },
      uBetaR: { value: new THREE.Vector3(...a.rayleigh) },
      uBetaM: { value: new THREE.Vector3(...a.mie) },
      uHR: { value: a.rayleighH },
      uHM: { value: a.mieH },
      uG: { value: a.mieG },
      uIntensity: { value: a.intensity },
      uSunIntensity: { value: 1 },
      uSunPos: { value: new THREE.Vector3() },
      uSunRadius: { value: 695700 },
      uOcc: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
      uOccCount: { value: 0 },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.SrcAlphaFactor,
  });
}
