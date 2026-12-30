import { strFromU8, unzipSync } from 'fflate';
import { BUILTIN_PRESETS, type Preset, type VarioParams } from '../audio/params';
import { VarioPlayer } from '../audio/player';
import { SWEEP_SECONDS, sweepVz } from '../audio/render';
import { allPresets, loadActiveId, loadCustom, saveActiveId } from '../audio/store';
import { parseIgc, initials } from '../igc/parser';
import { generateSampleIgcs } from '../igc/sample';
import { analysisKey, analyzeFlight } from '../igc/thermals';
import { buildGrid } from '../igc/grid';
import { DEFAULT_DETECT, type DetectOptions, type Flight, type Grid, type Thermal } from '../igc/types';
import { dbAllFlights, dbClear, dbPutFlight } from './db';
import type { AltUnit, SpeedUnit } from './units';

export type View = 'list' | 'map' | 'settings';
export type Metric = 'window' | 'peak' | 'avg';
export type SortKey = 'window' | 'peak' | 'avg' | 'pilot' | 'glider' | 'date' | 'gain' | 'duration';

export interface Settings {
  detect: DetectOptions;
  altUnit: AltUnit;
  speedUnit: SpeedUnit;
  metric: Metric;
  showTracks: boolean;
  minGain: number; // metres, list/map filter
  pilot: string;
  sortKey: SortKey;
  sortDir: 1 | -1;
}

const KEY_SETTINGS = 'tvl.settings';

function loadSettings(): Settings {
  const def: Settings = {
    detect: { ...DEFAULT_DETECT }, altUnit: 'm', speedUnit: 'm/s', metric: 'window', showTracks: true,
    minGain: 0, pilot: '', sortKey: 'window', sortDir: -1,
  };
  try {
    const s = JSON.parse(localStorage.getItem(KEY_SETTINGS) || '{}');
    return { ...def, ...s, detect: { ...DEFAULT_DETECT, ...(s.detect || {}) } };
  } catch { return def; }
}

export type Active = { kind: 'thermal'; id: string } | { kind: 'sweep' } | null;

export const app = {
  view: 'list' as View,
  flights: [] as Flight[],
  thermals: [] as Thermal[],
  settings: loadSettings(),
  customPresets: loadCustom(),
  activeId: loadActiveId(),
  working: null as unknown as VarioParams,
  dirty: false,
  selectedId: null as string | null,
  active: null as Active,
  message: '',
};

export const player = new VarioPlayer();
const listeners = new Set<() => void>();
const tickListeners = new Set<(s: { pos: number; vz: number; playing: boolean }) => void>();
export const subscribe = (fn: () => void) => { listeners.add(fn); };
export const onTick = (fn: (s: { pos: number; vz: number; playing: boolean }) => void) => { tickListeners.add(fn); };
export const notify = () => listeners.forEach((f) => f());
player.onTick = (s) => tickListeners.forEach((f) => f(s));

export function toast(msg: string) {
  app.message = msg;
  const el = document.getElementById('toast');
  if (el) { el.textContent = msg; el.classList.add('show'); window.clearTimeout((toast as any).t); (toast as any).t = window.setTimeout(() => el.classList.remove('show'), 5000); }
}

export function saveSettings() { localStorage.setItem(KEY_SETTINGS, JSON.stringify(app.settings)); }

// ---- presets -------------------------------------------------------------
export const presets = (): Preset[] => allPresets(app.customPresets);
export const activePreset = (): Preset => presets().find((p) => p.id === app.activeId) ?? BUILTIN_PRESETS[0];

export function selectPreset(id: string) {
  app.activeId = id;
  saveActiveId(id);
  app.working = { ...activePreset().params };
  app.dirty = false;
  player.setParams(app.working);
  notify();
}

export function updateWorking(patch: Partial<VarioParams>) {
  app.working = { ...app.working, ...patch };
  app.dirty = true;
  player.setParams(app.working);
  notify();
}

// ---- flights & analysis -----------------------------------------------------
const grids = new Map<string, Grid | null>();

export function getGrid(flightId: string): Grid | null {
  if (!grids.has(flightId)) {
    const f = app.flights.find((x) => x.id === flightId);
    grids.set(flightId, f ? buildGrid(f.fixes, app.settings.detect.altSource, app.settings.detect.gridDt, app.settings.detect.smoothSec) : null);
  }
  return grids.get(flightId) ?? null;
}

export const flightOf = (id: string) => app.flights.find((f) => f.id === id);
export const thermalById = (id: string | null) => (id ? app.thermals.find((t) => t.id === id) : undefined);

function refreshThermals() {
  app.thermals = app.flights.flatMap((f) => f.thermals ?? []);
  if (app.selectedId && !thermalById(app.selectedId)) { app.selectedId = null; if (app.active?.kind === 'thermal') { player.stop(); app.active = null; } }
}

export async function reanalyze() {
  grids.clear();
  const key = analysisKey(app.settings.detect);
  for (const f of app.flights) {
    const r = analyzeFlight(f, app.settings.detect);
    grids.set(f.id, r.grid);
    f.thermals = r.thermals;
    f.analysisKey = key;
    await dbPutFlight(f);
  }
  refreshThermals();
  notify();
}

export function isMultiPilot(): boolean {
  return new Set(app.flights.map((f) => f.pilot)).size > 1;
}
export const pilotInitials = initials;

async function filesToIgc(files: File[]): Promise<{ name: string; text: string }[]> {
  const out: { name: string; text: string }[] = [];
  for (const file of files) {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.zip')) {
      const u8 = new Uint8Array(await file.arrayBuffer());
      const entries = unzipSync(u8, {
        filter: (e) => {
          const parts = e.name.split('/');
          const base = parts[parts.length - 1];
          return !parts.includes('__MACOSX') && !base.startsWith('._') && /\.igc$/i.test(base);
        },
      });
      for (const [name, data] of Object.entries(entries)) out.push({ name: name.split('/').pop()!, text: strFromU8(data) });
    } else if (lower.endsWith('.igc')) {
      out.push({ name: file.name, text: await file.text() });
    }
  }
  return out;
}

export async function addIgcTexts(items: { name: string; text: string }[]) {
  let added = 0, skipped = 0;
  for (const it of items) {
    const p = parseIgc(it.text, it.name);
    if (p.fixes.t.length < 10) { skipped++; continue; }
    const id = `${it.name}:${p.fixes.t[0]}`;
    const f: Flight = { id, ...p };
    const r = analyzeFlight(f, app.settings.detect);
    f.thermals = r.thermals;
    f.analysisKey = analysisKey(app.settings.detect);
    grids.set(id, r.grid);
    const i = app.flights.findIndex((x) => x.id === id);
    if (i >= 0) app.flights[i] = f; else app.flights.push(f);
    await dbPutFlight(f);
    added++;
  }
  refreshThermals();
  notify();
  toast(`Loaded ${added} flight${added === 1 ? '' : 's'}${skipped ? `, skipped ${skipped} invalid` : ''}.`);
}

export async function addFiles(files: File[]) {
  try {
    const items = await filesToIgc(files);
    if (!items.length) { toast('No .igc files found (non-IGC and __MACOSX entries are ignored).'); return; }
    await addIgcTexts(items);
  } catch (e) {
    toast('Could not read file: ' + (e as Error).message);
  }
}

export const loadSamples = () => addIgcTexts(generateSampleIgcs());

export async function clearAllData() {
  player.stop();
  await dbClear();
  Object.keys(localStorage).filter((k) => k.startsWith('tvl.')).forEach((k) => localStorage.removeItem(k));
  grids.clear();
  app.flights = []; app.thermals = []; app.selectedId = null; app.active = null;
  app.settings = loadSettings();
  app.customPresets = [];
  selectPreset(BUILTIN_PRESETS[0].id);
  toast('Local data cleared.');
}

export async function initState() {
  selectPreset(app.activeId);
  try {
    const stored = await dbAllFlights();
    const key = analysisKey(app.settings.detect);
    app.flights = stored.sort((a, b) => a.fixes.t[0] - b.fixes.t[0]);
    if (app.flights.some((f) => f.analysisKey !== key || !f.thermals)) await reanalyze();
    else refreshThermals();
  } catch { toast('Local storage (IndexedDB) unavailable; data will not persist.'); }
  notify();
}

// ---- list filtering/sorting -----------------------------------------------------
export function metricValue(t: Thermal, m: Metric = app.settings.metric): number {
  return m === 'window' ? t.maxWindowClimb : m === 'peak' ? t.peakClimbRate : t.avgClimbRate;
}

export function visibleThermals(): Thermal[] {
  const s = app.settings;
  const list = app.thermals.filter((t) => t.gain >= s.minGain && (!s.pilot || flightOf(t.flightId)?.pilot === s.pilot));
  const val = (t: Thermal): number | string => {
    const f = flightOf(t.flightId);
    switch (s.sortKey) {
      case 'window': return t.maxWindowClimb;
      case 'peak': return t.peakClimbRate;
      case 'avg': return t.avgClimbRate;
      case 'gain': return t.gain;
      case 'duration': return t.duration;
      case 'date': return t.startT;
      case 'pilot': return f?.pilot ?? '';
      case 'glider': return f?.glider ?? '';
    }
  };
  return list.sort((a, b) => {
    const x = val(a), y = val(b);
    return (typeof x === 'string' ? x.localeCompare(y as string) : (x as number) - (y as number)) * s.sortDir;
  });
}

// ---- playback -------------------------------------------------------------------
export function thermalSource(t: Thermal) {
  const g = getGrid(t.flightId);
  if (!g) return null;
  return {
    duration: t.duration,
    vzAt: (s: number) => {
      const x = t.startIdx + s / g.dt;
      const i = Math.min(t.endIdx, Math.max(t.startIdx, Math.floor(x)));
      const j = Math.min(t.endIdx, i + 1);
      const w = Math.min(1, Math.max(0, x - i));
      return g.vz[i] + (g.vz[j] - g.vz[i]) * w;
    },
  };
}

/** In/Out export range (seconds into the thermal); defaults to the whole thermal. */
const trimState = { id: null as string | null, start: 0, end: 0 };
export const MIN_TRIM = 5;
export function getTrim(id: string | null): { start: number; end: number } {
  const t = thermalById(id);
  if (!t) return { start: 0, end: 0 };
  if (trimState.id !== id) { trimState.id = id; trimState.start = 0; trimState.end = t.duration; }
  return { start: trimState.start, end: Math.min(trimState.end, t.duration) };
}
export function setTrim(id: string, start: number, end: number) {
  const t = thermalById(id);
  if (!t) return;
  start = Math.max(0, Math.min(start, t.duration - Math.min(MIN_TRIM, t.duration)));
  end = Math.min(t.duration, Math.max(end, start + Math.min(MIN_TRIM, t.duration)));
  trimState.id = id; trimState.start = start; trimState.end = end;
  notify();
}

const loopPref = () => !!(document.getElementById('tb-loop') as HTMLInputElement | null)?.checked;

export function selectThermal(id: string, play = false) {
  const t = thermalById(id);
  if (!t) return;
  app.selectedId = id;
  const src = thermalSource(t);
  if (!src) return;
  if (app.active?.kind !== 'thermal' || app.active.id !== id || !play) {
    app.active = { kind: 'thermal', id };
    player.load(src, app.working);
    player.loop = loopPref();
  }
  if (play) player.play();
  notify();
}

export function stepThermal(dir: 1 | -1) {
  const list = visibleThermals();
  if (!list.length) return;
  const i = list.findIndex((t) => t.id === app.selectedId);
  const n = list[(i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length)];
  selectThermal(n.id, true);
}

export function playSweep() {
  app.active = { kind: 'sweep' };
  player.load({ duration: SWEEP_SECONDS, vzAt: sweepVz }, app.working);
  player.loop = true;
  player.play();
  notify();
}

export function activeSource(): { duration: number; vzAt: (t: number) => number; title: string } | null {
  if (app.active?.kind === 'sweep') return { duration: SWEEP_SECONDS, vzAt: sweepVz, title: 'Test sweep' };
  const t = thermalById(app.active?.kind === 'thermal' ? app.active.id : null);
  const src = t && thermalSource(t);
  if (!t || !src) return null;
  const f = flightOf(t.flightId);
  return { ...src, title: `${f?.pilot ?? ''} thermal ${t.id.split('#')[1]}` };
}
