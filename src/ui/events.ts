// Upcoming astronomical events, computed with astronomy-engine from the simulation time.
import * as Astronomy from 'astronomy-engine';
import { J2000 } from '../core/constants';
import type { Spacecraft } from '../ephemeris/spacecraft';
import { BODY_MAP } from '../data/bodies';

export interface SkyEvent {
  ut: number;
  title: string;
  detail: string;
  kind: 'eclipse-solar' | 'eclipse-lunar' | 'opposition' | 'elongation' | 'season' | 'moon' | 'transit' | 'spacecraft' | 'apsis';
  focus: string;
  /** body the camera should look from (direction), if any */
  viewFrom?: string;
  icon: string;
}

const KIND_ICON: Record<SkyEvent['kind'], string> = {
  'eclipse-solar': '◐', 'eclipse-lunar': '◑', opposition: '☍', elongation: '∠', season: '✺', moon: '☾', transit: '●', spacecraft: '✦', apsis: '⊙',
};

function utOf(t: Astronomy.AstroTime) {
  return t.ut;
}

export function computeEvents(ut: number, craft: Spacecraft[], horizonDays = 3 * 365): SkyEvent[] {
  const ev: SkyEvent[] = [];
  const t0 = new Astronomy.AstroTime(ut);
  const end = ut + horizonDays;
  const push = (e: Omit<SkyEvent, 'icon'>) => { if (e.ut >= ut - 1e-6 && e.ut <= end) ev.push({ ...e, icon: KIND_ICON[e.kind] }); };
  try {
    let se = Astronomy.SearchGlobalSolarEclipse(t0);
    for (let k = 0; k < 6 && se.peak.ut < end; k++) {
      const where = se.latitude != null && se.longitude != null ? ` · greatest eclipse at ${Math.abs(se.latitude).toFixed(1)}°${se.latitude >= 0 ? 'N' : 'S'} ${Math.abs(se.longitude).toFixed(1)}°${se.longitude >= 0 ? 'E' : 'W'}` : '';
      push({ ut: utOf(se.peak), title: `${cap(se.kind)} solar eclipse`, detail: `Moon’s shadow on Earth${where}`, kind: 'eclipse-solar', focus: 'earth', viewFrom: 'sun' });
      se = Astronomy.NextGlobalSolarEclipse(se.peak);
    }
    let le = Astronomy.SearchLunarEclipse(t0);
    for (let k = 0; k < 6 && le.peak.ut < end; k++) {
      push({ ut: utOf(le.peak), title: `${cap(le.kind)} lunar eclipse`, detail: le.sd_total > 0 ? `Totality ${Math.round(le.sd_total * 2)} min` : `Partial phase ${Math.round(le.sd_partial * 2)} min`, kind: 'eclipse-lunar', focus: 'moon', viewFrom: 'earth' });
      le = Astronomy.NextLunarEclipse(le.peak);
    }
    for (const body of [Astronomy.Body.Mars, Astronomy.Body.Jupiter, Astronomy.Body.Saturn, Astronomy.Body.Uranus, Astronomy.Body.Neptune]) {
      const t = Astronomy.SearchRelativeLongitude(body, 0, t0);
      const id = String(body).toLowerCase();
      const ill = Astronomy.Illumination(body, t);
      push({ ut: t.ut, title: `${body} at opposition`, detail: `Magnitude ${ill.mag.toFixed(1)} · ${(ill.geo_dist).toFixed(3)} AU from Earth`, kind: 'opposition', focus: id, viewFrom: 'earth' });
    }
    for (const body of [Astronomy.Body.Mercury, Astronomy.Body.Venus]) {
      let t = t0;
      for (let k = 0; k < 3; k++) {
        const e = Astronomy.SearchMaxElongation(body, t);
        push({ ut: e.time.ut, title: `${body} greatest ${e.visibility} elongation`, detail: `${e.elongation.toFixed(1)}° from the Sun`, kind: 'elongation', focus: String(body).toLowerCase(), viewFrom: 'earth' });
        t = e.time.AddDays(10);
      }
      try {
        const tr = Astronomy.SearchTransit(body, t0);
        push({ ut: tr.peak.ut, title: `Transit of ${body}`, detail: `${body} crosses the solar disc`, kind: 'transit', focus: String(body).toLowerCase(), viewFrom: 'earth' });
      } catch { /* none in range */ }
    }
    const y = Astronomy.MakeTime(t0).date.getUTCFullYear();
    for (const yy of [y, y + 1, y + 2]) {
      const s = Astronomy.Seasons(yy);
      push({ ut: s.mar_equinox.ut, title: 'March equinox', detail: 'Sun crosses the celestial equator northward', kind: 'season', focus: 'earth', viewFrom: 'sun' });
      push({ ut: s.jun_solstice.ut, title: 'June solstice', detail: 'Northern summer / southern winter begins', kind: 'season', focus: 'earth', viewFrom: 'sun' });
      push({ ut: s.sep_equinox.ut, title: 'September equinox', detail: 'Sun crosses the celestial equator southward', kind: 'season', focus: 'earth', viewFrom: 'sun' });
      push({ ut: s.dec_solstice.ut, title: 'December solstice', detail: 'Northern winter / southern summer begins', kind: 'season', focus: 'earth', viewFrom: 'sun' });
    }
    let mq = Astronomy.SearchMoonQuarter(t0);
    const names = ['New Moon', 'First quarter', 'Full Moon', 'Last quarter'];
    for (let k = 0; k < 8; k++) {
      push({ ut: mq.time.ut, title: names[mq.quarter], detail: 'Lunar phase', kind: 'moon', focus: 'moon', viewFrom: 'earth' });
      mq = Astronomy.NextMoonQuarter(mq);
    }
    for (const body of [Astronomy.Body.Earth, Astronomy.Body.Mars]) {
      const a = Astronomy.SearchPlanetApsis(body, t0);
      push({ ut: a.time.ut, title: `${body} at ${a.kind === Astronomy.ApsisKind.Pericenter ? 'perihelion' : 'aphelion'}`, detail: `${a.dist_au.toFixed(5)} AU from the Sun`, kind: 'apsis', focus: String(body).toLowerCase(), viewFrom: 'sun' });
    }
  } catch (e) {
    console.warn('event search failed', e);
  }
  for (const sc of craft) {
    for (const enc of sc.encounters) {
      const u = enc.jd - J2000 - 69.2 / 86400;
      const name = BODY_MAP.get(enc.center)?.name ?? enc.center;
      push({ ut: u, title: `${sc.meta.name} ${enc.tour ? 'arrives at' : 'flies past'} ${name}`, detail: enc.tour ? 'Start of orbital operations' : `Closest approach ${Math.round(enc.distance).toLocaleString('en-US')} km from the centre`, kind: 'spacecraft', focus: `sc-${sc.meta.id}` });
    }
  }
  ev.sort((a, b) => a.ut - b.ut);
  return ev;
}

/** All spacecraft encounters (past and future), for the mission timeline. */
export function missionMilestones(craft: Spacecraft[]): SkyEvent[] {
  const out: SkyEvent[] = [];
  for (const sc of craft) {
    out.push({ ut: sc.meta.start - J2000, title: `${sc.meta.name} trajectory begins`, detail: 'Launch / start of JPL ephemeris', kind: 'spacecraft', focus: `sc-${sc.meta.id}`, icon: '✦' });
    for (const enc of sc.encounters) {
      const name = BODY_MAP.get(enc.center)?.name ?? enc.center;
      out.push({ ut: enc.jd - J2000, title: `${sc.meta.name} · ${name}${enc.tour ? ' arrival' : ' flyby'}`, detail: enc.tour ? `Orbital tour, closest ${Math.round(enc.distance).toLocaleString('en-US')} km` : `Closest approach ${Math.round(enc.distance).toLocaleString('en-US')} km`, kind: 'spacecraft', focus: `sc-${sc.meta.id}`, icon: '✦' });
    }
  }
  return out.sort((a, b) => a.ut - b.ut);
}

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
