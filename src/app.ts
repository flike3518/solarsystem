// The simulation: owns the renderer, scene, ephemeris, bodies and per-frame update.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { AU_KM, GM_SUN, J2000 } from './core/constants';
import { type Vec3 } from './core/frames';
import { Clock } from './core/clock';
import { Ephemeris, makeTime, type NotableRecord, type SimTime } from './ephemeris/ephemeris';
import { Spacecraft, segmentPolyline, type MissionMeta, type Segment } from './ephemeris/spacecraft';
import { BODIES, type BodyDef } from './data/bodies';
import { TextureManager, type Quality } from './render/textures';
import { BodyObject, type FrameContext } from './render/bodyObject';
import { OrbitTrail, TrailLine } from './render/trails';
import { Sky } from './render/sky';
import { SmallBodyLayer } from './render/smallBodies';
import { CometTail } from './render/comets';
import { Labels, type LabelInput } from './render/labels';
import { CameraController, type FocusTarget } from './camera/controls';

export interface Settings {
  orbits: boolean;
  labels: boolean;
  moons: boolean;
  asteroids: boolean;
  fullCatalog: boolean;
  comets: boolean;
  spacecraft: boolean;
  constellations: boolean;
  grid: 'off' | 'ecliptic' | 'equatorial';
  milkyWay: number;
  starBrightness: number;
  bloom: boolean;
  quality: Quality;
  sizeScale: number;
  ambient: number;
  venusSurface: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  orbits: true, labels: true, moons: true, asteroids: true, fullCatalog: false, comets: true, spacecraft: true,
  constellations: false, grid: 'off', milkyWay: 0.55, starBrightness: 1, bloom: true, quality: 'ultra', sizeScale: 1, ambient: 0.004,
  venusSurface: false,
};

const ORBIT_COLORS: Record<string, string> = {
  mercury: '#a69a8a', venus: '#d8b46a', earth: '#5aa0ff', mars: '#d8643e', jupiter: '#d8a878', saturn: '#e0c890', uranus: '#8fd8e0', neptune: '#5f7cff',
  pluto: '#b8a088',
};

export interface Entity {
  id: string;
  name: string;
  kind: string;
  def?: BodyDef;
  obj?: BodyObject;
  craft?: Spacecraft;
  parent: string | null;
  world: Vec3;
  vel?: Vec3;
}

export class App {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly tm: TextureManager;
  readonly eph = new Ephemeris();
  readonly clock = new Clock();
  readonly controls: CameraController;
  readonly labels: Labels;
  readonly sky: Sky;
  readonly asteroids = new SmallBodyLayer(1);
  readonly cometPoints = new SmallBodyLayer(0.7);
  settings: Settings;
  bodies: BodyObject[] = [];
  bodyMap = new Map<string, BodyObject>();
  entities = new Map<string, Entity>();
  spacecraft: Spacecraft[] = [];
  private trails = new Map<string, { trail: OrbitTrail; lastTT: number; parent: string; mu: number }>();
  private craftLines = new Map<string, { base: TrailLine; fine: TrailLine | null; fineSeg: Segment | null }>();
  private tails = new Map<string, CometTail>();
  private impostors: THREE.Points;
  private craftMarkers: THREE.Points;
  time: SimTime;
  selected: string | null = 'earth';
  exposure = 1;
  private frame = 0;
  private lastNow = performance.now();
  private width = 1;
  private height = 1;
  private pixelScale = 1;
  fps = 60;
  onFrame?: () => void;
  onSelect?: (id: string | null) => void;
  readonly base: string;
  ready = false;

  constructor(readonly container: HTMLElement, labelsRoot: HTMLElement, settings: Settings) {
    this.settings = settings;
    this.base = import.meta.env.BASE_URL;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance', alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    container.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(45, 1, 1e-5, 1e13);
    this.scene.matrixWorldAutoUpdate = false;

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.6, 1.6);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.tm = new TextureManager(this.renderer, this.base, settings.quality);
    this.sky = new Sky(this.tm);
    this.scene.add(this.sky.group);
    this.labels = new Labels(labelsRoot);
    this.time = makeTime(this.clock.ut);

    const sunTarget: FocusTarget = { id: 'sun', position: () => [0, 0, 0], radius: 695700 };
    this.controls = new CameraController(this.camera, this.renderer.domElement, sunTarget);

    this.impostors = new THREE.Points(new THREE.BufferGeometry(), impostorMaterial());
    this.impostors.frustumCulled = false;
    this.impostors.renderOrder = 9;
    this.impostors.matrixAutoUpdate = false;
    this.craftMarkers = new THREE.Points(new THREE.BufferGeometry(), impostorMaterial(true));
    this.craftMarkers.frustumCulled = false;
    this.craftMarkers.renderOrder = 10;
    this.craftMarkers.matrixAutoUpdate = false;
    this.scene.add(this.impostors, this.craftMarkers, this.asteroids.points, this.cometPoints.points);
    this.clock.onJump = () => this.forceTrails();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  async init(progress: (p: number, msg: string) => void) {
    progress(0.02, 'Loading catalogues');
    await this.tm.init();
    const [notable] = await Promise.all([
      fetch(`${this.base}data/notable.json`).then((r) => r.json() as Promise<NotableRecord[]>),
      this.sky.load(this.base),
    ]);
    this.eph.setNotable(notable);
    progress(0.15, 'Building the Solar System');
    for (const def of BODIES) {
      if (def.orbit.type === 'kepler' && !this.eph.keplerElements(def.orbit.ref)) continue;
      const obj = new BodyObject(def, this.tm);
      this.bodies.push(obj);
      this.bodyMap.set(def.id, obj);
      this.scene.add(obj.group);
      this.entities.set(def.id, { id: def.id, name: def.name, kind: def.kind, def, obj, parent: def.parent, world: obj.world });
    }
    this.setupOccluders();
    this.setupTrails();
    for (const b of this.bodies) {
      if (b.def.kind === 'comet') {
        const tail = new CometTail(Math.random() * 100, Math.max(0.35, Math.min(2.5, Math.sqrt(b.def.radius / 4))));
        this.tails.set(b.def.id, tail);
        this.scene.add(tail.group);
      }
    }
    this.tm.onProgress = (l, t) => progress(0.15 + 0.75 * (l / t), `Streaming textures ${l}/${t}`);
    const [ast, com] = await Promise.all([
      fetch(`${this.base}data/asteroids-core.bin`).then((r) => r.arrayBuffer()),
      fetch(`${this.base}data/comets.bin`).then((r) => r.arrayBuffer()),
    ]);
    this.asteroids.add(ast);
    this.cometPoints.add(com);
    // spacecraft metadata now, trajectories in the background
    const idx = await fetch(`${this.base}data/spacecraft/index.json`).then((r) => r.json());
    for (const m of idx.missions as MissionMeta[]) {
      const sc = new Spacecraft(m);
      this.spacecraft.push(sc);
      this.entities.set(`sc-${m.id}`, { id: `sc-${m.id}`, name: m.name, kind: 'spacecraft', craft: sc, parent: null, world: [0, 0, 0] });
      sc.load(this.base).then(() => this.setupCraftLine(sc));
    }
    this.applySettings();
    // wait until the base texture tier of every body is in
    await new Promise<void>((resolve) => {
      const check = () => {
        this.tm.update(performance.now());
        if (this.tm.pendingInitial <= 0) resolve(); else requestAnimationFrame(check);
      };
      check();
    });
    progress(1, 'Ready');
    this.ready = true;
  }

  // ------------------------------------------------------------------ setup
  private setupOccluders() {
    const get = (id: string) => this.bodyMap.get(id);
    for (const b of this.bodies) {
      const occ: BodyObject[] = [];
      if (b.def.parent && b.def.parent !== 'sun') {
        const p = get(b.def.parent);
        if (p) occ.push(p);
        // the largest siblings
        const sib = this.bodies.filter((o) => o.def.parent === b.def.parent && o !== b).sort((x, y) => y.def.radius - x.def.radius).slice(0, 3);
        occ.push(...sib);
      } else {
        occ.push(...this.bodies.filter((o) => o.def.parent === b.def.id).sort((x, y) => y.def.radius - x.def.radius).slice(0, 4));
      }
      b.occluders = occ.slice(0, 4);
    }
  }

  private setupTrails() {
    for (const b of this.bodies) {
      const d = b.def;
      if (!d.parent) continue;
      const parent = this.bodyMap.get(d.parent);
      if (!parent) continue;
      const color = ORBIT_COLORS[d.id] ?? (d.kind === 'moon' ? '#7f9cc0' : d.kind === 'comet' ? '#5fd6ff' : d.kind === 'dwarf' ? '#c8a878' : '#9a9aa8');
      const n = d.kind === 'comet' ? 720 : d.kind === 'moon' ? 360 : 540;
      const trail = new OrbitTrail(n, color, d.kind === 'planet' ? 1.6 : 1.2);
      if (d.kind === 'moon') trail.line.uniforms.uMinAlpha.value = 0.05;
      const mu = (parent.def.gm ?? GM_SUN) + (d.gm ?? 0);
      this.trails.set(d.id, { trail, lastTT: NaN, parent: d.parent, mu });
      this.scene.add(trail.line.mesh);
    }
  }

  private setupCraftLine(sc: Spacecraft) {
    const base = sc.base;
    const color = new THREE.Color(sc.meta.color);
    const { pts, ph, n } = segmentPolyline(base);
    const line = new TrailLine(n, color, 1.3);
    line.set(pts, ph, n);
    line.uniforms.uFadeSpan.value = 365.25 * 6;
    line.uniforms.uMinAlpha.value = 0.22;
    line.uniforms.uFuture.value = 0.12;
    this.scene.add(line.mesh);
    this.craftLines.set(sc.meta.id, { base: line, fine: null, fineSeg: null });
  }

  forceTrails() {
    for (const t of this.trails.values()) t.lastTT = NaN;
  }

  // ------------------------------------------------------------------ settings
  applySettings() {
    const s = this.settings;
    this.sky.constellations.visible = s.constellations;
    this.sky.eclipticGrid.visible = s.grid === 'ecliptic';
    this.sky.equatorGrid.visible = s.grid === 'equatorial';
    this.sky.milkyWayBrightness = s.milkyWay;
    this.sky.starBrightness = s.starBrightness;
    this.bloom.enabled = s.bloom;
    this.tm.quality = s.quality;
    this.asteroids.points.visible = s.asteroids;
    this.cometPoints.points.visible = s.comets;
    this.bodyMap.get('venus')?.setVenusSurface(s.venusSurface);
    if (s.fullCatalog && !this.fullLoaded) this.loadFullCatalog();
    this.forceTrails();
  }

  private fullLoaded = false;
  fullProgress = 0;
  async loadFullCatalog() {
    this.fullLoaded = true;
    for (let k = 0; k < 4; k++) {
      const buf = await fetch(`${this.base}data/asteroids-full-${k}.bin`).then((r) => r.arrayBuffer());
      this.asteroids.add(buf);
      this.fullProgress = (k + 1) / 4;
    }
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pixelScale = h / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    const pr = this.renderer.getPixelRatio();
    this.sky.setPixelRatio(pr);
    TrailLine.resolution.value.set(w * pr, h * pr);
  }

  // ------------------------------------------------------------------ queries
  focusTarget(id: string): FocusTarget | null {
    const e = this.entities.get(id);
    if (!e) return null;
    if (e.obj) {
      const o = e.obj;
      return { id, position: () => o.world, radius: o.radius };
    }
    if (e.craft) return { id, position: () => e.world, radius: 0.01 };
    return null;
  }

  focus(id: string, opts: Parameters<CameraController['focus']>[1] = {}) {
    const t = this.focusTarget(id);
    if (!t) return;
    const e = this.entities.get(id)!;
    let distance = opts.distance;
    if (distance == null) {
      if (e.craft) distance = 5000;
      else if (e.def?.kind === 'star') distance = t.radius * 9;
      else if (e.def?.rings && e.def.rings.texture) distance = e.def.rings.outer * 3.4;
      else distance = Math.max(t.radius * 4, 0.02);
    }
    if (opts.az == null || opts.el == null) {
      const nice = this.niceAngles(id);
      if (nice) opts = { ...opts, az: opts.az ?? nice.az, el: opts.el ?? nice.el };
    }
    this.controls.focus(t, { ...opts, distance });
    this.selected = id;
    this.labels.setSelected(id);
    this.onSelect?.(id);
  }

  /** A flattering view: sunlit three-quarter phase, a little above the body's equator / ring plane. */
  niceAngles(id: string): { az: number; el: number } | null {
    const e = this.entities.get(id);
    if (!e || id === 'sun') return null;
    const w = e.world;
    const L = Math.hypot(w[0], w[1], w[2]);
    if (L < 1) return null;
    const toSun: Vec3 = [-w[0] / L, -w[1] / L, -w[2] / L];
    // swing 40° off the Sun line (three-quarter phase), around world up
    const a = 0.7, ca = Math.cos(a), sa = Math.sin(a);
    let d: Vec3 = [toSun[0] * ca + toSun[2] * sa, toSun[1], -toSun[0] * sa + toSun[2] * ca];
    const pole = e.obj?.axes[2];
    if (pole) {
      // sit on the sunlit side of the equator / ring plane, ~20° above it
      const sinSun = toSun[0] * pole[0] + toSun[1] * pole[1] + toSun[2] * pole[2];
      const sunSide = Math.sign(sinSun) || 1;
      // at least 20° above the plane, more when the Sun itself is high (e.g. Uranus near solstice)
      const elev = Math.min(1.2, Math.max(0.36, Math.abs(Math.asin(Math.max(-1, Math.min(1, sinSun)))) - 0.1));
      const k = d[0] * pole[0] + d[1] * pole[1] + d[2] * pole[2];
      d = [d[0] - pole[0] * k, d[1] - pole[1] * k, d[2] - pole[2] * k];
      const n = Math.hypot(d[0], d[1], d[2]) || 1;
      const se = Math.sin(elev), ce = Math.cos(elev);
      d = [(d[0] / n) * ce + pole[0] * se * sunSide, (d[1] / n) * ce + pole[1] * se * sunSide, (d[2] / n) * ce + pole[2] * se * sunSide];
    }
    const el = Math.asin(Math.max(-1, Math.min(1, d[1])));
    return { az: Math.atan2(d[0], d[2]), el: Math.max(-1.45, Math.min(1.45, el)) };
  }

  worldOf(id: string): Vec3 | null {
    return this.entities.get(id)?.world ?? null;
  }

  // ------------------------------------------------------------------ frame
  private computePositions() {
    const t = this.time;
    const s = this.settings.sizeScale;
    for (const b of this.bodies) {
      const d = b.def;
      b.scale = d.kind === 'star' ? 1 + (s - 1) * 0.08 : s;
      if (!d.parent) { b.world = [0, 0, 0]; continue; }
      const p = this.bodyMap.get(d.parent)!;
      const rel = this.eph.relPosition(d, t);
      const k = d.kind === 'moon' ? s : 1;
      let w: Vec3 = [p.world[0] + rel[0] * k, p.world[1] + rel[1] * k, p.world[2] + rel[2] * k];
      if (d.id === 'pluto') {
        const off = this.eph.plutoCenterOffset(t);
        w = [w[0] + off[0], w[1] + off[1], w[2] + off[2]];
      }
      b.world = w;
      b.axes = this.eph.orientation(d, t);
      const e = this.entities.get(d.id);
      if (e) e.world = w;
    }
    this.bodyMap.get('sun')!.axes = this.eph.orientation(this.bodyMap.get('sun')!.def, t);
    // spacecraft
    const jd = t.tt + J2000;
    for (const sc of this.spacecraft) {
      const e = this.entities.get(`sc-${sc.meta.id}`)!;
      const st = sc.stateAt(jd);
      if (!st) { e.vel = undefined; continue; }
      const c = st.center === 'sun' ? [0, 0, 0] : this.bodyMap.get(st.center)?.world ?? [0, 0, 0];
      const k = st.center === 'sun' ? 1 : s;
      e.world = [c[0] + st.pos[0] * k, c[1] + st.pos[1] * k, c[2] + st.pos[2] * k];
      e.vel = st.vel;
    }
  }

  /** Relative state of a body to its parent via a symmetric finite difference. */
  private relState(d: BodyDef, period: number): { r: Vec3; v: Vec3 } {
    const h = Math.min(1, Math.max(2e-4, (isFinite(period) ? period : 365) * 2e-4));
    const t = this.time;
    const r = this.eph.relPosition(d, t);
    const a = this.eph.relPosition(d, makeTime(t.ut - h));
    const b = this.eph.relPosition(d, makeTime(t.ut + h));
    const v: Vec3 = [(b[0] - a[0]) / (2 * h * 86400), (b[1] - a[1]) / (2 * h * 86400), (b[2] - a[2]) / (2 * h * 86400)];
    return { r, v };
  }

  private updateTrails() {
    const s = this.settings;
    const tt = this.time.tt;
    let budget = 10;
    const stale: { id: string; score: number }[] = [];
    for (const [id, tr] of this.trails) {
      const b = this.bodyMap.get(id)!;
      const p = this.bodyMap.get(tr.parent)!;
      const d = b.def;
      let show = s.orbits;
      if (d.kind === 'moon') show &&= s.moons;
      if (d.kind === 'comet') show &&= s.comets;
      // only draw an orbit when it is a sensible size on screen
      const relDist = Math.hypot(b.world[0] - p.world[0], b.world[1] - p.world[1], b.world[2] - p.world[2]);
      const orbitPx = (2 * relDist * this.pixelScale) / Math.max(p.distance, 1);
      show &&= orbitPx > (d.kind === 'planet' ? 6 : 24);
      const systemView = this.controls.distance > 4e7;
      const picked = this.selected === id || this.controls.target.id === id;
      if (d.kind === 'asteroid' || d.kind === 'comet') show &&= picked;
      else if (d.kind === 'dwarf' && d.id !== 'pluto') show &&= picked || (systemView && orbitPx < 4e5);
      // fade the focused body's own orbit when close to it
      let op = 1;
      if (this.controls.target.id === id) op = Math.min(1, Math.max(0, (b.distance / b.radius - 15) / 60));
      if (d.kind === 'moon') op *= Math.min(1, Math.max(0, (orbitPx - 24) / 80));
      // in close-ups, heliocentric orbits become faint lines across the sky
      if (d.parent === 'sun' && this.controls.target.id !== id) op *= Math.min(1, Math.max(0.28, Math.log10(this.controls.distance / 2e5) / 3));
      if (this.selected === id) op = Math.max(op, 0.3);
      tr.trail.line.mesh.visible = show && op > 0.01;
      tr.trail.line.uniforms.uOpacity.value = op * (d.kind === 'moon' ? 0.75 : 0.9);
      const k = d.kind === 'moon' ? s.sizeScale : 1;
      tr.trail.line.place(p.render.x, p.render.y, p.render.z, k);
      if (!tr.trail.line.mesh.visible) continue;
      const period = tr.trail.period;
      const age = isNaN(tr.lastTT) ? Infinity : Math.abs(tt - tr.lastTT) / (isFinite(period) ? period : 3650);
      if (age > 1 / 500) stale.push({ id, score: age });
      else {
        const rel = this.eph.relPosition(d, this.time);
        tr.trail.line.setLast(rel[0], rel[1], rel[2]);
      }
    }
    stale.sort((a, b) => b.score - a.score);
    for (const { id } of stale) {
      const tr = this.trails.get(id)!;
      const b = this.bodyMap.get(id)!;
      if (budget-- <= 0) {
        const rel = this.eph.relPosition(b.def, this.time);
        tr.trail.line.setLast(rel[0], rel[1], rel[2]);
        continue;
      }
      const { r, v } = this.relState(b.def, tr.trail.period);
      tr.trail.update(r, v, tr.mu, this.frame, true);
      tr.lastTT = tt;
    }
  }

  private updateCraft(camWorld: Vec3) {
    const s = this.settings;
    const jd = this.time.tt + J2000;
    const pos: number[] = [], col: number[] = [], size: number[] = [];
    for (const sc of this.spacecraft) {
      const lines = this.craftLines.get(sc.meta.id);
      const e = this.entities.get(`sc-${sc.meta.id}`)!;
      const active = !!e.vel;
      if (lines) {
        const baseCenter = sc.base.center === 'sun' ? [0, 0, 0] : this.bodyMap.get(sc.base.center)?.world ?? [0, 0, 0];
        lines.base.place(baseCenter[0] - camWorld[0], baseCenter[1] - camWorld[1], baseCenter[2] - camWorld[2]);
        lines.base.uniforms.uHead.value = jd - J2000;
        const sel = this.selected === e.id || this.controls.target.id === e.id;
        // other missions' paths only in system-scale views, so close-ups stay uncluttered
        const systemView = this.controls.distance > 4e7;
        // during a body-centred phase seen up close, the coarse heliocentric path is just clutter
        const inTour = !!(sc.segmentAt(jd) && sc.segmentAt(jd) !== sc.base) && this.controls.distance < 2e8;
        lines.base.mesh.visible = s.spacecraft && !inTour && (sel || (s.orbits && active && systemView));
        lines.base.uniforms.uOpacity.value = sel ? 1 : 0.5;
        lines.base.uniforms.uWidth.value = sel ? 1.6 : 1.1;
        // selected: the whole mission stays visible; others: only the last two years, fading
        lines.base.uniforms.uFadeSpan.value = sel ? 365.25 * 8 : 730;
        lines.base.uniforms.uMinAlpha.value = sel ? 0.25 : 0.0;
        lines.base.uniforms.uFuture.value = sel ? 0.2 : 0.0;
        // body-centred segment for the current encounter / orbital tour
        const seg = sc.segmentAt(jd);
        const fineSeg = seg && seg !== sc.base ? seg : null;
        if (fineSeg !== lines.fineSeg) {
          if (lines.fine) { this.scene.remove(lines.fine.mesh); lines.fine.material.dispose(); }
          lines.fine = null;
          if (fineSeg) {
            const { pts, ph, n } = segmentPolyline(fineSeg, 60000);
            lines.fine = new TrailLine(n, new THREE.Color(sc.meta.color), 1.3);
            lines.fine.set(pts, ph, n);
            // flybys: show the whole pass; orbital tours: only the last few weeks and the next few days
            const tour = fineSeg.stop - fineSeg.start > 60;
            lines.fine.uniforms.uFadeSpan.value = tour ? 30 : (fineSeg.stop - fineSeg.start) * 0.5 + 1;
            lines.fine.uniforms.uMinAlpha.value = tour ? 0 : 0.15;
            lines.fine.uniforms.uFuture.value = tour ? 0.14 : 0.18;
            lines.fine.uniforms.uFutureSpan.value = tour ? 6 : 1e9;
            this.scene.add(lines.fine.mesh);
          }
          lines.fineSeg = fineSeg;
        }
        if (lines.fine && fineSeg) {
          const c = this.bodyMap.get(fineSeg.center);
          if (c) lines.fine.place(c.render.x, c.render.y, c.render.z, s.sizeScale);
          lines.fine.uniforms.uHead.value = jd - J2000;
          const nearCentre = this.controls.target.id === fineSeg.center;
          lines.fine.mesh.visible = s.spacecraft && (sel || (s.orbits && nearCentre));
          lines.fine.uniforms.uOpacity.value = sel ? 1 : 0.7;
        }
      }
      if (active && s.spacecraft) {
        pos.push(e.world[0] - camWorld[0], e.world[1] - camWorld[1], e.world[2] - camWorld[2]);
        const c = new THREE.Color(sc.meta.color);
        col.push(c.r, c.g, c.b);
        size.push(this.selected === e.id ? 11 : 8);
      }
    }
    setPoints(this.craftMarkers, pos, col, size);
  }

  private updateImpostors() {
    const pos: number[] = [], col: number[] = [], size: number[] = [];
    const earth = this.bodyMap.get('earth')!;
    void earth;
    for (const b of this.bodies) {
      const d = b.def;
      if (d.kind === 'star') continue;
      if (b.pixels > 3) continue;
      if (d.kind === 'moon' && !this.settings.moons) continue;
      if (d.kind === 'comet' && !this.settings.comets) continue;
      // hide moons that sit inside their planet's glare on screen
      if (d.parent && d.parent !== 'sun') {
        const p = this.bodyMap.get(d.parent)!;
        const sep = Math.hypot(b.render.x - p.render.x, b.render.y - p.render.y, b.render.z - p.render.z);
        const sepPx = (sep * this.pixelScale) / b.distance;
        if (sepPx < Math.max(4, p.pixels * 0.6)) continue;
      }
      const rs = Math.hypot(b.world[0], b.world[1], b.world[2]) / AU_KM;
      const dAU = b.distance / AU_KM;
      const H = 5 * Math.log10(1329 / (2 * b.def.radius * Math.sqrt(Math.max(d.albedo, 0.02))));
      // phase: Lambert sphere approximation
      const toSun = new THREE.Vector3(-b.world[0], -b.world[1], -b.world[2]).normalize();
      const toCam = b.render.clone().negate().normalize();
      const alpha = Math.acos(Math.max(-1, Math.min(1, toSun.dot(toCam))));
      const phase = Math.max(0.02, ((Math.sin(alpha) + (Math.PI - alpha) * Math.cos(alpha)) / Math.PI));
      const m = H + 5 * Math.log10(Math.max(rs * dAU, 1e-12)) - 2.5 * Math.log10(phase) - 2.5 * Math.log10(this.exposure);
      const f = Math.pow(10, -0.4 * (m - 1.0));
      const sz = Math.min(9, Math.max(d.kind === 'planet' ? 3.2 : 2.2, 2.2 + 2.4 * Math.pow(f, 0.22)));
      const br = Math.min(1.6, Math.max(d.kind === 'planet' ? 0.55 : 0.28, Math.pow(f, 0.3)));
      pos.push(b.render.x, b.render.y, b.render.z);
      const c = new THREE.Color().setRGB(d.color[0], d.color[1], d.color[2], THREE.SRGBColorSpace);
      const fade = Math.min(1, Math.max(0, (3 - b.pixels) / 1.5));
      col.push(c.r * br * fade, c.g * br * fade, c.b * br * fade);
      size.push(sz);
    }
    setPoints(this.impostors, pos, col, size);
  }

  private updateLabels(camWorld: Vec3) {
    const s = this.settings;
    const out: LabelInput[] = [];
    const v = new THREE.Vector3();
    const big = this.bodies.filter((b) => b.pixels > 6);
    const project = (render: THREE.Vector3) => {
      v.copy(render).applyMatrix4(this.camera.matrixWorldInverse);
      const behind = v.z > 0;
      v.applyMatrix4(this.camera.projectionMatrix);
      return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height, behind };
    };
    const occluded = (render: THREE.Vector3, dist: number, self: BodyObject | null) => {
      const dir = render.clone().divideScalar(dist);
      for (const o of big) {
        if (o === self) continue;
        const tc = o.render.dot(dir);
        if (tc <= 0 || tc > dist) continue;
        const d2 = o.render.lengthSq() - tc * tc;
        if (d2 < (o.radius * 0.98) ** 2) return true;
      }
      return false;
    };
    for (const b of this.bodies) {
      const d = b.def;
      if (d.kind === 'moon' && !s.moons) continue;
      if (d.kind === 'comet' && !s.comets) continue;
      const p = project(b.render);
      let visible = !p.behind && !occluded(b.render, b.distance, b);
      if (d.parent && d.parent !== 'sun') {
        const par = this.bodyMap.get(d.parent)!;
        const sep = Math.hypot(b.render.x - par.render.x, b.render.y - par.render.y, b.render.z - par.render.z);
        if ((sep * this.pixelScale) / b.distance < Math.max(14, par.pixels * 0.55 + 10)) visible = false;
      }
      let prio = d.rank * 10 - Math.min(9, b.pixels / 50);
      if (this.selected === d.id) prio = -100;
      // in close-ups, only label what is near the focus (plus the planets and the Sun)
      if (d.kind !== 'planet' && d.kind !== 'star' && this.selected !== d.id && b.distance > Math.max(this.controls.distance * 80, 3e7)) visible = false;
      out.push({ id: d.id, text: d.name, x: p.x, y: p.y, depth: b.distance, priority: prio, kind: d.kind, visible, offset: Math.min(b.pixels / 2, 400) });
    }
    if (s.spacecraft) {
      for (const sc of this.spacecraft) {
        const e = this.entities.get(`sc-${sc.meta.id}`)!;
        if (!e.vel) continue;
        const r = new THREE.Vector3(e.world[0] - camWorld[0], e.world[1] - camWorld[1], e.world[2] - camWorld[2]);
        const dist = r.length();
        const p = project(r);
        out.push({ id: e.id, text: sc.meta.name, x: p.x, y: p.y, depth: dist, priority: this.selected === e.id ? -100 : 35, kind: 'spacecraft', visible: !p.behind && !occluded(r, dist, null), offset: 4, color: sc.meta.color });
      }
    }
    if (s.constellations) {
      const sky = this.sky;
      for (const c of sky.constellationNames) {
        const w = eqjDirToWorld(c.p);
        const r = new THREE.Vector3(w[0], w[1], w[2]).multiplyScalar(1e11);
        const p = project(r);
        out.push({ id: `con-${c.n}`, text: c.n, x: p.x, y: p.y, depth: 1e12, priority: 80, kind: 'constellation', visible: !p.behind, offset: 0 });
      }
    }
    this.labels.update(out, this.width, this.height, s.labels);
  }

  pick(x: number, y: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const px = x - rect.left, py = y - rect.top;
    let best: { id: string; score: number } | null = null;
    const v = new THREE.Vector3();
    const consider = (id: string, render: THREE.Vector3, radiusPx: number, weight: number) => {
      v.copy(render).applyMatrix4(this.camera.matrixWorldInverse);
      if (v.z > 0) return;
      v.applyMatrix4(this.camera.projectionMatrix);
      const sx = (v.x * 0.5 + 0.5) * this.width, sy = (-v.y * 0.5 + 0.5) * this.height;
      const d = Math.hypot(sx - px, sy - py);
      const hit = Math.max(radiusPx, 9);
      if (d > hit) return;
      const score = d / hit + weight + render.length() * 1e-15;
      if (!best || score < best.score) best = { id, score };
    };
    for (const b of this.bodies) {
      if (b.def.kind === 'moon' && !this.settings.moons) continue;
      consider(b.def.id, b.render, b.pixels / 2, b.pixels > 6 ? -1 : b.def.rank * 0.05);
    }
    const cam = this.controls.camWorld;
    for (const sc of this.spacecraft) {
      const e = this.entities.get(`sc-${sc.meta.id}`)!;
      if (!e.vel || !this.settings.spacecraft) continue;
      consider(e.id, new THREE.Vector3(e.world[0] - cam[0], e.world[1] - cam[1], e.world[2] - cam[2]), 6, 0.3);
    }
    return best ? (best as { id: string }).id : null;
  }

  tick() {
    const now = performance.now();
    const dt = Math.min(0.25, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.fps = this.fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
    this.frame++;
    this.clock.tick(dt);
    this.time = makeTime(this.clock.ut);
    this.computePositions();
    this.controls.update(dt);
    const cam = this.controls.camWorld;

    // auto exposure: normalise sunlight at the focused body to 1 AU
    const ft = this.entities.get(this.controls.target.id);
    const fw = ft?.world ?? [AU_KM, 0, 0];
    const rf = Math.max(0.3, Math.hypot(fw[0], fw[1], fw[2]) / AU_KM);
    const goal = this.controls.target.id === 'sun' ? 1 : Math.min(1600, rf * rf);
    this.exposure = Math.exp(Math.log(this.exposure) + (Math.log(goal) - Math.log(this.exposure)) * Math.min(1, dt * 2.5));

    const sun = this.bodyMap.get('sun')!;
    for (const b of this.bodies) b.prepare(cam, this.pixelScale);
    const ctx: FrameContext = {
      sunRender: sun.render.clone(),
      exposure: this.exposure,
      now,
      time: now / 1000,
      pixelScale: this.pixelScale,
      ambient: this.settings.ambient,
    };
    const earth = this.bodyMap.get('earth');
    if (earth) earth.cloudDrift = (this.time.tt * 0.0009) % 1;
    for (const b of this.bodies) b.update(ctx, this.tm);

    // comet tails
    for (const [id, tail] of this.tails) {
      const b = this.bodyMap.get(id)!;
      const rs = Math.hypot(b.world[0], b.world[1], b.world[2]);
      if (!this.settings.comets || b.distance > 30 * AU_KM) { tail.group.visible = false; continue; }
      const sunDir = new THREE.Vector3(-b.world[0], -b.world[1], -b.world[2]).normalize();
      const { v } = this.relState(b.def, 1000);
      tail.update(b.render, sunDir, new THREE.Vector3(...v), rs / AU_KM, this.exposure);
    }

    this.updateTrails();
    this.updateCraft(cam);
    this.updateImpostors();
    const pr = this.renderer.getPixelRatio();
    this.asteroids.update(this.time.tt + J2000, cam, pr);
    this.cometPoints.update(this.time.tt + J2000, cam, pr);
    const ab = Math.min(4, Math.sqrt(this.exposure));
    this.asteroids.material.uniforms.uBrightness.value = ab;
    this.cometPoints.material.uniforms.uBrightness.value = ab * 0.7;
    // keep the Sun's glow sensible: dazzling as a point, a resolved disc up close
    const sunPx = sun.pixels;
    this.bloom.strength = 0.55 * Math.min(1, Math.max(0.12, 60 / Math.max(sunPx, 1)));
    this.tm.update(now);
    this.composer.render();
    if (this.frame % 2 === 0) this.updateLabels(cam);
    this.onFrame?.();
  }

  start() {
    const loop = () => {
      this.tick();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}

function eqjDirToWorld(p: [number, number, number]): Vec3 {
  const e = 23.4392911 * (Math.PI / 180);
  const ce = Math.cos(e), se = Math.sin(e);
  const x = p[0], y = ce * p[1] + se * p[2], z = -se * p[1] + ce * p[2];
  return [x, z, -y];
}

function impostorMaterial(diamond = false) {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 color;
      attribute float size;
      uniform float uPixelRatio;
      varying vec3 vColor;
      void main() {
        vColor = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * uPixelRatio;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vColor;
      void main() {
        #include <logdepthbuf_fragment>
        vec2 d = gl_PointCoord * 2.0 - 1.0;
        ${diamond
          ? `float k = abs(d.x) + abs(d.y); if (k > 1.0) discard; float a = smoothstep(1.0, 0.75, k) * (0.55 + 0.45 * smoothstep(0.55, 0.35, k));`
          : `float r2 = dot(d, d); if (r2 > 1.0) discard; float a = exp(-r2 * 4.0) + 0.35 * exp(-r2 * 1.2);`}
        gl_FragColor = vec4(vColor * a, 1.0);
      }`,
    uniforms: { uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
}

function setPoints(p: THREE.Points, pos: number[], col: number[], size: number[]) {
  const g = p.geometry;
  const n = size.length;
  const cur = g.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!cur || cur.count < n) {
    const cap = Math.max(16, n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage));
  }
  (g.getAttribute('position').array as Float32Array).set(pos);
  (g.getAttribute('color').array as Float32Array).set(col);
  (g.getAttribute('size').array as Float32Array).set(size);
  g.getAttribute('position').needsUpdate = true;
  g.getAttribute('color').needsUpdate = true;
  g.getAttribute('size').needsUpdate = true;
  g.setDrawRange(0, n);
}
