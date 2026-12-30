export type Waveform = 'sine' | 'triangle' | 'soft-square';

/** All vertical-speed values are m/s internally; UI converts for display. */
export interface VarioParams {
  liftThreshold: number;
  buzzerEnabled: boolean;
  buzzerLow: number; // weak-lift ("thermal sniffer") band: buzzerLow .. liftThreshold
  buzzerFreq: number;
  sinkEnabled: boolean;
  sinkThreshold: number;
  sinkBaseFreq: number;
  sinkHzPerMs: number; // drone drops this many Hz per m/s beyond threshold
  baseFreq: number; // Hz at climb = 0
  semitonesPerMs: number;
  maxFreq: number;
  cadenceBase: number; // beeps/s at threshold
  cadencePerMs: number; // extra beeps/s per m/s
  cadenceMax: number;
  cadenceStep: number; // quantise climb for cadence (m/s); 0 = continuous
  duty: number; // 0.1..0.9 fraction of period that is "on"
  attackMs: number;
  releaseMs: number;
  waveform: Waveform;
  volume: number; // 0..1
}

export interface Preset {
  id: string;
  name: string;
  builtin: boolean;
  description: string;
  params: VarioParams;
}

const base: VarioParams = {
  liftThreshold: 0.2, buzzerEnabled: false, buzzerLow: -0.2, buzzerFreq: 180,
  sinkEnabled: true, sinkThreshold: -1.5, sinkBaseFreq: 260, sinkHzPerMs: 30,
  baseFreq: 600, semitonesPerMs: 2.2, maxFreq: 1600,
  cadenceBase: 1.6, cadencePerMs: 1.4, cadenceMax: 7, cadenceStep: 0,
  duty: 0.5, attackMs: 8, releaseMs: 25, waveform: 'sine', volume: 0.8,
};

const mk = (id: string, name: string, description: string, p: Partial<VarioParams>): Preset =>
  ({ id, name, builtin: true, description, params: { ...base, ...p } });

export const BUILTIN_PRESETS: Preset[] = [
  mk('flytec', 'Flytec / Bräuniger Classic', 'Punchy beep, ~650 Hz, stepped cadence ramp, deep continuous sink tone.', {
    baseFreq: 650, semitonesPerMs: 1.8, waveform: 'soft-square', cadenceBase: 1.5, cadencePerMs: 1.3, cadenceStep: 0.5,
    duty: 0.45, attackMs: 4, releaseMs: 15, sinkThreshold: -2.0, sinkBaseFreq: 220, sinkHzPerMs: 25, volume: 0.6,
  }),
  mk('naviter', 'Naviter / Oudie (SeeYou)', 'Smooth harmonic triangle tone, gentle pitch glide, tighter cadence in strong cores.', {
    baseFreq: 560, semitonesPerMs: 1.6, waveform: 'triangle', attackMs: 20, releaseMs: 45, duty: 0.55,
    cadenceBase: 1.4, cadencePerMs: 1.8, cadenceMax: 8, sinkThreshold: -1.8,
  }),
  mk('flymaster', 'Flymaster', 'Crisp mid-high pitch (~700 Hz+), weak-lift buzzer below threshold, pronounced cadence acceleration.', {
    baseFreq: 720, semitonesPerMs: 2.4, buzzerEnabled: true, buzzerLow: -0.2, buzzerFreq: 200, liftThreshold: 0.2,
    cadenceBase: 1.6, cadencePerMs: 2.2, cadenceMax: 9, duty: 0.4, attackMs: 5, releaseMs: 18, waveform: 'soft-square', volume: 0.6,
  }),
  mk('xctracer', 'XCTracer', 'Micro-vario: fast attack/release, responsive pitch tracking with minimal lag.', {
    baseFreq: 800, semitonesPerMs: 3.0, maxFreq: 2000, attackMs: 2, releaseMs: 8, duty: 0.35,
    cadenceBase: 2.5, cadencePerMs: 2.0, cadenceMax: 10, waveform: 'sine', sinkThreshold: -1.2,
  }),
  mk('skybean', 'SkyBean / Ultra-Simple', 'Minimalist clean sine beeps with a calm, uncluttered sink threshold.', {
    baseFreq: 600, semitonesPerMs: 1.4, maxFreq: 1200, cadenceBase: 1.2, cadencePerMs: 0.9, cadenceMax: 4,
    duty: 0.5, attackMs: 15, releaseMs: 35, sinkThreshold: -2.5, sinkEnabled: true, sinkBaseFreq: 300, sinkHzPerMs: 15,
  }),
];

export const DEFAULT_PRESET_ID = 'flytec';
