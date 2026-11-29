// HTML labels with priority-based decluttering and occlusion by nearer bodies.
export interface LabelInput {
  id: string;
  text: string;
  x: number; // screen px
  y: number;
  depth: number; // km from camera
  priority: number; // lower = more important
  kind: string;
  visible: boolean;
  offset: number; // px from point (body radius on screen)
  color?: string;
}

interface LabelEl { el: HTMLDivElement; shown: boolean; w: number; text: string }

export class Labels {
  private items = new Map<string, LabelEl>();
  onClick?: (id: string) => void;
  constructor(readonly root: HTMLElement) {}

  update(inputs: LabelInput[], width: number, height: number, enabled: boolean) {
    const used: [number, number, number, number][] = [];
    const seen = new Set<string>();
    inputs.sort((a, b) => a.priority - b.priority || a.depth - b.depth);
    for (const l of inputs) {
      seen.add(l.id);
      let it = this.items.get(l.id);
      if (!it) {
        const el = document.createElement('div');
        el.className = `label label-${l.kind}`;
        el.textContent = l.text;
        el.addEventListener('click', (e) => { e.stopPropagation(); this.onClick?.(l.id); });
        this.root.appendChild(el);
        it = { el, shown: false, w: l.text.length * 6.6 + 14, text: l.text };
        this.items.set(l.id, it);
      }
      if (l.color) it.el.style.setProperty('--c', l.color);
      let show = enabled && l.visible && l.x > -40 && l.x < width + 40 && l.y > -20 && l.y < height + 20;
      const lx = l.x + l.offset * 0.7 + 6, ly = l.y - 8;
      if (show) {
        const r: [number, number, number, number] = [lx - 2, ly - 2, lx + it.w + 2, ly + 16];
        for (const u of used) {
          if (r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1]) { show = false; break; }
        }
        if (show) used.push(r);
      }
      if (show) it.el.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
      if (show !== it.shown) {
        it.el.classList.toggle('on', show);
        it.shown = show;
      }
    }
    for (const [id, it] of this.items) {
      if (!seen.has(id) && it.shown) { it.el.classList.remove('on'); it.shown = false; }
    }
  }

  setSelected(id: string | null) {
    for (const [k, it] of this.items) it.el.classList.toggle('sel', k === id);
  }
}
