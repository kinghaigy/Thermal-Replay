import type { VarioParams, Waveform } from './params';

export type VzFn = (audioTime: number) => number;
export interface ToneEvent { t: number; dur: number; freq: number; kind: 'beep' | 'drone' }

/** Converts vertical speed over (audio) time into tone events. Shared by live playback and offline render. */
export class VarioPlanner {
  next = 0;
  constructor(public p: VarioParams) {}

  reset(t: number) { this.next = t; }

  climbFreq(v: number): number {
    const f = this.p.baseFreq * Math.pow(2, (this.p.semitonesPerMs * Math.max(0, v)) / 12);
    return Math.min(this.p.maxFreq, f);
  }

  plan(until: number, vzAt: VzFn): ToneEvent[] {
    const p = this.p, out: ToneEvent[] = [];
    const att = p.attackMs / 1000, rel = p.releaseMs / 1000;
    while (this.next < until) {
      const t = this.next, v = vzAt(t);
      if (v >= p.liftThreshold) {
        const vc = p.cadenceStep > 0 ? Math.floor(Math.max(0, v) / p.cadenceStep) * p.cadenceStep : Math.max(0, v);
        const cad = Math.min(p.cadenceMax, p.cadenceBase + p.cadencePerMs * vc);
        const period = 1 / cad;
        const on = Math.max(att + 0.005, Math.min(p.duty * period, period - rel));
        out.push({ t, dur: on, freq: this.climbFreq(v), kind: 'beep' });
        this.next = t + period;
      } else if (p.buzzerEnabled && v >= p.buzzerLow) {
        out.push({ t, dur: 0.04, freq: p.buzzerFreq, kind: 'beep' });
        this.next = t + 0.08;
      } else if (p.sinkEnabled && v <= p.sinkThreshold) {
        const f = Math.max(70, p.sinkBaseFreq + p.sinkHzPerMs * (v - p.sinkThreshold));
        out.push({ t, dur: 0.05, freq: f, kind: 'drone' });
        this.next = t + 0.05;
      } else {
        this.next = t + 0.05;
      }
    }
    return out;
  }
}

const PEAK = 0.5;

function wave(ctx: BaseAudioContext, shape: Waveform): PeriodicWave | null {
  if (shape === 'sine') return null;
  const N = 12;
  const real = new Float32Array(N), imag = new Float32Array(N);
  for (let n = 1; n < N; n += 2) {
    imag[n] = shape === 'triangle' ? (((n - 1) / 2) % 2 ? -1 : 1) / (n * n) : 1 / n / (1 + (n * n) / 30);
  }
  return ctx.createPeriodicWave(real, imag);
}

/** Single-oscillator voice with click-free envelopes and a limiter on the output. */
export class VarioVoice {
  private osc: OscillatorNode;
  private env: GainNode;
  private droneEnd = -1;
  private open = false;
  private rel: number;
  private peak: number;

  constructor(ctx: BaseAudioContext, private p: VarioParams, dest: AudioNode = ctx.destination) {
    this.rel = p.releaseMs / 1000;
    this.peak = PEAK * p.volume;
    this.osc = ctx.createOscillator();
    const w = wave(ctx, p.waveform);
    if (w) this.osc.setPeriodicWave(w); else this.osc.type = 'sine';
    this.env = ctx.createGain();
    this.env.gain.value = 0;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -6; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.05;
    this.osc.connect(this.env).connect(lim).connect(dest);
    this.osc.start(0);
  }

  private closeDrone() {
    if (!this.open) return;
    const g = this.env.gain;
    g.setValueAtTime(this.peak * 0.8, this.droneEnd);
    g.linearRampToValueAtTime(0, this.droneEnd + Math.max(0.01, this.rel));
    this.open = false;
  }

  apply(ev: ToneEvent) {
    const g = this.env.gain, f = this.osc.frequency;
    const att = Math.max(0.002, this.p.attackMs / 1000), rel = Math.max(0.005, this.rel);
    if (ev.kind === 'drone') {
      f.setValueAtTime(ev.freq, ev.t);
      if (!(this.open && Math.abs(this.droneEnd - ev.t) < 1e-3)) {
        this.closeDrone();
        g.setValueAtTime(0, ev.t);
        g.linearRampToValueAtTime(this.peak * 0.8, ev.t + Math.max(att, 0.02));
      }
      this.open = true;
      this.droneEnd = ev.t + ev.dur;
      return;
    }
    this.closeDrone();
    f.setValueAtTime(ev.freq, ev.t);
    g.setValueAtTime(0, ev.t);
    g.linearRampToValueAtTime(this.peak, ev.t + att);
    g.setValueAtTime(this.peak, ev.t + Math.max(att, ev.dur));
    g.linearRampToValueAtTime(0, ev.t + Math.max(att, ev.dur) + rel);
  }

  /** Close any open drone tone (call once all events have been applied). */
  finish() { this.closeDrone(); }

  silence(now: number) {
    this.open = false;
    const g = this.env.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0, now, 0.01);
  }

  dispose() { try { this.osc.stop(); } catch { /* already stopped */ } this.osc.disconnect(); this.env.disconnect(); }
}
