import { createChart } from './chart';
import {
  app, flightOf, isMultiPilot, metricValue, notify, pilotInitials, player, reanalyze, saveSettings, selectThermal,
  subscribe, onTick, thermalById, getTrim, setTrim, MIN_TRIM, visibleThermals, type SortKey,
} from './state';
import { altFrom, altTo, climbColor, fmtAlt, fmtDur, fmtSpd } from './units';
import type { AltSource } from '../igc/types';

const COLS: { key: SortKey; label: string }[] = [
  { key: 'pilot', label: 'Pilot' }, { key: 'glider', label: 'Glider' }, { key: 'date', label: 'Date (UTC)' },
  { key: 'window', label: 'Window' }, { key: 'peak', label: 'Peak' }, { key: 'avg', label: 'Avg' },
  { key: 'gain', label: 'Gain' }, { key: 'duration', label: 'Time' },
];

export function mountList(root: HTMLElement) {
  root.innerHTML = `
    <section class="panel" id="ls-profile">
      <div class="profile-head"><b id="ls-ptitle">Select a thermal to see its profile</b><span id="ls-live" class="live"></span></div>
      <canvas id="ls-chart" class="chart tall"></canvas>
      <div class="trim-bar"><span class="muted">Export range:</span> <b id="ls-trim"></b>
        <button id="ls-setin" title="Set IN marker at playhead">Set In ◀</button>
        <button id="ls-setout" title="Set OUT marker at playhead">▶ Set Out</button>
        <button id="ls-trimreset">Reset</button>
        <button id="ls-trimplay" title="Audition the selected range">▶ Play range</button>
        <span class="muted">Drag the IN/OUT markers under the graph.</span></div>
    </section>
    <details class="panel"><summary>Analysis settings</summary><div class="grid-form" id="ls-detect"></div></details>
    <section class="panel">
      <div class="filters" id="ls-filters"></div>
      <div class="table-wrap"><table id="ls-table"><thead></thead><tbody></tbody></table></div>
    </section>`;
  const chart = createChart(root.querySelector('#ls-chart') as HTMLCanvasElement, (s) => player.seek(s));
  const $ = (id: string) => root.querySelector('#' + id) as HTMLElement;

  function renderDetect() {
    const d = app.settings.detect, au = app.settings.altUnit;
    $('ls-detect').innerHTML = `
      <label>Min duration (s)<input type="number" data-k="minDuration" min="10" max="600" step="5" value="${d.minDuration}"></label>
      <label>Min gain (${au})<input type="number" data-k="minGain" min="0" step="5" value="${altTo(au, d.minGain).toFixed(0)}"></label>
      <label>Max gap (s)<input type="number" data-k="maxGap" min="0" max="120" step="1" value="${d.maxGap}"></label>
      <label>Min turn rate (°/s)<input type="number" data-k="minTurnRate" min="1" max="20" step="0.5" value="${d.minTurnRate}"></label>
      <label>Climb window (s)<input type="number" data-k="windowSec" min="10" max="60" step="5" value="${d.windowSec}"></label>
      <label>Grid (Hz)<select data-k="gridHz">${[1, 2, 0.5].map((h) => `<option value="${h}" ${1 / d.gridDt === h ? 'selected' : ''}>${h}</option>`).join('')}</select></label>
      <label>Altitude source<select data-k="altSource">${(['auto', 'baro', 'gnss'] as AltSource[]).map((s) => `<option value="${s}" ${d.altSource === s ? 'selected' : ''}>${s === 'auto' ? 'Auto (baro, GNSS fallback)' : s === 'baro' ? 'Force pressure' : 'Force GNSS'}</option>`).join('')}</select></label>`;
    $('ls-detect').querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-k]').forEach((el) => {
      el.onchange = async () => {
        const k = el.dataset.k!;
        const d2 = app.settings.detect as any;
        if (k === 'altSource') d2.altSource = el.value;
        else if (k === 'gridHz') d2.gridDt = 1 / +el.value;
        else if (k === 'minGain') d2.minGain = altFrom(app.settings.altUnit, +el.value);
        else d2[k] = Math.min(+(el.getAttribute('max') ?? Infinity), Math.max(+(el.getAttribute('min') ?? 0), +el.value));
        saveSettings();
        await reanalyze();
      };
    });
  }

  function renderFilters() {
    const s = app.settings;
    const pilots = [...new Set(app.flights.map((f) => f.pilot))];
    $('ls-filters').innerHTML = `
      <label>Pilot <select id="f-pilot"><option value="">All</option>${pilots.map((p) => `<option ${s.pilot === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      <label>Min gain (${s.altUnit}) <input id="f-gain" type="number" min="0" step="10" value="${altTo(s.altUnit, s.minGain).toFixed(0)}"></label>
      <label>Sort <select id="f-sort">${COLS.map((c) => `<option value="${c.key}" ${s.sortKey === c.key ? 'selected' : ''}>${c.label}</option>`).join('')}</select></label>
      <button id="f-dir">${s.sortDir === -1 ? '↓ Desc' : '↑ Asc'}</button>
      <span class="muted" id="f-count"></span>`;
    ($('f-pilot') as HTMLSelectElement).onchange = (e) => { s.pilot = (e.target as HTMLSelectElement).value; saveSettings(); notify(); };
    ($('f-gain') as HTMLInputElement).onchange = (e) => { s.minGain = altFrom(s.altUnit, Math.max(0, +(e.target as HTMLInputElement).value)); saveSettings(); notify(); };
    ($('f-sort') as HTMLSelectElement).onchange = (e) => { s.sortKey = (e.target as HTMLSelectElement).value as SortKey; saveSettings(); notify(); };
    $('f-dir').onclick = () => { s.sortDir = (s.sortDir * -1) as 1 | -1; saveSettings(); notify(); };
  }

  function renderTable() {
    const s = app.settings, rows = visibleThermals(), multi = isMultiPilot();
    const head = root.querySelector('thead')!;
    head.innerHTML = `<tr><th></th>${COLS.map((c) => {
      const label = c.key === 'window' ? `${s.detect.windowSec}s window` : c.label;
      const arrow = s.sortKey === c.key ? (s.sortDir === -1 ? ' ▼' : ' ▲') : '';
      const unit = ['window', 'peak', 'avg'].includes(c.key) ? ` (${s.speedUnit})` : c.key === 'gain' ? ` (${s.altUnit})` : '';
      return `<th data-sort="${c.key}" class="sortable">${label}${unit}${arrow}</th>`;
    }).join('')}<th></th></tr>`;
    head.querySelectorAll<HTMLElement>('[data-sort]').forEach((th) => {
      th.onclick = () => {
        const k = th.dataset.sort as SortKey;
        if (s.sortKey === k) s.sortDir = (s.sortDir * -1) as 1 | -1; else { s.sortKey = k; s.sortDir = -1; }
        saveSettings(); notify();
      };
    });
    $('f-count').textContent = `${rows.length} of ${app.thermals.length} thermals`;
    const body = root.querySelector('tbody')!;
    if (!app.flights.length) { body.innerHTML = `<tr><td colspan="11" class="empty">No tracklogs loaded. Drop .igc / .zip files above, or load the built-in sample flights.</td></tr>`; return; }
    if (!rows.length) { body.innerHTML = `<tr><td colspan="11" class="empty">No thermals match the current filter / detection settings.</td></tr>`; return; }
    body.innerHTML = rows.map((t) => {
      const f = flightOf(t.flightId)!;
      const col = climbColor(metricValue(t));
      const time = new Date(t.startT * 1000).toISOString().slice(11, 16);
      return `<tr data-id="${t.id}" class="${t.id === app.selectedId ? 'sel' : ''}">
        <td><span class="badge" style="background:${col}" title="Pin colour">${fmtSpd(s.speedUnit, metricValue(t), true)}</span></td>
        <td>${f.pilot}${multi ? ` <small class="muted">${pilotInitials(f.pilot)}</small>` : ''}</td><td>${f.glider || '–'}</td><td>${f.date} ${time}</td>
        <td><b>${fmtSpd(s.speedUnit, t.maxWindowClimb, true)}</b></td><td>${fmtSpd(s.speedUnit, t.peakClimbRate, true)}</td><td>${fmtSpd(s.speedUnit, t.avgClimbRate, true)}</td>
        <td>${fmtAlt(s.altUnit, t.gain)}</td><td>${fmtDur(t.duration)}</td>
        <td><button class="play" data-play="${t.id}">▶ Play</button></td></tr>`;
    }).join('');
    body.querySelectorAll<HTMLElement>('tr[data-id]').forEach((tr) => {
      tr.onclick = (e) => {
        const playBtn = (e.target as HTMLElement).closest('[data-play]');
        selectThermal(tr.dataset.id!, !!playBtn);
      };
    });
  }

  function renderProfile() {
    const t = thermalById(app.selectedId);
    const f = t && flightOf(t.flightId);
    $('ls-ptitle').textContent = t && f
      ? `${f.pilot} · ${f.glider || 'glider n/a'} · ${fmtAlt(app.settings.altUnit, t.minAlt)}–${fmtAlt(app.settings.altUnit, t.maxAlt)} ${app.settings.altUnit} · ${t.turns.toFixed(1)} turns · bank ~${t.avgBank.toFixed(0)}°`
      : 'Select a thermal to see its profile';
    chart.set(t?.id ?? null);
  }

  function renderTrim() {
    const t = thermalById(app.selectedId);
    if (!t) { $('ls-trim').textContent = '—'; return; }
    const tr = getTrim(t.id);
    $('ls-trim').textContent = `${fmtDur(tr.start)} – ${fmtDur(tr.end)} (${Math.round(tr.end - tr.start)}s of ${Math.round(t.duration)}s)`;
  }
  const withT = (f: (id: string, tr: { start: number; end: number }, pos: number) => void) => () => {
    if (app.selectedId) f(app.selectedId, getTrim(app.selectedId), player.position());
  };
  ($('ls-setin') as HTMLButtonElement).onclick = withT((id, tr, pos) => setTrim(id, Math.min(pos, tr.end - MIN_TRIM), tr.end));
  ($('ls-setout') as HTMLButtonElement).onclick = withT((id, tr, pos) => setTrim(id, tr.start, Math.max(pos, tr.start + MIN_TRIM)));
  ($('ls-trimreset') as HTMLButtonElement).onclick = withT((id) => { const t = thermalById(id)!; setTrim(id, 0, t.duration); });
  ($('ls-trimplay') as HTMLButtonElement).onclick = withT((id, tr) => { selectThermal(id); player.seek(tr.start); player.play(); rangeEnd = tr.end; });
  let rangeEnd: number | null = null;

  let lastSel: string | null = null;
  subscribe(() => {
    renderDetect(); renderFilters(); renderTable(); renderTrim();
    if (app.selectedId !== lastSel) { lastSel = app.selectedId; renderProfile(); }
    chart.redraw();
  });
  onTick(({ pos, vz }) => {
    if (app.view !== 'list' || !app.selectedId) return;
    chart.setPos(pos);
    if (rangeEnd !== null && pos >= rangeEnd) { player.pause(); rangeEnd = null; }
    $('ls-live').textContent = `${fmtSpd(app.settings.speedUnit, vz, true)} ${app.settings.speedUnit}`;
  });
}
