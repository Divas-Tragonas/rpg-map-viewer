/**
 * Paquet de sprites (Oryx «Ultimate Fantasy»): els fulls que fa servir l'app Píxel.
 *
 * Els fulls viuen al repositori, a `public/sprites/` (només els de `SHEET_FILES`, passats per
 * un optimitzador PNG sense pèrdua: mateixos píxels RGBA). Cada pantalla, DM o jugador, els
 * carrega del mateix lloc on s'ha servit l'app: no es desen enlloc ni viatgen pel WebSocket.
 */

export const SHEET_FILES = {
  heroes: 'uf_heroes.png',
  // Variants de color de les figuretes, a les mateixes coordenades (`scripts/oryx-variants.py`).
  heroes_v1: 'uf_heroes_v1.png',
  heroes_v2: 'uf_heroes_v2.png',
  terrain: 'uf_terrain.png',
  // Temes de masmorra (gel, volcà…) recolorits del terreny (`scripts/oryx-themes.py`).
  terrain_themes: 'uf_terrain_themes.png',
  items: 'uf_items.png',
  // Criatures dels paquets de CraftPix (`scripts/craftpix-creatures.py`).
  cp_creatures: 'cp_creatures.png',
  // Cofres, gerres, bosc i objectes petits dels paquets nous (`scripts/decor-packs.py`, `assets/decor-packs/`).
  decor_packs: 'decor_packs.png',
  // Peces retallades dels fulls de tessel·les de CraftPix (segon full de `scripts/decor-packs.py`).
  decor_sheets: 'decor_sheets.png',
  fx: 'uf_FX.png',
  impact: 'uf_FX_impact.png',
  // Animacions d'efectes dels paquets nous (`scripts/fx-atlas.py` a partir de `assets/fx-packs/`).
  anims: 'fx_anims.png',
  // Icones de la interfície (`scripts/ui-icons.py`): també es pinten al canvas (zones del DM).
  icons: 'ui_icons.png',
  portraits: 'uf_portraits.png',
  faces: 'uf_portraits_example.png',
  skills: 'uf_skills.png',
  map: 'uf_map.png',
  interface: 'uf_interface.png',
  dragon: 'uf_bone_dragon/uf_bone_dragon.png',
} as const;
export type SheetId = keyof typeof SHEET_FILES;
/**
 * Fulls grossos que només fan falta amb un mapa de caselles o la paleta (els paquets de decorat:
 * 3,3 MB de baixada i ~90 MB de memòria un cop oberts). No van amb `ensurePack`: es demanen sols el
 * primer cop que algú els llegeix (`sheet`) o amb `ensureTiles` (v7.68).
 */
const LAZY: SheetId[] = ['decor_packs', 'decor_sheets'];
const SHEET_IDS = (Object.keys(SHEET_FILES) as SheetId[]).filter(id => !LAZY.includes(id));
/** Sense aquests no té sentit l'estil Píxel (tokens i caselles). La resta són opcionals. */
const REQUIRED: SheetId[] = ['heroes', 'terrain'];

/** Carpeta dels fulls, amb la base de l'app (`NEXT_PUBLIC_BASE_PATH`, veure `next.config.ts`). */
export const SPRITES_URL = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/sprites/`;

export interface PackState {
  /** `error`: no s'han pogut llegir els fulls obligatoris (es torna a provar a la crida següent). */
  status: 'none' | 'loading' | 'ready' | 'error';
  sheets: Partial<Record<SheetId, HTMLImageElement>>;
}

let state: PackState = { status: 'none', sheets: {} };
const listeners = new Set<() => void>();
let started: Promise<void> | null = null;

function emit(next: PackState) { state = next; listeners.forEach(l => l()); }
export function getPack(): PackState { return state; }
export function subscribePack(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
export type SheetImage = HTMLImageElement | HTMLCanvasElement;
/** Full carregat (o `undefined`): lectura O(1) per als render phases. */
export function sheet(id: SheetId): SheetImage | undefined {
  const img = state.sheets[id];
  if (!img && decorState === 'none' && LAZY.includes(id)) void ensureDecor();
  return img;
}

let decorState: 'none' | 'loading' | 'done' = 'none';
let decorStarted: Promise<void> | null = null;
/** Carrega els fulls de decorat (un sol cop; si falla, es queden sense i la resta funciona igual). */
export function ensureDecor(): Promise<void> {
  if (decorStarted) return decorStarted;
  decorState = 'loading';
  decorStarted = (async () => {
    const got: Partial<Record<SheetId, HTMLImageElement>> = {};
    await Promise.all(LAZY.map(async id => { const img = await loadImg(SPRITES_URL + SHEET_FILES[id]); if (img) got[id] = img; }));
    decorState = 'done';
    emit({ ...state, sheets: { ...state.sheets, ...got } });
  })();
  return decorStarted;
}

/**
 * Ja es poden pintar les caselles de debò (el cuinat del mapa, les parets i els objectes del 3D)?
 * Cal el terreny i que els fulls de decorat hagin acabat de carregar (o de fallar). Si no, els demana.
 */
export function tilesReady(): boolean {
  if (decorState === 'none') void ensureDecor();
  return !!state.sheets.terrain && decorState === 'done';
}
/** Espera el que demana `tilesReady`. */
export async function ensureTiles(): Promise<void> {
  await Promise.all([ensurePack(), ensureDecor()]);
}

export function packReady() { return state.status === 'ready'; }

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
  });
}

/** Carrega els fulls de `public/sprites/` (un sol cop per pàgina si va bé). No llança mai. */
export function ensurePack(): Promise<void> {
  if (started) return started;
  started = (async () => {
    emit({ ...state, status: 'loading' });
    const sheets: Partial<Record<SheetId, HTMLImageElement>> = {};
    await Promise.all(SHEET_IDS.map(async id => {
      const img = await loadImg(SPRITES_URL + SHEET_FILES[id]);
      if (img) sheets[id] = img;
    }));
    if (REQUIRED.every(id => sheets[id])) { emit({ status: 'ready', sheets: { ...state.sheets, ...sheets } }); return; }
    started = null;
    emit({ status: 'error', sheets: Object.fromEntries(LAZY.filter(id => state.sheets[id]).map(id => [id, state.sheets[id]])) });
  })();
  return started;
}
