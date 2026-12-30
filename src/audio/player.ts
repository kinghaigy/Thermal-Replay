import type { VarioParams } from './params';
import { VarioPlanner, VarioVoice } from './synth';

export interface PlayerSource {
  duration: number; // seconds of source time
  vzAt: (t: number) => number; // source time -> vertical speed (m/s)
}

export interface PlayerState { pos: number; vz: number; playing: boolean }

/** Real-time vario player with look-ahead scheduling, time-warp, seek and loop. */
export class VarioPlayer {
  private ctx: AudioContext | null = null;
  private voice: VarioVoice | null = null;
  private planner: VarioPlanner | null = null;
  private src: PlayerSource | null = null;
  private params!: VarioParams;
  private p0 = 0;
  private a0 = 0;
  private timer = 0;
  private raf = 0;
  playing = false;
  speed = 1;
  loop = false;
  onTick: (s: PlayerState) => void = () => {};
  onEnd: () => void = () => {};

  setParams(p: VarioParams) {
    this.params = p;
    if (!this.ctx) return;
    const pos = this.position();
    this.rebuild();
    this.p0 = pos;
    this.a0 = this.ctx.currentTime;
    this.planner?.reset(this.ctx.currentTime + 0.02);
  }

  load(src: PlayerSource, params: VarioParams) {
    this.stop();
    this.src = src;
    this.params = params;
    if (this.ctx) this.rebuild();
    this.p0 = 0;
    this.emit();
  }

  private ensureCtx() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (!this.voice) this.rebuild();
  }

  private rebuild() {
    if (!this.ctx) return;
    this.voice?.silence(this.ctx.currentTime);
    this.voice?.dispose();
    this.voice = new VarioVoice(this.ctx, this.params);
    this.planner = new VarioPlanner(this.params);
  }

  position(): number {
    if (!this.ctx || !this.playing) return this.p0;
    return this.p0 + (this.ctx.currentTime - this.a0) * this.speed;
  }

  private rebase(pos: number) {
    this.p0 = pos;
    if (this.ctx) {
      this.a0 = this.ctx.currentTime;
      this.voice?.silence(this.ctx.currentTime);
      this.planner?.reset(this.ctx.currentTime + 0.02);
    }
  }

  play() {
    if (!this.src) return;
    this.ensureCtx();
    if (this.p0 >= this.src.duration - 0.05) this.p0 = 0;
    this.playing = true;
    this.rebase(this.p0);
    this.startTimers();
  }

  private startTimers() {
    this.stopTimers();
    this.timer = window.setInterval(() => this.schedule(), 40);
    const loop = () => { this.emit(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
    this.schedule();
  }

  private stopTimers() { clearInterval(this.timer); cancelAnimationFrame(this.raf); }

  private schedule() {
    if (!this.ctx || !this.planner || !this.voice || !this.src) return;
    const src = this.src;
    const { a0, p0, speed } = this;
    const posAt = (a: number) => p0 + (a - a0) * speed;
    if (this.position() >= src.duration) {
      if (this.loop) { this.rebase(0); return; }
      this.pause();
      this.p0 = src.duration;
      this.emit();
      this.onEnd();
      return;
    }
    const ev = this.planner.plan(this.ctx.currentTime + 0.3, (a) => src.vzAt(Math.min(src.duration, Math.max(0, posAt(a)))));
    for (const e of ev) this.voice.apply(e);
  }

  pause() {
    if (!this.playing) return;
    this.p0 = this.position();
    this.playing = false;
    this.stopTimers();
    if (this.ctx) this.voice?.silence(this.ctx.currentTime);
    this.emit();
  }

  stop() { this.pause(); this.p0 = 0; this.emit(); }

  seek(pos: number) {
    const p = Math.max(0, Math.min(this.src?.duration ?? 0, pos));
    if (this.playing) this.rebase(p); else this.p0 = p;
    this.emit();
  }

  setSpeed(s: number) {
    const pos = this.position();
    this.speed = s;
    if (this.playing) this.rebase(pos);
  }

  private emit() {
    const pos = Math.min(this.src?.duration ?? 0, this.position());
    this.onTick({ pos, vz: this.src ? this.src.vzAt(pos) : 0, playing: this.playing });
  }

  dispose() { this.stop(); void this.ctx?.close(); this.ctx = null; this.voice = null; }
}
