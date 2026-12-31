/**
 * Vida a l'app 3D (v7.50): el número del cop o de la curació damunt del cap del model, al DM i als jugadors, com
 * el número que puja a la figureta del Píxel (`sprites/hitfx.ts`). Els models no passen per aquell codi i al 3D no
 * se'n veia res. La barra de vida del DM és la de sempre (`drawHpBar`, sota el nom).
 *
 * Com al Píxel, **el número és el que ha demanat el DM** (`HpHit.d`), no la vida perduda: retallat, els jugadors en
 * deduirien la vida que quedava. La força (`severity`, la del Píxel) mana la mida. Colors (v7.53, a petició de
 * l'usuari, diferents del Píxel): perdre vida en vermell i curar en verd blanquinós.
 * Lletra: la serif de l'app (EB Garamond). Res no es desa ni viatja: cada pantalla ho dedueix de la vida i
 * del `HpHit` que ja li arriben.
 */
import { FONT_SERIF } from '@/constants';

const NUM_MS = 1500;

/** Perdre vida: vermell (més intens com més fort); curar: verd blanquinós (v7.53). */
const NUMBER_COLOR = ['#ff6a5c', '#ff4a3d', '#ff2d22'] as const;
const HEAL_COLOR = '#d4ffd9';
const NUMBER_SCALE = [1, 1.25, 1.6] as const;

/** 0 = lleu, 1 = normal, 2 = fort (el mateix criteri que `severity` de `hitfx.ts`). */
export function severity(amount: number, hpMax: number | null | undefined): 0 | 1 | 2 {
  const f = hpMax && hpMax > 0 ? amount / hpMax : amount / 40;
  if (f >= 0.25 || amount >= 15) return 2;
  if (f > 0.05 && amount > 2) return 1;
  return 0;
}

interface Seen { hp: number; n: number | undefined }
interface Num { key: string; t0: number; text: string; color: string; scale: number; seed: number }

const seen = new Map<string, Seen>();
let nums: Num[] = [];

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
  return nums.some(n => now - n.t0 < NUM_MS);
}

const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
let _serif: string | null = null;
/** La família de la lletra serif: el `var(--font-serif)` de `FONT_SERIF` no val al llenç. */
function serif(): string {
  if (_serif) return _serif;
  if (typeof document === 'undefined') return 'Georgia, serif';
  const v = getComputedStyle(document.documentElement).getPropertyValue('--font-serif').trim();
  _serif = FONT_SERIF.replace('var(--font-serif)', v || "'EB Garamond'");
  return _serif;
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
export function _resetHpFx3D(): void { seen.clear(); nums = []; }
export function _hpNumbers(): readonly { key: string; text: string }[] { return nums; }
