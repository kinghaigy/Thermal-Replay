export interface Fixes {
  t: number[]; // epoch seconds (UTC), midnight rollovers resolved
  lat: number[];
  lon: number[];
  pAlt: number[]; // pressure altitude (m); NaN when missing/zero
  gAlt: number[]; // GNSS altitude (m); NaN when missing
}

export interface Flight {
  id: string;
  fileName: string;
  pilot: string;
  glider: string;
  compId: string;
  task: string;
  date: string; // YYYY-MM-DD
  fixes: Fixes;
  thermals?: Thermal[];
  analysisKey?: string;
}

export type AltSource = 'auto' | 'baro' | 'gnss';

export interface Grid {
  t0: number;
  dt: number;
  n: number;
  alt: number[]; // despiked altitude on uniform grid
  vz: number[]; // smoothed vertical speed (m/s)
  lat: number[];
  lon: number[];
  turnRate: number[]; // signed deg/s, smoothed
  speed: number[]; // ground speed m/s
  usedSource: 'baro' | 'gnss' | 'mixed';
}

export interface DetectOptions {
  gridDt: number; // seconds
  altSource: AltSource;
  minDuration: number; // s
  minGain: number; // m
  maxGap: number; // s
  minTurnRate: number; // deg/s
  windowSec: number; // sliding climb window
  smoothSec: number; // vertical-speed smoothing window
}

export const DEFAULT_DETECT: DetectOptions = {
  gridDt: 1,
  altSource: 'auto',
  minDuration: 30,
  minGain: 80,
  maxGap: 15,
  minTurnRate: 4,
  windowSec: 20,
  smoothSec: 7,
};

export interface Thermal {
  id: string;
  flightId: string;
  startIdx: number;
  endIdx: number;
  startT: number;
  endT: number;
  duration: number;
  gain: number;
  minAlt: number;
  maxAlt: number;
  avgClimbRate: number;
  peakClimbRate: number;
  maxWindowClimb: number;
  windowSec: number;
  turns: number;
  avgBank: number; // degrees
  entryLat: number;
  entryLon: number;
  centerLat: number;
  centerLon: number;
}
