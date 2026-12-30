import type { Fixes, Flight } from './types';

export interface ParsedIgc extends Omit<Flight, 'id'> {}

function value(line: string, keyLen = 5): string {
  const i = line.indexOf(':');
  return (i >= 0 ? line.slice(i + 1) : line.slice(keyLen)).trim();
}

/** Parse IGC text. G records, I/J/L and other manufacturer records are ignored. */
export function parseIgc(text: string, fileName = 'track.igc'): ParsedIgc {
  const fixes: Fixes = { t: [], lat: [], lon: [], pAlt: [], gAlt: [] };
  let pilot = '', glider = '', compId = '', task = '';
  let dateParts: [number, number, number] | null = null;
  let dayOffset = 0;
  let prevSod = -1;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const c = line[0];
    if (c === 'B') {
      if (line.length < 24) continue;
      const hh = +line.slice(1, 3), mm = +line.slice(3, 5), ss = +line.slice(5, 7);
      const latD = +line.slice(7, 9), latM = +line.slice(9, 14) / 1000;
      const lonD = +line.slice(15, 18), lonM = +line.slice(18, 23) / 1000;
      const ns = line[14], ew = line[23];
      if ([hh, mm, ss, latD, latM, lonD, lonM].some(Number.isNaN)) continue;
      if ((ns !== 'N' && ns !== 'S') || (ew !== 'E' && ew !== 'W')) continue;
      let lat = latD + latM / 60;
      let lon = lonD + lonM / 60;
      if (ns === 'S') lat = -lat;
      if (ew === 'W') lon = -lon;
      const sod = hh * 3600 + mm * 60 + ss;
      if (prevSod >= 0 && sod < prevSod - 3600) dayOffset += 86400; // midnight rollover
      else if (prevSod >= 0 && sod < prevSod) continue; // small backwards jitter: drop
      prevSod = sod;
      const p = line.length >= 30 ? +line.slice(25, 30) : NaN;
      const g = line.length >= 35 ? +line.slice(30, 35) : NaN;
      fixes.t.push(sod + dayOffset);
      fixes.lat.push(lat);
      fixes.lon.push(lon);
      fixes.pAlt.push(Number.isFinite(p) && p !== 0 ? p : NaN);
      fixes.gAlt.push(Number.isFinite(g) ? g : NaN);
    } else if (c === 'H') {
      const key = line.slice(2, 5).toUpperCase();
      if (key === 'DTE') {
        const m = line.slice(5).match(/(\d{2})(\d{2})(\d{2})/);
        if (m) dateParts = [2000 + +m[3], +m[2], +m[1]];
      } else if (key === 'PLT') pilot = value(line);
      else if (key === 'GTY') glider = value(line);
      else if (key === 'CID') compId = value(line);
      else if (key === 'GID' && !glider) glider = value(line);
    } else if (c === 'C' && !task && line.length > 25) {
      task = line.slice(25).trim();
    }
  }

  const [y, mo, d] = dateParts ?? [2000, 1, 1];
  const base = Date.UTC(y, mo - 1, d) / 1000;
  fixes.t = fixes.t.map((t) => t + base);
  const date = new Date(base * 1000).toISOString().slice(0, 10);
  return { fileName, pilot: pilot || 'Unknown pilot', glider, compId, task, date, fixes };
}

export function initials(name: string): string {
  const parts = name.split(/[\s.]+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 3).map((p) => p[0].toUpperCase() + '.').join('');
}
