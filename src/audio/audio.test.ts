import { describe, expect, it } from 'vitest';
import { BUILTIN_PRESETS } from './params';
import { sweepVz } from './render';
import { VarioPlanner } from './synth';
import { encodeWav } from './wav';

describe('audio', () => {
  it('planner: sink drone, silence, then faster beeps with higher pitch as climb grows', () => {
    const p = new VarioPlanner(BUILTIN_PRESETS[0].params);
    const ev = p.plan(16, sweepVz);
    expect(ev[0].kind).toBe('drone');
    const beeps = ev.filter((e) => e.kind === 'beep');
    expect(beeps.length).toBeGreaterThan(20);
    expect(beeps[beeps.length - 1].freq).toBeGreaterThan(beeps[0].freq);
    const gapEarly = beeps[1].t - beeps[0].t, n = beeps.length;
    expect(beeps[n - 1].t - beeps[n - 2].t).toBeLessThan(gapEarly);
    expect(Math.max(...beeps.map((b) => b.freq))).toBeLessThanOrEqual(BUILTIN_PRESETS[0].params.maxFreq);
  });
  it('wav encoder writes a valid header and sizes', async () => {
    for (const bits of [16, 24] as const) {
      const b = await encodeWav(new Float32Array(100), 44100, bits).arrayBuffer();
      const v = new DataView(b);
      expect(b.byteLength).toBe(44 + 100 * (bits / 8));
      expect(v.getUint16(34, true)).toBe(bits);
    }
  });
});
