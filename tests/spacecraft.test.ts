import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { interpolate, type MissionMeta, type Segment } from '../src/ephemeris/spacecraft';

const DIR = join(__dirname, '../public/data/spacecraft');
const index = JSON.parse(readFileSync(join(DIR, 'index.json'), 'utf8')).missions as MissionMeta[];

function load(id: string): Segment[] {
  const m = index.find((x) => x.id === id)!;
  const b = readFileSync(join(DIR, `${id}.bin`));
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  return m.segments.map((s) => ({ ...s, t: new Float64Array(buf, s.offset, s.count), s: new Float32Array(buf, s.offset + s.count * 8, s.count * 6) }));
}

function closest(seg: Segment) {
  let best = Infinity, jd = 0;
  const dist = (t: number) => Math.hypot(...interpolate(seg, t).pos);
  const step = (seg.stop - seg.start) / 4000;
  for (let k = 0; k <= 4000; k++) {
    const t = seg.start + step * k;
    const d = dist(t);
    if (d < best) { best = d; jd = t; }
  }
  // refine with a golden-section search around the coarse minimum
  let a = jd - step, b = jd + step;
  const g = (Math.sqrt(5) - 1) / 2;
  for (let k = 0; k < 80; k++) {
    const c = b - g * (b - a), d = a + g * (b - a);
    if (dist(c) < dist(d)) b = d; else a = c;
  }
  jd = (a + b) / 2;
  return { best: dist(jd), jd };
}

describe('spacecraft trajectories (JPL Horizons)', () => {
  it('index lists 20 missions with data files', () => {
    expect(index.length).toBe(20);
  });
  it('Hermite interpolation reproduces the stored samples exactly', () => {
    const seg = load('voyager1')[0];
    for (let k = 1; k < seg.count - 1; k += 37) {
      const { pos } = interpolate(seg, seg.t[k]);
      expect(Math.hypot(pos[0] - seg.s[k * 6], pos[1] - seg.s[k * 6 + 1], pos[2] - seg.s[k * 6 + 2])).toBeLessThan(5);
    }
  });
  it('Voyager 2 passes ~4,950 km above Neptune’s north-polar cloud tops on 1989-08-25 ~03:56 UT', () => {
    const seg = load('voyager2').find((s) => s.center === 'neptune')!;
    const { best, jd } = closest(seg);
    // polar radius 24,341 km + ~4,950 km altitude; the pass was at high northern latitude
    expect(Math.abs(best - (24341 + 4950))).toBeLessThan(600);
    const utc = new Date((jd - 2440587.5 - 69.2 / 86400) * 86400000);
    expect(Math.abs(utc.getTime() - Date.parse('1989-08-25T03:56:00Z'))).toBeLessThan(20 * 60000);
  });
  it('New Horizons passes Pluto at ~12,500 km on 2015-07-14 ~11:49 UT', () => {
    const seg = load('newhorizons').find((s) => s.center === 'pluto')!;
    const { best, jd } = closest(seg);
    expect(Math.abs(best - 13690)).toBeLessThan(1500);
    const utc = new Date((jd - 2440587.5 - 69.2 / 86400) * 86400000);
    expect(Math.abs(utc.getTime() - Date.parse('2015-07-14T11:49:00Z'))).toBeLessThan(20 * 60000);
  });
});
