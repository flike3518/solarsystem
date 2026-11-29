import * as THREE from 'three';
import { ECLIPSE_GLSL, RAY_GLSL } from './common';
import type { RingDef } from '../../data/bodies';

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position;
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
uniform float uInner;
uniform float uOuter;      // the mesh is a unit disc scaled by uOuter
uniform vec3 uRingNormal;  // world
uniform vec3 uPlanet;      // planet centre, render space
uniform mat3 uToSphere;    // render space → planet unit-sphere space
uniform float uSunIntensity;
uniform vec3 uColor;
uniform float uOpacity;
#ifdef TEXTURED
uniform sampler2D uRingTex;
#else
uniform vec3 uBands[12];   // radius, width, opacity
uniform int uBandCount;
#endif
varying vec3 vLocal;
varying vec3 vWorld;

float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159265 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

void main() {
  #include <logdepthbuf_fragment>
  float r = length(vLocal.xy) * uOuter;
  if (r < uInner || r > uOuter) discard;
  vec3 tint;
  float alpha;
  #ifdef TEXTURED
  vec4 t = texture2D(uRingTex, vec2((r - uInner) / (uOuter - uInner), 0.5));
  tint = t.rgb;
  alpha = t.a * uOpacity;
  #else
  float fw = max(fwidth(r), 1e-3);
  alpha = 0.0;
  for (int k = 0; k < 12; k++) {
    if (k >= uBandCount) break;
    vec3 b = uBands[k];
    float w = sqrt(b.y * b.y + fw * fw);
    float x = (r - b.x) / (0.5 * w);
    alpha += b.z * (b.y / w) * exp(-x * x);
  }
  alpha = clamp(alpha * uOpacity, 0.0, 1.0);
  tint = uColor;
  #endif
  if (alpha < 0.002) discard;
  vec3 L = normalize(uSunPos - vWorld);
  vec3 V = normalize(-vWorld);
  float mu0 = dot(L, uRingNormal);
  float mu = dot(V, uRingNormal);
  // planet shadow (ray toward the Sun hits the planet ellipsoid?)
  vec3 ps = uToSphere * (vWorld - uPlanet);
  vec3 ls = normalize(uToSphere * L);
  float tc = -dot(ps, ls);
  float shadow = 1.0;
  if (tc > 0.0) {
    float d = length(ps + ls * tc);
    shadow = smoothstep(0.985, 1.015, d);
  }
  float umbra;
  shadow *= sunVisibility(vWorld, umbra);
  float scat = dot(-L, V);
  float illum = abs(mu0);
  vec3 col;
  if (mu0 * mu > 0.0) {
    // lit face: optically thick particle layer → Lommel–Seeliger-like, mildly back-scattering
    float ls = 2.0 * illum / (illum + abs(mu) + 1e-4);
    col = tint * (ls * 0.85 + 0.02) * (0.7 + 2.2 * hg(-scat, -0.25));
  } else {
    // unlit face: light diffusing through the particle layer, strongly forward-scattered
    col = tint * illum * (1.0 - alpha) * 6.0 * hg(scat, 0.55) * 2.0;
  }
  col *= shadow * uSunIntensity;
  gl_FragColor = vec4(col * alpha, alpha);
}
`;

export function createRingMaterial(def: RingDef, tex: { value: THREE.Texture } | null) {
  const defines: Record<string, string> = {};
  const uniforms: Record<string, THREE.IUniform> = {
    uInner: { value: def.inner },
    uOuter: { value: def.outer },
    uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
    uPlanet: { value: new THREE.Vector3() },
    uToSphere: { value: new THREE.Matrix3() },
    uSunIntensity: { value: 1 },
    uColor: { value: new THREE.Color(...def.color) },
    uOpacity: { value: def.opacity },
    uSunPos: { value: new THREE.Vector3() },
    uSunRadius: { value: 695700 },
    uOcc: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uOccCount: { value: 0 },
  };
  if (tex) {
    defines.TEXTURED = '';
    uniforms.uRingTex = tex;
  } else {
    const bands = (def.bands ?? []).slice(0, 12).map((b) => new THREE.Vector3(b.r, b.w, b.opacity));
    while (bands.length < 12) bands.push(new THREE.Vector3());
    uniforms.uBands = { value: bands };
    uniforms.uBandCount = { value: Math.min(12, def.bands?.length ?? 0) };
  }
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    defines,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

/** Unit annulus in the XY plane (body equator), from innerFraction to 1. */
export function ringGeometry(innerFraction: number, segments = 512) {
  const g = new THREE.RingGeometry(innerFraction * 0.999, 1.0, segments, 4);
  return g;
}
