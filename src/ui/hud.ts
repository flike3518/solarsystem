import * as Astronomy from 'astronomy-engine';
import { App, DEFAULT_SETTINGS, type Settings } from '../app';
import { AU_KM, J2000 } from '../core/constants';
import { RATES, dateToUt, utToDate } from '../core/clock';
import { BODIES, type BodyDef } from '../data/bodies';
import { worldToEqj, type Vec3 } from '../core/frames';
import { computeEvents, missionMilestones, type SkyEvent } from './events';
import { fmtDate, fmtDateTime, fmtDistance, fmtLightTime, fmtRelative, fmtSpeed } from './format';
import { CLASS_NAMES } from '../render/smallBodies';

const ICONS: Record<string, string> = {
  orbits: '<ellipse cx="12" cy="12" rx="9.5" ry="4.5" transform="rotate(-25 12 12)"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><circle cx="20" cy="8.6" r="1.4" fill="currentColor" stroke="none"/>',
  labels: '<path d="M3.5 8.5v-3h9l7.5 6.5-7.5 6.5h-9v-3"/><circle cx="8" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  moons: '<path d="M15.5 4.2a8 8 0 1 0 4.3 12.6A6.6 6.6 0 0 1 15.5 4.2z"/>',
  asteroids: '<circle cx="6" cy="14" r="1.6"/><circle cx="12" cy="9" r="2.4"/><circle cx="18" cy="15" r="1.3"/><circle cx="14.5" cy="18" r=".9"/><circle cx="8.5" cy="6" r=".9"/>',
  comets: '<circle cx="16.5" cy="7.5" r="2.6"/><path d="M14.6 9.4 4 20M13.2 7.2 5 13M16.8 10.8 11 19"/>',
  spacecraft: '<rect x="9.5" y="9.5" width="5" height="5" rx=".6"/><path d="M2.5 9.5h5v5h-5zM16.5 9.5h5v5h-5zM12 9.5V6M10.5 6h3"/>',
  constellations: '<circle cx="5" cy="17" r="1.3"/><circle cx="10" cy="9" r="1.3"/><circle cx="16" cy="12" r="1.3"/><circle cx="19.5" cy="5" r="1.3"/><path d="M5.9 15.9 9.3 10.1M11.2 9.6l3.6 1.8M16.7 10.9l2.2-4.6"/>',
  grid: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M4.5 7.5h15M4.5 16.5h15"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  events: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15" r="1.6" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r="1.1" fill="currentColor" stroke="none"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5.5 5.5"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<path d="M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z" fill="currentColor" stroke="none"/>',
  fwd: '<path d="M4 6v12l7.5-6zM12.5 6v12l7.5-6z" fill="currentColor" stroke="none"/>',
  rev: '<path d="M20 6v12l-7.5-6zM11.5 6v12L4 12z" fill="currentColor" stroke="none"/>',
  now: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/>',
  bodies: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="8.5" stroke-dasharray="2 2.6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  target: '<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
};
const icon = (n: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

const KIND_LABEL: Record<string, string> = { star: 'Star', planet: 'Planet', dwarf: 'Dwarf planet', moon: 'Moon', asteroid: 'Minor body', comet: 'Comet', spacecraft: 'Spacecraft' };

const STORAGE_KEY = 'solarsystem.settings.v1';
export function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return { ...DEFAULT_SETTINGS, ...s };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function saveSettings(s: Settings) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

export class Hud {
  private root: HTMLElement;
  private dateEl!: HTMLElement;
  private timeEl!: HTMLElement;
  private rateEl!: HTMLElement;
  private playBtn!: HTMLButtonElement;
  private info!: HTMLElement;
  private infoBody!: HTMLElement;
  private live!: HTMLElement;
  private nav!: HTMLElement;
  private events!: HTMLElement;
  private settingsPanel!: HTMLElement;
  private toggles = new Map<string, HTMLButtonElement>();
  private frame = 0;
  private lastHashWrite = 0;
  private eventsCache: { ut: number; list: SkyEvent[] } | null = null;
  private eventFilter = 'all';
  private toastEl!: HTMLElement;

  constructor(readonly app: App, root: HTMLElement) {
    this.root = root;
    this.build();
    app.onSelect = (id) => this.showInfo(id);
    app.onFrame = () => this.onFrame();
    window.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('hashchange', () => this.readHash());
  }

  // ---------------------------------------------------------------- layout
  private build() {
    const r = this.root;
    // top-left: clock
    const top = h('div', 'hud-top');
    top.innerHTML = `
      <div class="brand"><span class="brand-dot"></span>Solar System<span class="brand-sub">live ephemeris</span></div>
      <div class="clock"><div class="clock-date"></div><div class="clock-time"></div><div class="clock-rate"></div></div>`;
    r.appendChild(top);
    this.dateEl = top.querySelector('.clock-date')!;
    this.timeEl = top.querySelector('.clock-time')!;
    this.rateEl = top.querySelector('.clock-rate')!;

    // toolbar
    const bar = h('div', 'toolbar');
    const tog = (key: keyof Settings, ico: string, title: string, sc: string) => {
      const b = h('button', 'tool', icon(ico));
      b.title = `${title} (${sc})`;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', () => this.toggle(key));
      this.toggles.set(key as string, b);
      bar.appendChild(b);
    };
    tog('orbits', 'orbits', 'Orbits & trajectories', 'O');
    tog('labels', 'labels', 'Labels', 'L');
    tog('moons', 'moons', 'Moons', 'M');
    tog('asteroids', 'asteroids', 'Asteroids & Kuiper belt', 'A');
    tog('comets', 'comets', 'Comets', 'K');
    tog('spacecraft', 'spacecraft', 'Spacecraft', 'S');
    tog('constellations', 'constellations', 'Constellations', 'C');
    const grid = h('button', 'tool', icon('grid'));
    grid.title = 'Celestial grid (G)';
    grid.addEventListener('click', () => this.cycleGrid());
    this.toggles.set('grid', grid);
    bar.appendChild(grid);
    bar.appendChild(h('span', 'tool-sep'));
    const evb = h('button', 'tool', icon('events'));
    evb.title = 'Upcoming events (E)';
    evb.addEventListener('click', () => this.togglePanel(this.events));
    bar.appendChild(evb);
    const stb = h('button', 'tool', icon('settings'));
    stb.title = 'Settings';
    stb.addEventListener('click', () => this.togglePanel(this.settingsPanel));
    bar.appendChild(stb);
    const ab = h('button', 'tool', icon('info'));
    ab.title = 'About, data & credits';
    ab.addEventListener('click', () => this.about());
    bar.appendChild(ab);
    r.appendChild(bar);

    // navigator
    this.nav = h('aside', 'panel nav');
    this.buildNav();
    r.appendChild(this.nav);
    const navBtn = h('button', 'fab fab-nav', icon('bodies'));
    navBtn.title = 'Bodies';
    navBtn.addEventListener('click', () => this.nav.classList.toggle('open'));
    r.appendChild(navBtn);

    // info panel
    this.info = h('aside', 'panel info');
    this.info.innerHTML = `<button class="panel-close" aria-label="Close">${icon('close')}</button><div class="info-body"></div><div class="live"></div>`;
    this.info.querySelector('.panel-close')!.addEventListener('click', () => this.info.classList.remove('open'));
    this.infoBody = this.info.querySelector('.info-body')!;
    this.live = this.info.querySelector('.live')!;
    r.appendChild(this.info);

    // events
    this.events = h('aside', 'panel popover events');
    r.appendChild(this.events);
    // settings
    this.settingsPanel = h('aside', 'panel popover settings');
    this.buildSettings();
    r.appendChild(this.settingsPanel);

    // time bar
    const tb = h('div', 'timebar');
    tb.innerHTML = `
      <button class="tb-btn" data-a="rev" title="Slower / reverse ([)">${icon('rev')}</button>
      <button class="tb-btn tb-play" data-a="play" title="Play / pause (Space)">${icon('pause')}</button>
      <button class="tb-btn" data-a="fwd" title="Faster (])">${icon('fwd')}</button>
      <div class="tb-rate"><input type="range" min="0" max="${RATES.length * 2}" step="1" aria-label="Time rate"/><span class="tb-rate-label"></span></div>
      <input class="tb-date" type="datetime-local" step="1" aria-label="Simulation date (UTC)"/>
      <button class="tb-btn tb-now" data-a="now" title="Jump to now (N)">${icon('now')}<span>Now</span></button>`;
    r.appendChild(tb);
    this.playBtn = tb.querySelector('.tb-play')!;
    tb.querySelectorAll<HTMLButtonElement>('.tb-btn').forEach((b) => b.addEventListener('click', () => this.timeAction(b.dataset.a!)));
    const slider = tb.querySelector<HTMLInputElement>('input[type=range]')!;
    slider.addEventListener('input', () => this.setRateSlider(+slider.value));
    const dt = tb.querySelector<HTMLInputElement>('.tb-date')!;
    dt.addEventListener('change', () => {
      if (!dt.value) return;
      const d = new Date(dt.value + 'Z');
      if (!isNaN(d.getTime())) this.app.clock.set(dateToUt(d));
    });
    dt.addEventListener('focus', () => (dt.dataset.editing = '1'));
    dt.addEventListener('blur', () => delete dt.dataset.editing);

    this.toastEl = h('div', 'toast');
    r.appendChild(this.toastEl);
    this.syncToggles();
  }

  private buildNav() {
    const n = this.nav;
    n.innerHTML = `<div class="nav-search">${icon('search')}<input type="search" placeholder="Search bodies, moons, spacecraft…" aria-label="Search"/></div><div class="nav-list"></div>`;
    const list = n.querySelector('.nav-list')!;
    const input = n.querySelector('input')!;
    const groups: { title: string; items: { id: string; name: string; sub?: string; depth: number; color?: string }[] }[] = [];
    const app = this.app;
    const planets: { id: string; name: string; sub?: string; depth: number; color?: string }[] = [];
    const has = (id: string) => app.entities.has(id);
    for (const p of BODIES.filter((b) => b.kind === 'star' || b.kind === 'planet' || b.id === 'pluto')) {
      if (!has(p.id)) continue;
      planets.push({ id: p.id, name: p.name, depth: 0, color: rgb(p.color) });
      for (const m of BODIES.filter((b) => b.parent === p.id && b.kind === 'moon')) if (has(m.id)) planets.push({ id: m.id, name: m.name, depth: 1, color: rgb(m.color) });
    }
    groups.push({ title: 'Sun, planets & moons', items: planets });
    groups.push({ title: 'Dwarf planets', items: BODIES.filter((b) => b.kind === 'dwarf' && b.id !== 'pluto' && has(b.id)).map((b) => ({ id: b.id, name: b.name, depth: 0, color: rgb(b.color) })) });
    groups.push({ title: 'Asteroids & TNOs', items: BODIES.filter((b) => b.kind === 'asteroid' && has(b.id)).map((b) => ({ id: b.id, name: b.name, depth: 0, sub: this.orbitClass(b), color: rgb(b.color) })) });
    groups.push({ title: 'Comets & interstellar objects', items: BODIES.filter((b) => b.kind === 'comet' && has(b.id)).map((b) => ({ id: b.id, name: b.name, depth: 0, color: '#5fd6ff' })) });
    groups.push({ title: 'Spacecraft (JPL Horizons)', items: app.spacecraft.map((s) => ({ id: `sc-${s.meta.id}`, name: s.meta.name, depth: 0, sub: `${utToDate(s.meta.start - J2000).getUTCFullYear()}–${Math.min(2030, utToDate(s.meta.stop - J2000).getUTCFullYear())}`, color: s.meta.color })) });
    for (const g of groups) {
      const sec = h('section', 'nav-group');
      sec.appendChild(h('h3', '', g.title));
      for (const it of g.items) {
        const b = h('button', `nav-item d${it.depth}`);
        b.dataset.id = it.id;
        b.dataset.q = `${it.name} ${it.sub ?? ''}`.toLowerCase();
        b.innerHTML = `<span class="swatch" style="--c:${it.color ?? '#999'}"></span><span class="nav-name">${it.name}</span>${it.sub ? `<span class="nav-sub">${it.sub}</span>` : ''}`;
        b.addEventListener('click', () => { this.app.focus(it.id); if (innerWidth < 760) this.nav.classList.remove('open'); });
        sec.appendChild(b);
      }
      list.appendChild(sec);
    }
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      list.querySelectorAll<HTMLElement>('.nav-item').forEach((b) => (b.style.display = !q || b.dataset.q!.includes(q) ? '' : 'none'));
      list.querySelectorAll<HTMLElement>('.nav-group').forEach((g) => (g.style.display = [...g.querySelectorAll<HTMLElement>('.nav-item')].some((b) => b.style.display !== 'none') ? '' : 'none'));
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = [...list.querySelectorAll<HTMLElement>('.nav-item')].find((b) => b.style.display !== 'none');
        if (first) { this.app.focus(first.dataset.id!); input.blur(); }
      }
      e.stopPropagation();
    });
  }

  private orbitClass(b: BodyDef) {
    if (b.orbit.type !== 'kepler') return '';
    const r = this.app.eph.notableRecords.get(b.orbit.ref);
    return r?.orbitClass?.replace(' Asteroid', '').replace('Main-belt', 'Main belt') ?? '';
  }

  private buildSettings() {
    const p = this.settingsPanel;
    const s = this.app.settings;
    p.innerHTML = `
      <h2>Display</h2>
      <label class="row"><span>Texture quality</span><select data-k="quality"><option value="low">Low (2K)</option><option value="high">High (4K)</option><option value="ultra">Ultra (8K)</option></select></label>
      <label class="row"><span>Body size</span><input type="range" data-k="sizeScale" min="0" max="2" step="0.01"/><output></output></label>
      <label class="row"><span>Milky Way</span><input type="range" data-k="milkyWay" min="0" max="1.5" step="0.01"/></label>
      <label class="row"><span>Stars</span><input type="range" data-k="starBrightness" min="0.2" max="3" step="0.01"/></label>
      <label class="row"><span>Night-side fill light</span><input type="range" data-k="ambient" min="0" max="0.05" step="0.001"/></label>
      <label class="row check"><input type="checkbox" data-k="bloom"/><span>Bloom &amp; glare</span></label>
      <label class="row check"><input type="checkbox" data-k="venusSurface"/><span>See Venus’s surface (radar map)</span></label>
      <label class="row check"><input type="checkbox" data-k="fullCatalog"/><span>Full asteroid catalogue (1.59 M objects, +40 MB)</span></label>
      <p class="hint">“Body size” enlarges planets and moons (and moon orbits) for visibility; 1× is true scale.</p>`;
    p.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((el) => {
      const k = el.dataset.k as keyof Settings;
      const out = el.parentElement!.querySelector('output');
      const show = () => { if (out) out.textContent = `${(s.sizeScale).toFixed(s.sizeScale < 10 ? 1 : 0)}×`; };
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!s[k];
      else if (k === 'sizeScale') (el as HTMLInputElement).value = String(Math.log10(s.sizeScale));
      else el.value = String(s[k]);
      show();
      el.addEventListener('input', () => {
        const cur = this.app.settings as unknown as Record<string, unknown>;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') cur[k] = el.checked;
        else if (k === 'sizeScale') cur[k] = Math.round(Math.pow(10, +el.value) * 10) / 10;
        else if (el instanceof HTMLSelectElement) cur[k] = el.value;
        else cur[k] = +el.value;
        show();
        this.app.applySettings();
        saveSettings(this.app.settings);
      });
    });
  }

  private togglePanel(p: HTMLElement) {
    const open = !p.classList.contains('open');
    for (const q of [this.events, this.settingsPanel]) q.classList.remove('open');
    if (open) {
      p.classList.add('open');
      if (p === this.events) this.renderEvents();
    }
  }

  private renderEvents() {
    const app = this.app;
    const ut = app.clock.ut;
    if (!this.eventsCache || Math.abs(this.eventsCache.ut - ut) > 5) {
      this.eventsCache = { ut, list: computeEvents(ut, app.spacecraft) };
    }
    const list = this.eventsCache.list.slice(0, 60);
    const ms = missionMilestones(app.spacecraft).filter((e) => e.ut < ut).slice(-10).reverse();
    const f = this.eventFilter;
    const groups: Record<string, SkyEvent['kind'][]> = {
      all: [], eclipses: ['eclipse-solar', 'eclipse-lunar', 'transit'], planets: ['opposition', 'elongation', 'apsis', 'season'], moon: ['moon'], spacecraft: ['spacecraft'],
    };
    const shown = list.map((e, i) => ({ e, i })).filter(({ e }) => f === 'all' || groups[f].includes(e.kind));
    this.events.innerHTML = `<h2>Upcoming events <span class="muted">from ${fmtDate(ut).date}</span></h2>
      <div class="chips">${Object.keys(groups).map((k) => `<button class="chip${k === f ? ' on' : ''}" data-f="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
      <div class="ev-list">${shown.map(({ e, i }) => evRow(e, i, ut)).join('') || '<p class="muted">Nothing in the next three years.</p>'}</div>
      <h2 class="ev-h2">Recent spacecraft milestones</h2>
      <div class="ev-list">${ms.map((e, i) => evRow(e, 1000 + i, ut)).join('')}</div>`;
    this.events.querySelectorAll<HTMLButtonElement>('.chip').forEach((b) => b.addEventListener('click', () => { this.eventFilter = b.dataset.f!; this.renderEvents(); }));
    this.events.querySelectorAll<HTMLButtonElement>('.ev').forEach((b) => {
      b.addEventListener('click', () => {
        const i = +b.dataset.i!;
        const e = i >= 1000 ? ms[i - 1000] : list[i];
        this.jumpToEvent(e);
      });
    });
  }

  jumpToEvent(e: SkyEvent) {
    const app = this.app;
    app.clock.set(e.ut);
    app.clock.custom = null;
    app.clock.rateIndex = 2;
    app.clock.direction = 1;
    app.clock.paused = true;
    // let positions update for the new time, then frame the view
    requestAnimationFrame(() => {
      const target = app.worldOf(e.focus);
      const from = e.viewFrom ? app.worldOf(e.viewFrom) : null;
      const ent = app.entities.get(e.focus);
      const radius = ent?.obj?.radius ?? 1;
      let opts: { az?: number; el?: number; distance?: number } = {};
      if (target && from) {
        const d: Vec3 = [from[0] - target[0], from[1] - target[1], from[2] - target[2]];
        const L = Math.hypot(d[0], d[1], d[2]);
        const el = Math.asin(d[1] / L);
        const az = Math.atan2(d[0], d[2]);
        // look slightly off-axis so the shadow/phase is easy to read
        opts = { az: az + (e.kind === 'eclipse-solar' ? 0.12 : 0.2), el: el + 0.06, distance: radius * (e.kind === 'eclipse-solar' ? 3.2 : e.kind === 'eclipse-lunar' ? 6 : 4.5) };
      }
      if (e.kind === 'spacecraft') {
        const sc = ent?.craft;
        const seg = sc?.segmentAt(e.ut + J2000);
        const c = seg && seg.center !== 'sun' ? app.bodyMap.get(seg.center) : null;
        opts = { distance: c ? c.radius * 6 : 2e6 };
      }
      app.focus(e.focus, opts);
      this.toast(`${e.title} · ${fmtDateTime(e.ut)}`);
    });
    this.events.classList.remove('open');
  }

  // ---------------------------------------------------------------- info
  showInfo(id: string | null) {
    const app = this.app;
    this.nav.querySelectorAll<HTMLElement>('.nav-item').forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
    if (!id) { this.info.classList.remove('open'); return; }
    const e = app.entities.get(id);
    if (!e) return;
    let html = '';
    if (e.def) {
      const d = e.def;
      const parent = d.parent && d.parent !== 'sun' ? app.entities.get(d.parent)?.name : null;
      let facts = d.facts ?? {};
      if (d.orbit.type === 'kepler') facts = { ...this.keplerFacts(d), ...facts };
      const kind = d.kind === 'moon' && parent ? `Moon of ${parent}` : d.kind === 'asteroid' ? this.orbitClass(d) || 'Minor body' : KIND_LABEL[d.kind];
      html = `<div class="info-kind" style="--c:${rgb(d.color)}">${kind}</div>
        <h1>${d.name}</h1>
        ${d.description ? `<p class="desc">${d.description}</p>` : ''}
        <div class="actions"><button class="btn" data-a="fly">${icon('target')} Fly to</button>${d.kind !== 'star' ? `<button class="btn ghost" data-a="sun">View from Sun side</button>` : ''}</div>
        <dl class="facts">${Object.entries(facts).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    } else if (e.craft) {
      const m = e.craft.meta;
      const enc = e.craft.encounters.map((x) => {
        const nm = app.entities.get(x.center)?.name ?? x.center;
        const when = x.tour ? `${utToDate(x.start - J2000).getUTCFullYear()}–${utToDate(x.stop - J2000).getUTCFullYear()}` : fmtDay(x.jd - J2000);
        const what = x.tour ? `orbital tour · closest ${fmtDistance(x.distance)}` : `flyby · ${fmtDistance(x.distance)} from centre`;
        return `<li><button class="link" data-jd="${x.jd}" data-c="${x.center}">${nm}</button><span>${when}</span><span class="muted">${what}</span></li>`;
      }).join('');
      html = `<div class="info-kind" style="--c:${m.color}">Spacecraft · JPL Horizons ${m.horizonsId}</div>
        <h1>${m.name}</h1>
        <p class="desc">${CRAFT_DESC[m.id] ?? ''}</p>
        <div class="actions"><button class="btn" data-a="fly">${icon('target')} Fly to</button></div>
        <dl class="facts"><dt>Trajectory data</dt><dd>${fmtDay(m.start - J2000)} – ${fmtDay(m.stop - J2000)}</dd></dl>
        ${enc ? `<h3 class="sub">Encounters</h3><ul class="enc">${enc}</ul>` : ''}`;
    }
    this.infoBody.innerHTML = html;
    this.infoBody.querySelector('[data-a=fly]')?.addEventListener('click', () => app.focus(id));
    this.infoBody.querySelector('[data-a=sun]')?.addEventListener('click', () => this.viewFromSun(id));
    this.infoBody.querySelectorAll<HTMLButtonElement>('.enc .link').forEach((b) => b.addEventListener('click', () => {
      const jd = +b.dataset.jd!;
      this.jumpToEvent({ ut: jd - J2000, title: `${e.name} at ${b.textContent}`, detail: '', kind: 'spacecraft', focus: id, icon: '✦' });
    }));
    this.info.classList.add('open');
    this.updateLive(true);
  }

  private viewFromSun(id: string) {
    const t = this.app.worldOf(id);
    if (!t) return;
    const L = Math.hypot(t[0], t[1], t[2]);
    const r = this.app.entities.get(id)?.obj?.radius ?? 1;
    this.app.focus(id, { az: Math.atan2(-t[0], -t[2]) + 0.25, el: Math.asin(-t[1] / L) + 0.1, distance: r * 4 });
  }

  private keplerFacts(d: BodyDef): Record<string, string> {
    if (d.orbit.type !== 'kepler') return {};
    const r = this.app.eph.notableRecords.get(d.orbit.ref);
    if (!r) return {};
    const el = r.elements, ph = r.phys;
    const out: Record<string, string> = {};
    if (ph.diameter) out['Diameter'] = `${(+ph.diameter).toLocaleString('en-US')} km`;
    else out['Mean radius'] = `${d.radius.toFixed(d.radius < 10 ? 2 : 0)} km (est.)`;
    if (ph.H != null) out['Absolute magnitude H'] = String(ph.H);
    if (ph.albedo) out['Albedo'] = String(ph.albedo);
    if (ph.rot_per) out['Rotation period'] = `${ph.rot_per} h`;
    if (el.a) out['Semi-major axis'] = `${(+el.a).toFixed(4)} AU`;
    if (el.q != null) out['Perihelion'] = `${(+el.q).toFixed(4)} AU`;
    out['Eccentricity'] = (+el.e).toFixed(5);
    out['Inclination'] = `${(+el.i).toFixed(3)}°`;
    if (el.per && el.e < 1) out['Orbital period'] = `${(+el.per / 365.25).toFixed(2)} years`;
    if (el.tp) out['Perihelion date'] = fmtDay(+el.tp - J2000);
    out['Orbit (JPL SBDB)'] = `epoch ${fmtDay(r.epoch - J2000)}`;
    return out;
  }

  private updateLive(force = false) {
    const app = this.app;
    const id = app.selected;
    if (!id || !this.info.classList.contains('open')) return;
    if (!force && this.frame % 10) return;
    const e = app.entities.get(id);
    if (!e) return;
    const w = e.world;
    const earth = app.worldOf('earth')!;
    const rows: [string, string][] = [];
    const rs = Math.hypot(w[0], w[1], w[2]);
    if (id !== 'sun') rows.push(['Distance from Sun', fmtDistance(rs)]);
    if (id !== 'earth') {
      const de = Math.hypot(w[0] - earth[0], w[1] - earth[1], w[2] - earth[2]);
      rows.push(['Distance from Earth', fmtDistance(de)], ['Light time from Earth', fmtLightTime(de)]);
      // geocentric RA/Dec → constellation
      const g = worldToEqj([w[0] - earth[0], w[1] - earth[1], w[2] - earth[2]]);
      const ra = ((Math.atan2(g[1], g[0]) * 12) / Math.PI + 24) % 24;
      const dec = (Math.asin(g[2] / Math.hypot(g[0], g[1], g[2])) * 180) / Math.PI;
      try { rows.push(['Seen from Earth in', Astronomy.Constellation(ra, dec).name]); } catch { /* */ }
      rows.push(['RA / Dec (J2000)', `${raStr(ra)} / ${dec >= 0 ? '+' : '−'}${Math.abs(dec).toFixed(2)}°`]);
    }
    if (e.def && e.def.parent && e.def.parent !== 'sun') {
      const p = app.worldOf(e.def.parent)!;
      rows.push([`Distance from ${app.entities.get(e.def.parent)?.name}`, fmtDistance(Math.hypot(w[0] - p[0], w[1] - p[1], w[2] - p[2]) / (e.def.kind === 'moon' ? app.settings.sizeScale : 1))]);
    }
    const ab = e.def ? (Astronomy.Body as Record<string, string>)[e.def.name] : undefined;
    if (ab && id !== 'earth' && id !== 'sun') {
      try {
        const ill = Astronomy.Illumination(ab as Astronomy.Body, app.time.astro);
        rows.push(['Apparent magnitude', ill.mag.toFixed(2)], ['Phase (illuminated)', `${(ill.phase_fraction * 100).toFixed(1)}%`]);
      } catch { /* */ }
    }
    if (e.craft && e.vel) {
      rows.push(['Speed (relative to centre)', fmtSpeed(Math.hypot(...e.vel))]);
      const seg = e.craft.segmentAt(app.time.tt + J2000);
      if (seg) rows.push(['Reference body', app.entities.get(seg.center)?.name ?? 'Sun']);
    }
    if (e.craft && !e.vel) rows.push(['Status', 'No trajectory data at this date']);
    const cam = app.controls.camWorld;
    const obj = e.obj;
    const camD = Math.hypot(cam[0] - w[0], cam[1] - w[1], cam[2] - w[2]);
    rows.push(['Camera distance', obj ? `${fmtDistance(Math.max(0, camD - obj.radius))} above surface` : fmtDistance(camD)]);
    this.live.innerHTML = `<h3 class="sub">Live · ${fmtDateTime(app.clock.ut)}</h3><dl class="facts live-facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
  }

  // ---------------------------------------------------------------- time
  private timeAction(a: string) {
    const c = this.app.clock;
    if (a === 'play') c.paused = !c.paused;
    else if (a === 'fwd') c.faster();
    else if (a === 'rev') c.slower();
    else if (a === 'now') { c.now(); c.rateIndex = 0; c.direction = 1; c.custom = null; c.paused = false; }
  }

  private setRateSlider(v: number) {
    const c = this.app.clock;
    const mid = RATES.length;
    c.custom = null;
    c.paused = v === mid;
    if (v > mid) { c.direction = 1; c.rateIndex = v - mid - 1; } else if (v < mid) { c.direction = -1; c.rateIndex = mid - v - 1; }
  }

  private onFrame() {
    this.frame++;
    const app = this.app;
    const c = app.clock;
    if (this.frame % 3 === 0) {
      const f = fmtDate(c.ut);
      this.dateEl.textContent = f.date;
      this.timeEl.textContent = `${f.time} UTC`;
      this.rateEl.textContent = c.paused ? 'Paused' : `${c.direction < 0 ? '◂ ' : ''}${c.rateLabel}`;
      this.playBtn.innerHTML = icon(c.paused ? 'play' : 'pause');
      const slider = this.root.querySelector<HTMLInputElement>('.tb-rate input')!;
      const mid = RATES.length;
      slider.value = String(c.paused ? mid : c.direction > 0 ? mid + c.rateIndex + 1 : mid - c.rateIndex - 1);
      this.root.querySelector('.tb-rate-label')!.textContent = c.paused ? 'Paused' : `${c.direction < 0 ? '−' : ''}${c.rateLabel}`;
      const dt = this.root.querySelector<HTMLInputElement>('.tb-date')!;
      if (!dt.dataset.editing) dt.value = `${f.date}T${f.time}`;
    }
    this.updateLive();
    if (performance.now() - this.lastHashWrite > 1500) this.writeHash();
  }

  // ---------------------------------------------------------------- toggles & keys
  private toggle(k: keyof Settings) {
    const s = this.app.settings as unknown as Record<string, unknown>;
    s[k] = !s[k];
    this.app.applySettings();
    saveSettings(this.app.settings);
    this.syncToggles();
  }
  private cycleGrid() {
    const s = this.app.settings;
    s.grid = s.grid === 'off' ? 'ecliptic' : s.grid === 'ecliptic' ? 'equatorial' : 'off';
    this.app.applySettings();
    saveSettings(s);
    this.syncToggles();
    this.toast(s.grid === 'off' ? 'Grid off' : `${s.grid === 'ecliptic' ? 'Ecliptic' : 'Equatorial'} grid`);
  }
  private syncToggles() {
    const s = this.app.settings as unknown as Record<string, unknown>;
    for (const [k, b] of this.toggles) b.classList.toggle('on', k === 'grid' ? s.grid !== 'off' : !!s[k]);
  }

  private key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'SELECT') return;
    const k = e.key;
    const map: Record<string, keyof Settings> = { o: 'orbits', l: 'labels', m: 'moons', a: 'asteroids', k: 'comets', s: 'spacecraft', c: 'constellations' };
    if (map[k.toLowerCase()] && !e.ctrlKey && !e.metaKey) { this.toggle(map[k.toLowerCase()]); return; }
    if (k === ' ') { e.preventDefault(); this.timeAction('play'); }
    else if (k === ']' || k === '.') this.timeAction('fwd');
    else if (k === '[' || k === ',') this.timeAction('rev');
    else if (k.toLowerCase() === 'n') this.timeAction('now');
    else if (k.toLowerCase() === 'g') this.cycleGrid();
    else if (k.toLowerCase() === 'e') this.togglePanel(this.events);
    else if (k === '/') { e.preventDefault(); this.nav.classList.add('open'); this.nav.querySelector('input')!.focus(); }
    else if (k === 'Escape') { this.events.classList.remove('open'); this.settingsPanel.classList.remove('open'); }
    else if (/^[0-9]$/.test(k)) {
      const ids = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
      this.app.focus(ids[+k]);
    } else if (k === 'ArrowLeft') this.app.controls.rotate(0.08, 0);
    else if (k === 'ArrowRight') this.app.controls.rotate(-0.08, 0);
    else if (k === 'ArrowUp') this.app.controls.rotate(0, 0.06);
    else if (k === 'ArrowDown') this.app.controls.rotate(0, -0.06);
    else if (k === '+' || k === '=') this.app.controls.zoom(0.8);
    else if (k === '-' || k === '_') this.app.controls.zoom(1.25);
  }

  toast(msg: string) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('on');
    clearTimeout((this.toastEl as unknown as { t: number }).t);
    (this.toastEl as unknown as { t: number }).t = window.setTimeout(() => this.toastEl.classList.remove('on'), 3200);
  }

  // ---------------------------------------------------------------- URL state
  private writeHash() {
    this.lastHashWrite = performance.now();
    const app = this.app;
    const c = app.controls;
    const d = utToDate(app.clock.ut).toISOString().replace(/\.\d+Z$/, 'Z');
    const parts = [`t=${d}`, `f=${c.target.id}`, `d=${c.distance.toPrecision(4)}`, `az=${c.az.toFixed(3)}`, `el=${c.el.toFixed(3)}`];
    if (app.clock.paused) parts.push('p=1');
    else parts.push(`r=${app.clock.direction * (app.clock.rateIndex + 1)}`);
    const hash = '#' + parts.join('&');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  readHash(): boolean {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has('f') && !q.has('t')) return false;
    const app = this.app;
    const t = q.get('t');
    if (t) { const d = new Date(t); if (!isNaN(d.getTime())) app.clock.set(dateToUt(d)); }
    const r = q.get('r');
    if (q.get('p') === '1') app.clock.paused = true;
    else if (r) { const v = +r; app.clock.direction = v < 0 ? -1 : 1; app.clock.rateIndex = Math.min(RATES.length - 1, Math.max(0, Math.abs(v) - 1)); app.clock.paused = false; }
    const f = q.get('f');
    if (f && app.entities.has(f)) {
      app.focus(f, { distance: +(q.get('d') ?? 0) || undefined, az: q.has('az') ? +q.get('az')! : undefined, el: q.has('el') ? +q.get('el')! : undefined, instant: true });
    }
    return true;
  }

  // ---------------------------------------------------------------- about
  private about() {
    const m = h('div', 'modal');
    m.innerHTML = `<div class="modal-card">
      <button class="panel-close" aria-label="Close">${icon('close')}</button>
      <h1>About this simulation</h1>
      <p>Everything you see is computed for the displayed instant from real data. Distances, sizes, orientations, lighting and shadows are to scale unless you change <em>Body size</em> in Settings.</p>
      <h2>Motion</h2>
      <ul>
        <li><b>Planets, Sun orientation, Moon &amp; Galilean moons</b> — astronomy-engine (VSOP87, ELP/MPP02, IAU 2015 rotation models), verified against JPL Horizons in this project’s test-suite.</li>
        <li><b>Other moons</b> — JPL SSD planetary-satellite mean elements, with epoch angles, mean motions, precession and resonance librations fitted to a century of JPL Horizons vectors.</li>
        <li><b>${(this.app.asteroids.count).toLocaleString('en-US')} asteroids &amp; TNOs, ${this.app.cometPoints.count.toLocaleString('en-US')} comets</b> — JPL Small-Body Database osculating elements, Kepler-propagated on the GPU.</li>
        <li><b>${this.app.spacecraft.length} spacecraft</b> — JPL Horizons trajectories, body-centred during flybys and orbital tours.</li>
      </ul>
      <h2>Imagery</h2>
      <ul>
        <li>Planet maps: Solar System Scope (CC BY 4.0), based on NASA mission data. Jupiter: Cassini/Juno merged map via The Planetary Society.</li>
        <li>Moon &amp; small-body maps: NASA / JPL / USGS Astrogeology / LPI mosaics (public domain or CC0), via the CosmoScout VR texture set (DLR).</li>
        <li>Milky Way: NASA/Goddard SVS Deep Star Maps 2020 (Gaia DR2). Stars: HYG Database v4.2 (CC BY-SA 4.0). Constellations: d3-celestial (BSD-3).</li>
      </ul>
      <h2>Controls</h2>
      <p class="keys"><kbd>drag</kbd> orbit · <kbd>right-drag</kbd>/<kbd>shift-drag</kbd> look around · <kbd>wheel</kbd>/<kbd>pinch</kbd> zoom · <kbd>click</kbd> fly to · <kbd>0</kbd>–<kbd>9</kbd> Sun…Pluto · <kbd>space</kbd> pause · <kbd>[</kbd> <kbd>]</kbd> time rate · <kbd>N</kbd> now · <kbd>/</kbd> search · <kbd>O L M A K S C G</kbd> toggles · <kbd>E</kbd> events</p>
      <p class="muted">Full source attribution is in CREDITS.md in the repository.</p>
    </div>`;
    m.addEventListener('click', (e) => { if (e.target === m || (e.target as HTMLElement).closest('.panel-close')) m.remove(); });
    this.root.appendChild(m);
  }
}

function evRow(e: SkyEvent, i: number, ut: number) {
  return `<button class="ev" data-i="${i}"><span class="ev-ico k-${e.kind}">${e.icon}</span><span class="ev-main"><span class="ev-title">${e.title}</span><span class="ev-detail">${e.detail}</span></span><span class="ev-when"><span>${fmtDay(e.ut)}</span><span class="muted">${fmtRelative(e.ut - ut)}</span></span></button>`;
}

function fmtDay(ut: number) {
  return utToDate(ut).toLocaleDateString('en-GB', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

function rgb(c: [number, number, number]) {
  return `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)})`;
}

function raStr(h: number) {
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60), ss = Math.round(((h - hh) * 60 - mm) * 60);
  return `${hh}h ${String(mm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`;
}

void AU_KM;
void CLASS_NAMES;

const CRAFT_DESC: Record<string, string> = {
  voyager1: 'Launched 1977, flew past Jupiter (1979) and Saturn/Titan (1980). Crossed the heliopause in 2012 — the first human-made object in interstellar space and the most distant one.',
  voyager2: 'The only spacecraft to visit all four giant planets: Jupiter 1979, Saturn 1981, Uranus 1986 and Neptune 1989. Entered interstellar space in 2018.',
  pioneer10: 'First spacecraft to cross the asteroid belt and fly past Jupiter (1973). Contact was lost in 2003.',
  pioneer11: 'First to fly past Saturn (1979) after a Jupiter gravity assist in 1974.',
  newhorizons: 'Flew past Pluto and Charon on 14 July 2015 and the Kuiper Belt object Arrokoth on 1 January 2019, after a Jupiter gravity assist in 2007.',
  cassini: 'Orbited Saturn from 2004 to 2017, delivering the Huygens probe to Titan, discovering Enceladus’s plumes, and ending with the “Grand Finale” dives between the rings and the planet.',
  galileo: 'First Jupiter orbiter (1995–2003); dropped a probe into Jupiter’s atmosphere and found evidence of Europa’s ocean.',
  juno: 'Polar orbiter of Jupiter since 2016 on highly elliptical orbits skimming ~4,000 km above the cloud tops; extended mission includes Ganymede, Europa and Io flybys.',
  parker: 'Touching the Sun: Parker Solar Probe dives through the corona, reaching 6.9 million km from the photosphere at ~190 km/s — the fastest human-made object.',
  ulysses: 'ESA/NASA solar polar explorer; a Jupiter gravity assist in 1992 flung it out of the ecliptic to fly over the Sun’s poles.',
  messenger: 'First Mercury orbiter (2011–2015), mapping the whole planet and finding water ice in permanently shadowed polar craters.',
  rosetta: 'ESA mission that orbited comet 67P/Churyumov–Gerasimenko (2014–2016) and landed Philae on its nucleus.',
  dawn: 'Ion-propelled explorer that orbited Vesta (2011–12) and then the dwarf planet Ceres (2015–18).',
  osirisrex: 'Collected a sample from asteroid Bennu (2020) and returned it to Earth in 2023; now OSIRIS-APEX, heading for Apophis in 2029.',
  lucy: 'Touring the Jupiter Trojan asteroids, with flybys of Dinkinesh (2023) and Donaldjohanson (2025) and Trojan encounters from 2027.',
  psyche: 'Heading for the metal-rich asteroid 16 Psyche using solar-electric propulsion, arriving in 2029.',
  europaclipper: 'Launched October 2024 to study Europa’s ice shell and ocean through dozens of close flybys, arriving at Jupiter in 2030.',
  juice: 'ESA’s Jupiter Icy Moons Explorer, launched 2023; flybys of Europa, Callisto and Ganymede before entering orbit around Ganymede.',
  bepicolombo: 'ESA/JAXA mission to Mercury using flybys of Earth, Venus and Mercury itself before orbit insertion.',
  jwst: 'The James Webb Space Telescope orbits the Sun–Earth L2 point, 1.5 million km beyond Earth, on a large halo orbit.',
};
