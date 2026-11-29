import { AU_KM, C_KMS } from '../core/constants';
import { utToDate } from '../core/clock';

export function fmtDistance(km: number): string {
  if (!isFinite(km)) return '—';
  if (km < 1) return `${(km * 1000).toFixed(0)} m`;
  if (km < 1e6) return `${Math.round(km).toLocaleString('en-US')} km`;
  if (km < 0.05 * AU_KM) return `${(km / 1e6).toFixed(3)} million km`;
  return `${(km / AU_KM).toFixed(km < 10 * AU_KM ? 4 : 2)} AU`;
}

export function fmtLightTime(km: number): string {
  const s = km / C_KMS;
  if (s < 60) return `${s.toFixed(2)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
  return `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`;
}

export function fmtSpeed(kms: number): string {
  return `${kms.toFixed(kms < 10 ? 3 : 2)} km/s`;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function fmtDate(ut: number): { date: string; time: string } {
  const d = utToDate(ut);
  const y = d.getUTCFullYear();
  const ys = y < 0 ? `${-y + 1} BC` : y < 1000 ? pad(y, 4) : String(y);
  return {
    date: `${ys}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`,
  };
}

export function fmtDay(ut: number) {
  const d = utToDate(ut);
  return d.toLocaleDateString('en-GB', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
}

export function fmtDateTime(ut: number) {
  const f = fmtDate(ut);
  return `${f.date} ${f.time.slice(0, 5)} UTC`;
}

export function fmtRelative(daysFromNow: number) {
  const a = Math.abs(daysFromNow);
  const s = daysFromNow < 0 ? 'ago' : 'from now';
  if (a < 1) return `${Math.round(a * 24)} h ${s}`;
  if (a < 60) return `${Math.round(a)} days ${s}`;
  if (a < 730) return `${(a / 30.44).toFixed(0)} months ${s}`;
  return `${(a / 365.25).toFixed(1)} years ${s}`;
}
