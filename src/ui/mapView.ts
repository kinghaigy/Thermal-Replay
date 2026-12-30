import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { createChart } from './chart';
import { openExport } from './transport';
import {
  app, flightOf, getGrid, isMultiPilot, metricValue, notify, onTick, pilotInitials, player, saveSettings,
  selectThermal, stepThermal, subscribe, thermalById, visibleThermals, type Metric,
} from './state';
import { climbColor, fmtAlt, fmtDur, fmtSpd } from './units';

/** Offline fallback: draws a lat/lon grid per tile so pins/tracks stay readable with no network. */
const OfflineGrid = (L.GridLayer as any).extend({
  createTile(coords: { x: number; y: number; z: number }) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 256;
    const c = tile.getContext('2d')!;
    const n = 2 ** coords.z;
    const lon = (x: number) => (x / n) * 360 - 180;
    const lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
    const w = lon(coords.x), e = lon(coords.x + 1), north = lat(coords.y), south = lat(coords.y + 1);
    c.fillStyle = '#10202e'; c.fillRect(0, 0, 256, 256);
    const span = e - w;
    const step = 10 ** Math.floor(Math.log10(span)) / (span / 10 ** Math.floor(Math.log10(span)) < 2 ? 2 : 1);
    const px = (la: number) => (((0.5 - Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360)) / (2 * Math.PI)) * n - coords.y) * 256);
    c.strokeStyle = 'rgba(148,163,184,.25)'; c.fillStyle = 'rgba(148,163,184,.6)'; c.font = '10px system-ui';
    for (let lo = Math.ceil(w / step) * step; lo < e; lo += step) {
      const x = ((lo - w) / span) * 256;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 256); c.stroke(); c.fillText(lo.toFixed(2) + '°', x + 2, 10);
    }
    for (let la = Math.ceil(south / step) * step; la < north; la += step) {
      const y = px(la);
      c.beginPath(); c.moveTo(0, y); c.lineTo(256, y); c.stroke(); c.fillText(la.toFixed(2) + '°', 2, y - 2);
    }
    return tile;
  },
});

export function mountMap(root: HTMLElement) {
  root.innerHTML = `
    <div class="map-toolbar">
      <label>Label <select id="mp-metric"><option value="window">Window climb</option><option value="peak">Peak</option><option value="avg">Average</option></select></label>
      <label class="chk"><input type="checkbox" id="mp-tracks"> Show tracks</label>
      <span class="legend" id="mp-legend"></span>
      <span class="offline-badge" id="mp-offline" hidden>Offline grid (no map tiles)</span>
    </div>
    <div class="map-box"><div id="mp-map"></div>
      <aside class="drawer" id="mp-drawer" hidden>
        <div class="drawer-head"><b id="dr-title"></b><button id="dr-close" title="Close">✕</button></div>
        <div class="stats" id="dr-stats"></div>
        <canvas id="dr-chart" class="chart mini"></canvas>
        <div class="row">
          <button id="dr-prev">⏮ Prev best</button><button id="dr-play" class="primary">▶ Play</button>
          <button id="dr-export">⬇ Export</button><button id="dr-next">Next best ⏭</button>
        </div>
      </aside>
    </div>`;
  const $ = (id: string) => root.querySelector('#' + id) as HTMLElement;
  let map: L.Map | null = null, pins: L.LayerGroup, tracks: L.LayerGroup, tiles: L.TileLayer, grid: L.GridLayer;
  let drawerOpen = false, fitKey = '', tilesLoaded = 0, tileErrors = 0, offline = false;

  $('mp-legend').innerHTML = [['< 1', 0.5], ['1–2', 1.5], ['2–3.5', 2.5], ['> 3.5', 4]]
    .map(([l, v]) => `<i style="background:${climbColor(v as number)}"></i>${l}`).join(' ') + ' <small>m/s</small>';

  const chart = createChart($('dr-chart') as HTMLCanvasElement, (s) => player.seek(s), true);

  function setOffline(v: boolean) {
    if (!map || v === offline) return;
    offline = v;
    $('mp-offline').hidden = !v;
    if (v) grid.addTo(map).bringToBack(); else map.removeLayer(grid);
  }

  function ensureMap() {
    if (map) return;
    map = L.map($('mp-map'), { center: [-30.7, 150.7], zoom: 11, zoomControl: true });
    tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    grid = new OfflineGrid({ maxZoom: 19 });
    tiles.on('tileload', () => { tilesLoaded++; setOffline(false); });
    tiles.on('tileerror', () => { tileErrors++; if (!tilesLoaded && tileErrors >= 2) setOffline(true); });
    window.addEventListener('offline', () => setOffline(true));
    window.setTimeout(() => { if (!tilesLoaded) setOffline(true); }, 6000);
    tracks = L.layerGroup().addTo(map);
    pins = L.layerGroup().addTo(map);
    map.on('click', () => { drawerOpen = false; notify(); });
  }

  function label(t: ReturnType<typeof visibleThermals>[number]): string {
    const s = app.settings;
    const v = fmtSpd(s.speedUnit, metricValue(t), true);
    const suffix = s.metric === 'window' ? ` (${s.detect.windowSec}s)` : s.metric === 'peak' ? ' pk' : ' avg';
    const who = isMultiPilot() ? pilotInitials(flightOf(t.flightId)?.pilot ?? '') + ' ' : '';
    return `${who}${v} ${s.speedUnit}${suffix}`;
  }

  function render() {
    ensureMap();
    const m = map!, s = app.settings, rows = visibleThermals();
    ($('mp-metric') as HTMLSelectElement).value = s.metric;
    ($('mp-tracks') as HTMLInputElement).checked = s.showTracks;
    pins.clearLayers(); tracks.clearLayers();
    const pts: L.LatLngTuple[] = [];
    if (s.showTracks) {
      const shown = new Set(rows.map((t) => t.flightId));
      for (const f of app.flights) {
        if (!shown.has(f.id)) continue;
        const g = getGrid(f.id);
        if (!g) continue;
        const step = Math.max(1, Math.round(4 / g.dt));
        const line: L.LatLngTuple[] = [];
        for (let i = 0; i < g.n; i += step) line.push([g.lat[i], g.lon[i]]);
        L.polyline(line, { color: '#94a3b8', weight: 1.5, opacity: 0.55, interactive: false }).addTo(tracks);
      }
    }
    for (const t of rows) {
      const v = metricValue(t), size = Math.round(14 + 4 * Math.min(5, Math.max(0, v)));
      const icon = L.divIcon({
        className: 'pin-wrap', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        html: `<div class="pin ${t.id === app.selectedId ? 'sel' : ''}" style="width:${size}px;height:${size}px;background:${climbColor(v)}"></div><span class="pin-label" style="left:${size + 3}px">${label(t)}</span>`,
      });
      const mk = L.marker([t.centerLat, t.centerLon], { icon, keyboard: true, title: label(t) }).addTo(pins);
      mk.on('click', (e) => { L.DomEvent.stopPropagation(e); drawerOpen = true; selectThermal(t.id); });
      pts.push([t.centerLat, t.centerLon]);
    }
    const key = rows.map((t) => t.id).join(',');
    if (key !== fitKey && pts.length) { m.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 14 }); fitKey = key; }
    renderDrawer();
  }

  function renderDrawer() {
    const t = thermalById(app.selectedId), f = t && flightOf(t.flightId);
    const open = drawerOpen && !!t && !!f;
    $('mp-drawer').hidden = !open;
    if (!open || !t || !f) return;
    const s = app.settings;
    $('dr-title').textContent = `${f.pilot}${f.glider ? ' · ' + f.glider : ''}`;
    $('dr-stats').innerHTML = [
      [`${s.detect.windowSec}s window`, `${fmtSpd(s.speedUnit, t.maxWindowClimb, true)} ${s.speedUnit}`],
      ['Peak', `${fmtSpd(s.speedUnit, t.peakClimbRate, true)} ${s.speedUnit}`],
      ['Avg', `${fmtSpd(s.speedUnit, t.avgClimbRate, true)} ${s.speedUnit}`],
      ['Gain', `${fmtAlt(s.altUnit, t.gain)} ${s.altUnit}`],
      ['Duration', fmtDur(t.duration)],
      ['Alt', `${fmtAlt(s.altUnit, t.minAlt)}–${fmtAlt(s.altUnit, t.maxAlt)} ${s.altUnit}`],
    ].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('');
    chart.set(t.id);
    $('dr-play').textContent = player.playing && app.active?.kind === 'thermal' && app.active.id === t.id ? '❚❚ Pause' : '▶ Play';
  }

  ($('mp-metric') as HTMLSelectElement).onchange = (e) => { s().metric = (e.target as HTMLSelectElement).value as Metric; saveSettings(); notify(); };
  ($('mp-tracks') as HTMLInputElement).onchange = (e) => { s().showTracks = (e.target as HTMLInputElement).checked; saveSettings(); notify(); };
  function s() { return app.settings; }
  $('dr-close').onclick = () => { drawerOpen = false; notify(); };
  $('dr-play').onclick = () => {
    if (!app.selectedId) return;
    if (app.active?.kind === 'thermal' && app.active.id === app.selectedId && player.playing) player.pause();
    else selectThermal(app.selectedId, true);
  };
  $('dr-export').onclick = () => { if (app.selectedId) { selectThermal(app.selectedId); openExport(); } };
  $('dr-prev').onclick = () => stepThermal(-1);
  $('dr-next').onclick = () => stepThermal(1);

  subscribe(() => {
    if (app.view !== 'map') return;
    render();
    map!.invalidateSize();
    // keep the selected pin in view when cycling Prev/Next
    const t = thermalById(app.selectedId);
    if (t && drawerOpen && !map!.getBounds().contains([t.centerLat, t.centerLon])) map!.panTo([t.centerLat, t.centerLon]);
  });
  onTick(({ pos, playing }) => {
    if (app.view !== 'map' || !drawerOpen) return;
    chart.setPos(pos);
    const b = $('dr-play');
    const label2 = playing ? '❚❚ Pause' : '▶ Play';
    if (b.textContent !== label2) b.textContent = label2;
  });
}
