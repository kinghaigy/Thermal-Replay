export interface SampleFile { name: string; text: string }

function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Seg = { kind: 'glide'; dur: number; hdg: number } | { kind: 'thermal'; dur: number; climb: number; radius: number };

interface PilotSpec {
  pilot: string; glider: string; compId: string; seed: number;
  start: [number, number]; startAlt: number; startSod: number;
  segs: Seg[]; gapAt?: [number, number]; spikeAt?: number; noBaroAfter?: number; fastRateAfter?: number;
}

const pad = (n: number, w: number) => String(Math.round(n)).padStart(w, '0');
function latStr(v: number) { const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60; return pad(d, 2) + pad(m * 1000, 5) + (v < 0 ? 'S' : 'N'); }
function lonStr(v: number) { const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60; return pad(d, 3) + pad(m * 1000, 5) + (v < 0 ? 'W' : 'E'); }

function generate(p: PilotSpec, date: string): string {
  const rnd = rng(p.seed);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * 2;
  const out: string[] = [
    'AXXX001Synthetic Thermal Vario Lab',
    `HFDTE${date}`,
    `HFPLTPILOTINCHARGE:${p.pilot}`,
    `HFGTYGLIDERTYPE:${p.glider}`,
    `HFCIDCOMPETITIONID:${p.compId}`,
    'HFFTYFRTYPE:Thermal Vario Lab Generator',
    'I023638FXA3940SIU',
    'LXXXSYNTH non-standard manufacturer record',
  ];
  let x = 0, y = 0, alt = p.startAlt, sod = p.startSod;
  let heading = 0;
  const step = 0.25;
  let tSim = 0, nextFix = 0;
  const cosL = Math.cos((p.start[0] * Math.PI) / 180);
  const wind = [2.5, 1.0];
  let spiked = false;
  for (const seg of p.segs) {
    const n = Math.round(seg.dur / step);
    let ang = rnd() * 6.28;
    for (let i = 0; i < n; i++) {
      if (seg.kind === 'glide') {
        const h = (seg.hdg * Math.PI) / 180;
        x += (Math.sin(h) * 16 + wind[0]) * step; y += (Math.cos(h) * 16 + wind[1]) * step;
        alt += (-0.9 + gauss() * 0.15) * step;
        heading = seg.hdg;
      } else {
        const w = 11 / seg.radius;
        ang += w * step;
        x += (Math.cos(ang) * 11 + wind[0] * 0.6) * step; y += (-Math.sin(ang) * 11 + wind[1] * 0.6) * step;
        alt += (seg.climb * (0.75 + 0.5 * Math.sin(tSim / 17)) + gauss() * 0.4) * step;
      }
      tSim += step;
      const rate = p.fastRateAfter !== undefined && tSim > p.fastRateAfter ? 0.25 : 1;
      if (tSim + 1e-9 < nextFix) continue;
      nextFix = tSim + rate;
      if (p.gapAt && tSim > p.gapAt[0] && tSim < p.gapAt[1]) continue;
      const t = sod + Math.floor(tSim);
      let la = p.start[0] + y / 111320, lo = p.start[1] + x / (111320 * cosL);
      let ga = alt + 6 + gauss() * 1.2, pa = alt + gauss() * 0.25;
      if (p.spikeAt !== undefined && !spiked && tSim > p.spikeAt) { spiked = true; la += 0.04; ga += 480; pa = alt; }
      if (p.noBaroAfter !== undefined && tSim > p.noBaroAfter) pa = 0;
      const tt = t % 86400;
      out.push(`B${pad(Math.floor(tt / 3600), 2)}${pad(Math.floor((tt % 3600) / 60), 2)}${pad(tt % 60, 2)}${latStr(la)}${lonStr(lo)}A${pad(Math.max(0, pa), 5)}${pad(Math.max(0, ga), 5)}`);
    }
  }
  void heading;
  out.push('LFLYSYNTH manufacturer note');
  out.push('GREALLYNOTAREALSIGNATURE0123456789ABCDEF', 'G0123456789ABCDEF0123456789ABCDEF');
  return out.join('\r\n') + '\r\n';
}

/** Two synthetic pilots, 2-3 thermals each, with noise, a sample-rate change, a data gap, a GPS spike and G records. */
export function generateSampleIgcs(): SampleFile[] {
  const date = '150126';
  const a: PilotSpec = {
    pilot: 'Hannah Roberts', glider: 'Ozone Zeno', compId: 'HR', seed: 11,
    start: [-30.7, 150.7], startAlt: 1650, startSod: 2 * 3600 + 30 * 60,
    segs: [
      { kind: 'glide', dur: 60, hdg: 70 },
      { kind: 'thermal', dur: 170, climb: 2.6, radius: 55 },
      { kind: 'glide', dur: 240, hdg: 80 },
      { kind: 'thermal', dur: 220, climb: 4.1, radius: 60 },
      { kind: 'glide', dur: 200, hdg: 95 },
      { kind: 'thermal', dur: 150, climb: 1.4, radius: 50 },
      { kind: 'glide', dur: 120, hdg: 100 },
    ],
    spikeAt: 300, fastRateAfter: 500,
  };
  const b: PilotSpec = {
    pilot: 'Ben Walker', glider: 'Advance Iota', compId: 'BW', seed: 29,
    start: [-30.705, 150.695], startAlt: 1600, startSod: 2 * 3600 + 34 * 60,
    segs: [
      { kind: 'glide', dur: 90, hdg: 75 },
      { kind: 'thermal', dur: 200, climb: 3.2, radius: 65 },
      { kind: 'glide', dur: 260, hdg: 85 },
      { kind: 'thermal', dur: 180, climb: 2.0, radius: 55 },
      { kind: 'glide', dur: 150, hdg: 90 },
    ],
    gapAt: [380, 400], noBaroAfter: 600,
  };
  return [
    { name: 'sample_hannah_roberts.igc', text: generate(a, date) },
    { name: 'sample_ben_walker.igc', text: generate(b, date) },
  ];
}
