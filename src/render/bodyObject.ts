import * as THREE from 'three';
import type { BodyDef } from '../data/bodies';
import type { Vec3 } from '../core/frames';
import { TextureManager, type ManagedTexture } from './textures';
import { createCloudMaterial, createSurfaceMaterial } from './shaders/planet';
import { createAtmosphereMaterial } from './shaders/atmosphere';
import { createRingMaterial, ringGeometry } from './shaders/rings';
import { createCorona, createSunMaterial } from './shaders/sun';

/** Lat/long sphere in body-fixed axes (+Z north, +X prime meridian); v = 0 at the north pole. */
export function bodySphere(ws: number, hs: number) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= hs; j++) {
    const v = j / hs;
    const lat = Math.PI / 2 - v * Math.PI;
    for (let i = 0; i <= ws; i++) {
      const u = i / ws;
      const lon = -Math.PI + u * 2 * Math.PI;
      pos.push(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat));
      uv.push(u, v);
    }
  }
  for (let j = 0; j < hs; j++) {
    for (let i = 0; i < ws; i++) {
      const a = j * (ws + 1) + i, b = a + ws + 1;
      if (j !== 0) idx.push(a, b, a + 1);
      if (j !== hs - 1) idx.push(a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

const GEO_HI = bodySphere(512, 256);
const GEO_MID = bodySphere(192, 96);
const GEO_LO = bodySphere(64, 32);

export interface FrameContext {
  sunRender: THREE.Vector3; // Sun centre relative to camera, km
  exposure: number;
  now: number;
  time: number; // seconds of simulated time (for animated shaders)
  pixelScale: number; // pixels per radian at screen centre
  ambient: number;
}

const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();

export class BodyObject {
  readonly group = new THREE.Group();
  surface: THREE.Mesh;
  clouds?: THREE.Mesh;
  atmosphere?: THREE.Mesh;
  rings?: THREE.Mesh;
  corona?: THREE.Mesh;
  readonly maps: ManagedTexture[] = [];
  /** world position (km, double precision) */
  world: Vec3 = [0, 0, 0];
  axes: [Vec3, Vec3, Vec3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  radii: [number, number, number];
  scale = 1;
  /** projected diameter in pixels this frame */
  pixels = 0;
  distance = 1;
  render = new THREE.Vector3();
  occluders: BodyObject[] = [];
  umbraGlow = new THREE.Color(0, 0, 0);
  cloudDrift = 0;
  showVenusSurface = false;
  private venusMaps: { clouds?: ManagedTexture; surface?: ManagedTexture } = {};

  constructor(readonly def: BodyDef, tm: TextureManager) {
    const texBody = def.textureBody ?? def.id;
    this.radii = def.radii ? [...def.radii] : [def.radius, def.radius, def.polarRadius ?? def.radius];
    const color = new THREE.Color().setRGB(def.color[0], def.color[1], def.color[2], THREE.SRGBColorSpace);
    const use = (map: string, srgb = true) => {
      const m = tm.get(texBody, map, srgb);
      if (m) this.maps.push(m);
      return m;
    };
    let mat: THREE.ShaderMaterial;
    if (def.surface === 'sun') {
      const m = use('color');
      mat = createSunMaterial(m ? m.uniform : { value: tm.placeholder });
      this.corona = createCorona();
      this.group.add(this.corona);
    } else if (def.surface === 'earth' && def.textures?.day) {
      const day = use('day');
      const night = use('night');
      const normal = use('normal', false);
      mat = createSurfaceMaterial({ kind: 'earth', day: day?.uniform, night: night?.uniform, normal: normal?.uniform, color });
      if (night) {
        this.clouds = new THREE.Mesh(GEO_MID, createCloudMaterial(night.uniform, mat.uniforms));
        this.clouds.matrixAutoUpdate = false;
        this.clouds.renderOrder = 2;
        this.group.add(this.clouds);
      }
    } else {
      const m = def.textures?.color ? use('color') : null;
      let ring: { tex: { value: THREE.Texture }; inner: number; outer: number } | null = null;
      if (def.rings?.texture) {
        const rt = tm.get(texBody, def.rings.texture, true);
        if (rt) ring = { tex: rt.uniform, inner: def.rings.inner, outer: def.rings.outer };
      }
      mat = createSurfaceMaterial({ kind: def.surface, map: m?.uniform ?? null, color, ring });
      if (def.id === 'venus') {
        this.venusMaps.clouds = m ?? undefined;
        this.venusMaps.surface = tm.get(texBody, 'surface') ?? undefined;
      }
    }
    this.surface = new THREE.Mesh(GEO_MID, mat);
    this.surface.matrixAutoUpdate = false;
    this.surface.frustumCulled = false;
    this.surface.userData.body = def.id;
    this.surface.renderOrder = 1;
    this.group.add(this.surface);

    if (def.atmosphere) {
      this.atmosphere = new THREE.Mesh(GEO_MID, createAtmosphereMaterial(def.atmosphere, this.radii[0]));
      this.atmosphere.matrixAutoUpdate = false;
      this.atmosphere.frustumCulled = false;
      this.atmosphere.renderOrder = 3;
      this.group.add(this.atmosphere);
    }
    if (def.rings) {
      const rt = def.rings.texture ? tm.get(texBody, def.rings.texture, true) : null;
      this.rings = new THREE.Mesh(ringGeometry(def.rings.inner / def.rings.outer), createRingMaterial(def.rings, rt?.uniform ?? null));
      this.rings.matrixAutoUpdate = false;
      this.rings.frustumCulled = false;
      this.rings.renderOrder = 4;
      this.group.add(this.rings);
    }
    // light refracted through Earth's atmosphere into its umbra: the coppery totally-eclipsed Moon
    if (def.id === 'moon') this.umbraGlow.setRGB(0.62, 0.17, 0.05).multiplyScalar(0.16);
  }

  /** Effective radius used for picking/zoom limits (km). */
  get radius() {
    return this.radii[0] * this.scale;
  }

  setVenusSurface(on: boolean) {
    if (this.def.id !== 'venus') return;
    this.showVenusSurface = on;
    const m = on ? this.venusMaps.surface : this.venusMaps.clouds;
    const mat = this.surface.material as THREE.ShaderMaterial;
    if (m) mat.uniforms.uMap = m.uniform;
    if (this.atmosphere) this.atmosphere.visible = !on;
    mat.needsUpdate = true;
  }

  /** Pass 1: camera-relative position and projected size (all bodies before any update()). */
  prepare(camWorld: Vec3, pixelScale: number) {
    const rx = this.world[0] - camWorld[0], ry = this.world[1] - camWorld[1], rz = this.world[2] - camWorld[2];
    this.render.set(rx, ry, rz);
    this.distance = Math.max(Math.hypot(rx, ry, rz), 1e-6);
    this.pixels = (2 * this.radii[0] * this.scale * pixelScale) / this.distance;
  }

  /** Pass 2: matrices, uniforms and texture requests. */
  update(ctx: FrameContext, tm: TextureManager) {
    const [a, b, c] = this.radii.map((r) => r * this.scale);
    const rx = this.render.x, ry = this.render.y, rz = this.render.z;
    const visible = this.pixels > 0.6;
    this.group.visible = visible;
    if (!visible) return;

    const [X, Y, Z] = this.axes;
    tmpM.set(
      X[0] * a, Y[0] * b, Z[0] * c, rx,
      X[1] * a, Y[1] * b, Z[1] * c, ry,
      X[2] * a, Y[2] * b, Z[2] * c, rz,
      0, 0, 0, 1,
    );
    this.surface.matrix.copy(tmpM);
    this.surface.matrixWorld.copy(tmpM);
    this.surface.geometry = this.pixels > 700 ? GEO_HI : this.pixels > 60 ? GEO_MID : GEO_LO;

    const mat = this.surface.material as THREE.ShaderMaterial;
    const u = mat.uniforms;
    u.uRot.value.set(X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]);
    u.uRadii.value.set(a, b, c);
    // irradiance falls off as 1/r²; exposure keeps the focused body well exposed
    const rs = Math.hypot(this.world[0], this.world[1], this.world[2]) / 149597870.7;
    const irr = this.def.surface === 'sun' ? 1 : ctx.exposure / Math.max(rs * rs, 1e-4);
    if (u.uSunPos) {
      u.uSunPos.value.copy(ctx.sunRender);
      u.uSunIntensity.value = irr;
      u.uAmbient.value = ctx.ambient;
      u.uUmbraGlow.value.copy(this.umbraGlow);
      this.setOccluders(u);
    }
    if (u.uTime) u.uTime.value = ctx.time;
    if (u.uEmission) u.uEmission.value = Math.min(18, Math.max(1.15, 18 * Math.pow(25 / Math.max(this.pixels, 1), 1.1)));
    if (u.uCloudOffset) u.uCloudOffset.value = this.cloudDrift;
    if (u.uRingCenter) {
      u.uRingCenter.value.copy(this.render);
      u.uRingNormal.value.set(Z[0], Z[1], Z[2]);
      u.uRingRadii.value.set(this.def.rings!.inner * this.scale, this.def.rings!.outer * this.scale);
    }

    if (this.clouds) {
      const h = 1 + 10 / this.radii[0];
      tmpV.set(h, h, h);
      const cm = this.clouds.matrix.copy(tmpM).scale(tmpV);
      this.clouds.matrixWorld.copy(cm);
      this.clouds.geometry = this.pixels > 700 ? GEO_HI : GEO_MID;
      const cu = (this.clouds.material as THREE.ShaderMaterial).uniforms;
      cu.uRot.value.copy(u.uRot.value);
      cu.uRadii.value.copy(u.uRadii.value).multiplyScalar(h);
      cu.uSunPos.value.copy(ctx.sunRender);
      cu.uSunIntensity.value = irr;
      this.setOccluders(cu);
      this.clouds.visible = this.pixels > 4;
    }

    if (this.atmosphere) {
      const atm = this.def.atmosphere!;
      const ha = atm.height * this.scale;
      const s = (a + ha) / a;
      const am = this.atmosphere.matrix.copy(tmpM).scale(tmpV.set(s, s, ((c + ha) / c)));
      this.atmosphere.matrixWorld.copy(am);
      this.atmosphere.visible = this.pixels > 3 && !this.showVenusSurface;
      const au = (this.atmosphere.material as THREE.ShaderMaterial).uniforms;
      au.uCenter.value.copy(this.render);
      // render space → body space with oblateness removed: diag(1, a/b, a/c) · Rᵀ
      au.uToSphere.value.set(
        X[0], X[1], X[2],
        (Y[0] * a) / b, (Y[1] * a) / b, (Y[2] * a) / b,
        (Z[0] * a) / c, (Z[1] * a) / c, (Z[2] * a) / c,
      );
      au.uRadius.value = a;
      au.uTop.value = a + ha;
      au.uHR.value = atm.rayleighH * this.scale;
      au.uHM.value = atm.mieH * this.scale;
      au.uBetaR.value.set(...atm.rayleigh).multiplyScalar(1 / this.scale);
      au.uBetaM.value.set(...atm.mie).multiplyScalar(1 / this.scale);
      au.uSunPos.value.copy(ctx.sunRender);
      au.uSunIntensity.value = irr;
      this.setOccluders(au);
      const inside = this.distance < (a + ha) * 1.0005;
      const side = inside ? THREE.BackSide : THREE.FrontSide;
      const am2 = this.atmosphere.material as THREE.ShaderMaterial;
      if (am2.side !== side) { am2.side = side; am2.needsUpdate = true; }
    }

    if (this.rings) {
      const o = this.def.rings!.outer * this.scale;
      tmpM.set(
        X[0] * o, Y[0] * o, Z[0] * o, rx,
        X[1] * o, Y[1] * o, Z[1] * o, ry,
        X[2] * o, Y[2] * o, Z[2] * o, rz,
        0, 0, 0, 1,
      );
      this.rings.matrix.copy(tmpM);
      this.rings.matrixWorld.copy(tmpM);
      const ru = (this.rings.material as THREE.ShaderMaterial).uniforms;
      ru.uInner.value = this.def.rings!.inner * this.scale;
      ru.uOuter.value = o;
      ru.uRingNormal.value.set(Z[0], Z[1], Z[2]);
      ru.uPlanet.value.copy(this.render);
      ru.uToSphere.value.set(
        X[0] / a, X[1] / a, X[2] / a,
        Y[0] / b, Y[1] / b, Y[2] / b,
        Z[0] / c, Z[1] / c, Z[2] / c,
      );
      ru.uSunPos.value.copy(ctx.sunRender);
      ru.uSunIntensity.value = irr;
      this.setOccluders(ru, true);
      this.rings.visible = (2 * o * ctx.pixelScale) / this.distance > 2;
    }

    if (this.corona) {
      this.corona.position.copy(this.render);
      this.corona.updateMatrix();
      this.corona.updateMatrixWorld();
      const cu = (this.corona.material as THREE.ShaderMaterial).uniforms;
      cu.uSize.value = a * 14;
      cu.uRadius.value = a;
      cu.uTime.value = ctx.time;
      // glare grows as the Sun shrinks on screen, so it stays a dazzling point from the outer system
      cu.uGlare.value = Math.min(4, 30 / Math.max(this.pixels, 1));
      cu.uIntensity.value = Math.min(3, Math.max(0.6, 3 * Math.pow(60 / Math.max(this.pixels, 1), 0.6)));
    }

    for (const m of this.maps) tm.request(m, this.pixels, ctx.now);
  }

  private setOccluders(u: Record<string, THREE.IUniform>, includeSelf = false) {
    const list = includeSelf ? [] : this.occluders;
    let n = 0;
    for (const o of list) {
      if (n >= 4) break;
      u.uOcc.value[n].set(o.render.x, o.render.y, o.render.z, o.radii[0] * o.scale);
      n++;
    }
    u.uOccCount.value = n;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.material) (m.material as THREE.Material).dispose();
    });
  }
}
