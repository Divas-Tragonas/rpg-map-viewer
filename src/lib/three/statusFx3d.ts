/**
 * Mode 3D (v6.69): els estats també es veuen al model, no només a l'anell de terra. És la traducció
 * de les animacions dels estats de l'app Píxel (`sprites/statusfx.ts`) i de la pell tenyida
 * (`sprites/states.ts`, `figureLook`):
 *
 *   Atordit      → tres estrelles que giren sobre el cap
 *   Encisat      → cors que pugen del cap, i el model batega de rosa
 *   Paralitzat   → espurnes elèctriques pel cos, i el model parpelleja de groc
 *   Enverinat    → bombolles verdes que pugen, i el model es torna verdós
 *   Retingut     → fulles que s'enrosquen als peus
 *   Inconscient  → zetes que pugen del cap (també estirat: surten d'on és el cap)
 *   Beneït       → espurnes daurades que brollen dels peus
 *   Espantat     → gotes liles que cauen del cap
 *   Petrificat   → el model de color pedra (ja es queda quiet)
 *   Morint       → el model vermellós
 *
 * Les partícules són `Sprite` amb una textura pintada un cop; tot és funció del temps (totes les
 * pantalles veuen el mateix). Amb `prefers-reduced-motion` es queden quietes. No surten a les
 * figures derrotades ni a les invisibles (com al 2D).
 */
import * as THREE from 'three';

type Shape = 'star' | 'heart' | 'bubble' | 'spark' | 'leaf' | 'z' | 'drop';

/** Tint del model (multiplica el color dels materials) segons els estats; null = cap. Pur. */
export function statusTint(conds: readonly string[], t: number): [number, number, number] | null {
  const has = (c: string) => conds.includes(c);
  const pulse = 0.5 + 0.5 * Math.sin(t * 5);
  if (has('petrified')) return [0.62, 0.6, 0.56];
  if (has('dying')) return [1, 0.5, 0.46];
  if (has('poisoned')) return [0.62, 1, 0.55];
  if (has('paralyzed')) return [1, 1, 1 - 0.45 * pulse];
  if (has('charmed')) return [1, 1 - 0.25 * pulse, 1 - 0.1 * pulse];
  return null;
}

/** Estats amb partícules (per no fer res a la majoria de tokens). */
const FX_CONDS = ['stunned', 'charmed', 'paralyzed', 'poisoned', 'restrained', 'unconscious', 'blessed', 'frightened'] as const;
export const hasStatusFx3D = (conds: readonly string[]) => FX_CONDS.some(c => conds.includes(c));

// ── Textures ────────────────────────────────────────────────────────────────
const _tex = new Map<string, THREE.Texture>();
function tex(shape: Shape, color: string): THREE.Texture {
  const key = `${shape}|${color}`;
  const hit = _tex.get(key);
  if (hit) return hit;
  const n = 64, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.translate(n / 2, n / 2);
  g.fillStyle = color; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = 3; g.lineJoin = 'round';
  g.beginPath();
  if (shape === 'star') {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 11 : 26, a = -Math.PI / 2 + i * Math.PI / 5;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath(); g.fill(); g.stroke();
  } else if (shape === 'heart') {
    g.moveTo(0, 22);
    g.bezierCurveTo(-30, 2, -22, -24, 0, -10);
    g.bezierCurveTo(22, -24, 30, 2, 0, 22);
    g.fill(); g.stroke();
  } else if (shape === 'bubble') {
    g.arc(0, 0, 22, 0, Math.PI * 2);
    g.globalAlpha = 0.55; g.fill(); g.globalAlpha = 1;
    g.lineWidth = 4; g.strokeStyle = color; g.stroke();
    g.beginPath(); g.fillStyle = 'rgba(255,255,255,.85)'; g.arc(-8, -8, 6, 0, Math.PI * 2); g.fill();
  } else if (shape === 'spark') {
    const grd = g.createRadialGradient(0, 0, 0, 0, 0, 30);
    grd.addColorStop(0, '#ffffff'); grd.addColorStop(0.25, color); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd; g.fillRect(-32, -32, 64, 64);
  } else if (shape === 'leaf') {
    g.moveTo(0, -26); g.quadraticCurveTo(22, 0, 0, 26); g.quadraticCurveTo(-22, 0, 0, -26);
    g.fill(); g.stroke();
    g.beginPath(); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.moveTo(0, -20); g.lineTo(0, 22); g.stroke();
  } else if (shape === 'z') {
    g.font = 'bold 46px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 6; g.strokeText('Z', 0, 2); g.fillText('Z', 0, 2);
  } else {
    g.moveTo(0, -26); g.bezierCurveTo(16, -4, 18, 20, 0, 22); g.bezierCurveTo(-18, 20, -16, -4, 0, -26);
    g.fill(); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  _tex.set(key, t);
  return t;
}

interface Emitter {
  cond: string;
  sprites: THREE.Sprite[];
  /** Col·loca la partícula `i` (de `n`) al temps `t`; torna l'opacitat. */
  place: (s: THREE.Sprite, i: number, n: number, t: number, a: Anchors) => number;
}

/** Punts de referència del model, en coordenades de món. `h`: alçada del model (m); `r`: radi del token (m). */
export interface Anchors { head: THREE.Vector3; feet: THREE.Vector3; h: number; r: number }

const frac = (x: number) => x - Math.floor(x);
const hash = (n: number) => frac(Math.sin(n * 127.1) * 43758.5453);

const SPECS: Record<string, { shape: Shape; color: string; n: number; size: number; additive?: boolean;
  place: Emitter['place'] }> = {
  stunned: { shape: 'star', color: '#ffd23f', n: 3, size: 0.2, place: (s, i, n, t, a) => {
    const ang = t * 3 + i * Math.PI * 2 / n, rad = 0.12 + a.h * 0.08;
    s.position.set(a.head.x + Math.cos(ang) * rad, a.head.y + 0.22 + Math.sin(t * 6 + i) * 0.02, a.head.z + Math.sin(ang) * rad);
    return 1;
  } },
  charmed: { shape: 'heart', color: '#ff5fa8', n: 3, size: 0.12, place: (s, i, n, t, a) => {
    const p = frac(t * 0.55 + i / n);
    s.position.set(a.head.x + Math.sin(i * 2.1 + t * 1.5) * 0.14, a.head.y + 0.12 + p * 0.45, a.head.z + Math.cos(i * 2.1 + t * 1.5) * 0.14);
    s.scale.setScalar(0.12 + 0.08 * Math.sin(p * Math.PI));
    return Math.sin(p * Math.PI);
  } },
  paralyzed: { shape: 'spark', color: '#ffe14d', n: 8, size: 0.3, additive: true, place: (s, i, _n, t, a) => {
    const k = Math.floor(t * 9 + i * 0.37), u = hash(k * 13 + i), v = hash(k * 7 + i * 3), w = hash(k * 3 + i * 11);
    const ang = u * Math.PI * 2, rad = a.r * (0.6 + 0.3 * v);
    s.position.set(a.feet.x + Math.cos(ang) * rad, a.feet.y + a.h * (0.15 + 0.75 * w), a.feet.z + Math.sin(ang) * rad);
    return hash(k + i * 5) > 0.35 ? 1 : 0;
  } },
  poisoned: { shape: 'bubble', color: '#5fe04a', n: 6, size: 0.08, place: (s, i, n, t, a) => {
    const p = frac(t * 0.45 + i / n), ang = i * 2.4;
    const x = a.head.x + Math.cos(ang) * 0.16 + Math.sin(t * 3 + i) * 0.03;
    const z = a.head.z + Math.sin(ang) * 0.16 + Math.cos(t * 3 + i) * 0.03;
    s.position.set(x, a.head.y - 0.1 + p * 0.55, z);
    s.scale.setScalar(0.07 + 0.07 * p);
    return Math.min(1, (1 - p) * 2.2) * Math.min(1, p * 6);
  } },
  restrained: { shape: 'leaf', color: '#4caf50', n: 8, size: 0.2, place: (s, i, n, t, a) => {
    const ang = t * 0.9 + i * Math.PI * 2 / n, lvl = (i % 4) / 4;
    const rad = a.r * (0.75 - 0.1 * lvl);
    s.position.set(a.feet.x + Math.cos(ang) * rad, a.feet.y + 0.06 + lvl * a.h * 0.28 + Math.sin(t * 2 + i) * 0.02, a.feet.z + Math.sin(ang) * rad);
    s.material.rotation = ang;
    return 1;
  } },
  unconscious: { shape: 'z', color: '#9cc3ff', n: 3, size: 0.12, place: (s, i, n, t, a) => {
    const p = frac(t * 0.4 + i / n);
    s.position.set(a.head.x + p * 0.18, a.head.y + 0.1 + p * 0.5, a.head.z);
    s.scale.setScalar(0.12 + 0.14 * p);
    return Math.sin(p * Math.PI);
  } },
  blessed: { shape: 'spark', color: '#ffcf4a', n: 10, size: 0.22, additive: true, place: (s, i, n, t, a) => {
    const p = frac(t * 0.7 + i / n), ang = i * Math.PI * 2 / n + t * 0.4;
    const rad = a.r * (0.55 + 0.4 * p);
    s.position.set(a.feet.x + Math.cos(ang) * rad, a.feet.y + 0.05 + p * a.h * 0.45, a.feet.z + Math.sin(ang) * rad);
    return 1 - p;
  } },
  frightened: { shape: 'drop', color: '#b68cff', n: 4, size: 0.11, place: (s, i, n, t, a) => {
    const p = frac(t * 0.8 + i / n), side = i % 2 ? 1 : -1;
    s.position.set(a.head.x + side * 0.13, a.head.y + 0.08 - p * 0.3, a.head.z + (i < 2 ? 0.04 : -0.04));
    return Math.sin(p * Math.PI);
  } },
};

export class StatusFx3D {
  readonly group = new THREE.Group();
  private emitters = new Map<string, Emitter>();

  private emitter(cond: string): Emitter | null {
    const hit = this.emitters.get(cond);
    if (hit) return hit;
    const sp = SPECS[cond];
    if (!sp) return null;
    const sprites: THREE.Sprite[] = [];
    for (let i = 0; i < sp.n; i++) {
      const m = new THREE.SpriteMaterial({
        map: tex(sp.shape, sp.color), transparent: true, depthWrite: false, toneMapped: false,
        blending: sp.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const s = new THREE.Sprite(m);
      s.scale.setScalar(sp.size);
      s.renderOrder = 3;
      sprites.push(s);
      this.group.add(s);
    }
    const e = { cond, sprites, place: sp.place };
    this.emitters.set(cond, e);
    return e;
  }

  /** `alpha` 0 amaga tot. `t`: temps en segons (el mateix a totes les pantalles). */
  update(conds: readonly string[], a: Anchors, t: number, alpha: number): void {
    const on = alpha > 0.02 ? conds.filter(c => c in SPECS) : [];
    for (const [c, e] of this.emitters) if (!on.includes(c)) for (const s of e.sprites) s.visible = false;
    this.group.visible = on.length > 0;
    for (const c of on) {
      const e = this.emitter(c);
      if (!e) continue;
      const sp = SPECS[c];
      e.sprites.forEach((s, i) => {
        s.scale.setScalar(sp.size);
        const o = e.place(s, i, e.sprites.length, t, a);
        s.material.opacity = Math.max(0, Math.min(1, o)) * alpha;
        s.visible = s.material.opacity > 0.01;
      });
    }
  }

  dispose(): void {
    for (const e of this.emitters.values()) for (const s of e.sprites) s.material.dispose();
    this.group.removeFromParent();
  }
}
