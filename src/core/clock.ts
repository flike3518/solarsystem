// Simulation clock. Time is kept as UT days since J2000 (astronomy-engine convention).
export const RATES: { label: string; daysPerSec: number }[] = [
  { label: 'Real time', daysPerSec: 1 / 86400 },
  { label: '1 min/s', daysPerSec: 60 / 86400 },
  { label: '10 min/s', daysPerSec: 600 / 86400 },
  { label: '1 hour/s', daysPerSec: 1 / 24 },
  { label: '6 hours/s', daysPerSec: 0.25 },
  { label: '1 day/s', daysPerSec: 1 },
  { label: '1 week/s', daysPerSec: 7 },
  { label: '1 month/s', daysPerSec: 30.436875 },
  { label: '6 months/s', daysPerSec: 182.62 },
  { label: '1 year/s', daysPerSec: 365.25 },
  { label: '10 years/s', daysPerSec: 3652.5 },
];

export const UT_MIN = -365250; // ~1000 AD
export const UT_MAX = 365250; // ~3000 AD

export function dateToUt(d: Date) {
  return d.getTime() / 86400000 - 10957.5;
}
export function utToDate(ut: number) {
  return new Date((ut + 10957.5) * 86400000);
}

export class Clock {
  ut = dateToUt(new Date());
  rateIndex = 0;
  direction = 1;
  paused = false;
  /** user-dragged custom rate (days/s), overrides the preset when set */
  custom: number | null = null;
  onJump?: () => void;

  get rate() {
    if (this.paused) return 0;
    return (this.custom ?? RATES[this.rateIndex].daysPerSec) * this.direction;
  }
  get rateLabel() {
    if (this.custom != null) return `${formatRate(this.custom)}`;
    return RATES[this.rateIndex].label;
  }
  tick(dtSec: number) {
    const before = this.ut;
    this.ut = Math.min(UT_MAX, Math.max(UT_MIN, this.ut + this.rate * dtSec));
    if (this.ut === before && this.rate !== 0) this.paused = true;
  }
  set(ut: number) {
    this.ut = Math.min(UT_MAX, Math.max(UT_MIN, ut));
    this.onJump?.();
  }
  now() {
    this.set(dateToUt(new Date()));
  }
  faster() {
    this.custom = null;
    if (this.direction < 0) {
      if (this.rateIndex === 0) this.direction = 1; else this.rateIndex--;
    } else this.rateIndex = Math.min(RATES.length - 1, this.rateIndex + 1);
    this.paused = false;
  }
  slower() {
    this.custom = null;
    if (this.direction > 0) {
      if (this.rateIndex === 0) this.direction = -1; else this.rateIndex--;
    } else this.rateIndex = Math.min(RATES.length - 1, this.rateIndex + 1);
    this.paused = false;
  }
}

export function formatRate(d: number) {
  const a = Math.abs(d) * 86400;
  if (a < 1.5) return 'Real time';
  if (a < 3600) return `${(a / 60).toFixed(a < 600 ? 1 : 0)} min/s`;
  if (a < 86400) return `${(a / 3600).toFixed(1)} hours/s`;
  if (a < 86400 * 60) return `${(a / 86400).toFixed(1)} days/s`;
  return `${(a / 86400 / 365.25).toFixed(2)} years/s`;
}
