import * as THREE from 'three';
import { NOISE_GLSL } from './common';
import { SURFACE_VERT } from './planet';

// Photosphere: texture + animated granulation + limb darkening, emitted as HDR light.
const SUN_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE_GLSL}
uniform sampler2D uMap;
uniform float uTime;
uniform float uEmission;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vObj;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec3 V = normalize(-vWorld);
  float mu = clamp(dot(N, V), 0.0, 1.0);
  vec3 tex = texture2D(uMap, vUv).rgb;
  // granulation: cells ~1,000 km across evolving over minutes; supergranulation on top
  vec3 p = normalize(vObj);
  float g = snoise(p * 380.0 + vec3(0.0, 0.0, uTime * 0.0021)) * 0.5 + snoise(p * 900.0 - vec3(uTime * 0.004)) * 0.25;
  float sg = fbm(p * 28.0 + vec3(uTime * 0.00012));
  float gran = 1.0 + 0.06 * g + 0.05 * sg;
  // Eddington-like limb darkening, colour shifts redder toward the limb
  float ld = 1.0 - 0.62 * (1.0 - mu) - 0.15 * (1.0 - mu) * (1.0 - mu);
  vec3 limbTint = mix(vec3(1.0, 0.55, 0.25), vec3(1.0), smoothstep(0.0, 0.7, mu));
  vec3 base = mix(vec3(1.0, 0.93, 0.82), tex * 1.25, 0.55);
  vec3 col = base * limbTint * ld * gran * uEmission;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSunMaterial(map: { value: THREE.Texture }) {
  return new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERT,
    fragmentShader: SUN_FRAG,
    uniforms: {
      uMap: map,
      uTime: { value: 0 },
      uEmission: { value: 18 },
      uRot: { value: new THREE.Matrix3() },
      uRadii: { value: new THREE.Vector3(1, 1, 1) },
    },
  });
}

// Corona + glare billboard (camera-facing quad centred on the Sun).
const CORONA_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uSize;
varying vec2 vP;
void main() {
  vP = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

const CORONA_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE_GLSL}
uniform float uSize;       // half-size of the quad in km
uniform float uRadius;     // solar radius km
uniform float uTime;
uniform float uIntensity;
uniform float uGlare;      // screen-space glare when the Sun is small
varying vec2 vP;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vP) * uSize / uRadius;   // in solar radii
  if (r < 0.98) discard;
  float ang = atan(vP.y, vP.x);
  float streamers = 0.55 + 0.45 * (0.5 + 0.5 * snoise(vec3(cos(ang) * 2.2, sin(ang) * 2.2, uTime * 0.00002)));
  streamers *= 0.75 + 0.25 * snoise(vec3(cos(ang) * 9.0, sin(ang) * 9.0, 1.7));
  float k = r - 1.0;
  float corona = (0.9 * pow(max(r, 1.0), -7.0) + 0.12 * pow(max(r, 1.0), -2.6) * streamers) * smoothstep(0.98, 1.02, r);
  float glare = uGlare * exp(-k * 0.35) * 0.06 + uGlare * 0.25 / (1.0 + k * k * 0.8);
  vec3 col = vec3(1.0, 0.92, 0.8) * corona * uIntensity + vec3(1.0, 0.9, 0.75) * glare;
  float edge = 1.0 - smoothstep(0.8, 1.0, length(vP));
  gl_FragColor = vec4(col * edge, 1.0);
}
`;

export function createCorona() {
  const mat = new THREE.ShaderMaterial({
    vertexShader: CORONA_VERT,
    fragmentShader: CORONA_FRAG,
    uniforms: {
      uSize: { value: 695700 * 12 },
      uRadius: { value: 695700 },
      uTime: { value: 0 },
      uIntensity: { value: 3 },
      uGlare: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const geo = new THREE.PlaneGeometry(2, 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}
