// Orbit-style camera around a focused body, with smooth fly-to transitions and free look.
import * as THREE from 'three';
import type { Vec3 } from '../core/frames';

export interface FocusTarget {
  id: string;
  position: () => Vec3; // world km
  radius: number; // km (surface radius, scaled)
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class CameraController {
  target: FocusTarget;
  distance = 1e8;
  az = 0.6;
  el = 0.35;
  private goalDistance = 1e8;
  private goalAz = 0.6;
  private goalEl = 0.35;
  lookYaw = 0;
  lookPitch = 0;
  private transition: {
    from: FocusTarget; to: FocusTarget; t0: number; dur: number;
    d0: number; d1: number; az0: number; az1: number; el0: number; el1: number; bump: number;
  } | null = null;
  camWorld: Vec3 = [0, 0, 0];
  focusWorld: Vec3 = [0, 0, 0];
  readonly up = new THREE.Vector3(0, 1, 0);
  minDistance = () => this.target.radius * 1.002 + 0.002;
  maxDistance = 3e11;
  onUserInput?: () => void;
  autoRotate = 0;

  constructor(readonly camera: THREE.PerspectiveCamera, readonly dom: HTMLElement, initial: FocusTarget) {
    this.target = initial;
    this.attach();
  }

  get transitioning() {
    return !!this.transition;
  }

  /** Fly to a new target; distance defaults to a pleasant framing of the body. */
  focus(t: FocusTarget, opts: { distance?: number; az?: number; el?: number; duration?: number; instant?: boolean } = {}) {
    const d1 = opts.distance ?? t.radius * 4.2;
    const cur = this.focusWorld;
    const nxt = t.position();
    const sep = Math.hypot(nxt[0] - cur[0], nxt[1] - cur[1], nxt[2] - cur[2]);
    const az1 = opts.az ?? this.az;
    const el1 = opts.el ?? this.el;
    this.lookYaw = 0;
    this.lookPitch = 0;
    if (opts.instant) {
      this.target = t;
      this.distance = this.goalDistance = d1;
      this.az = this.goalAz = az1;
      this.el = this.goalEl = el1;
      this.transition = null;
      return;
    }
    const span = Math.log10(Math.max(sep, 1) / Math.max(Math.min(this.distance, d1), 1));
    const dur = opts.duration ?? Math.min(5.5, Math.max(1.4, 1.2 + 0.45 * Math.max(0, span)));
    this.transition = {
      from: this.target, to: t, t0: performance.now(), dur: dur * 1000,
      d0: this.distance, d1, az0: this.az, az1, el0: this.el, el1,
      bump: Math.max(0, Math.log(Math.max(1, sep / Math.max(this.distance, d1))) * 0.55),
    };
    this.target = t;
  }

  setView(distance: number, az: number, el: number) {
    this.distance = this.goalDistance = distance;
    this.az = this.goalAz = az;
    this.el = this.goalEl = el;
  }

  update(dt: number) {
    let focus: Vec3;
    let dist: number, az: number, el: number;
    if (this.transition) {
      const tr = this.transition;
      const x = Math.min(1, (performance.now() - tr.t0) / tr.dur);
      const p = ease(x);
      const a = tr.from.position(), b = tr.to.position();
      focus = [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p];
      dist = Math.exp(Math.log(tr.d0) + (Math.log(tr.d1) - Math.log(tr.d0)) * p + tr.bump * Math.sin(Math.PI * p));
      let daz = tr.az1 - tr.az0;
      daz = Math.atan2(Math.sin(daz), Math.cos(daz));
      az = tr.az0 + daz * p;
      el = tr.el0 + (tr.el1 - tr.el0) * p;
      if (x >= 1) {
        this.transition = null;
        this.distance = this.goalDistance = tr.d1;
        this.az = this.goalAz = tr.az1;
        this.el = this.goalEl = tr.el1;
      } else {
        this.distance = this.goalDistance = dist;
        this.az = this.goalAz = az;
        this.el = this.goalEl = el;
      }
    } else {
      focus = this.target.position();
      this.goalAz += this.autoRotate * dt;
      const k = 1 - Math.exp(-dt * 10);
      this.goalDistance = Math.min(this.maxDistance, Math.max(this.minDistance(), this.goalDistance));
      this.distance = Math.exp(Math.log(this.distance) + (Math.log(this.goalDistance) - Math.log(this.distance)) * k);
      this.distance = Math.max(this.minDistance(), this.distance);
      this.az += (this.goalAz - this.az) * k;
      this.el += (this.goalEl - this.el) * k;
      dist = this.distance; az = this.az; el = this.el;
    }
    this.focusWorld = focus;
    const ce = Math.cos(el);
    const off: Vec3 = [dist * ce * Math.sin(az), dist * Math.sin(el), dist * ce * Math.cos(az)];
    this.camWorld = [focus[0] + off[0], focus[1] + off[1], focus[2] + off[2]];
    // camera sits at the render-space origin and looks toward the focus
    this.camera.position.set(0, 0, 0);
    const look = new THREE.Vector3(-off[0], -off[1], -off[2]).normalize();
    if (this.lookYaw || this.lookPitch) {
      const right = new THREE.Vector3().crossVectors(look, this.up).normalize();
      look.applyAxisAngle(this.up, this.lookYaw).applyAxisAngle(right, this.lookPitch).normalize();
    }
    this.camera.up.copy(this.up);
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- input
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch0 = 0;
  private dragButton = 0;
  private moved = 0;
  onClick?: (x: number, y: number) => void;
  onDoubleClick?: (x: number, y: number) => void;

  private attach() {
    const el = this.dom;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.dragButton = e.button;
      this.moved = 0;
      if (this.pointers.size === 2) this.pinch0 = this.pinchDist();
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      this.moved += Math.abs(dx) + Math.abs(dy);
      if (this.pointers.size === 2) {
        const d = this.pinchDist();
        if (this.pinch0 > 0) this.zoom(this.pinch0 / d);
        this.pinch0 = d;
        return;
      }
      const s = 0.005;
      if (this.dragButton === 2 || e.shiftKey) {
        this.lookYaw -= dx * s * 0.5;
        this.lookPitch = Math.max(-1.4, Math.min(1.4, this.lookPitch - dy * s * 0.5));
      } else {
        this.goalAz -= dx * s;
        this.goalEl = Math.max(-1.55, Math.min(1.55, this.goalEl + dy * s));
      }
      this.onUserInput?.();
    });
    const up = (e: PointerEvent) => {
      if (this.pointers.has(e.pointerId) && this.moved < 5 && this.pointers.size === 1 && e.button === 0) this.onClick?.(e.clientX, e.clientY);
      this.pointers.delete(e.pointerId);
      this.pinch0 = 0;
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', (e) => this.pointers.delete(e.pointerId));
    el.addEventListener('dblclick', (e) => this.onDoubleClick?.(e.clientX, e.clientY));
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      this.zoom(Math.exp(delta * 0.0012));
      this.onUserInput?.();
    }, { passive: false });
  }

  private pinchDist() {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }

  /** Multiplies the altitude above the surface (feels right from orbit down to the ground). */
  zoom(f: number) {
    const r = this.target.radius;
    const alt = Math.max(this.goalDistance - r, 1e-4);
    this.goalDistance = r + alt * f;
  }

  rotate(daz: number, del: number) {
    this.goalAz += daz;
    this.goalEl = Math.max(-1.55, Math.min(1.55, this.goalEl + del));
  }
}
