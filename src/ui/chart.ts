import { getGrid, app, thermalById } from './state';
import { altTo, climbColor, spdTo } from './units';

/** Altitude + climb-rate profile of the active thermal with a draggable cursor. */
export function createChart(canvas: HTMLCanvasElement, onSeek: (sec: number) => void, compact = false) {
  let thermalId: string | null = null;
  let pos = 0;
  const pad = compact ? { l: 4, r: 4, t: 4, b: 4 } : { l: 46, r: 10, t: 10, b: 18 };

  function draw() {
    const t = thermalById(thermalId);
    const g = t ? getGrid(t.flightId) : null;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const c = canvas.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    if (!t || !g) return;
    const n = t.endIdx - t.startIdx + 1;
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    const altH = ph * 0.58, vzTop = pad.t + altH + 6, vzH = ph - altH - 6;
    const x = (i: number) => pad.l + (i / (n - 1)) * pw;
    const alts = g.alt.slice(t.startIdx, t.endIdx + 1);
    const lo = Math.min(...alts), hi = Math.max(...alts);
    const ay = (a: number) => pad.t + altH - ((a - lo) / (hi - lo || 1)) * altH;

    c.fillStyle = 'rgba(56,189,248,.15)';
    c.strokeStyle = '#38bdf8'; c.lineWidth = 2;
    c.beginPath();
    alts.forEach((a, i) => (i ? c.lineTo(x(i), ay(a)) : c.moveTo(x(i), ay(a))));
    c.stroke();
    c.lineTo(x(n - 1), pad.t + altH); c.lineTo(x(0), pad.t + altH); c.fill();

    const vzs = g.vz.slice(t.startIdx, t.endIdx + 1);
    const vmax = Math.max(1, ...vzs.map(Math.abs));
    const zero = vzTop + vzH / 2;
    const bw = Math.max(1, pw / n);
    vzs.forEach((v, i) => {
      c.fillStyle = climbColor(v);
      const bh = (v / vmax) * (vzH / 2);
      c.fillRect(x(i) - bw / 2, bh >= 0 ? zero - bh : zero, bw, Math.abs(bh) || 1);
    });
    c.strokeStyle = 'rgba(148,163,184,.5)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(pad.l, zero); c.lineTo(pad.l + pw, zero); c.stroke();

    if (!compact) {
      c.fillStyle = '#94a3b8'; c.font = '11px system-ui';
      c.textAlign = 'right';
      c.fillText(`${altTo(app.settings.altUnit, hi).toFixed(0)}${app.settings.altUnit}`, pad.l - 4, pad.t + 9);
      c.fillText(`${altTo(app.settings.altUnit, lo).toFixed(0)}${app.settings.altUnit}`, pad.l - 4, pad.t + altH);
      c.fillText(`+${spdTo(app.settings.speedUnit, vmax).toFixed(1)}`, pad.l - 4, vzTop + 9);
      c.fillText(app.settings.speedUnit, pad.l - 4, zero + 4);
      c.textAlign = 'left';
      c.fillText('0s', pad.l, h - 4);
      c.textAlign = 'right';
      c.fillText(`${Math.round(t.duration)}s`, pad.l + pw, h - 4);
    }

    const cx = pad.l + Math.min(1, pos / (t.duration || 1)) * pw;
    c.strokeStyle = '#f8fafc'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(cx, pad.t); c.lineTo(cx, h - pad.b); c.stroke();
  }

  function seekFrom(e: PointerEvent) {
    const t = thermalById(thermalId);
    if (!t) return;
    const r = canvas.getBoundingClientRect();
    const f = (e.clientX - r.left - pad.l) / (r.width - pad.l - pad.r);
    onSeek(Math.min(1, Math.max(0, f)) * t.duration);
  }
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); seekFrom(e); });
  canvas.addEventListener('pointermove', (e) => { if (e.buttons) seekFrom(e); });
  window.addEventListener('resize', draw);

  return {
    set(id: string | null) { thermalId = id; pos = 0; draw(); },
    setPos(p: number) { pos = p; draw(); },
    redraw: draw,
  };
}
