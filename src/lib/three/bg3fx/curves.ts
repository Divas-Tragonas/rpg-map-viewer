/**
 * Valors de les propietats dels efectes del joc (format de tools/divas3d/export_fx.py, docs/3d-bg3-lsfx.md §3, §7).
 *   número | [x, y, z(, w)]       constant
 *   { k: [[t, v]] }               corba lineal (FrameType 0)
 *   { c: [[t, A, B, C, D]] }      corba cúbica (FrameType 1): cada clau tanca un tram que comença a la clau anterior
 *                                 (o a t = 0); valor = A·dt³ + B·dt² + C·dt + D, dt en unitats de t des de l'inici del
 *                                 tram [C] (cada tram acaba al D de la clau següent)
 *   { g: [[t, r, g, b, a]] }      gradient de color, lineal entre claus [I]; rgb de pantalla (grad() el passa a lineal)
 *   { r: [min, max] }             rang: valor aleatori uniforme (fix per partícula/instància) [I]
 *   { mm: [corba1, corba2] }      dues corbes: mínim i màxim, interpolades amb l'aleatori de la partícula [V]
 * t va de 0 a 1 (vida de la partícula o del component, segons la propietat).
 */
export type FxValue =
  | number | boolean | string | number[]
  | { k: [number, number][] }
  | { c: [number, number, number, number, number][] }
  | { g: [number, number, number, number, number][] }
  | { r: [number, number] }
  | { mm: [FxValue, FxValue] }
  | { xyz: [FxValue, FxValue, FxValue] }
  | { xyzw: [FxValue, FxValue, FxValue, FxValue] };

/** Número d'una propietat a t (corbes lineals i cúbiques, rangs amb `rnd`, constants). */
export function num(v: FxValue | undefined, t = 0, def = 0, rnd = 0.5): number {
  if (v === undefined || v === null) return def;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' || Array.isArray(v)) return def;
  if ('k' in v) {
    const k = v.k;
    if (!k.length) return def;
    if (t <= k[0][0]) return k[0][1];
    for (let i = 1; i < k.length; i++) {
      if (t <= k[i][0]) {
        const [t0, v0] = k[i - 1], [t1, v1] = k[i];
        return t1 > t0 ? v0 + (v1 - v0) * (t - t0) / (t1 - t0) : v1;
      }
    }
    return k[k.length - 1][1];
  }
  if ('c' in v) {
    const c = v.c;
    if (!c.length) return def;
    let start = 0;
    for (let i = 0; i < c.length; i++) {
      const [te, A, B, C, D] = c[i];
      if (t <= te || i === c.length - 1) {
        const dt = Math.min(Math.max(t, start), te) - start;
        return ((A * dt + B) * dt + C) * dt + D;
      }
      start = te;
    }
    return def;
  }
  if ('r' in v) return v.r[0] + (v.r[1] - v.r[0]) * rnd;
  if ('xyz' in v) return num(v.xyz[0], t, def, rnd);
  if ('xyzw' in v) return num(v.xyzw[0], t, def, rnd);
  if ('mm' in v) { const a = num(v.mm[0], t, def, rnd), b = num(v.mm[1], t, def, rnd); return a + (b - a) * rnd; }
  return def;
}

/** Valor màxim d'una corba (per fitar memòria: nombre de partícules, vides). */
export function numMax(v: FxValue | undefined, def = 0): number {
  if (v === undefined || v === null) return def;
  if (typeof v === 'number') return v;
  if (typeof v !== 'object' || Array.isArray(v)) return def;
  if ('k' in v) return v.k.length ? Math.max(...v.k.map(x => x[1])) : def;
  if ('r' in v) return Math.max(v.r[0], v.r[1]);
  if ('mm' in v) return Math.max(numMax(v.mm[0], def), numMax(v.mm[1], def));
  if ('c' in v) {
    let m = -Infinity;
    for (let i = 0; i <= 32; i++) m = Math.max(m, num(v, i / 32, def));
    return m;
  }
  return def;
}

/**
 * Els colors dels components (gradients i colors fixos dels .lsfx) són de pantalla: el joc els passa a lineal, x^2,2,
 * un cop interpolats i abans de multiplicar-los per la brillantor. L'alfa no es toca [V mesurat als vídeos del joc: el
 * color de les llums de fireball, burning_hands i cloud, el multiplicador de «Darken Environment» de ray_of_frost i el
 * resplendor #3c205a de cure_wounds només quadren així, docs/3d-bg3-lsfx.md §7.2]. Els vectors dels MATERIALS no hi
 * passen: els shaders ja els reben tal com són [V asm].
 * Excepció: els ParticleSystem (System i Particle Color) hi van sense passar a lineal, `gradRaw` [V cure_wounds: G/B 0,55–0,60
 * al vídeo, 0,54–0,57 aquí; i la distància mitjana de color a 10 màgies baixa, §7.2 punt 1].
 */
export const FX_COLOR_GAMMA = 2.2;
export function fxColorToLinear(v: number): number {
  return v > 0 ? Math.pow(v, FX_COLOR_GAMMA) : 0;
}

/** Color d'un gradient a t → out [r, g, b, a] (rgb LINEAL, ja descodificat; pot ser > 1). */
export function grad(v: FxValue | undefined, t: number, out: number[]): number[] {
  gradRaw(v, t, out);
  for (let i = 0; i < 3; i++) out[i] = fxColorToLinear(out[i]);
  return out;
}

/** El mateix gradient amb els valors de l'editor del joc (de pantalla), sense descodificar. */
export function gradRaw(v: FxValue | undefined, t: number, out: number[]): number[] {
  out[0] = out[1] = out[2] = out[3] = 1;
  if (!v || typeof v !== 'object' || Array.isArray(v) || !('g' in v)) {
    if (Array.isArray(v)) { for (let i = 0; i < Math.min(4, v.length); i++) out[i] = v[i]; }
    return out;
  }
  const g = v.g;
  if (!g.length) return out;
  let a = g[0], b = g[0], f = 0;
  if (t <= g[0][0]) a = b = g[0];
  else if (t >= g[g.length - 1][0]) a = b = g[g.length - 1];
  else {
    for (let i = 1; i < g.length; i++) {
      if (t <= g[i][0]) { a = g[i - 1]; b = g[i]; f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0; break; }
    }
  }
  for (let i = 0; i < 4; i++) out[i] = a[i + 1] + (b[i + 1] - a[i + 1]) * f;
  return out;
}

export function vec3(v: FxValue | undefined, def: [number, number, number] = [0, 0, 0]): [number, number, number] {
  if (Array.isArray(v) && v.length >= 3) return [v[0], v[1], v[2]];
  return def;
}

export function bool(v: FxValue | undefined, def = false): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  return def;
}

/** Propietat de tres corbes (X, Y, Z) o d'una sola (la mateixa als tres eixos). */
export function num3(v: FxValue | undefined, t: number, def: number, rnd = 0.5): [number, number, number] {
  if (v && typeof v === 'object' && !Array.isArray(v) && 'xyz' in v) return [num(v.xyz[0], t, def, rnd), num(v.xyz[1], t, def, rnd), num(v.xyz[2], t, def, rnd)];
  const x = num(v, t, def, rnd);
  return [x, x, x];
}

/** Propietat de dues corbes que són amplada i alçada (mida d'un Billboard o d'un Decal), no mínim i màxim; amb una de sola, quadrat. */
export function num2(v: FxValue | undefined, t: number, def: number): [number, number] {
  if (v && typeof v === 'object' && !Array.isArray(v) && 'mm' in v) return [num(v.mm[0], t, def), num(v.mm[1], t, def)];
  if (Array.isArray(v) && v.length === 2) return [v[0], v[1]];
  const x = num(v, t, def);
  return [x, x];
}

/** Interval [mín, màx] d'una propietat de dues corbes (o [0, valor] si només n'hi ha una) a t. */
export function range(v: FxValue | undefined, t: number, def = 0): [number, number] {
  if (v && typeof v === 'object' && !Array.isArray(v) && 'mm' in v) {
    const a = num(v.mm[0], t, def), b = num(v.mm[1], t, def);
    return a < b ? [a, b] : [b, a];
  }
  return [0, num(v, t, def)];
}

/** Valor de 4 canals (Dynamic Value): xyzw → un per canal; un sol valor → el mateix als quatre. */
export function num4(v: FxValue | undefined, t: number, def = 0, rnd = 0.5): [number, number, number, number] {
  if (v && typeof v === 'object' && !Array.isArray(v) && 'xyzw' in v) return [num(v.xyzw[0], t, def, rnd), num(v.xyzw[1], t, def, rnd), num(v.xyzw[2], t, def, rnd), num(v.xyzw[3], t, def, rnd)];
  const x = num(v, t, def, rnd);
  return [x, x, x, x];
}

/** Vector de 3 valors: constant [x, y, z] o tres corbes (xyz) a t; si no n'hi ha, `def`. */
export function vec3At(v: FxValue | undefined, t: number, def: [number, number, number] = [0, 0, 0], rnd = 0.5): [number, number, number] {
  if (Array.isArray(v)) return v.length >= 3 ? [v[0], v[1], v[2]] : def;
  if (v && typeof v === 'object' && 'xyz' in v) return num3(v, t, 0, rnd);
  return def;
}
