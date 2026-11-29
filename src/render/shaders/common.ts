// Shared GLSL snippets. All render-space coordinates are kilometres relative to the camera.

export const ECLIPSE_GLSL = /* glsl */ `
uniform vec4 uOcc[4];      // occluders: centre (render space) and radius, km
uniform int uOccCount;
uniform vec3 uSunPos;      // Sun centre, render space
uniform float uSunRadius;

float angleBetween(vec3 a, vec3 b) {
  return atan(length(cross(a, b)), dot(a, b));
}

// Fraction of a disc of angular radius r1 covered by a disc of radius r2 at separation d.
float discOverlap(float r1, float r2, float d) {
  if (d >= r1 + r2) return 0.0;
  if (d <= abs(r1 - r2)) { float rm = min(r1, r2); return (rm * rm) / (r1 * r1); }
  float r1s = r1 * r1, r2s = r2 * r2;
  float a = acos(clamp((d * d + r1s - r2s) / (2.0 * d * r1), -1.0, 1.0));
  float b = acos(clamp((d * d + r2s - r1s) / (2.0 * d * r2), -1.0, 1.0));
  float k = (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2);
  float area = r1s * a + r2s * b - 0.5 * sqrt(max(k, 0.0));
  return clamp(area / (3.14159265 * r1s), 0.0, 1.0);
}

// Visible fraction of the solar disc from point p (render space).
float sunVisibility(vec3 p, out float umbraDepth) {
  vec3 toSun = uSunPos - p;
  float ds = length(toSun);
  vec3 sdir = toSun / ds;
  float sunAng = asin(min(uSunRadius / ds, 1.0));
  float light = 1.0;
  umbraDepth = 0.0;
  for (int k = 0; k < 4; k++) {
    if (k >= uOccCount) break;
    vec3 o = uOcc[k].xyz - p;
    float dd = length(o);
    if (dot(o, sdir) <= 0.0 || dd > ds) continue;
    float occAng = asin(min(uOcc[k].w / dd, 1.0));
    float sep = angleBetween(o, sdir);
    float cov = discOverlap(sunAng, occAng, sep);
    light *= 1.0 - cov;
    umbraDepth = max(umbraDepth, cov);
  }
  return light;
}
`;

export const NOISE_GLSL = /* glsl */ `
// 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT)
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * snoise(p); p *= 2.03; a *= 0.5; }
  return s;
}
`;

/** Robust ray–sphere intersection for rays that start far from the sphere (float32-safe). */
export const RAY_GLSL = /* glsl */ `
vec2 raySphere(vec3 ro, vec3 rd, float r) {
  float tc = -dot(ro, rd);
  vec3 q = ro + rd * tc;
  float d2 = dot(q, q);
  float r2 = r * r;
  if (d2 > r2) return vec2(1e30, -1e30);
  float h = sqrt(r2 - d2);
  return vec2(tc - h, tc + h);
}
`;
