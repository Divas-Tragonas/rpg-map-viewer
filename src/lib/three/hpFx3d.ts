/**
 * Vida a l'app 3D, amb l'estil del Baldur's Gate 3 (v7.50). Al Píxel, els cops i les curacions es veuen a
 * la figureta (`sprites/hitfx.ts`: el número que puja) i el DM té la barra de vida sota el nom; al 3D els
 * models no passen per aquest codi i no se'n veia res. Aquí es fa el mateix nivell d'informació:
 *
 *  - **Número del cop o de la curació** (DM i jugadors): surt damunt del cap del model, puja i s'esvaeix.
 *    Com al Píxel, **és el que ha demanat el DM** (`HpHit.d`), no la vida perduda: retallat, els jugadors en
 *    deduirien la vida que quedava. Força (`severity`) i colors iguals que al Píxel (curació en vermell de
 *    poció, mai verda). Lletra: la serif de l'app (EB Garamond), com els números del BG3.
 *  - **Barra de vida (només el DM)**: la de la fitxa de l'objectiu del BG3 (`TargetHealthBarTemplate` de
 *    `DataTemplates.xaml`): puntes en angle, fons #360C02, vida #D6233C, i en perdre vida el tros perdut
 *    es queda blanc 0,8 s i s'escurça fins a 1,2 s; en guanyar-ne, el tros nou surt blanc i el vermell
 *    l'omple (0,2–1,2 s, `CubicEase`). Els jugadors no la veuen, com al Píxel.
 *
 * Res no es desa ni viatja: cada pantalla ho dedueix de la vida i del `HpHit` que ja li arriben.
 */
import { FONT_SERIF } from '@/constants';

const NUM_MS = 1500;
const BAR_HOLD = 800, BAR_END = 1200, HEAL_HOLD = 200;

/** Mateixos colors que els números del Píxel (`NUMBER_COLOR` / `HEAL_COLOR` de `hitfx.ts`). */
const NUMBER_COLOR = ['#f2f2f2', '#ffd75e', '#ff4a3d'] as const;
const HEAL_COLOR = '#ff8a96';
const NUMBER_SCALE = [1, 1.25, 1.6] as const;

/** Colors de la barra del BG3 (`DefaultTheme.Colours.xaml`). */
export const BG3_HP = { fill: '#D6233C', bg: '#360C02', flash: '#FFFFFF', rim: '#a8804a' } as const;

/** 0 = lleu, 1 = normal, 2 = fort (el mateix criteri que `severity` de `hitfx.ts`). */
export function severity(amount: number, hpMax: number | null | undefined): 0 | 1 | 2 {
  const f = hpMax && hpMax > 0 ? amount / hpMax : amount / 40;
  if (f >= 0.25 || amount >= 15) return 2;
  if (f > 0.05 && amount > 2) return 1;
  return 0;
}

interface Seen { hp: number; n: number | undefined }
interface Num { key: string; t0: number; text: string; color: string; scale: number; seed: number }
interface BarAnim { from: number; to: number; t0: number }

const seen = new Map<string, Seen>();
let nums: Num[] = [];
const bars = new Map<string, BarAnim>();

export interface HpInput { key: string; hp: number | null | undefined; hpMax: number | null | undefined; hitN?: number; hitD?: number }

/**
 * Apunta la vida de cada token (cada fotograma). El primer valor no compta (obrir una partida no és un
 * cop). Si `hitN` canvia, el número és `hitD`; sense `HpHit`, el canvi de vida.
 */
export function noteHp3D(list: readonly HpInput[], now: number): void {
  for (const t of list) {
    if (t.hp == null || !t.hpMax) continue;
    const hp = Math.max(0, t.hp);
    const prev = seen.get(t.key);
    seen.set(t.key, { hp, n: t.hitN });
    if (!prev) continue;
    const hpChanged = hp !== prev.hp;
    const hitNew = t.hitN !== undefined && t.hitN !== prev.n;
    if (hpChanged) {
      const shown = barRatio(t.key, now, prev.hp / t.hpMax);
      bars.set(t.key, { from: Math.min(1, shown.red), to: Math.min(1, hp / t.hpMax), t0: now });
    }
    if (!hpChanged && !hitNew) continue;
    const d = hitNew && t.hitD ? t.hitD : hp - prev.hp;
    if (!d) continue;
    const amount = Math.abs(d), heal = d > 0;
    const sev = severity(amount, t.hpMax);
    nums.push({ key: t.key, t0: now, text: heal ? `+${amount}` : `${amount}`, color: heal ? HEAL_COLOR : NUMBER_COLOR[sev],
      scale: heal ? 1.15 : NUMBER_SCALE[sev], seed: Math.random() });
  }
  if (nums.length > 40) nums = nums.slice(-40);
}

/** Queda alguna animació (perquè el bucle no s'adormi a mig número). */
export function hpFxBusy(now = performance.now()): boolean {
  if (nums.some(n => now - n.t0 < NUM_MS)) return true;
  for (const b of bars.values()) if (now - b.t0 < BAR_END) return true;
  return false;
}

const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Què es veu ara de la barra: `red` (vida) i `white` (on acaba el tros blanc; ≥ red). */
export function barRatio(key: string, now: number, ratio: number): { red: number; white: number } {
  const a = bars.get(key);
  if (!a || now - a.t0 >= BAR_END) { if (a) bars.delete(key); return { red: ratio, white: ratio }; }
  const t = now - a.t0;
  if (a.to < a.from) {
    // Cop: el vermell ja és al valor nou; el blanc es queda i després s'escurça.
    const k = t < BAR_HOLD ? 0 : clamp01((t - BAR_HOLD) / (BAR_END - BAR_HOLD));
    return { red: a.to, white: a.from + (a.to - a.from) * k };
  }
  // Curació: el tros nou és blanc i el vermell l'omple.
  const k = t < HEAL_HOLD ? 0 : easeOutCubic(clamp01((t - HEAL_HOLD) / (BAR_END - HEAL_HOLD)));
  return { red: a.from + (a.to - a.from) * k, white: a.to };
}

/** El contorn de la barra del BG3: rectangle amb les puntes en angle (`Clip="M 12 0 L 660 0 L 672 14 …"`). */
function slotPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  const tip = Math.min(h / 2, w / 4);
  ctx.beginPath();
  ctx.moveTo(x + tip, y); ctx.lineTo(x + w - tip, y); ctx.lineTo(x + w, y + h / 2);
  ctx.lineTo(x + w - tip, y + h); ctx.lineTo(x + tip, y + h); ctx.lineTo(x, y + h / 2);
  ctx.closePath();
}

let _serif: string | null = null;
/** La família de la lletra serif: el `var(--font-serif)` de `FONT_SERIF` no val al llenç. */
function serif(): string {
  if (_serif) return _serif;
  if (typeof document === 'undefined') return 'Georgia, serif';
  const v = getComputedStyle(document.documentElement).getPropertyValue('--font-serif').trim();
  _serif = FONT_SERIF.replace('var(--font-serif)', v || "'EB Garamond'");
  return _serif;
}

/** Barra de vida del BG3 (DM) centrada a `cx`, a partir de `y` (px de pantalla). */
export function drawBg3HpBar(ctx: CanvasRenderingContext2D, key: string, cx: number, y: number, w: number, h: number,
  u: number, hpRaw: number, hpMax: number, now: number): void {
  const hp = Math.max(0, hpRaw);
  const { red, white } = barRatio(key, now, Math.min(1, hp / hpMax));
  const x = cx - w / 2;
  ctx.save();
  // Vora daurada fina (el marc del BG3, a la mida d'un nom) i ombra fosca a sota.
  slotPath(ctx, x - 1.5 * u, y - 1.5 * u, w + 3 * u, h + 3 * u);
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fill();
  ctx.strokeStyle = BG3_HP.rim; ctx.lineWidth = Math.max(1, u); ctx.stroke();
  slotPath(ctx, x, y, w, h);
  ctx.clip();
  ctx.fillStyle = BG3_HP.bg; ctx.fillRect(x, y, w, h);
  if (white > red) { ctx.fillStyle = BG3_HP.flash; ctx.fillRect(x + w * red, y, w * (white - red), h); }
  ctx.fillStyle = BG3_HP.fill; ctx.fillRect(x, y, w * red, h);
  // Lluentor de vidre de dalt (el BG3 té el canal de la barra com un vidre).
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(0.45, 'rgba(255,255,255,0.04)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.save();
  ctx.font = `600 ${Math.max(10 * u, h * 0.9)}px ${serif()}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(20,6,2,0.85)'; ctx.lineWidth = 2.5 * u;
  const txt = `${hp}/${hpMax}`, ty = y + h / 2 + 0.5 * u;
  ctx.strokeText(txt, cx, ty);
  ctx.fillStyle = '#f4ead8'; ctx.fillText(txt, cx, ty);
  ctx.restore();
}

/**
 * Números de cop i curació damunt del cap dels models (`posOf`: cap a la pantalla, o null si el model no
 * es veu en aquesta pantalla: un enemic amagat no ha de delatar-se amb el número).
 */
export function drawHpNumbers3D(ctx: CanvasRenderingContext2D, posOf: (key: string) => { x: number; y: number; r: number } | null,
  now: number, scale = 1, calm = false): void {
  nums = nums.filter(n => now - n.t0 < NUM_MS);
  if (!nums.length) return;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineJoin = 'round';
  // Uns quants números alhora al mateix token: s'apilen cap amunt.
  const stack = new Map<string, number>();
  for (let i = nums.length - 1; i >= 0; i--) {
    const n = nums[i];
    const p = posOf(n.key);
    if (!p) continue;
    const k = stack.get(n.key) ?? 0; stack.set(n.key, k + 1);
    const t = (now - n.t0) / NUM_MS;
    // Pop d'entrada (més gros i baixa a la seva mida), puja i s'esvaeix l'últim terç.
    const pop = calm ? 1 : 1 + 0.35 * Math.max(0, 1 - t / 0.12);
    const rise = (calm ? 0 : easeOutCubic(Math.min(1, t / 0.9)) * 22) * scale;
    const alpha = t < 0.66 ? 1 : 1 - (t - 0.66) / 0.34;
    const px = Math.round(26 * n.scale * pop * scale);
    const dx = (n.seed - 0.5) * 18 * scale;
    // `p.y` és el capdamunt del model, que la projecció sol posar una mica més amunt del cap que es veu.
    const y = p.y + 10 * scale - rise - k * 26 * scale;
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${px}px ${serif()}`;
    ctx.strokeStyle = 'rgba(14,4,2,0.9)'; ctx.lineWidth = Math.max(3, px * 0.16);
    ctx.strokeText(n.text, p.x + dx, y);
    ctx.fillStyle = n.color; ctx.fillText(n.text, p.x + dx, y);
  }
  ctx.restore();
}

/** Per als tests. */
export function _resetHpFx3D(): void { seen.clear(); nums = []; bars.clear(); }
export function _hpNumbers(): readonly { key: string; text: string }[] { return nums; }
