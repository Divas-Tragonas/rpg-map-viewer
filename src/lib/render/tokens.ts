import { isDown } from '@/lib/rules/death-saves';
import { snapTokenCenter } from '@/lib/rules/cells';
import type { FrameContext } from './types';
import type { HpHit } from '@/types';
import { TOKEN_LERP, C } from '@/constants';
import { wake } from './wake';
import { drawConditionRingFor } from '@/lib/conditions';
import { drawCreature, grayCreature } from '@/lib/sprites/draw';
import { drawFigureState, figureLook, reducedMotion } from '@/lib/sprites/states';
import { noteFigure, figureFx, drawFigureHitFx } from '@/lib/sprites/hitfx';
import { drawStatusFx, hasStatusFx } from '@/lib/sprites/statusfx';
import { pointInPolygon } from '@/lib/geometry';
import { FIG_SCALE, FOOT_FLAT, creatureBounds, placeFigure, pixelSpriteOf, spreadOffset, spreadScale, spreadHover, activeTokenKeys, noteTokenState, footOf, footEllipse, SHADOW_RX, SHADOW_RY, figureMid } from './token-geom';
import { isTurnToken } from '@/lib/turn';
import { inDarkness } from './darkrooms';

// ── Estil Píxel: el token és una figureta (criatura del paquet Oryx) ───────────
// Cap a on mira cada token: es gira quan es mou cap a l'esquerra (els sprites miren a la dreta).
const _facing = new Map<string, { x: number; left: boolean }>();

/**
 * Traça d'un aro al voltant d'un token, a la distància `d` (px de mapa) de la seva **base**: la vora
 * del disc o, a l'app Píxel, l'el·lipse de l'ombra dels peus. A l'app Píxel l'aro és l'el·lipse de
 * l'ombra **eixamplada `d` pels dos eixos** (no escalada): així queda a la mateixa distància de
 * l'ombra per tot arreu (abans, escalant, als costats se separava i a dalt i a baix s'hi encavalcava).
 * `cx, cy`: centre del token (el de la casella); els peus són una mica més avall (`footOf`).
 */
function ringPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, d: number, R: number, foot: boolean) {
  ctx.beginPath();
  if (foot) { const e = footEllipse(R, d); ctx.ellipse(cx, footOf(cy, R), e.rx, e.ry, 0, 0, Math.PI * 2); }
  else ctx.arc(cx, cy, R + d, 0, Math.PI * 2);
}

// ── Halos ─────────────────────────────────────────────────────────────────────
// Tots són anells concèntrics a la base, cadascun al seu carril (distància fixa a la base, en px de
// pantalla), de dins a fora (veure docs/tokens-i-combat.md, «Halos»):
//   1. Estats    — anell SEGMENTAT de colors (`drawConditionRingFor`): disc, per dins de la vora;
//                  Píxel, tocant l'ombra per fora.
//   2. Color     — línia CONTÍNUA fina amb un fil fosc de contrast. És també el halo del TORN i del
//                  RESSALTAR ENEMICS: llavors fa un doble resplendor del color del token que respira.
//   3. Selecció  — blau DISCONTINU que parpelleja (el de sempre).
interface HaloSlots { state: number; color: number; sel: number }
/** Gruix de l'anell dels estats, igual que a `drawConditionRingFor` (Píxel: ×0,9; el fons fosc fa ×1,7). */
const stateLw = (R: number, sc: number, foot: boolean) => Math.max(3 / sc, R * 0.11) * (foot ? 0.9 : 1);
function haloSlots(R: number, sc: number, foot: boolean): HaloSlots {
  const lw = stateLw(R, sc, foot);
  const state = foot ? lw * 0.85 + 0.5 / sc : -lw / 2;     // centre de l'anell dels estats
  const stateOut = foot ? lw * 1.7 + 0.5 / sc : 0;          // vora de fora de l'anell (i del seu fons fosc)
  const color = stateOut + 2.5 / sc;
  const sel = color + 5 / sc;
  return { state, color, sel };
}

/**
 * El color del token amb més saturació i brillantor (HSL, sumats). El halo de color sempre va amb
 * +0,15 de saturació (`HALO_SAT`): el color del token, sovint apagat, es perdia sobre el mapa. Quan
 * marca el torn hi suma +0,12 de saturació i +0,06 de lluminositat més (`TURN_SAT`, `TURN_LIGHT`), per
 * veure's com l'antic aro daurat. Pujades lleugeres per no canviar el color del jugador.
 */
const HALO_SAT = 0.15, TURN_SAT = 0.12, TURN_LIGHT = 0.06;
const _vivid = new Map<string, string>();
function vivid(color: string, ds: number, dl: number): string {
  const key = `${color}|${ds}|${dl}`;
  const hit = _vivid.get(key);
  if (hit) return hit;
  let out = color;
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (m) {
    const n = parseInt(m[1], 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, dd = mx - mn;
    let h = 0, sat = 0;
    if (dd) {
      sat = dd / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / dd) % 6 : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
      h *= 60; if (h < 0) h += 360;
    }
    out = `hsl(${h.toFixed(1)}, ${(Math.min(1, sat + ds) * 100).toFixed(1)}%, ${(Math.min(0.85, l + dl) * 100).toFixed(1)}%)`;
  }
  _vivid.set(key, out);
  return out;
}

/**
 * Halo del color del token. Sempre igual; amb `glow` > 0 (té el torn: 1; ressaltar enemics: el seu
 * alfa) es queda al seu lloc però fa de distintiu: el color encara més viu (`vivid`), la línia més
 * gruixuda (3,5 px) i un vel ample (9 px) del mateix color per sota que respira, com el de l'antic aro
 * daurat. Abans el torn i el ressaltar eren dos anells més, daurat i groc, per fora de la selecció.
 * `phase` desfasa la respiració.
 */
function drawColorHalo(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, sc: number, color: string, foot: boolean,
  invis = false, glow = 0, phase = 0) {
  const d = haloSlots(R, sc, foot).color;
  const g = glow > 0.01 ? glow : 0;
  const ink = invis ? 'rgba(100,180,255,.75)' : g ? vivid(color, HALO_SAT + TURN_SAT, TURN_LIGHT) : vivid(color, HALO_SAT, 0);
  ctx.save();
  if (invis) ctx.setLineDash([5 / sc, 3 / sc]);
  if (g) {
    // Pols: la intensitat I la mida varien (el que es mou es nota més). ~0,35 cops per segon.
    const p = reducedMotion() ? 0.5 : 0.5 + 0.5 * Math.sin(performance.now() / 1000 * 2.2 + phase);
    const a = ctx.globalAlpha;
    ctx.strokeStyle = ink;
    // Vel ample exterior: s'infla i s'esvaeix amb el pols.
    ctx.globalAlpha = a * g * (0.14 + 0.22 * p); ctx.lineWidth = (16 + 10 * p) / sc;
    ringPath(ctx, cx, cy, d + 2 * p / sc, R, foot); ctx.stroke();
    // Vel mitjà: més intens, amb la mida contraria perquè «respiri».
    ctx.globalAlpha = a * g * (0.32 + 0.38 * p); ctx.lineWidth = (9 + 5 * (1 - p)) / sc;
    ringPath(ctx, cx, cy, d, R, foot); ctx.stroke();
    ctx.globalAlpha = a;
  }
  ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 1 / sc;
  ringPath(ctx, cx, cy, d + (1.6 + 1.8 * g) / sc, R, foot); ctx.stroke();
  ctx.strokeStyle = ink; ctx.lineWidth = (2.2 + 2.2 * g) / sc;
  ringPath(ctx, cx, cy, d, R, foot); ctx.stroke();
  ctx.restore();
}

/** Selecció del DM: el blau discontinu que parpelleja, al seu carril (per fora del de color). */
function drawSelectionRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, sc: number, foot: boolean) {
  const pulse = reducedMotion() ? 0.5 : 0.5 + 0.5 * Math.sin(performance.now() / 1000 * 4.5);
  ctx.save(); ctx.strokeStyle = `rgba(100,210,255,${0.65 + 0.35 * pulse})`; ctx.lineWidth = 2.5 / sc; ctx.setLineDash([6 / sc, 3 / sc]);
  ringPath(ctx, cx, cy, haloSlots(R, sc, foot).sel, R, foot); ctx.stroke(); ctx.restore();
}

/** Opcions de l'anell dels estats a l'app Píxel: als peus, a la mateixa distància de l'ombra per tot arreu. */
const footRing = (cy: number, R: number, sc: number) => {
  const e = footEllipse(R, haloSlots(R, sc, true).state);
  return { footY: footOf(cy, R), flat: FOOT_FLAT, rx: e.rx, ry: e.ry };
};

/**
 * Mida del nom sota els tokens a la pantalla de jugador (`fc.labelScale`). Al DM és la de sempre
 * (10–11 px de pantalla); a la de jugador creix amb l'amplada de la finestra, des de la mateixa mida
 * en una tablet fins a gairebé el doble en una TV de 1920 px (la del tauler de missions de la wiki,
 * on els noms de 10 px no es llegien des del sofà). Com que va per amplada en px CSS, a la TV ocupa
 * la mateixa part de la pantalla sigui quina sigui l'escala del sistema.
 */
const NAME_REF_W = 1100, NAME_SCALE_MAX = 2.2;
export const nameScaleFor = (screenW: number) => Math.min(NAME_SCALE_MAX, Math.max(1, screenW / NAME_REF_W));
/** Unitat (en px de mapa) de les mides del nom: 1 px de pantalla al DM, més gran a la pantalla de jugador. */
const nameUnit = (fc: FrameContext) => (fc.labelScale ?? 1) / fc.sc;

/**
 * Nom sota un token. `cx, cy, r`: centre i radi del token (px de mapa); `fig`: figureta (estil Píxel);
 * `head`: té una animació d'estat sobre el cap (estrelles, cors…): el nom no hi pot pujar. Mides en px de pantalla a escala 1 (`size` de
 * la lletra, sempre en negreta; `gap` des de la vora de baix del token, `boxH` del fons). `pri`: 0 jugadors,
 * 1 enemics.
 */
export interface NameTag {
  key: string; text: string; cx: number; cy: number; r: number; fig: boolean; head: boolean;
  size: number; gap: number; boxH: number;
  color: string; bg: string; alpha: number; pri: number;
  /** Barra de vida (només el DM): va enganxada sota el nom i es mou amb ell. */
  hp?: { hp: number; max: number };
  /** Jugador a 0 de vida: èxits i fallades de les salvacions contra la mort (DM i jugadors). */
  saves?: { s: number; f: number };
}

/** Tots els noms van en negreta (DM i jugador): a la TV, la lletra prima es perdia damunt del mapa. */
const nameFont = (t: NameTag, u: number) => `bold ${t.size * u}px system-ui`;

/**
 * Amplada d'un text amb la lletra dels noms. `measureText` es cridava un o dos cops per token a
 * cada fotograma; l'amplada és proporcional a la mida de la lletra, o sigui que es mesura un
 * sol cop per text a una mida de referència i s'escala (així tampoc no depèn del zoom).
 */
const NAME_REF_PX = 100;
const _nameW = new Map<string, number>();
function nameWidth(ctx: CanvasRenderingContext2D, text: string, px: number): number {
  let w = _nameW.get(text);
  if (w === undefined) {
    if (_nameW.size > 500) _nameW.clear();
    const prev = ctx.font;
    ctx.font = `bold ${NAME_REF_PX}px system-ui`;
    w = ctx.measureText(text).width;
    ctx.font = prev;
    _nameW.set(text, w);
  }
  return w * px / NAME_REF_PX;
}

/** Alçada de la barra de vida d'un nom (px de mapa). */
const hpBarH = (t: NameTag, u: number) => Math.max(13 * u, t.r * 0.35);
/** Alçada total del nom (px de mapa): la capsa i, al DM, la barra de vida de sota. */
const tagH = (t: NameTag, u: number) => t.boxH * u + (t.hp ? u + hpBarH(t, u) : 0) + (t.saves ? 9 * u : 0);
/** Amplada total del nom (px de mapa): la capsa o, si és més ampla, la barra de vida. */
const tagW = (ctx: CanvasRenderingContext2D, t: NameTag, u: number) =>
  Math.max(nameWidth(ctx, t.text, t.size * u) + 8 * u, t.hp ? t.r * 2 : 0, t.saves ? 56 * u : 0);

/** Pinta el nom centrat a `x` amb el fons a partir de `top` (px de mapa) i, al DM, la vida a sota. */
function drawNameTag(ctx: CanvasRenderingContext2D, t: NameTag, u: number, x: number, top: number) {
  ctx.font = nameFont(t, u); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  const tw = nameWidth(ctx, t.text, t.size * u);
  ctx.globalAlpha = t.alpha;
  ctx.fillStyle = t.bg; ctx.fillRect(x - tw / 2 - 4 * u, top, tw + 8 * u, t.boxH * u);
  ctx.fillStyle = t.color; ctx.fillText(t.text, x, top + (12 - t.gap) * u);
  if (t.hp && t.hp.max > 0) drawHpBar(ctx, x, top + t.boxH * u + u, t.r * 2, hpBarH(t, u), u, t.hp.hp, t.hp.max);
  if (t.saves) drawSaves(ctx, x, top + tagH(t, u) - 8 * u, u, t.saves);
  ctx.globalAlpha = 1;
}

/** Tres quadrets d'èxit i tres de fallada sota el nom d'un jugador que està morint. */
function drawSaves(ctx: CanvasRenderingContext2D, cx: number, y: number, u: number, d: { s: number; f: number }) {
  ctx.fillStyle = 'rgba(8,12,18,.85)'; ctx.fillRect(cx - 28 * u, y, 56 * u, 8 * u);
  for (let i = 0; i < 6; i++) {
    const bad = i > 2, on = bad ? i - 3 < d.f : i < d.s;
    ctx.fillStyle = on ? (bad ? C.enemy : C.hpHigh) : 'rgba(255,255,255,.28)';
    ctx.fillRect(cx + ((bad ? 3 : -25) + (i % 3) * 8) * u, y + 1.5 * u, 6 * u, 5 * u);
  }
}

/**
 * Barra de vida que només veu el DM, enganxada sota el nom (es mou amb ell, v5.11): la mateixa per a
 * jugadors i enemics (v4.96: la gruixuda dels enemics, amb els punts a dins).
 */
function drawHpBar(ctx: CanvasRenderingContext2D, cx: number, barY: number, barW: number, barH: number, u: number, hpRaw: number, hpMax: number) {
  const hp = Math.max(0, hpRaw), ratio = Math.min(1, hp / hpMax);
  const barX = cx - barW / 2;
  ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = ratio > 0.5 ? C.hpHigh : ratio > 0.25 ? C.hpMid : C.enemy;
  ctx.fillRect(barX, barY, barW * ratio, barH);
  ctx.font = `bold ${Math.max(9 * u, barH * 0.62)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  // Contorn fosc en lloc de `shadowBlur`: l'ombra difuminada es calculava per token i fotograma
  // (cara, sobretot a Safari) per a un efecte de 2 px que el contorn fa igual.
  const join = ctx.lineJoin;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 2.5 * u; ctx.lineJoin = 'round';
  ctx.strokeText(`${hp}/${hpMax}`, cx, barY + barH / 2);
  ctx.lineJoin = join;
  ctx.fillStyle = '#fff';
  ctx.fillText(`${hp}/${hpMax}`, cx, barY + barH / 2);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
}

/** Al DM, el nom es pinta on toca; a la pantalla de jugador (`fc.nameTags`) es pinten tots junts a `renderNameTags`. */
function nameTag(ctx: CanvasRenderingContext2D, fc: FrameContext, t: NameTag) {
  if (fc.nameTags) { fc.nameTags.push(t); return; }
  const u = nameUnit(fc);
  drawNameTag(ctx, t, u, t.cx, nameBase(t.cy, t.r, t.fig, fc.sc) + t.gap * u);
}

type Box = { l: number; r: number; t: number; b: number };
const overlapArea = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
/** Cos d'un token a la pantalla (la part de la figureta o del disc que un nom no hauria de tapar). */
const tokenBody = (t: NameTag): Box => t.fig
  ? { l: t.cx - t.r * 0.75, r: t.cx + t.r * 0.75, t: footOf(t.cy, t.r) - t.r * 1.75, b: footOf(t.cy, t.r) + t.r * 0.4 }
  : { l: t.cx - t.r, r: t.cx + t.r, t: t.cy - t.r, b: t.cy + t.r };

/**
 * Vora de baix del token des d'on penja el nom (px de mapa): el disc, o, a les figuretes, l'aro de color
 * dels peus (ombra + halos) i no la vora de la casella, que deixava un forat buit sota els peus.
 */
/** Mig ample de la base (px de mapa): fins on arriba l'aro de color dels peus pels costats. */
function nameSide(t: NameTag, sc: number): number {
  return t.fig ? footEllipse(t.r, haloSlots(t.r, sc, true).color + 2 / sc).rx : t.r + 3 / sc;
}

function nameBase(cy: number, r: number, fig: boolean, sc: number): number {
  return fig ? footOf(cy, r) + footEllipse(r, haloSlots(r, sc, true).color + 2 / sc).ry : cy + r;
}

/**
 * Noms dels tokens (DM i pantalla de jugador, el mateix codi), després de totes les figuretes i abans de la foscor de les sales
 * (`renderRooms`), que amaga els de dins. Amb els noms grossos de la TV i el mapa sencer a la pantalla,
 * la colla junta feia noms encavalcats i la fila de sota els tapava. Cada nom va al lloc que el mogui
 * menys sense tocar cap altre nom i tapant tan poc com pugui les altres figuretes: a sota (o una o dues
 * línies més avall), a sobre del cap si no té estats, i desplaçat de costat fins a `NAME_SHIFT` de la
 * seva amplada. Tapar una figureta sencera costa com moure'l `NAME_COVER` línies. El lloc de l'últim
 * frame té avantatge (`_nameSlot`): mentre els tokens llisquen, el nom no salta d'un lloc a l'altre.
 * Primer els jugadors (no es mouen mai per un enemic) i, al final, els enemics de dins d'una sala fosca
 * no revelada: no han d'empènyer cap nom visible (delataria on són).
 */
const NAME_ROWS = 3, NAME_SHIFT = 0.45, NAME_COVER = 6, NAME_STICK = 0.5;
let _nameSlot = new Map<string, number>();
export function renderNameTags(ctx: CanvasRenderingContext2D, fc: FrameContext): Box | null {
  const tags = fc.nameTags;
  if (!tags?.length) { _nameSlot.clear(); return null; }
  const u = nameUnit(fc), pad = 2 * u;
  const dark = (fc.rRooms?.current ?? []).filter(r => r.dark && !r.revealed && r.points.length >= 3);
  ctx.save();
  const items = tags.map((t, i) => {
    const pri = t.pri > 0 && dark.some(r => pointInPolygon(t.cx, t.cy, r.points)) ? 2 : t.pri;
    return { t, i, pri, w: tagW(ctx, t, u), h: tagH(t, u), body: tokenBody(t), x: t.cx, top: 0, slot: 0 };
  });
  items.sort((a, b) => a.pri - b.pri || a.body.b - b.body.b || a.t.cx - b.t.cx || a.i - b.i);
  const placed: Box[] = [];
  const slots = new Map<string, number>();
  for (const it of items) {
    const { t, w, h } = it, line = h + pad;
    const base = nameBase(t.cy, t.r, t.fig, fc.sc);
    // Llocs (slot): 0..NAME_ROWS-1 a sota, -1 i -2 a sobre del cap, i 10/11 al costat dret/esquerre
    // dels peus (en una filera vertical de tokens, el lloc que no tapa ningú).
    const cands: { slot: number; top: number; cost: number; cx: number }[] = [];
    for (let k = 0; k < NAME_ROWS; k++) cands.push({ slot: k, top: base + t.gap * u + k * line, cost: k * line, cx: t.cx });
    if (!t.head) for (let k = 0; k < 2; k++) cands.push({ slot: -1 - k, top: it.body.t - t.gap * u - h - k * line, cost: (k + 1) * line, cx: t.cx });
    const side = nameSide(t, fc.sc) + 4 * u, midY = t.fig ? footOf(t.cy, t.r) : t.cy;
    cands.push({ slot: 10, top: midY - h / 2, cost: line, cx: t.cx + side + w / 2 });
    cands.push({ slot: 11, top: midY - h / 2, cost: 1.1 * line, cx: t.cx - side - w / 2 });
    const last = _nameSlot.get(t.key);
    let best = { x: t.cx, top: cands[0].top, slot: 0, cost: Infinity };
    for (const c of cands) {
      const top = c.top, bot = top + h, l0 = c.cx - w / 2;
      const vcost = c.cost - (c.slot === last ? NAME_STICK * line : 0);
      if (vcost >= best.cost) continue;
      // Per tapar, el nom compta fins al seu token: un nom que salta per sobre d'una altra figureta
      // (dues línies més avall, per sota de la fila del costat) ja no se sap de qui és.
      const sideSlot = c.slot >= 10;
      const et = sideSlot || c.slot < 0 ? top : base, eb = c.slot < 0 ? it.body.t : bot;
      const nearL = placed.filter(p => p.t < bot + pad && p.b > top - pad);
      const nearB = items.filter(o => o !== it && o.body.t < eb && o.body.b > et).map(o => o.body);
      const shifts = [0];
      if (!sideSlot) {
        for (const p of nearL) shifts.push(p.r + pad - l0, p.l - pad - (l0 + w));
        for (const p of nearB) shifts.push(p.r - l0, p.l - (l0 + w));
      }
      for (const dx of shifts) {
        if (Math.abs(dx) > w * NAME_SHIFT) continue;
        const box = { l: l0 + dx, r: l0 + dx + w, t: top, b: bot };
        if (nearL.some(p => box.r + pad > p.l && box.l - pad < p.r)) continue;
        const reach = { l: box.l, r: box.r, t: et, b: eb };
        const cover = nearB.reduce((sum, b) => sum + overlapArea(reach, b) / ((b.r - b.l) * (b.b - b.t)), 0);
        const cost = vcost + Math.abs(dx) + cover * NAME_COVER * line;
        if (cost < best.cost) best = { x: c.cx + dx, top, slot: c.slot, cost };
      }
    }
    // Sense cap lloc lliure (molts tokens molt junts): a sota, encara que en toqui un altre.
    it.x = best.x; it.top = best.top; it.slot = best.slot;
    slots.set(t.key, it.slot);
    placed.push({ l: it.x - w / 2, r: it.x + w / 2, t: it.top, b: it.top + h });
  }
  _nameSlot = slots;
  // Si s'han de tocar, els jugadors queden a sobre.
  for (let k = items.length - 1; k >= 0; k--) drawNameTag(ctx, items[k].t, u, items[k].x, items[k].top);
  ctx.restore();
  // Rectangle que tapen (amb marge: la barra de vida fa l'amplada del token i les salvacions 56 px).
  let out: Box | null = null;
  for (const it of items) {
    const hw = Math.max(it.w / 2, it.t.r, 28 * u) + 6 * u;
    const b = { l: it.x - hw, r: it.x + hw, t: it.top - 4 * u, b: it.top + it.h + 6 * u };
    out = out ? { l: Math.min(out.l, b.l), r: Math.max(out.r, b.r), t: Math.min(out.t, b.t), b: Math.max(out.b, b.b) } : b;
  }
  return out;
}


/** El token es pinta com a figureta? (estil Píxel, paquet carregat i criatura coneguda). */
const pixelSprite = (fc: FrameContext, sprite: string | undefined) => pixelSpriteOf(fc.rAppStyle?.current, sprite);

/**
 * Detecta els tokens que acaben de fer o rebre una acció (un cop, un conjur, un estat nou): es pinten
 * a sobre dels altres fins que un altre token en faci o en rebi una (`token-geom.ts`). Una vegada per
 * frame, ABANS de pintar els tokens, a la pantalla del DM i a la de jugador (veuen les mateixes dades).
 */
export function trackTokenActivity(fc: FrameContext): void {
  for (const en of fc.rLibEnemies.current) {
    const k = `lib_${en.id}`;
    noteTokenState(k, `${en.hpHit?.n ?? 0}|${(fc.rConditions.current[k] as string[] | undefined)?.join(',') ?? ''}`, en.hpHit?.a);
  }
  for (const pl of fc.rPlayers.current) {
    const k = `pl_${pl.id}`;
    noteTokenState(k, `${pl.hpHit?.n ?? 0}|${(fc.rConditions.current[k] as string[] | undefined)?.join(',') ?? ''}`, pl.hpHit?.a);
  }
}

/**
 * Figureta damunt d'una base: ombra el·líptica i anell del color de l'equip als peus, centrats al
 * centre del token (`cx, cy`, el de la casella), i la criatura animada (4 fotogrames d'espera,
 * desfasats per token) trepitjant l'ombra, centrada pel seu contingut real (`placeFigure`).
 * Derrotat → dreta i en grisos. Substitueix només el disc del token: nom, vida, estats i aros es
 * pinten igual. Pinta la base i RETORNA la funció que pinta la figura: qui crida la crida després
 * dels aros dels peus, perquè quedin sota la figura.
 */
function drawPixelFigure(ctx: CanvasRenderingContext2D, fc: FrameContext, key: string, sprite: string,
  cx: number, cy: number, R: number,
  opts: { defeated?: number; alpha?: number; invis?: boolean; conds?: readonly string[]; hp?: number; hpMax?: number; hpHit?: HpHit }): (c?: CanvasRenderingContext2D) => void {
  // Cops i curacions (`lib/sprites/hitfx.ts`): es dedueixen de la vida; qui ataca és qui té el torn.
  const turn = fc.rTurn?.current;
  const now = performance.now();
  const footY = footOf(cy, R);
  noteFigure(key, sprite, opts.hp, opts.hpMax, cx, footY, turn?.active ? String(turn.order[turn.turnIndex]) : null, now, opts.hpHit);  // qui ataca: el del torn (de qualsevol grup, el primer)
  const f = _facing.get(key);
  if (!f) _facing.set(key, { x: cx, left: false });
  else if (Math.abs(cx - f.x) > R * 0.25) { f.left = cx < f.x; f.x = cx; }  // marge: res de girs per tremolors del LERP
  const left = _facing.get(key)!.left;
  const S = R * FIG_SCALE;
  ctx.save();
  ctx.globalAlpha = opts.alpha ?? 1;
  // Ombra als peus. Els halos (estats, color, selecció) els pinta qui crida, de dins a fora.
  ctx.fillStyle = 'rgba(0,0,0,.38)';
  ctx.beginPath(); ctx.ellipse(cx, footY, R * SHADOW_RX, R * SHADOW_RY, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  // La figura es pinta DESPRÉS: abans hi van els aros dels peus (estats, torn, ressaltat,
  // selecció), que no l'han de tapar mai.
  const alpha = opts.alpha ?? 1;
  // `c`: on es pinta (per defecte el llenç; també la màscara de siluetes, `fc.figMask`).
  return (c: CanvasRenderingContext2D = ctx) => {
    c.save();
    c.globalAlpha = alpha;
    const hit = figureFx(key, cx, footY, S, now, reducedMotion());
    if (hit.dx || hit.dy || hit.rot) {
      // Envestida i empenta: la figura es mou i s'inclina sobre els peus (l'ombra es queda).
      c.translate(cx + hit.dx, footY + hit.dy); c.rotate(hit.rot); c.translate(-cx, -footY);
    }
    const pf = placeFigure(sprite, cx, footY, R, left);
    const d = opts.defeated ?? 0;
    if (d > 0) {
      // Derrotat: la figura es queda dreta, quieta i perd el color (es fon des del color).
      const gray = grayCreature(sprite);
      c.imageSmoothingEnabled = false;
      if (d < 1) drawCreature(c, sprite, 0, pf.x - S / 2, pf.top, S, left);
      c.globalAlpha *= Math.min(1, d) * 0.85;
      if (gray) {
        if (left) { c.translate(pf.x + S / 2, 0); c.scale(-1, 1); c.drawImage(gray, 0, pf.top, S, S); }
        else c.drawImage(gray, pf.x - S / 2, pf.top, S, S);
      }
    } else {
      if (opts.invis) c.globalAlpha *= 0.45;
      // Amb els estats a la figura (`lib/sprites/states.ts`): estirada, de pedra, quieta, contorn…
      // Estirada, la figura es posa de través sobre l'ombra (sense la correcció dels peus).
      const look = figureLook(opts.conds ?? []);
      const seed = key.length * 3.1 + key.charCodeAt(key.length - 1);
      drawFigureState(c, sprite, look, look.lying ? cx : pf.x, look.lying ? footY : pf.foot, S, left, seed, now, hit.flash);
      // Animacions dels estats (estrelles, cors, lianes…: `lib/sprites/statusfx.ts`). No a les invisibles.
      const conds = opts.conds ?? [];
      if (!opts.invis && hasStatusFx(conds)) {
        drawStatusFx(c, conds, cx, pf.top + creatureBounds(sprite).top * S, footY, S, now, seed, look.lying, reducedMotion());
      }
    }
    c.restore();
    if (alpha > 0.3) drawFigureHitFx(ctx, key, cx, footY, S, now);
  };
}

// Moviment del token seguint el camí (corba suau de Chaikin): velocitat de creuer (fracció
// de la mida de casella per frame) + frenada suau (ease-out) al final. Ajusta PATH_CRUISE
// per fer-lo més ràpid/lent.
const PATH_CRUISE = 0.076; // ~4.6 caselles/s a 60fps (v6.18: un 5% més lent; abans 0.08)
const PATH_BRAKE  = 0.133;  // ease-out de frenada a prop del destí

/**
 * Avança un frame el token `key` pel camí de moviment pendent (`rMovePath`) i retorna la
 * posició resultant, o `null` si no en té cap (llavors mana el LERP recte de sempre).
 *
 * El token recorre la polilínia a **velocitat de creuer constant** (px de mapa per frame,
 * escalada amb la mida de casella) amb una **frenada suau** al final: molt més lent i
 * cinematogràfic que un LERP, i es veu clarament per on passa. En arribar, esborra
 * l'entrada de `rMovePath`. La fa servir tant la pantalla de jugador com la del DM (allà,
 * per als moviments que arriben d'una pantalla de jugador).
 */
/**
 * Algú de la party veu les criatures invisibles (estat `see_invisible`: Veure la invisibilitat, vista
 * cega): a la pantalla de jugador, els invisibles surten com un rastre tènue.
 */
function partySeesInvisible(fc: FrameContext): boolean {
  const cond = fc.rConditions.current;
  return fc.rPlayers.current.some(p => p.visible !== false && (cond[`pl_${p.id}`] ?? []).includes('see_invisible'));
}

function advanceMovePath(fc: FrameContext, key: string): { x: number; y: number } | null {
  const mp = fc.rMovePath?.current[key];
  if (!mp || mp.pts.length < 2) return null;
  const pts = mp.pts;
  let vp = fc.visualPosRef.current[key];
  if (!vp) { vp = { ...pts[0] }; fc.visualPosRef.current[key] = vp; }
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const gs = fc.rGridSize.current > 0 ? fc.rGridSize.current : 70;
  // `speed` (moviment forçat, v5.44): més ràpid i amb una frenada més seca, com un cop.
  const k = mp.speed ?? 1;
  const cruise = gs * PATH_CRUISE * k;   // velocitat constant (lenta)
  const remaining = total - mp.t;
  // min(creuer, frenada): cruise mana la major part; a prop del final la frenada
  // (ease-out) fa que s'aturi suau en lloc d'un tall sec.
  mp.t += Math.min(cruise, remaining * (k > 1 ? Math.min(0.5, PATH_BRAKE * k) : PATH_BRAKE));
  if (total - mp.t < 0.5) {
    vp.x = pts[pts.length - 1].x; vp.y = pts[pts.length - 1].y;
    if (fc.rMovePath) delete fc.rMovePath.current[key];
  } else {
    let acc = 0, px = pts[0].x, py = pts[0].y;
    for (let i = 1; i < pts.length; i++) {
      const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      if (acc + seg >= mp.t) {
        const f = seg > 0 ? (mp.t - acc) / seg : 0;
        px = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f;
        py = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f;
        break;
      }
      acc += seg; px = pts[i].x; py = pts[i].y;
    }
    vp.x = px; vp.y = py;
  }
  return vp;
}

const _tokenImgCache = new Map<string, HTMLImageElement>();
function getTokenImg(src: string): HTMLImageElement {
  let img = _tokenImgCache.get(src);
  if (!img) {
    img = new Image();
    // La imatge arriba un moment després: despertar el bucle perquè la pinti (`lib/render/wake.ts`).
    img.onload = wake;
    img.src = src;
    _tokenImgCache.set(src, img);
  }
  return img;
}

/**
 * Retrat d'un token de disc ja retallat en rodó. Abans cada token feia `save → arc → clip →
 * drawImage → restore` a cada fotograma, i el `clip` és de les operacions més cares del canvas
 * 2D: amb una colla d'enemics amb imatge era el gruix del cost dels tokens. Ara el retall es
 * fa un sol cop per imatge i cada fotograma és un `drawImage`. `null` mentre no ha carregat.
 */
const DISC_MAX_PX = 256;
const _tokenDiscCache = new Map<string, HTMLCanvasElement>();
function getTokenDisc(src: string): HTMLCanvasElement | null {
  const hit = _tokenDiscCache.get(src);
  if (hit) return hit;
  const img = getTokenImg(src);
  if (!img.complete || img.naturalWidth === 0) return null;
  const n = Math.max(32, Math.min(DISC_MAX_PX, Math.max(img.naturalWidth, img.naturalHeight)));
  const cv = document.createElement('canvas'); cv.width = n; cv.height = n;
  const c = cv.getContext('2d');
  if (!c) return null;
  c.beginPath(); c.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2); c.clip();
  c.drawImage(img, 0, 0, n, n);
  _tokenDiscCache.set(src, cv);
  return cv;
}


/**
 * Ombra d'un token de disc: concèntrica (una mica més gran i difosa), no desplaçada cap avall a la
 * dreta, perquè el centre visual del token i el de l'ombra coincideixin amb el de la casella.
 */
function drawDiscShadow(ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, sc: number) {
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath(); ctx.arc(cx, cy, R + 4 / sc, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.arc(cx, cy, R + 2 / sc, 0, Math.PI * 2); ctx.fill();
}

/** Selecció del DM (si `key` és a la selecció), al seu carril de halo. */
function selectionFor(ctx: CanvasRenderingContext2D, fc: FrameContext, key: string, cx: number, cy: number, R: number, foot: boolean) {
  if (!fc.isDM) return;
  if (fc.rSelectedToken.current !== key && !fc.rMultiSelected.current.has(key)) return;
  drawSelectionRing(ctx, cx, cy, R, fc.sc, foot);
}

/**
 * `pass`: `'base'` pinta tots els tokens menys el seleccionat i `'top'` només el seleccionat, perquè
 * quedi damunt dels altres (el mateix ordre que fa servir el hit-test, `token-geom.ts`).
 */
function renderLibEnemyTokens(ctx: CanvasRenderingContext2D, fc: FrameContext, only: string): void {
  const {
    sc, pp, isDM, rLibEnemies, rConditions, rDefeated, defeatedAnimRef, invisAlphaRef,
    visualPosRef, rTokenSizeOverride, rHighlightAlpha, rTurn,
  } = fc;
  const _turn = rTurn?.current;

  rLibEnemies.current.forEach(en => {
    if (`lib_${en.id}` !== only) return;
    const rawEp = (pp[`lib_${en.id}`] as { x: number; y: number } | undefined) || { x: 0, y: 0 };
    let ep: { x: number; y: number };
    if (isDM) {
      // Moviment forçat (empènyer/estirar, v5.44): el DM també el veu desplaçar-se.
      const anim = fc.rMovePath?.current[`lib_${en.id}`] ? advanceMovePath(fc, `lib_${en.id}`) : null;
      if (!anim && visualPosRef.current[`lib_${en.id}`]) delete visualPosRef.current[`lib_${en.id}`];
      const base = anim ? { x: anim.x, y: anim.y } : rawEp;
      // Ventall dels tokens apilats (`token-geom.ts`): offset només visual.
      const so = spreadOffset(`lib_${en.id}`);
      ep = so.x || so.y ? { x: base.x + so.x, y: base.y + so.y } : base;
    } else {
      const key = `lib_${en.id}`;
      const vp = visualPosRef.current[key];
      if (!vp) { visualPosRef.current[key] = { ...rawEp }; ep = rawEp; }
      else { vp.x += (rawEp.x - vp.x) * TOKEN_LERP; vp.y += (rawEp.y - vp.y) * TOKEN_LERP; ep = vp; }
      const so = spreadOffset(key);
      if (so.x || so.y) ep = { x: ep.x + so.x, y: ep.y + so.y };
    }
    // Dins d'un ventall, el token que assenyala el cursor creix una mica (`spreadScale`, només DM).
    const R = (rTokenSizeOverride.current[`lib_${en.id}`] ?? en.R) * spreadScale(`lib_${en.id}`);
    const enCondIds = (rConditions.current[`lib_${en.id}`] as string[] | undefined) || [];
    const isInvis = enCondIds.includes('invisible');
    const isDefeated = !!rDefeated.current[`lib_${en.id}`];
    const isVis = en.visible !== false;


    let enAlpha: number;
    if (isDM) {
      enAlpha = isVis ? 1 : 0.3;
    } else {
      // A la foscor d'una sala fosca, el token s'amaga SENCER (la foscor només tapa el polígon de la
      // sala i el cap de la figureta, o el que en sobresortís, es veia per fora).
      // Invisible (v5.45): contornejat pel Foc feèric es veu sencer; si algú de la party veu
      // l'invisible, un rastre tènue; si no, res.
      const outlined = enCondIds.includes('outlined');
      const invisA = !isInvis || outlined ? 1 : partySeesInvisible(fc) ? 0.35 : 0;
      const target = (!isVis || inDarkness(fc, ep.x, ep.y)) ? 0 : invisA;
      const prev = (invisAlphaRef.current[`lib_${en.id}`] as number | undefined) ?? target;
      const next = prev + (target - prev) * 0.07;
      invisAlphaRef.current[`lib_${en.id}`] = Math.abs(next - target) < 0.004 ? target : next;
      enAlpha = invisAlphaRef.current[`lib_${en.id}`] as number;
      if (enAlpha < 0.02) return;
    }

    let colorProg = 0, crossProg = 0;
    if (isDefeated) {
      if (isDM) { colorProg = 1; crossProg = 1; }
      else {
        const key = `lib_${en.id}`;
        let prog = (defeatedAnimRef.current[key] as number | undefined) ?? 0;
        if (prog < 1) { prog = Math.min(1, prog + 0.018); defeatedAnimRef.current[key] = prog; }
        colorProg = Math.min(1, prog * 2); crossProg = Math.max(0, prog * 2 - 1);
      }
    }

    ctx.globalAlpha = enAlpha;
    const libSprite = pixelSprite(fc, en.sprite);
    // Torn actiu o ressaltar enemics: el halo de color resplendeix (veure `drawColorHalo`).
    const _ha = rHighlightAlpha.current;
    const hlGlow = _ha > 0.01 && isVis && !isDefeated && enAlpha > 0.3 && !en.ally ? _ha : 0;
    const turnGlow = isTurnToken(_turn, `lib_${en.id}`) && !isDefeated && enAlpha > 0.3 ? 1 : 0;
    const glow = Math.max(hlGlow, turnGlow), phase = turnGlow ? 0 : en.id * 0.43;
    if (!libSprite) drawDiscShadow(ctx, ep.x, ep.y, R, sc);

    let fig: ((c?: CanvasRenderingContext2D) => void) | null = null;
    if (libSprite) {
      fig = drawPixelFigure(ctx, fc, `lib_${en.id}`, libSprite, ep.x, ep.y, R, { defeated: isDefeated ? colorProg : 0, alpha: enAlpha, invis: isInvis && (isDM || !enCondIds.includes('outlined')), conds: enCondIds, hp: en.hpMax > 0 ? Math.max(0, en.hp ?? en.hpMax) : undefined, hpMax: en.hpMax, hpHit: en.hpHit });
    } else if (isDefeated && colorProg > 0) {
      ctx.save();
      ctx.filter = `grayscale(${Math.round(colorProg * 100)}%)`;
      ctx.globalAlpha = enAlpha * (1 - colorProg * 0.35);
      ctx.fillStyle = en.color;
      ctx.beginPath(); ctx.arc(ep.x, ep.y, R, 0, Math.PI * 2); ctx.fill();
      if (en.imageData) {
        const dtImg = getTokenDisc(en.imageData);
        if (dtImg) ctx.drawImage(dtImg, ep.x - R, ep.y - R, R * 2, R * 2);
      }
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2 / sc;
      ctx.beginPath(); ctx.arc(ep.x, ep.y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      ctx.save(); ctx.globalAlpha = enAlpha * colorProg * 0.42;
      ctx.beginPath(); ctx.arc(ep.x, ep.y, R, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#cc1111'; ctx.fillRect(ep.x - R, ep.y - R, R * 2, R * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = en.color;
      ctx.beginPath(); ctx.arc(ep.x, ep.y, R, 0, Math.PI * 2); ctx.fill();
      if (en.imageData) {
        const tImg = getTokenDisc(en.imageData);
        if (tImg) ctx.drawImage(tImg, ep.x - R, ep.y - R, R * 2, R * 2);
      }
      ctx.strokeStyle = isInvis ? 'rgba(100,180,255,.6)' : 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.5 / sc;
      if (isInvis) ctx.setLineDash([5 / sc, 3 / sc]);
      ctx.beginPath(); ctx.arc(ep.x, ep.y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }

    const showStates = isDM || !isInvis;
    ctx.globalAlpha = enAlpha;
    if (!en.imageData && !libSprite) {
      ctx.font = `bold ${11 / sc}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(en.name.slice(0, 2).toUpperCase(), ep.x, ep.y);
    }
    ctx.textBaseline = 'alphabetic';
    if (showStates) {
      // Mateixa lletra, mida i fons que el nom de les DIVAS (només canvia el color).
      nameTag(ctx, fc, { key: `lib_${en.id}`, text: en.name, cx: ep.x, cy: ep.y, r: R, fig: !!libSprite, head: !!libSprite && hasStatusFx(enCondIds), size: 10, gap: 3, boxH: 12,
        color: isVis ? '#ffaaaa' : '#888', bg: 'rgba(8,12,18,.8)', alpha: enAlpha, pri: 1,
        ...(isDM && en.hpMax > 0 ? { hp: { hp: en.hp ?? en.hpMax, max: en.hpMax } } : {}) });
    }
    ctx.globalAlpha = 1;
    // Halos de dins a fora, i cada un per sobre de l'anterior: estats, color i (més avall) selecció.
    if (showStates) drawConditionRingFor(ctx, ep.x, ep.y, R, enCondIds, sc, libSprite ? footRing(ep.y, R, sc) : undefined);
    ctx.globalAlpha = enAlpha;
    drawColorHalo(ctx, ep.x, ep.y, R, sc, en.color, !!libSprite, isInvis, glow, phase);
    ctx.globalAlpha = 1;

    const epC = ep;

    const drawCross = () => {
      if (isDefeated && showStates && (isDM || crossProg > 0)) {
        const cr = R * 0.82;
        // Amb figureta, la creu va sobre el cos (no al centre de la casella, que cau a les cames).
        const ep = { x: epC.x, y: libSprite ? figureMid(libSprite, epC.y, R) : epC.y };
        ctx.save(); ctx.strokeStyle = C.enemy; ctx.lineWidth = 5 / sc; ctx.lineCap = 'round';
        if (isDM) {
          ctx.beginPath(); ctx.moveTo(ep.x - cr, ep.y - cr); ctx.lineTo(ep.x + cr, ep.y + cr); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(ep.x + cr, ep.y - cr); ctx.lineTo(ep.x - cr, ep.y + cr); ctx.stroke();
        } else {
          const lineLen = cr * 2 * 1.42;
          const p1 = Math.min(1, crossProg * 2);
          if (p1 > 0) { ctx.setLineDash([p1 * lineLen, lineLen * 2]); ctx.beginPath(); ctx.moveTo(ep.x - cr, ep.y - cr); ctx.lineTo(ep.x + cr, ep.y + cr); ctx.stroke(); }
          const p2 = Math.max(0, crossProg * 2 - 1);
          if (p2 > 0) { ctx.setLineDash([p2 * lineLen, lineLen * 2]); ctx.beginPath(); ctx.moveTo(ep.x + cr, ep.y - cr); ctx.lineTo(ep.x - cr, ep.y + cr); ctx.stroke(); }
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    };
    if (!fig) drawCross();

    selectionFor(ctx, fc, `lib_${en.id}`, ep.x, ep.y, R, !!libSprite);

    // Amb figureta: la figura damunt de tots els aros dels peus, i la creu a sobre.
    if (fig) { fig(); ctx.globalAlpha = 1; }
    if (fig) drawCross();
    if (fc.figMask && enAlpha > 0.3) maskFigure(fc.figMask, fig, ep.x, ep.y, R);

    ctx.globalAlpha = 1;
  });
}

// Ghost semitransparent de la destinació del drag (pantalla de jugador). Es pinta sobre
// els tokens però sota la foscor de sales: mostra ON anirà el token sense moure'l encara
// (el token real es queda quiet i no il·lumina fins que es deixa anar).

/**
 * Pinta tots els tokens en l'ordre de `tokenSlots` (el mateix que el hit-test, DM i jugador igual): de dalt
 * a baix del mapa, de manera que el de més avall tapa el de darrere; després els de l'última acció, el
 * seleccionat i el que el cursor assenyala dins d'un ventall (aquests dos només al DM).
 */
export function renderTokens(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  trackTokenActivity(fc);
  const pos = fc.pp, ov = fc.rTokenSizeOverride.current;
  const items: { key: string; y: number }[] = [];
  for (const en of fc.rLibEnemies.current) {
    const key = `lib_${en.id}`;
    items.push({ key, y: (pos[key] as { y: number } | undefined)?.y ?? 0 });
  }
  for (const pl of fc.rPlayers.current) {
    const key = `pl_${pl.id}`;
    items.push({ key, y: ((pos[key] as { y: number } | undefined)?.y ?? pl.y) + (ov[key] ?? 22) });
  }
  items.sort((a, b) => a.y - b.y || (a.key < b.key ? -1 : 1));
  const order = items.map(i => i.key);
  const toTop = (k: string | null) => {
    const i = k ? order.indexOf(k) : -1;
    if (i >= 0 && i < order.length - 1) order.push(order.splice(i, 1)[0]);
  };
  for (const k of activeTokenKeys()) toTop(k);
  if (fc.isDM) {
    toTop(fc.rSelectedToken.current != null ? String(fc.rSelectedToken.current) : null);
    toTop(spreadHover());
  }
  for (const key of order) {
    if (key.startsWith('lib_')) renderLibEnemyTokens(ctx, fc, key);
    else renderPlayerTokens(ctx, fc, key);
  }
}

/** Silueta d'un token a la màscara de `fc.figMask` (figureta, o el disc a l'app Clàssica). */
function maskFigure(m: CanvasRenderingContext2D, fig: ((c?: CanvasRenderingContext2D) => void) | null, cx: number, cy: number, R: number) {
  if (fig) { fig(m); m.globalAlpha = 1; return; }
  m.fillStyle = '#000'; m.beginPath(); m.arc(cx, cy, R, 0, Math.PI * 2); m.fill();
}

// ── Capes dels tokens i dels noms ─────────────────────────────────────────────
const _layers = new Map<string, HTMLCanvasElement>();
/** Llenç auxiliar de la mida de `ctx`, buidat i amb la mateixa transformació. */
function layerFor(name: string, ctx: CanvasRenderingContext2D): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  let cv = _layers.get(name);
  if (!cv) { cv = document.createElement('canvas'); _layers.set(name, cv); }
  if (cv.width !== ctx.canvas.width || cv.height !== ctx.canvas.height) { cv.width = ctx.canvas.width; cv.height = ctx.canvas.height; }
  const c = cv.getContext('2d');
  if (!c) return null;
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
  c.clearRect(0, 0, cv.width, cv.height);
  c.setTransform(ctx.getTransform());
  return c;
}
/** Posa una capa sencera damunt de `ctx` (en px del llenç). */
export function blitLayer(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement) {
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(layer, 0, 0); ctx.restore();
}
/** `b` (coordenades de `m`) en px enters del llenç, retallat a (W, H); null si no en queda res. */
function devRect(m: DOMMatrix, b: Box, W: number, H: number): { x: number; y: number; w: number; h: number } | null {
  const xs = [m.a * b.l + m.c * b.t + m.e, m.a * b.r + m.c * b.t + m.e, m.a * b.l + m.c * b.b + m.e, m.a * b.r + m.c * b.b + m.e];
  const ys = [m.b * b.l + m.d * b.t + m.f, m.b * b.r + m.d * b.t + m.f, m.b * b.l + m.d * b.b + m.f, m.b * b.r + m.d * b.b + m.f];
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 2), y0 = Math.max(0, Math.floor(Math.min(...ys)) - 2);
  const x1 = Math.min(W, Math.ceil(Math.max(...xs)) + 2), y1 = Math.min(H, Math.ceil(Math.max(...ys)) + 2);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
/** Quant perden els noms i la vida allà on passen per sobre d'una figureta (0 = gens, 1 = del tot). */
const NAME_FADE = 0.7;

/**
 * Tokens i noms, igual al DM i a la pantalla de jugador. Els noms van a sobre de tots els tokens,
 * però allà on passen per damunt d'una figureta (la d'un altre token) s'esvaeixen (`NAME_FADE`):
 * així es llegeix la silueta i el nom no desapareix. `keepTokens`: els tokens es pinten en una capa
 * que es retorna (la pantalla de jugador la torna a posar damunt de les portes). `between`: el que
 * s'ha de pintar entre els tokens i els noms (al DM, la vora de les parets de les portes).
 */
export function renderTokenScene(ctx: CanvasRenderingContext2D, fc: FrameContext,
  opts: { keepTokens?: boolean; between?: () => void } = {}): { tokens: HTMLCanvasElement | null; names: HTMLCanvasElement | null } {
  const mask = layerFor('mask', ctx);
  const tl = opts.keepTokens ? layerFor('tokens', ctx) : null;
  const prevMask = fc.figMask;
  fc.figMask = mask ?? undefined;
  renderTokens(tl ?? ctx, fc);
  fc.figMask = prevMask;
  if (tl) blitLayer(ctx, tl.canvas);
  opts.between?.();
  const nl = layerFor('names', ctx);
  if (!nl) { renderNameTags(ctx, fc); return { tokens: tl?.canvas ?? null, names: null }; }
  const box = renderNameTags(nl, fc);
  // Només el tros de pantalla on hi ha noms (v7.68): abans la capa de noms i la màscara es fonien
  // a pantalla sencera a cada fotograma, encara que els noms n'ocupessin una llenca.
  const rc = box && devRect(nl.getTransform(), box, nl.canvas.width, nl.canvas.height);
  if (rc) {
    if (mask) {
      nl.save(); nl.setTransform(1, 0, 0, 1, 0, 0);
      nl.globalCompositeOperation = 'destination-out'; nl.globalAlpha = NAME_FADE;
      nl.drawImage(mask.canvas, rc.x, rc.y, rc.w, rc.h, rc.x, rc.y, rc.w, rc.h);
      nl.restore();
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    ctx.drawImage(nl.canvas, rc.x, rc.y, rc.w, rc.h, rc.x, rc.y, rc.w, rc.h);
    ctx.restore();
  }
  return { tokens: tl?.canvas ?? null, names: nl.canvas };
}


/**
 * Destí d'un token que s'arrossega en 3D (v7.46): un cercle simple a terra, a la casella ja ajustada
 * a la graella i de la mida del token. En 3D no hi ha silueta ni model translúcid (es va treure a la
 * v7.34); la capa 2D es projecta a terra, així que el cercle hi queda pla. `(cx, cy)`: centre (px de mapa).
 */
export function renderDestRing(ctx: CanvasRenderingContext2D, fc: FrameContext, cx: number, cy: number, R: number, color: string): void {
  const sc = fc.sc;
  // Sempre a la casella (v7.47), encara que «Ajustar a la graella» estigui apagat: centre de casella, o
  // vèrtex si el token n'ocupa un nombre parell (com `snapTokenCenter` del drag).
  const gs = fc.rGridSize.current;
  if (gs > 0) {
    const gox = ((fc.rGridOriginX.current % gs) + gs) % gs, goy = ((fc.rGridOriginY.current % gs) + gs) % gs;
    cx = snapTokenCenter(cx, gox, gs, R); cy = snapTokenCenter(cy, goy, gs, R);
  }
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.globalAlpha = 0.18; ctx.fillStyle = color; ctx.fill();
  ctx.globalAlpha = 0.95; ctx.lineWidth = Math.max(2 / sc, R * 0.09); ctx.strokeStyle = color; ctx.stroke();
  ctx.globalAlpha = 0.8; ctx.lineWidth = Math.max(1 / sc, R * 0.03); ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.88, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

export function renderDragGhost(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  const prev = fc.rDragPreview?.current;
  if (!prev) return;
  const { sc, rPlayers, rTokenSizeOverride } = fc;
  const pl = rPlayers.current.find(p => `pl_${p.id}` === prev.id);
  if (!pl) return;
  const R = rTokenSizeOverride.current[prev.id] ?? 22;
  const cx = prev.x + R, cy = prev.y + R;
  const ghostSprite = pixelSprite(fc, pl.sprite);
  if (ghostSprite) {
    ctx.save(); ctx.globalAlpha = 0.55;
    const S = R * FIG_SCALE, pf = placeFigure(ghostSprite, cx, footOf(cy, R), R, false);
    drawCreature(ctx, ghostSprite, 0, pf.x - S / 2, pf.top, S);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = pl.color;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2 / sc; ctx.setLineDash([5 / sc, 3 / sc]);
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = `bold ${13 / sc}px system-ui`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(pl.name.slice(0, 2).toUpperCase(), cx, cy);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.restore();
}

/** Durada (ms) de cada meitat del salt: s'esvaeix a l'origen i després apareix al destí. */
export const JUMP_HALF_MS = 180;

/**
 * Salt d'un token recol·locat pel DM (pantalla de jugador, v6.23): primer s'esvaeix on era i
 * després apareix al destí. La visió (`visualPosRef`) ja és al destí des del primer moment, així
 * que la llum no passa mai per les sales del mig. `null` = no salta (o ja ha acabat).
 */
export function tokenJumpPhase(fc: FrameContext, key: string, now = performance.now()): { at: { x: number; y: number } | null; alpha: number } | null {
  const j = fc.rTokenJump?.current[key];
  if (!j) return null;
  const t = now - j.at;
  if (t >= 2 * JUMP_HALF_MS) { delete fc.rTokenJump!.current[key]; return null; }
  wake();
  if (t < JUMP_HALF_MS) return { at: j.from, alpha: 1 - t / JUMP_HALF_MS };
  return { at: null, alpha: (t - JUMP_HALF_MS) / JUMP_HALF_MS };
}

/** Últim radi pintat de cada jugador a la pantalla de jugador (veure el LERP de `renderPlayerTokens`). */
const _lastR = new Map<string, number>();

/** Tokens dels jugadors (`pass`: veure `renderLibEnemyTokens`). La posició és la cantonada; el centre, `+R`. */
function renderPlayerTokens(ctx: CanvasRenderingContext2D, fc: FrameContext, only: string): void {
  const {
    sc, pp, isDM, rPlayers, rConditions, visualPosRef, rSelectedToken, rTokenSizeOverride,
    rDefeated, defeatedAnimRef, rTurn,
  } = fc;
  const _turn = rTurn?.current;
  rPlayers.current.forEach(pl => {
    if (`pl_${pl.id}` !== only) return;
    const baseR = rTokenSizeOverride.current[`pl_${pl.id}`] ?? 22;
    const rawPos = pp[`pl_${pl.id}`] || { x: pl.x, y: pl.y };
    let ppos = rawPos;
    const key = `pl_${pl.id}`;
    let jumpAlpha = 1;
    if (isDM) {
      // El DM no suavitza res del que mou ell mateix (el token segueix el ratolí), però SÍ
      // que reprodueix l'animació de desplaçament dels moviments que arriben d'una pantalla
      // de jugador (`rMovePath`, omplert a `handlePlayerTokenMove`): així veu el token
      // desplaçar-se i per on ha passat, en lloc d'un salt sec. En acabar, s'esborra
      // l'entrada de `visualPosRef` perquè la llum torni a seguir `rPos` directament.
      const anim = advanceMovePath(fc, key);
      if (anim) ppos = anim;
      else if (visualPosRef.current[key]) delete visualPosRef.current[key];
      // Ventall dels tokens apilats (`token-geom.ts`): offset només visual.
      const so = spreadOffset(key);
      if (so.x || so.y) ppos = { x: ppos.x + so.x, y: ppos.y + so.y };
    } else {
      const vp = visualPosRef.current[key];
      // La posició és la cantonada: si el radi canvia, la cantonada de destí es mou −ΔR i el LERP
      // l'hi portaria a poc a poc mentre el radi ja ha canviat, i el token feia un salt i tornava.
      // Es mou també la cantonada visual perquè el centre es quedi quiet.
      const lr = _lastR.get(key);
      if (vp && lr !== undefined && lr !== baseR) { vp.x -= baseR - lr; vp.y -= baseR - lr; }
      _lastR.set(key, baseR);
      if (!vp) { visualPosRef.current[key] = { ...rawPos }; ppos = rawPos; }
      // Drag local a la pantalla de jugador: el token segueix el dit sense LERP
      else if (rSelectedToken.current === key) { vp.x = rawPos.x; vp.y = rawPos.y; ppos = vp; }
      else {
        // Camí de moviment pendent (vorejant parets, forma d'L): es recorre a velocitat de
        // creuer amb frenada suau. Sense camí, LERP recte de sempre. Així la llum no talla
        // per sales fosques que el token no travessa.
        const anim = advanceMovePath(fc, key);
        if (anim) ppos = anim;
        else { vp.x += (rawPos.x - vp.x) * TOKEN_LERP; vp.y += (rawPos.y - vp.y) * TOKEN_LERP; ppos = vp; }
      }
      // Recol·locat pel DM: salta (s'esvaeix a l'origen i apareix al destí), no llisca.
      const jump = tokenJumpPhase(fc, key);
      if (jump) { if (jump.at) ppos = jump.at; jumpAlpha = jump.alpha; }
      // Ventall dels apilats obert amb una pulsació llarga (`usePlayerTokenDrag`): offset visual.
      const so = spreadOffset(key);
      if (so.x || so.y) ppos = { x: ppos.x + so.x, y: ppos.y + so.y };
    }
    // Dins d'un ventall, el token que assenyala el cursor creix una mica (`spreadScale`, només DM); la
    // cantonada es desplaça perquè creixi des del centre.
    const k = spreadScale(key), R = baseR * k;
    if (k !== 1) ppos = { x: ppos.x - baseR * (k - 1), y: ppos.y - baseR * (k - 1) };
    const plCondIds = rConditions.current[`pl_${pl.id}`] || [];
    const isInvis = plCondIds.includes('invisible');
    // Jugador invisible a la pantalla de jugador (v5.45): rastre tènue perquè la taula sàpiga on és
    // el seu company (i el pugui arrossegar), però no el veu sencer.
    const plGhost = (isInvis && !isDM && !plCondIds.includes('outlined') ? 0.55 : 1) * jumpAlpha;
    if (plGhost <= 0.01) return;
    // Pantalla de figures: la figureta d'aquest jugador s'està movent (el tracker l'ha amagat).
    if (fc.rHiddenTokens?.current.has(key)) return;
    // Pantalla de jugador: a la foscor d'una sala fosca (sense llum pròpia ni d'un altre), sencer amagat.
    if (!isDM && inDarkness(fc, ppos.x + R, ppos.y + R)) return;
    const isDefeated = !!rDefeated.current[`pl_${pl.id}`];
    let colorProg = 0, crossProg = 0;
    if (isDefeated) {
      if (isDM) { colorProg = 1; crossProg = 1; }
      else {
        const key = `pl_${pl.id}`;
        let prog = defeatedAnimRef.current[key] ?? 0;
        if (prog < 1) { prog = Math.min(1, prog + 0.018); defeatedAnimRef.current[key] = prog; }
        colorProg = Math.min(1, prog * 2); crossProg = Math.max(0, prog * 2 - 1);
      }
    }
    ctx.globalAlpha = plGhost;
    const plSprite = pixelSprite(fc, pl.sprite);
    const glow = isTurnToken(_turn, `pl_${pl.id}`) && !isDefeated ? 1 : 0;  // torn: el halo de color resplendeix
    if (!plSprite) drawDiscShadow(ctx, ppos.x + R, ppos.y + R, R, sc);
    let fig: ((c?: CanvasRenderingContext2D) => void) | null = null;
    if (plSprite) {
      fig = drawPixelFigure(ctx, fc, `pl_${pl.id}`, plSprite, ppos.x + R, ppos.y + R, R, { defeated: isDefeated ? colorProg : 0, alpha: plGhost, invis: isInvis, conds: plCondIds, hp: pl.hpMax > 0 ? pl.hp ?? pl.hpMax : undefined, hpMax: pl.hpMax, hpHit: pl.hpHit });
    } else if (isDefeated && colorProg > 0) {
      ctx.save();
      ctx.filter = `grayscale(${Math.round(colorProg * 100)}%)`;
      ctx.globalAlpha = 1 - colorProg * 0.35;
      ctx.fillStyle = pl.color;
      ctx.beginPath(); ctx.arc(ppos.x + R, ppos.y + R, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 2 / sc;
      ctx.beginPath(); ctx.arc(ppos.x + R, ppos.y + R, R, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
      ctx.save(); ctx.globalAlpha = colorProg * 0.42;
      ctx.beginPath(); ctx.arc(ppos.x + R, ppos.y + R, R, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#cc1111'; ctx.fillRect(ppos.x, ppos.y, R * 2, R * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = pl.color;
      ctx.beginPath(); ctx.arc(ppos.x + R, ppos.y + R, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = isInvis ? 'rgba(100,180,255,.6)' : 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.5 / sc;
      if (isInvis) ctx.setLineDash([5 / sc, 3 / sc]);
      ctx.beginPath(); ctx.arc(ppos.x + R, ppos.y + R, R, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    if (!plSprite) {
      ctx.fillStyle = '#fff'; ctx.font = `bold ${13 / sc}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(pl.name.slice(0, 2).toUpperCase(), ppos.x + R, ppos.y + R);
    }
    ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
    // Invisible a la pantalla de jugador: sense nom (el rastre ja diu on és).
    if (plGhost === 1) nameTag(ctx, fc, { key: `pl_${pl.id}`, text: pl.name, cx: ppos.x + R, cy: ppos.y + R, r: R, fig: !!plSprite, head: !!plSprite && hasStatusFx(plCondIds), size: 10, gap: 3, boxH: 12,
      color: pl.color, bg: 'rgba(8,12,18,.8)', alpha: 1, pri: 0,
      ...(isDM && pl.hpMax > 0 ? { hp: { hp: pl.hp ?? pl.hpMax, max: pl.hpMax } } : {}),
      ...(isDown(pl) && !isDefeated ? { saves: pl.deathSaves ?? { s: 0, f: 0 } } : {}) });
    ctx.textAlign = 'left';
    // Halos de dins a fora, i cada un per sobre de l'anterior: estats, color i (més avall) selecció.
    drawConditionRingFor(ctx, ppos.x + R, ppos.y + R, R, plCondIds, sc, plSprite ? footRing(ppos.y + R, R, sc) : undefined);
    drawColorHalo(ctx, ppos.x + R, ppos.y + R, R, sc, pl.color, !!plSprite, isInvis, glow);


    const drawCross = () => {
      if (isDefeated && (isDM || crossProg > 0)) {
        // Amb figureta, la creu va sobre el cos (no al centre de la casella, que cau a les cames).
        const cx = ppos.x + R, cy = plSprite ? figureMid(plSprite, ppos.y + R, R) : ppos.y + R, cr = R * 0.82;
        ctx.save(); ctx.strokeStyle = C.enemy; ctx.lineWidth = 5 / sc; ctx.lineCap = 'round';
        if (isDM) {
          ctx.beginPath(); ctx.moveTo(cx - cr, cy - cr); ctx.lineTo(cx + cr, cy + cr); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(cx + cr, cy - cr); ctx.lineTo(cx - cr, cy + cr); ctx.stroke();
        } else {
          const lineLen = cr * 2 * 1.42;
          const p1 = Math.min(1, crossProg * 2);
          if (p1 > 0) { ctx.setLineDash([p1 * lineLen, lineLen * 2]); ctx.beginPath(); ctx.moveTo(cx - cr, cy - cr); ctx.lineTo(cx + cr, cy + cr); ctx.stroke(); }
          const p2 = Math.max(0, crossProg * 2 - 1);
          if (p2 > 0) { ctx.setLineDash([p2 * lineLen, lineLen * 2]); ctx.beginPath(); ctx.moveTo(cx + cr, cy - cr); ctx.lineTo(cx - cr, cy + cr); ctx.stroke(); }
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    };
    if (!fig) drawCross();

    selectionFor(ctx, fc, `pl_${pl.id}`, ppos.x + R, ppos.y + R, R, !!plSprite);

    // Amb figureta: la figura damunt de tots els aros dels peus, i la creu a sobre.
    if (fig) { fig(); ctx.globalAlpha = 1; }
    if (fc.figMask && !(isInvis && !isDM)) maskFigure(fc.figMask, fig, ppos.x + R, ppos.y + R, R);
    if (fig) drawCross();
  });
}

/**
 * App 3D (v6.69): els mateixos halos del disc 2D (estats, color amb el resplendor del torn i del
 * «Ressaltar enemics», selecció) pintats en un llenç que `Scene3D` posa a terra sota el model. Abans
 * el 3D tenia un anell propi d'un sol color per bàndol (blau, vermell, verd) i no mostrava ni els
 * estats, ni el color de cada jugador, ni el ressaltat. `sc`: px de llenç per px de mapa a la vista
 * que es vol imitar (les línies del 2D van en px de pantalla).
 */
export function drawTokenHalos(ctx: CanvasRenderingContext2D, o: {
  cx: number; cy: number; R: number; sc: number; color: string; conds: string[];
  showStates: boolean; invis: boolean; glow: number; phase: number; selected: boolean;
}): void {
  if (o.showStates) drawConditionRingFor(ctx, o.cx, o.cy, o.R, o.conds, o.sc);
  drawColorHalo(ctx, o.cx, o.cy, o.R, o.sc, o.color, false, o.invis, o.glow, o.phase);
  if (o.selected) drawSelectionRing(ctx, o.cx, o.cy, o.R, o.sc, false);
}
