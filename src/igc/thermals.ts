import { buildGrid, movingAvg } from './grid';
import type { DetectOptions, Flight, Grid, Thermal } from './types';

/** Highest average climb (m/s) over any `windowSec` window within [s, e]. */
export function windowClimb(g: Grid, s: number, e: number, windowSec: number): number {
  const w = Math.max(1, Math.min(e - s, Math.round(windowSec / g.dt)));
  let best = -Infinity;
  for (let i = s; i + w <= e; i++) best = Math.max(best, (g.alt[i + w] - g.alt[i]) / (w * g.dt));
  return Number.isFinite(best) ? best : (g.alt[e] - g.alt[s]) / (Math.max(1, e - s) * g.dt);
}

export function analysisKey(o: DetectOptions): string {
  return JSON.stringify(o);
}

export function detectThermals(flight: Pick<Flight, 'id'>, g: Grid, o: DetectOptions): Thermal[] {
  const half = Math.max(1, Math.round(5 / g.dt));
  const vzAvg = movingAvg(g.vz, half);
  const cand = g.turnRate.map((w, i) => Math.abs(w) >= o.minTurnRate && vzAvg[i] > 0.2);

  const runs: [number, number][] = [];
  let i = 0;
  while (i < g.n) {
    if (!cand[i]) { i++; continue; }
    let j = i;
    while (j + 1 < g.n && cand[j + 1]) j++;
    const last = runs[runs.length - 1];
    if (last && (i - last[1]) * g.dt <= o.maxGap) last[1] = j;
    else runs.push([i, j]);
    i = j + 1;
  }

  const out: Thermal[] = [];
  for (let [s, e] of runs) {
    while (s < e && g.vz[s] <= 0) s++;
    while (e > s && g.vz[e] <= 0) e--;
    const duration = (e - s) * g.dt;
    const gain = g.alt[e] - g.alt[s];
    if (duration < o.minDuration || gain < o.minGain) continue;

    let peak = -Infinity, minA = Infinity, maxA = -Infinity, turned = 0, bankSum = 0, bankN = 0;
    let sLat = 0, sLon = 0;
    for (let k = s; k <= e; k++) {
      peak = Math.max(peak, g.vz[k]);
      minA = Math.min(minA, g.alt[k]);
      maxA = Math.max(maxA, g.alt[k]);
      sLat += g.lat[k]; sLon += g.lon[k];
      const w = Math.abs(g.turnRate[k]);
      turned += w * g.dt;
      if (w >= o.minTurnRate) {
        bankSum += (Math.atan((g.speed[k] * ((w * Math.PI) / 180)) / 9.81) * 180) / Math.PI;
        bankN++;
      }
    }
    const cnt = e - s + 1;
    out.push({
      id: `${flight.id}#${out.length + 1}`,
      flightId: flight.id,
      startIdx: s, endIdx: e,
      startT: g.t0 + s * g.dt, endT: g.t0 + e * g.dt,
      duration, gain, minAlt: minA, maxAlt: maxA,
      avgClimbRate: gain / duration,
      peakClimbRate: peak,
      maxWindowClimb: windowClimb(g, s, e, o.windowSec),
      windowSec: o.windowSec,
      turns: turned / 360,
      avgBank: bankN ? bankSum / bankN : 0,
      entryLat: g.lat[s], entryLon: g.lon[s],
      centerLat: sLat / cnt, centerLon: sLon / cnt,
    });
  }
  return out;
}

export function analyzeFlight(f: Flight, o: DetectOptions): { grid: Grid | null; thermals: Thermal[] } {
  const grid = buildGrid(f.fixes, o.altSource, o.gridDt, o.smoothSec);
  return { grid, thermals: grid ? detectThermals(f, grid, o) : [] };
}
