import { EXPORT_SAMPLE_RATE, exportDuration, renderVario } from '../audio/render';
import { exportAudio } from '../audio/mp3';
import { activeSource, app, getTrim, notify, onTick, player, selectThermal, stepThermal, subscribe, toast } from './state';
import { fmtDur, fmtSpd } from './units';

const SPEEDS = [1, 2, 5, 10, 20];

export function mountTransport(root: HTMLElement) {
  root.innerHTML = `
    <div class="tb-title" id="tb-title"></div>
    <div class="tb-ctl">
      <button id="tb-prev" title="Previous best thermal">⏮</button>
      <button id="tb-play" class="primary" title="Play / Pause">▶</button>
      <button id="tb-stop" title="Stop">■</button>
      <button id="tb-next" title="Next best thermal">⏭</button>
      <label class="chk"><input type="checkbox" id="tb-loop"> Loop</label>
    </div>
    <div class="tb-scrub"><input type="range" id="tb-seek" min="0" max="1000" value="0"><span id="tb-time">0:00 / 0:00</span></div>
    <div class="tb-meter"><div class="meter-bar"><i id="tb-bar"></i></div><b id="tb-vz">+0.0</b><small id="tb-unit"></small></div>
    <label class="tb-speed">Speed <select id="tb-speed">${SPEEDS.map((s) => `<option value="${s}">${s}x</option>`).join('')}</select></label>
    <button id="tb-export">⬇ Export</button>
    <dialog id="export-dlg">
      <h3>Export audio</h3>
      <p class="muted" id="ex-what"></p>
      <label>Format <select id="ex-format">
        <option value="wav16">WAV 16-bit</option><option value="wav24">WAV 24-bit</option>
        <option value="mp3-128">MP3 128 kbps</option><option value="mp3-192">MP3 192 kbps</option></select></label>
      <label>Export speed <select id="ex-speed"><option value="1">1x (real-time)</option><option value="2">2x</option><option value="5">5x</option></select></label>
      <p>Output audio duration: <b id="ex-dur"></b></p>
      <progress id="ex-prog" max="1" value="0" hidden></progress>
      <div class="row"><button id="ex-go" class="primary">Render &amp; download</button><button id="ex-close">Close</button></div>
    </dialog>`;
  const $ = <T extends HTMLElement>(id: string) => root.querySelector('#' + id) as T;
  const play = $<HTMLButtonElement>('tb-play'), seek = $<HTMLInputElement>('tb-seek');
  let dragging = false;

  play.onclick = () => (player.playing ? player.pause() : player.play());
  $('tb-stop').onclick = () => player.stop();
  $('tb-prev').onclick = () => stepThermal(-1);
  $('tb-next').onclick = () => stepThermal(1);
  $<HTMLInputElement>('tb-loop').onchange = (e) => { player.loop = (e.target as HTMLInputElement).checked; };
  $<HTMLSelectElement>('tb-speed').onchange = (e) => player.setSpeed(+(e.target as HTMLSelectElement).value);
  seek.onpointerdown = () => { dragging = true; };
  seek.onpointerup = () => { dragging = false; };
  seek.oninput = () => { const s = activeSource(); if (s) player.seek((+seek.value / 1000) * s.duration); };

  onTick(({ pos, vz, playing }) => {
    const s = activeSource();
    play.textContent = playing ? '❚❚' : '▶';
    if (!s) return;
    if (!dragging) seek.value = String(Math.round((pos / s.duration) * 1000));
    $('tb-time').textContent = `${fmtDur(pos)} / ${fmtDur(s.duration)}`;
    $('tb-vz').textContent = fmtSpd(app.settings.speedUnit, vz, true);
    $('tb-unit').textContent = app.settings.speedUnit;
    const bar = $('tb-bar');
    bar.style.width = Math.min(100, (Math.abs(vz) / 5) * 100) / 2 + '%';
    bar.style.left = vz >= 0 ? '50%' : 50 - Math.min(100, (Math.abs(vz) / 5) * 100) / 2 + '%';
    bar.className = vz >= 0 ? 'up' : 'down';
  });

  subscribe(() => {
    const s = activeSource();
    root.classList.toggle('hidden', !s);
    document.body.classList.toggle('has-transport', !!s);
    if (!s) return;
    $('tb-title').textContent = s.title;
    const isThermal = app.active?.kind === 'thermal';
    $('tb-prev').toggleAttribute('disabled', !isThermal);
    $('tb-next').toggleAttribute('disabled', !isThermal);
    $('tb-unit').textContent = app.settings.speedUnit;
  });

  // Spacebar toggles play/pause unless the user is typing or a dialog is open.
  const typing = (el: EventTarget | null) =>
    el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && (el as HTMLInputElement).type !== 'range' && (el as HTMLInputElement).type !== 'checkbox');
  const spaceOk = (e: KeyboardEvent) => e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target) && !document.querySelector('dialog[open]');
  window.addEventListener('keydown', (e) => {
    if (!spaceOk(e)) return;
    e.preventDefault();
    if (e.repeat) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (activeSource()) { if (player.playing) player.pause(); else player.play(); }
    else if (app.selectedId) selectThermal(app.selectedId, true);
  });
  window.addEventListener('keyup', (e) => { if (spaceOk(e)) e.preventDefault(); });

  // ---- export dialog ----
  const dlg = $<HTMLDialogElement>('export-dlg');
  const exSpeed = $<HTMLSelectElement>('ex-speed');
  // Only thermals have an In/Out range; the test sweep exports whole.
  const range = () => {
    const s = activeSource()!;
    return app.active?.kind === 'thermal' ? getTrim(app.active.id) : { start: 0, end: s.duration };
  };
  const updateDur = () => {
    const s = activeSource();
    if (!s) return;
    const r = range(), len = r.end - r.start;
    $('ex-dur').textContent = `${fmtDur(exportDuration(len, +exSpeed.value))} (source ${fmtDur(r.start)}–${fmtDur(r.end)} = ${fmtDur(len)} at ${exSpeed.value}x)`;
  };
  exSpeed.onchange = updateDur;
  $('ex-close').onclick = () => dlg.close();
  $('tb-export').onclick = () => {
    const s = activeSource();
    if (!s) return;
    $('ex-what').textContent = `${s.title} — using the active vario preset${app.dirty ? ' (with unsaved edits)' : ''}.`;
    exSpeed.value = String(player.speed >= 5 ? 5 : player.speed >= 2 ? 2 : 1);
    updateDur();
    dlg.showModal();
  };
  $('ex-go').onclick = async () => {
    const s = activeSource();
    if (!s) return;
    const btn = $<HTMLButtonElement>('ex-go'), prog = $<HTMLProgressElement>('ex-prog');
    const choice = $<HTMLSelectElement>('ex-format').value;
    btn.disabled = true; prog.hidden = false; prog.removeAttribute('value');
    try {
      const r = range();
      const samples = await renderVario(app.working, (t) => s.vzAt(r.start + t), r.end - r.start, +exSpeed.value);
      prog.value = 0;
      const res = await exportAudio(samples, EXPORT_SAMPLE_RATE, {
        format: choice.startsWith('mp3') ? 'mp3' : 'wav',
        kbps: choice.startsWith('mp3') ? +choice.split('-')[1] : 192,
        wavBits: choice === 'wav24' ? 24 : 16,
        onProgress: (f) => { prog.value = f; },
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(res.blob);
      a.download = `${s.title.replace(/\W+/g, '_')}_${exSpeed.value}x.${res.format}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      const r2 = range();
      toast(res.note ?? `Exported ${res.format.toUpperCase()} (${fmtDur(exportDuration(r2.end - r2.start, +exSpeed.value))}).`);
    } catch (e) {
      toast('Export failed: ' + (e as Error).message);
    } finally {
      btn.disabled = false; prog.hidden = true;
      notify();
    }
  };
}

export function openExport() { (document.getElementById('tb-export') as HTMLButtonElement | null)?.click(); }
