import type { AltSource, Fixes, Grid } from './types';

const R = 6371000;

export function distM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dx = ((lon2 - lon1) * Math.PI) / 180 * Math.cos(((lat1 + lat2) / 360) * Math.PI) * R;
  const dy = ((lat2 - lat1) * Math.PI) / 180 * R;
  return Math.hypot(dx, dy);
}

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

export function medianFilter(a: number[], win: number): number[] {
  const h = Math.floor(win / 2);
  return a.map((_, i) => {
    const lo = Math.max(0, i - h), hi = Math.min(a.length - 1, i + h);
    return median(a.slice(lo, hi + 1));
  });
}

/** Savitzky-Golay (quadratic) first derivative; unit = per sample. */
export function sgDerivative(a: number[], win: number, dt: number): number[] {
  const m = Math.floor(win / 2);
  let denom = 0;
  for (let k = -m; k <= m; k++) denom += k * k;
  const n = a.length;
  return a.map((_, i) => {
    let s = 0;
    for (let k = -m; k <= m; k++) s += k * a[Math.min(n - 1, Math.max(0, i + k))];
    return s / denom / dt;
  });
}

function movingAvg(a: number[], half: number): number[] {
  const n = a.length;
  const pre = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + a[i];
  return a.map((_, i) => {
    const lo = Math.max(0, i - half), hi = Math.min(n - 1, i + half);
    return (pre[hi + 1] - pre[lo]) / (hi - lo + 1);
  });
}
export { movingAvg };

interface Clean { t: number[]; lat: number[]; lon: number[]; alt: number[]; src: 'baro' | 'gnss' | 'mixed' }

/** Reject GPS spikes, pick altitude source (baro preferred, GNSS fallback offset-matched). */
export function cleanFixes(f: Fixes, source: AltSource): Clean {
  const n = f.t.length;
  const baroIdx: number[] = [];
  for (let i = 0; i < n; i++) if (Number.isFinite(f.pAlt[i])) baroIdx.push(i);
  const baroShare = n ? baroIdx.length / n : 0;
  const diffs = baroIdx.filter((i) => Number.isFinite(f.gAlt[i])).map((i) => f.gAlt[i] - f.pAlt[i]);
  const offset = diffs.length ? median(diffs) : 0;
  const useBaro = source === 'baro' ? baroIdx.length > 0 : source === 'auto' ? baroShare >= 0.2 : false;
  let usedB = 0, usedG = 0;
  const t: number[] = [], lat: number[] = [], lon: number[] = [], alt: number[] = [];
  let rejected = 0;
  for (let i = 0; i < n; i++) {
    let a: number;
    if (useBaro && Number.isFinite(f.pAlt[i])) { a = f.pAlt[i]; usedB++; }
    else if (Number.isFinite(f.gAlt[i])) { a = useBaro ? f.gAlt[i] - offset : f.gAlt[i]; usedG++; }
    else if (Number.isFinite(f.pAlt[i])) { a = f.pAlt[i]; usedB++; }
    else continue;
    const k = t.length - 1;
    if (k >= 0) {
      const dtt = f.t[i] - t[k];
      if (dtt <= 0) continue;
      const speed = distM(lat[k], lon[k], f.lat[i], f.lon[i]) / dtt;
      const vs = Math.abs(a - alt[k]) / dtt;
      if ((speed > 90 || vs > 60) && rejected < 5) { rejected++; continue; }
      rejected = 0;
    }
    t.push(f.t[i]); lat.push(f.lat[i]); lon.push(f.lon[i]); alt.push(a);
  }
  return { t, lat, lon, alt, src: usedB && usedG ? 'mixed' : usedB ? 'baro' : 'gnss' };
}

function interp(t: number[], v: number[], dt: number, t0: number, n: number): number[] {
  const out = new Array<number>(n);
  let j = 0;
  for (let k = 0; k < n; k++) {
    const tt = t0 + k * dt;
    while (j < t.length - 2 && t[j + 1] < tt) j++;
    const a = t[j], b = t[Math.min(j + 1, t.length - 1)];
    const w = b > a ? Math.min(1, Math.max(0, (tt - a) / (b - a))) : 0;
    out[k] = v[j] + (v[Math.min(j + 1, v.length - 1)] - v[j]) * w;
  }
  return out;
}

const odd = (x: number) => { const r = Math.max(3, Math.round(x)); return r % 2 ? r : r + 1; };

/** Resample fixes onto a uniform time grid and derive smoothed vertical speed and turn rate. */
export function buildGrid(f: Fixes, source: AltSource, dt: number, smoothSec: number): Grid | null {
  const c = cleanFixes(f, source);
  if (c.t.length < 3) return null;
  const t0 = Math.ceil(c.t[0] / dt) * dt;
  const n = Math.floor((c.t[c.t.length - 1] - t0) / dt) + 1;
  if (n < 3) return null;
  const rawAlt = interp(c.t, c.alt, dt, t0, n);
  const lat = interp(c.t, c.lat, dt, t0, n);
  const lon = interp(c.t, c.lon, dt, t0, n);
  const alt = medianFilter(rawAlt, odd(5 / dt));
  const vz = sgDerivative(alt, odd(smoothSec / dt), dt);

  const cosL = Math.cos((lat[0] * Math.PI) / 180);
  const x = lon.map((v) => ((v - lon[0]) * Math.PI) / 180 * cosL * R);
  const y = lat.map((v) => ((v - lat[0]) * Math.PI) / 180 * R);
  const course = x.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    return Math.atan2(x[b] - x[a], y[b] - y[a]);
  });
  const h = Math.max(1, Math.round(3 / dt));
  const raw = course.map((_, i) => {
    const a = Math.max(0, i - h), b = Math.min(n - 1, i + h);
    let d = course[b] - course[a];
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return ((d * 180) / Math.PI) / ((b - a) * dt || 1);
  });
  const turnRate = movingAvg(raw, Math.max(1, Math.round(4 / dt)));
  const speed = x.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    return Math.hypot(x[b] - x[a], y[b] - y[a]) / ((b - a) * dt || 1);
  });
  return { t0, dt, n, alt, vz, lat, lon, turnRate, speed, usedSource: c.src };
}
