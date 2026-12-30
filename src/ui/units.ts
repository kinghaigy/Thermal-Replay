export type AltUnit = 'm' | 'ft';
export type SpeedUnit = 'm/s' | 'kn';

const M_TO_FT = 3.28084;
const MS_TO_KN = 1.943844;

export const altTo = (u: AltUnit, m: number) => (u === 'ft' ? m * M_TO_FT : m);
export const altFrom = (u: AltUnit, v: number) => (u === 'ft' ? v / M_TO_FT : v);
export const spdTo = (u: SpeedUnit, ms: number) => (u === 'kn' ? ms * MS_TO_KN : ms);
export const spdFrom = (u: SpeedUnit, v: number) => (u === 'kn' ? v / MS_TO_KN : v);

export function fmtSpd(u: SpeedUnit, ms: number, signed = false, dp = 1): string {
  const v = spdTo(u, ms);
  return (signed && v >= 0 ? '+' : '') + v.toFixed(dp);
}
export function fmtAlt(u: AltUnit, m: number, dp = 0): string {
  return altTo(u, m).toFixed(dp);
}
export function fmtDur(s: number): string {
  const m = Math.floor(s / 60), r = Math.round(s % 60);
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** Climb-rate colour classes (m/s): <1 blue, 1-2 green, 2-3.5 amber, >3.5 red. */
export function climbColor(ms: number): string {
  if (ms < 1) return '#22b8e6';
  if (ms < 2) return '#2fb344';
  if (ms < 3.5) return '#f5a623';
  return '#e8452c';
}
