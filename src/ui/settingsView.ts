import { BUILTIN_PRESETS, type VarioParams, type Waveform } from '../audio/params';
import { SWEEP_SECONDS } from '../audio/render';
import { exportPresetsJson, importPresetsJson, newId, saveCustom } from '../audio/store';
import { activePreset, app, notify, playSweep, player, presets, selectPreset, subscribe, toast, updateWorking } from './state';
import { spdFrom, spdTo } from './units';

type Kind = 'spd' | 'plain' | 'pct';
interface Def { key: keyof VarioParams; label: string; min: number; max: number; step: number; unit?: string; kind: Kind; group: string; desc: string }

const DEFS: Def[] = [
  { group: 'Lift & weak-lift', key: 'liftThreshold', desc: "Climb rate at which the rising-lift beeps start. Below it the vario stays quiet (or buzzes, if enabled).", label: 'Lift beep threshold', min: -1, max: 1.5, step: 0.05, kind: 'spd' },
  { group: 'Lift & weak-lift', key: 'buzzerLow', desc: "Bottom of the weak-lift thermal-sniffer band. The buzzer sounds between this and the lift threshold.", label: 'Weak-lift buzzer lower bound', min: -1, max: 0.5, step: 0.05, kind: 'spd' },
  { group: 'Lift & weak-lift', key: 'buzzerFreq', desc: "Pitch of the low buzzer used in the weak-lift band.", label: 'Buzzer pitch', min: 80, max: 400, step: 5, unit: 'Hz', kind: 'plain' },
  { group: 'Sink', key: 'sinkThreshold', desc: "Sink rate at which the continuous low sink tone starts.", label: 'Sink tone threshold', min: -5, max: -0.5, step: 0.1, kind: 'spd' },
  { group: 'Sink', key: 'sinkBaseFreq', desc: "Pitch of the sink tone right at its threshold.", label: 'Sink tone pitch at threshold', min: 100, max: 500, step: 5, unit: 'Hz', kind: 'plain' },
  { group: 'Sink', key: 'sinkHzPerMs', desc: "How much lower the sink tone gets for each m/s of sink beyond the threshold.", label: 'Sink pitch drop per m/s', min: 0, max: 80, step: 1, unit: 'Hz', kind: 'plain' },
  { group: 'Pitch curve', key: 'baseFreq', desc: "Beep pitch at zero climb. Higher means a brighter vario overall.", label: 'Base frequency', min: 300, max: 1200, step: 5, unit: 'Hz', kind: 'plain' },
  { group: 'Pitch curve', key: 'semitonesPerMs', desc: "How fast pitch rises with climb rate, in semitones per m/s.", label: 'Semitones per m/s', min: 0.3, max: 5, step: 0.1, unit: 'st', kind: 'plain' },
  { group: 'Pitch curve', key: 'maxFreq', desc: "Ceiling for beep pitch so strong lift never becomes shrill.", label: 'Max frequency cap', min: 800, max: 3000, step: 10, unit: 'Hz', kind: 'plain' },
  { group: 'Cadence curve', key: 'cadenceBase', desc: "Beeps per second as lift just passes the threshold.", label: 'Beeps/s at threshold', min: 0.5, max: 4, step: 0.1, unit: '/s', kind: 'plain' },
  { group: 'Cadence curve', key: 'cadencePerMs', desc: "How many extra beeps per second you get for each m/s of climb.", label: 'Extra beeps/s per m/s', min: 0, max: 4, step: 0.1, unit: '/s', kind: 'plain' },
  { group: 'Cadence curve', key: 'cadenceMax', desc: "Upper limit on beep rate in very strong lift.", label: 'Max beeps/s', min: 3, max: 12, step: 0.5, unit: '/s', kind: 'plain' },
  { group: 'Cadence curve', key: 'cadenceStep', desc: "Quantises the beep rate into steps of this climb rate for a stepped, classic feel. 0 = smooth.", label: 'Cadence step (0 = smooth)', min: 0, max: 1.5, step: 0.05, kind: 'spd' },
  { group: 'Envelope & level', key: 'duty', desc: "Share of each beep cycle that is sounding versus silent.", label: 'Duty cycle (on %)', min: 0.1, max: 0.9, step: 0.01, kind: 'pct' },
  { group: 'Envelope & level', key: 'attackMs', desc: "Fade-in time of each beep. Longer is softer; very short can click.", label: 'Attack', min: 1, max: 60, step: 1, unit: 'ms', kind: 'plain' },
  { group: 'Envelope & level', key: 'releaseMs', desc: "Fade-out time of each beep. Longer is smoother and more mellow.", label: 'Release', min: 2, max: 120, step: 1, unit: 'ms', kind: 'plain' },
  { group: 'Envelope & level', key: 'volume', desc: "Output level. A limiter is always on so exports never clip.", label: 'Volume (limiter always on)', min: 0.05, max: 1, step: 0.01, kind: 'pct' },
];

export function mountSettings(root: HTMLElement) {
  let skip = false;

  const disp = (d: Def, v: number) =>
    d.kind === 'spd' ? spdTo(app.settings.speedUnit, v) : d.kind === 'pct' ? v * 100 : v;
  const store = (d: Def, v: number) =>
    d.kind === 'spd' ? spdFrom(app.settings.speedUnit, v) : d.kind === 'pct' ? v / 100 : v;
  const unitOf = (d: Def) => (d.kind === 'spd' ? app.settings.speedUnit : d.kind === 'pct' ? '%' : d.unit ?? '');
  const fmt = (d: Def, v: number) => disp(d, v).toFixed(d.kind === 'pct' || d.step >= 1 ? 0 : d.kind === 'spd' && app.settings.speedUnit === 'kn' ? 2 : d.step < 0.1 ? 2 : 1);

  function render() {
    const p = app.working, cur = activePreset();
    const groups = [...new Set(DEFS.map((d) => d.group))];
    const customs = app.customPresets;
    const lock = cur.builtin ? 'disabled' : '';
    root.innerHTML = `
      <section class="panel">
        <h2>Vario presets</h2>
        <div class="row wrap">
          <label>Preset <select id="st-preset">
            <optgroup label="Built-in (read-only)">${BUILTIN_PRESETS.map((b) => `<option value="${b.id}" ${b.id === cur.id ? 'selected' : ''}>${b.name}</option>`).join('')}</optgroup>
            ${customs.length ? `<optgroup label="Custom">${customs.map((c) => `<option value="${c.id}" ${c.id === cur.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</optgroup>` : ''}
          </select></label>
          <span class="muted">${esc(cur.description)}${cur.builtin ? '' : ''}</span>
        </div>
        <p class="note">Built-in presets are approximations of manufacturer acoustic curves, not exact reproductions.</p>
        <div class="row wrap">
          <input id="st-name" placeholder="Preset name" value="${esc(cur.builtin ? '' : cur.name)}" maxlength="40">
          <button id="st-saveas" class="primary">Save as New Preset</button>
          <button id="st-update" ${cur.builtin ? 'disabled' : ''}>Update “${esc(cur.builtin ? '—' : cur.name)}”</button>
          <button id="st-delete" ${cur.builtin ? 'disabled' : ''}>Delete</button>
          <button id="st-reset" ${app.dirty ? '' : 'disabled'}>Revert edits</button>
        </div>
        <div class="row wrap">
          <button id="st-export">Export presets (JSON)</button>
          <label class="filebtn">Import presets <input type="file" id="st-import" accept=".json,application/json" hidden></label>
          <span class="muted">${customs.length} custom preset${customs.length === 1 ? '' : 's'} saved in this browser</span>
        </div>
      </section>
      <section class="panel">
        <h2>Test sweep</h2>
        <div class="row wrap">
          <button id="st-sweep" class="primary">▶ Test Sweep / Preview</button><button id="st-sweepstop">■ Stop</button>
          <span class="muted">Sweeps vertical speed −3.0 → +8.0 m/s over 22 s, holds +8.0 for 4 s, and loops until stopped. Changes to the sliders apply live while it plays.</span>
        </div>
      </section>
      <section class="panel params ${cur.builtin ? 'locked' : ''}"><h2>Acoustic parameters</h2>
        ${cur.builtin
          ? '<p class="lock-note">🔒 Built-in presets are read-only. Type a name above and click <b>Save as New Preset</b> to make an editable copy; these controls unlock once you are editing a copy.</p>'
          : '<p class="unlock-note">✏️ Editing custom preset “' + esc(cur.name) + '”. Changes apply live; click Update to keep them.</p>'}
        <div class="row wrap">
          <label>Waveform <small class="st-desc">Tone shape: sine is pure, triangle is mellow, soft-square is punchy.</small><select ${lock} id="st-wave">${(['sine', 'triangle', 'soft-square'] as Waveform[]).map((w) => `<option ${p.waveform === w ? 'selected' : ''}>${w}</option>`).join('')}</select></label>
          <label class="chk"><input type="checkbox" ${lock} id="st-buzzer" ${p.buzzerEnabled ? 'checked' : ''}> Weak-lift buzzer <small class="st-desc">Buzz just below the lift threshold.</small></label>
          <label class="chk"><input type="checkbox" ${lock} id="st-sink" ${p.sinkEnabled ? 'checked' : ''}> Sink drone <small class="st-desc">Continuous low tone in sink.</small></label>
        </div>
        ${groups.map((g) => `<h3>${g}</h3><div class="sliders">${DEFS.filter((d) => d.group === g).map((d) => `
          <label class="slider"><span class="st-title">${d.label}</span><small class="st-desc">${d.desc}</small><span><input type="range" ${lock} data-k="${d.key}" min="${disp(d, d.min)}" max="${disp(d, d.max)}" step="${d.kind === 'spd' ? (app.settings.speedUnit === 'kn' ? 0.1 : d.step) : d.kind === 'pct' ? 1 : d.step}" value="${disp(d, p[d.key] as number)}"><output>${fmt(d, p[d.key] as number)} ${unitOf(d)}</output></span></label>`).join('')}</div>`).join('')}
      </section>`;
    wire();
  }

  function wire() {
    const $ = <T extends HTMLElement>(id: string) => root.querySelector('#' + id) as T;
    $<HTMLSelectElement>('st-preset').onchange = (e) => selectPreset((e.target as HTMLSelectElement).value);
    $('st-sweep').onclick = () => playSweep();
    $('st-sweepstop').onclick = () => player.stop();
    $<HTMLSelectElement>('st-wave').onchange = (e) => updateWorking({ waveform: (e.target as HTMLSelectElement).value as Waveform });
    $<HTMLInputElement>('st-buzzer').onchange = (e) => updateWorking({ buzzerEnabled: (e.target as HTMLInputElement).checked });
    $<HTMLInputElement>('st-sink').onchange = (e) => updateWorking({ sinkEnabled: (e.target as HTMLInputElement).checked });
    root.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((el) => {
      const d = DEFS.find((x) => x.key === el.dataset.k)!;
      el.oninput = () => {
        const v = store(d, +el.value);
        el.nextElementSibling!.textContent = `${fmt(d, v)} ${unitOf(d)}`;
        skip = true; updateWorking({ [d.key]: v } as Partial<VarioParams>); skip = false;
      };
    });
    const nameEl = $<HTMLInputElement>('st-name');
    $('st-saveas').onclick = () => {
      const name = nameEl.value.trim();
      if (!name) { toast('Enter a preset name first.'); nameEl.focus(); return; }
      const id = newId();
      app.customPresets.push({ id, name, builtin: false, description: 'Custom preset', params: { ...app.working } });
      saveCustom(app.customPresets);
      selectPreset(id);
      toast(`Saved preset “${name}”.`);
    };
    $('st-update').onclick = () => {
      const c = app.customPresets.find((x) => x.id === app.activeId);
      if (!c) return;
      c.params = { ...app.working };
      if (nameEl.value.trim()) c.name = nameEl.value.trim();
      saveCustom(app.customPresets);
      app.dirty = false;
      notify();
      toast(`Updated “${c.name}”.`);
    };
    $('st-delete').onclick = () => {
      const c = app.customPresets.find((x) => x.id === app.activeId);
      if (!c || !confirm(`Delete preset “${c.name}”?`)) return;
      app.customPresets = app.customPresets.filter((x) => x !== c);
      saveCustom(app.customPresets);
      selectPreset(BUILTIN_PRESETS[0].id);
    };
    $('st-reset').onclick = () => selectPreset(app.activeId);
    $('st-export').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportPresetsJson(app.customPresets)], { type: 'application/json' }));
      a.download = 'thermal-vario-presets.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    };
    $<HTMLInputElement>('st-import').onchange = async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try {
        const list = importPresetsJson(await f.text(), BUILTIN_PRESETS[0].params);
        if (!list.length) throw new Error('no valid presets');
        const names = new Set(presets().map((x) => x.name));
        list.forEach((p) => { while (names.has(p.name)) p.name += ' (imported)'; names.add(p.name); });
        app.customPresets.push(...list);
        saveCustom(app.customPresets);
        notify();
        toast(`Imported ${list.length} preset${list.length === 1 ? '' : 's'}.`);
      } catch (err) { toast('Import failed: ' + (err as Error).message); }
    };
  }

  subscribe(() => { if (app.view === 'settings' && !skip) render(); });
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
