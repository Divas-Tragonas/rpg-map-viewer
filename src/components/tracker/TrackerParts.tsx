'use client';
/** Peces de la interfície de `/tracker` (v5.64, tretes de `TrackerView`). */
import React from 'react';
import type { CamRect, Point } from '@/types';
import { C, FS, RADIUS, FONT_SERIF } from '@/constants';
import { Button } from '@/components/ui/Button';
import { type Homography, applyH, gridInfo, mapToScreen, screenToMap } from '@/lib/tracker/geometry';

export const TRK_CSS = `
.trk{height:100vh;height:100dvh;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
.trk-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 14px;border-bottom:1px solid ${C.border};background:${C.panel};position:sticky;top:0;z-index:5}
.trk-body{display:flex;gap:14px;padding:12px;align-items:flex-start}
.trk-video{flex:1;min-width:0;display:flex;flex-direction:column;gap:8px;position:sticky;top:60px}
.trk-vbox{--maxh:calc(100vh - 140px)}
.trk-panel{width:380px;flex-shrink:0;display:flex;flex-direction:column;gap:12px}
.trk-steps{display:flex;gap:4px;flex-wrap:wrap}
.trk-steps button{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:2px;padding:6px 4px;border:1px solid;border-radius:${RADIUS.md}px;background:transparent;font:inherit;font-size:${FS.xs}px;cursor:pointer}
.trk-steps button span{font-weight:700;font-size:${FS.md}px}
.trk-steps button.on{background:${C.panel}}
.trk-help{color:${C.dim};font-size:${FS.sm}px;line-height:1.45;margin:0;padding-left:0}
ol.trk-help{padding-left:18px;display:flex;flex-direction:column;gap:4px}
.trk-list{display:flex;flex-direction:column;gap:4px}
.trk-prow{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid ${C.border};border-radius:${RADIUS.md}px}
.trk-adv{border-top:1px solid ${C.border};padding-top:8px}
.trk-adv summary{cursor:pointer;color:${C.dim};font-size:${FS.sm}px;padding:6px 0}
@media (max-width:860px){
  .trk-body{flex-direction:column;padding:8px;gap:10px}
  .trk-head{position:static}
  .trk-video{width:100%;top:0;z-index:4;background:${C.bg};padding:4px 0}
  .trk-vbox{--maxh:34vh}
  .trk-panel{width:100%}
  .trk-head h1{font-size:18px!important}
}
@media (pointer:coarse){
  .trk-panel,.trk-head{zoom:1.2}
  .trk button{min-height:40px}
  .trk select,.trk input:not([type=checkbox]):not([type=range]){font-size:16px!important;min-height:38px}
}
`;

export function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10, background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, padding: 14 }}>
      <h2 style={{ margin: 0, fontSize: FS.lg, color: C.bright, fontFamily: FONT_SERIF }}>{title}</h2>
      {children}
    </section>
  );
}

export interface BoardDraw {
  corners: Point[] | null;
  closed: boolean;
  inv: Homography | null;
  scr: { W: number; H: number } | null;
  cam: CamRect | null;
  g: ReturnType<typeof gridInfo>;
  tokens: { name: string; color: string; c: Point }[];
}

/**
 * Pinta damunt del vídeo el que el tracker creu que hi ha al tauler: el contorn calibrat,
 * la graella del mapa i on són ara els tokens de jugador. Si la graella pintada no cau
 * sobre la del monitor, el calibratge (o la pantalla triada) no és bo.
 */
export function drawBoard(ctx: CanvasRenderingContext2D, ow: number, oh: number, d: BoardDraw) {
  const P = (p: Point) => ({ x: p.x * ow, y: p.y * oh });
  if (d.inv && d.scr && d.cam && d.g.gs > 0) {
    const { inv, scr, cam, g } = d;
    const a = screenToMap(0, 0, scr.W, scr.H, cam), b = screenToMap(1, 1, scr.W, scr.H, cam);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    let n = 0;
    for (let x = g.gox + Math.ceil((a.x - g.gox) / g.gs) * g.gs; x <= b.x && n < 300; x += g.gs, n++) {
      const u = mapToScreen({ x, y: 0 }, scr.W, scr.H, cam).x;
      const p0 = P(applyH(inv, { x: u, y: 0 })), p1 = P(applyH(inv, { x: u, y: 1 }));
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
    }
    for (let y = g.goy + Math.ceil((a.y - g.goy) / g.gs) * g.gs; y <= b.y && n < 600; y += g.gs, n++) {
      const v = mapToScreen({ x: 0, y }, scr.W, scr.H, cam).y;
      const p0 = P(applyH(inv, { x: 0, y: v })), p1 = P(applyH(inv, { x: 1, y: v }));
      ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
    }
    ctx.stroke();
  }
  if (d.inv && d.scr && d.cam) {
    ctx.font = `${FS.md}px sans-serif`;
    for (const t of d.tokens) {
      const q = mapToScreen(t.c, d.scr.W, d.scr.H, d.cam);
      if (q.x < 0 || q.x > 1 || q.y < 0 || q.y > 1) continue;
      const p = P(applyH(d.inv, q));
      ctx.strokeStyle = t.color; ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = t.color;
      ctx.fillText(t.name, p.x - 14, p.y + 30);
    }
  }
  const c = d.corners;
  if (c && c.length > 0) {
    ctx.strokeStyle = C.accent; ctx.lineWidth = 2;
    ctx.beginPath();
    c.forEach((p, i) => { const q = P(p); if (i === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y); });
    if (d.closed && c.length === 4) ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = C.accent;
    ctx.font = `bold ${FS.lg}px sans-serif`;
    c.forEach((p, i) => {
      const q = P(p);
      ctx.beginPath(); ctx.arc(q.x, q.y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(String(i + 1), q.x + 9, q.y - 9);
    });
    // Quin costat és el de dalt de la imatge del monitor (per triar l'orientació).
    if (d.closed && c.length === 4) {
      const a = P(c[0]), b = P(c[1]);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ctr = P({ x: (c[0].x + c[1].x + c[2].x + c[3].x) / 4, y: (c[0].y + c[1].y + c[2].y + c[3].y) / 4 });
      const dx = mid.x - ctr.x, dy = mid.y - ctr.y, len = Math.hypot(dx, dy) || 1;
      const lp = { x: mid.x - (dx / len) * 22, y: mid.y - (dy / len) * 22 };
      ctx.lineWidth = 6; ctx.strokeStyle = C.accent;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.lineWidth = 4; ctx.strokeStyle = '#000';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeText('DALT', lp.x, lp.y); ctx.fillText('DALT', lp.x, lp.y);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }
  }
}

export const inputStyle: React.CSSProperties = {
  background: C.dark, color: C.text, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '5px 8px', fontSize: FS.sm, width: '100%',
};

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ margin: 0, fontSize: FS.sm, color: C.dim, textTransform: 'uppercase', letterSpacing: 0.6 }}>{title}</h2>
      {children}
    </section>
  );
}

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
      <span style={{ fontSize: FS.sm }}>{label}</span>
      {children}
    </div>
  );
}

export function Seg<T extends string | number>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div style={{ display: 'flex', gap: 4 }}>
      {options.map(([v, l]) => (
        <Button key={String(v)} size="sm" variant={v === value ? 'tint' : 'secondary'} active={v === value} color={C.accent} onClick={() => onChange(v)}>{l}</Button>
      ))}
    </div>
  );
}

export function Slider({ label, value, min, max, step, unit = '', onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: FS.sm }} onClick={e => e.stopPropagation()}>
      <span style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>{label}</span>
        <span style={{ color: C.bright }}>{value}{unit}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Notice({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <div style={{ border: `1px solid ${color}`, borderRadius: RADIUS.md, padding: '8px 12px', color: C.text, background: C.panel, fontSize: FS.sm }}>
      {children}
    </div>
  );
}
