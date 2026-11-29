import * as THREE from 'three';
import { ECLIPSE_GLSL } from './common';

export const SURFACE_VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform mat3 uRot;      // body-fixed → world rotation
uniform vec3 uRadii;    // semi-axes (km)
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vObj;
void main() {
  vUv = uv;
  vObj = position;                      // unit sphere, body-fixed
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(uRot * (position / uRadii));
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}
`;

export const SURFACE_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${ECLIPSE_GLSL}
uniform mat3 uRot;
uniform vec3 uRadii;
uniform float uSunIntensity;
uniform float uAmbient;
uniform vec3 uColor;
uniform vec3 uUmbraGlow;
#ifdef HAS_MAP
uniform sampler2D uMap;
#endif
#ifdef EARTH
uniform sampler2D uDay;     // rgb: colour, a: ocean mask
uniform sampler2D uNight;   // rgb: city lights, a: clouds
uniform sampler2D uNormalMap;
uniform float uCloudOffset;
uniform float uNightIntensity;
#endif
#ifdef RING_SHADOW
uniform sampler2D uRingTex;
uniform vec3 uRingCenter;
uniform vec3 uRingNormal;
uniform vec2 uRingRadii;
float ringShadow(vec3 p, vec3 L) {
  float denom = dot(L, uRingNormal);
  if (abs(denom) < 1e-5) return 1.0;
  float t = dot(uRingCenter - p, uRingNormal) / denom;
  if (t <= 0.0) return 1.0;
  float r = length(p + L * t - uRingCenter);
  float x = (r - uRingRadii.x) / (uRingRadii.y - uRingRadii.x);
  if (x < 0.0 || x > 1.0) return 1.0;
  return 1.0 - 0.92 * texture2D(uRingTex, vec2(x, 0.5)).a;
}
#endif
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vObj;

void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec3 L = normalize(uSunPos - vWorld);
  vec3 V = normalize(-vWorld);
  float umbra;
  float vis = sunVisibility(vWorld, umbra);
  #ifdef RING_SHADOW
  vis *= ringShadow(vWorld, L);
  #endif
  vec2 uv = vUv;
  vec3 albedo = uColor;
  #ifdef HAS_MAP
  albedo = texture2D(uMap, uv).rgb;
  #endif

  float mu0 = dot(N, L);
  float mu = max(dot(N, V), 1e-3);
  vec3 col;

  #ifdef EARTH
  vec4 day = texture2D(uDay, uv);
  float ocean = day.a;
  albedo = day.rgb;
  // tangent frame on the body-fixed sphere for the normal map
  vec3 p = normalize(vObj);
  vec3 eastB = normalize(vec3(-p.y, p.x, 0.0) + vec3(1e-6, 0.0, 0.0));
  vec3 northB = cross(p, eastB);
  vec3 east = normalize(uRot * eastB), north = normalize(uRot * northB);
  vec3 nm = texture2D(uNormalMap, uv).xyz * 2.0 - 1.0;
  vec3 Nn = normalize(east * nm.x * 1.2 + north * nm.y * 1.2 + N * nm.z);
  vec3 Ns = normalize(mix(Nn, N, ocean));
  float mu0s = dot(Ns, L);
  // cloud shadow: sample the cloud layer where the sun ray crosses it (~10 km up)
  float cl = mu0 > 0.0 ? 1.0 : 0.0;
  float lat = asin(clamp(p.z, -1.0, 1.0));
  float le = dot(L, east), ln = dot(L, north);
  vec2 cuv = uv + vec2(uCloudOffset, 0.0);
  float h = 10.0 / max(mu0, 0.08);
  vec2 suv = cuv + vec2(le * h / (6.2831853 * uRadii.x * max(cos(lat), 0.05)), -ln * h / (3.14159265 * uRadii.x));
  float cloudShadow = 1.0 - 0.55 * texture2D(uNight, suv).a * cl;
  float cloudHere = texture2D(uNight, cuv).a;
  // diffuse land/ocean
  vec3 diffuse = albedo * max(mu0s, 0.0);
  // sun glint on water (Blinn–Phong with Schlick Fresnel)
  vec3 H = normalize(L + V);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float spec = ocean * pow(max(dot(N, H), 0.0), 180.0) * fres * 6.0 * step(0.0, mu0);
  col = (diffuse + vec3(1.0, 0.95, 0.85) * spec * (1.0 - cloudHere)) * cloudShadow * vis * uSunIntensity;
  // city lights on the night side, dimmed by clouds
  float night = smoothstep(0.08, -0.18, mu0);
  col += texture2D(uNight, uv).rgb * vec3(1.0, 0.85, 0.6) * night * (1.0 - 0.85 * cloudHere) * uNightIntensity;
  #elif defined(GAS)
  // Minnaert limb darkening
  float k = 0.86;
  float lit = mu0 > 0.0 ? pow(mu0, k) * pow(mu, k - 1.0) : 0.0;
  col = albedo * lit * vis * uSunIntensity;
  #elif defined(SUN)
  col = albedo;
  #else
  // airless / icy: blend Lambert with Lommel–Seeliger (flat-looking regolith limb)
  float lambert = max(mu0, 0.0);
  float ls = mu0 > 0.0 ? 2.0 * mu0 / (mu0 + mu) : 0.0;
  #ifdef ICY
  float w = 0.35;
  #else
  float w = 0.65;
  #endif
  float lit = mix(lambert, ls * 0.5, w);
  #ifdef TITAN
  albedo = mix(vec3(0.82, 0.55, 0.24), albedo * vec3(1.0, 0.72, 0.42), 0.18);
  lit = max(mu0, 0.0);
  #endif
  #ifdef VENUS
  lit = mix(lambert, ls * 0.5, 0.25);
  #endif
  col = albedo * lit * vis * uSunIntensity;
  #endif

  // light refracted through a planetary atmosphere into its umbra (red eclipsed Moon)
  col += albedo * uUmbraGlow * umbra * max(mu0, 0.0) * uSunIntensity;
  col += albedo * uAmbient;
  gl_FragColor = vec4(col, 1.0);
}
`;

export const CLOUD_FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
${ECLIPSE_GLSL}
uniform sampler2D uNight;
uniform float uCloudOffset;
uniform float uSunIntensity;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vN;
varying vec3 vObj;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN);
  vec3 L = normalize(uSunPos - vWorld);
  float umbra;
  float vis = sunVisibility(vWorld, umbra);
  float a = texture2D(uNight, vUv + vec2(uCloudOffset, 0.0)).a;
  float mu0 = dot(N, L);
  float lit = smoothstep(-0.05, 0.25, mu0) * max(mu0, 0.0) * 0.9 + smoothstep(-0.1, 0.1, mu0) * 0.04;
  vec3 col = vec3(1.0) * lit * vis * uSunIntensity;
  gl_FragColor = vec4(col * a, a * 0.97);
}
`;

export interface SurfaceOptions {
  kind: 'rocky' | 'icy' | 'gas' | 'earth' | 'sun' | 'venus' | 'titan';
  map?: { value: THREE.Texture } | null;
  day?: { value: THREE.Texture } | null;
  night?: { value: THREE.Texture } | null;
  normal?: { value: THREE.Texture } | null;
  ring?: { tex: { value: THREE.Texture }; inner: number; outer: number } | null;
  color: THREE.Color;
}

export function surfaceUniforms() {
  return {
    uRot: { value: new THREE.Matrix3() },
    uRadii: { value: new THREE.Vector3(1, 1, 1) },
    uSunPos: { value: new THREE.Vector3() },
    uSunRadius: { value: 695700 },
    uSunIntensity: { value: 1 },
    uAmbient: { value: 0.0 },
    uOcc: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] },
    uOccCount: { value: 0 },
    uColor: { value: new THREE.Color(0.5, 0.5, 0.5) },
    uUmbraGlow: { value: new THREE.Color(0, 0, 0) },
  };
}

export function createSurfaceMaterial(o: SurfaceOptions) {
  const defines: Record<string, string> = {};
  const uniforms: Record<string, THREE.IUniform> = surfaceUniforms();
  uniforms.uColor.value = o.color.clone();
  if (o.kind === 'earth' && o.day && o.night && o.normal) {
    defines.EARTH = '';
    uniforms.uDay = o.day;
    uniforms.uNight = o.night;
    uniforms.uNormalMap = o.normal;
    uniforms.uCloudOffset = { value: 0 };
    uniforms.uNightIntensity = { value: 1.4 };
  } else if (o.map) {
    defines.HAS_MAP = '';
    uniforms.uMap = o.map;
  }
  if (o.kind === 'gas') defines.GAS = '';
  if (o.kind === 'icy') defines.ICY = '';
  if (o.kind === 'titan') defines.TITAN = '';
  if (o.kind === 'venus') defines.VENUS = '';
  if (o.ring) {
    defines.RING_SHADOW = '';
    uniforms.uRingTex = o.ring.tex;
    uniforms.uRingCenter = { value: new THREE.Vector3() };
    uniforms.uRingNormal = { value: new THREE.Vector3(0, 1, 0) };
    uniforms.uRingRadii = { value: new THREE.Vector2(o.ring.inner, o.ring.outer) };
  }
  return new THREE.ShaderMaterial({ vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG, uniforms, defines });
}

export function createCloudMaterial(night: { value: THREE.Texture }, shared: Record<string, THREE.IUniform>) {
  const uniforms = { ...surfaceUniforms(), uNight: night, uCloudOffset: shared.uCloudOffset };
  return new THREE.ShaderMaterial({
    vertexShader: SURFACE_VERT,
    fragmentShader: CLOUD_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}
