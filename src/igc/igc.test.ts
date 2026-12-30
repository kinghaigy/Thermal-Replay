import { describe, expect, it } from 'vitest';
import { parseIgc } from './parser';
import { generateSampleIgcs } from './sample';
import { analyzeFlight } from './thermals';
import { DEFAULT_DETECT } from './types';

describe('igc', () => {
  it('handles midnight rollover and ignores G records', () => {
    const txt = ['HFDTE010124', 'B2359580000000N00000000EA0100001000', 'B0000020000000N00000000EA0100501005', 'GABCDEF'].join('\n');
    const p = parseIgc(txt);
    expect(p.fixes.t.length).toBe(2);
    expect(p.fixes.t[1] - p.fixes.t[0]).toBe(4);
  });
  it('detects thermals in sample flights', () => {
    const [a, b] = generateSampleIgcs().map((s, i) => ({ id: 'f' + i, ...parseIgc(s.text, s.name) }));
    expect(a.pilot).toBe('Hannah Roberts');
    const ra = analyzeFlight(a, DEFAULT_DETECT), rb = analyzeFlight(b, DEFAULT_DETECT);
    console.log(ra.thermals.map((t) => [t.duration, t.gain.toFixed(0), t.avgClimbRate.toFixed(2), t.peakClimbRate.toFixed(2), t.maxWindowClimb.toFixed(2)]));
    console.log(rb.thermals.map((t) => [t.duration, t.gain.toFixed(0), t.avgClimbRate.toFixed(2), t.peakClimbRate.toFixed(2), t.maxWindowClimb.toFixed(2)]));
    expect(ra.thermals.length).toBe(3);
    expect(rb.thermals.length).toBe(2);
    // GPS spike must not create fake climb
    expect(Math.max(...ra.grid!.alt)).toBeLessThan(2400);
  });
});
