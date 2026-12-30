import { BUILTIN_PRESETS, DEFAULT_PRESET_ID, type Preset, type VarioParams } from './params';

const KEY_CUSTOM = 'tvl.customPresets';
const KEY_ACTIVE = 'tvl.activePreset';

export function loadCustom(): Preset[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY_CUSTOM) || '[]');
    return Array.isArray(v) ? v.filter(validPreset).map((p) => ({ ...p, builtin: false })) : [];
  } catch { return []; }
}
export function saveCustom(list: Preset[]): void {
  localStorage.setItem(KEY_CUSTOM, JSON.stringify(list.filter((p) => !p.builtin)));
}
export function loadActiveId(): string { return localStorage.getItem(KEY_ACTIVE) || DEFAULT_PRESET_ID; }
export function saveActiveId(id: string): void { localStorage.setItem(KEY_ACTIVE, id); }

export function allPresets(custom: Preset[]): Preset[] { return [...BUILTIN_PRESETS, ...custom]; }

function validPreset(p: unknown): p is Preset {
  const o = p as Preset;
  return !!o && typeof o.id === 'string' && typeof o.name === 'string' && !!o.params && typeof o.params.baseFreq === 'number';
}

export function newId(): string { return 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

export function exportPresetsJson(custom: Preset[]): string {
  return JSON.stringify({ app: 'thermal-vario-lab', version: 1, presets: custom }, null, 2);
}

/** Returns imported presets with fresh ids; throws on invalid JSON. */
export function importPresetsJson(text: string, defaults: VarioParams): Preset[] {
  const data = JSON.parse(text);
  const list: unknown[] = Array.isArray(data) ? data : data?.presets;
  if (!Array.isArray(list)) throw new Error('No presets found in file');
  return list.filter(validPreset).map((p) => ({
    id: newId(), name: p.name, builtin: false, description: p.description || 'Imported preset',
    params: { ...defaults, ...p.params },
  }));
}
