// Progressive texture streaming.
//
// Every map ships in several widths (1024, 4096, native ≤ 8192 px). A placeholder
// tier loads immediately; higher tiers are fetched only when the body covers enough
// pixels on screen, decoded off the main thread with createImageBitmap, uploaded
// one per frame, and released again when no longer needed.
import * as THREE from 'three';

export type Quality = 'low' | 'high' | 'ultra';
export const QUALITY_MAX: Record<Quality, number> = { low: 2048, high: 4096, ultra: 8192 };

interface MapInfo { tiers: number[]; aspect: number }
type Manifest = Record<string, Record<string, MapInfo>>;

export class ManagedTexture {
  readonly uniform: { value: THREE.Texture };
  current = 0;
  loading = 0;
  wanted = 0;
  lastWanted = 0;
  lastUsed = 0;
  private textures = new Map<number, THREE.Texture>();
  constructor(readonly key: string, readonly url: (w: number) => string, readonly tiers: number[], readonly srgb: boolean, placeholder: THREE.Texture) {
    this.uniform = { value: placeholder };
  }
  get loaded() { return this.current > 0; }
  setTexture(width: number, tex: THREE.Texture) {
    this.textures.set(width, tex);
    this.uniform.value = tex;
    this.current = width;
    // release higher-resolution tiers that are no longer displayed, keep the base tier
    for (const [w, t] of this.textures) {
      if (w !== width && w !== this.tiers[0]) {
        t.dispose();
        (t.image as ImageBitmap | undefined)?.close?.();
        this.textures.delete(w);
      }
    }
  }
  has(width: number) { return this.textures.has(width); }
  use(width: number) {
    const t = this.textures.get(width);
    if (t) { this.uniform.value = t; this.current = width; }
  }
  bytes() {
    let b = 0;
    for (const w of this.textures.keys()) b += w * (w / 2) * 4 * 1.33;
    return b;
  }
}

export class TextureManager {
  private manifest: Manifest = {};
  private maps = new Map<string, ManagedTexture>();
  private queue: { mt: ManagedTexture; width: number; bitmap: ImageBitmap }[] = [];
  private inflight = 0;
  private anisotropy: number;
  quality: Quality;
  readonly placeholder: THREE.Texture;
  readonly black: THREE.Texture;
  onProgress?: (loaded: number, total: number) => void;
  private initialTotal = 0;
  private initialLoaded = 0;

  constructor(private renderer: THREE.WebGLRenderer, private base: string, quality: Quality) {
    this.quality = quality;
    this.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const px = new Uint8Array([128, 128, 128, 255]);
    this.placeholder = new THREE.DataTexture(px, 1, 1);
    this.placeholder.needsUpdate = true;
    this.black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    this.black.needsUpdate = true;
  }

  async init() {
    const res = await fetch(`${this.base}textures/manifest.json`);
    this.manifest = await res.json();
  }

  has(body: string, map: string) {
    return !!this.manifest[body]?.[map];
  }

  /** Returns the managed texture for a body map and starts loading its base tier. */
  get(body: string, map: string, srgb = true): ManagedTexture | null {
    const key = `${body}/${map}`;
    const existing = this.maps.get(key);
    if (existing) return existing;
    const info = this.manifest[body]?.[map];
    if (!info) return null;
    const mt = new ManagedTexture(key, (w) => `${this.base}textures/${body}/${map}.${w}.webp`, info.tiers, srgb, srgb ? this.placeholder : this.black);
    this.maps.set(key, mt);
    this.initialTotal++;
    this.load(mt, info.tiers[0], true);
    return mt;
  }

  /** Ask for a texture sharp enough for an object covering `pixels` (diameter) on screen. */
  request(mt: ManagedTexture | null, pixels: number, now: number) {
    if (!mt) return;
    mt.lastUsed = now;
    const max = QUALITY_MAX[this.quality];
    const need = Math.PI * pixels; // the visible hemisphere spans half the map width
    let want = mt.tiers[0];
    for (const t of mt.tiers) {
      if (t > max) break;
      want = t;
      if (t >= need) break;
    }
    if (want >= mt.wanted) {
      mt.wanted = want;
      mt.lastWanted = now;
    } else if (now - mt.lastWanted > 6000) {
      mt.wanted = want; // drop to a lower tier after a while
    }
  }

  private async load(mt: ManagedTexture, width: number, initial = false) {
    mt.loading = width;
    this.inflight++;
    try {
      const res = await fetch(mt.url(width));
      if (!res.ok) throw new Error(`${res.status}`);
      const blob = await res.blob();
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as ImageBitmapOptions);
      this.queue.push({ mt, width, bitmap });
    } catch (e) {
      console.warn('texture failed', mt.key, width, e);
      mt.loading = 0;
    } finally {
      this.inflight--;
      if (initial) {
        this.initialLoaded++;
        this.onProgress?.(this.initialLoaded, this.initialTotal);
      }
    }
  }

  get pendingInitial() { return this.initialTotal - this.initialLoaded; }

  /** Call once per frame. */
  update(now: number) {
    // upload at most one decoded texture per frame to avoid long stalls
    const job = this.queue.shift();
    if (job) {
      const tex = new THREE.Texture(job.bitmap as unknown as HTMLImageElement);
      tex.flipY = false;
      tex.colorSpace = job.mt.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = this.anisotropy;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      this.renderer.initTexture(tex);
      // keep the sharper texture if a higher tier finished first
      if (job.width >= job.mt.current || job.mt.wanted <= job.width) job.mt.setTexture(job.width, tex);
      else tex.dispose();
      job.mt.loading = 0;
    }
    // start new downloads (at most two in flight), sharpest-need first
    if (this.inflight >= 2) return;
    let best: ManagedTexture | null = null;
    for (const mt of this.maps.values()) {
      if (mt.loading || !mt.loaded) continue;
      if (mt.wanted > mt.current && now - mt.lastUsed < 1000) {
        if (!best || mt.wanted > best.wanted) best = mt;
      } else if (mt.wanted < mt.current && mt.wanted > 0) {
        if (mt.has(mt.wanted)) mt.use(mt.wanted);
        else if (mt.wanted === mt.tiers[0]) mt.use(mt.tiers[0]);
        else this.load(mt, mt.wanted);
        mt.setTexture(mt.current, mt.uniform.value);
      }
    }
    if (best) this.load(best, best.wanted);
  }

  stats() {
    let bytes = 0;
    for (const m of this.maps.values()) bytes += m.bytes();
    return { textures: this.maps.size, mb: bytes / 1048576 };
  }
}
