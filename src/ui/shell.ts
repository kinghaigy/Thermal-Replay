import { addFiles, app, clearAllData, loadSamples, notify, activePreset, saveSettings, subscribe, toast, type View } from './state';

const TABS: { id: View; label: string }[] = [
  { id: 'list', label: 'Thermals' }, { id: 'map', label: 'Map' }, { id: 'settings', label: 'Vario Settings' },
];

export function mountTopbar(root: HTMLElement) {
  root.innerHTML = `
    <h1>Thermal Vario Lab</h1>
    <nav>${TABS.map((t) => `<button data-view="${t.id}">${t.label}</button>`).join('')}</nav>
    <button id="tp-badge" class="preset-badge" title="Active vario preset — click to edit"></button>
    <div class="units">
      <button id="u-alt" title="Altitude unit"></button><button id="u-spd" title="Climb-rate unit"></button>
    </div>
    <button id="tp-clear" class="danger" title="Delete saved tracklogs, settings and custom presets">Clear local data</button>`;
  root.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => (b.onclick = () => setView(b.dataset.view as View)));
  (root.querySelector('#tp-badge') as HTMLElement).onclick = () => setView('settings');
  (root.querySelector('#u-alt') as HTMLElement).onclick = () => { app.settings.altUnit = app.settings.altUnit === 'm' ? 'ft' : 'm'; saveSettings(); notify(); };
  (root.querySelector('#u-spd') as HTMLElement).onclick = () => { app.settings.speedUnit = app.settings.speedUnit === 'm/s' ? 'kn' : 'm/s'; saveSettings(); notify(); };
  (root.querySelector('#tp-clear') as HTMLElement).onclick = async () => {
    if (confirm('Delete all locally stored tracklogs, settings and custom presets?')) await clearAllData();
  };
  subscribe(() => {
    root.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === app.view));
    const p = activePreset();
    (root.querySelector('#tp-badge') as HTMLElement).textContent = `🔊 ${p.name}${app.dirty ? ' *' : ''}`;
    (root.querySelector('#u-alt') as HTMLElement).textContent = `Alt: ${app.settings.altUnit}`;
    (root.querySelector('#u-spd') as HTMLElement).textContent = `Climb: ${app.settings.speedUnit}`;
  });
}

export function setView(v: View) {
  app.view = v;
  (['list', 'map', 'settings'] as View[]).forEach((id) => document.getElementById('view-' + id)!.classList.toggle('hidden', id !== v));
  document.getElementById('dropzone')!.classList.toggle('hidden', v === 'settings');
  history.replaceState(null, '', '#' + v);
  notify();
}

export function mountDropzone(root: HTMLElement) {
  root.innerHTML = `<span>Drop <b>.igc</b> or <b>.zip</b> files here, or</span>
    <label class="filebtn primary">Choose files<input type="file" id="dz-input" multiple accept=".igc,.zip" hidden></label>
    <button id="dz-sample">Load sample flights</button>`;
  const input = root.querySelector('#dz-input') as HTMLInputElement;
  input.onchange = async () => { await addFiles([...(input.files ?? [])]); input.value = ''; };
  (root.querySelector('#dz-sample') as HTMLElement).onclick = () => loadSamples();
  let depth = 0;
  window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; root.classList.add('over'); });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; root.classList.remove('over'); } });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault(); depth = 0; root.classList.remove('over');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) await addFiles(files); else toast('Nothing to load.');
  });
}
