import type { VarioParams } from './params';
import { VarioPlanner, VarioVoice } from './synth';

export const EXPORT_SAMPLE_RATE = 44100;
const TAIL = 0.3;

export function exportDuration(sourceSeconds: number, speed: number): number {
  return sourceSeconds / speed;
}

/** Deterministic offline render of a vario track. `speed` is the time-warp factor. */
export async function renderVario(
  params: VarioParams, vzAt: (t: number) => number, sourceSeconds: number, speed: number,
  sampleRate = EXPORT_SAMPLE_RATE,
): Promise<Float32Array> {
  const dur = exportDuration(sourceSeconds, speed);
  const ctx = new OfflineAudioContext(1, Math.ceil((dur + TAIL) * sampleRate), sampleRate);
  const voice = new VarioVoice(ctx, params);
  const planner = new VarioPlanner(params);
  const ev = planner.plan(dur, (a) => vzAt(Math.min(sourceSeconds, a * speed)));
  for (const e of ev) voice.apply(e);
  voice.finish();
  const buf = await ctx.startRendering();
  const data = buf.getChannelData(0).slice();
  // Safety net: normalise only if something somehow exceeds full-scale.
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  if (peak > 0.98) for (let i = 0; i < data.length; i++) data[i] *= 0.98 / peak;
  return data;
}

export const SWEEP_MIN = -3;
export const SWEEP_MAX = 8;
const SWEEP_RAMP = 22;
const SWEEP_HOLD = 4; // dwell at the top so the full +8 m/s is actually heard
export const SWEEP_SECONDS = SWEEP_RAMP + SWEEP_HOLD;
/** Test sweep: SWEEP_MIN to SWEEP_MAX m/s over SWEEP_SECONDS. */
export function sweepVz(t: number): number {
  return SWEEP_MIN + (SWEEP_MAX - SWEEP_MIN) * Math.min(1, Math.max(0, t / SWEEP_RAMP));
}
