import type { FrameContext } from './types';
import type { Room, Wall, Door, Point } from '@/types';
import { C, DEFAULT_VISION_FT } from '@/constants';
import { visibilityPolygon } from '@/lib/rooms/visibility';
import { effectiveWalls, effectiveWallsAnimated } from '@/lib/rooms/doors';
import { gapClosures } from '@/lib/rooms/gaps';
import { TILE } from '@/lib/tilemap/model';
import type { TileLive } from '@/lib/tilemap/render';
import { wake } from './wake';
import { darkvisionCanvas } from './darkvision';

const REVEAL_LERP = 0.09;

// DEBUG de llum (tecla L): dibuixa les parets efectives que veu la llum (magenta) + el
// polígon de visió exacte (cian) + el radi (groc), per diagnosticar ombres "estranyes".
let _lightDebug = false;
export function toggleLightDebug(): boolean { _lightDebug = !_lightDebug; return _lightDebug; }

// Capa de foscor reutilitzada entre frames (mateixa mida que el canvas principal).
// Capa de foscor: dues, alternades a cada fotograma (la de l'anterior és el punt de partida de
// l'esvaïment de la pantalla de jugador, veure `FADE_MS`).
const _darkBuf: (HTMLCanvasElement | null)[] = [null, null];
let _darkIdx = 0;
/** Càmera (transformació + mida) amb què es va pintar cada capa de `_darkBuf`. */
const _darkCam = ['', ''];
/** Número de crida de `renderRooms` de cada capa: l'esvaïment només parteix del fotograma just anterior. */
const _darkFrameOf = [-1, -1];
let _darkFrame = 0;

// Esvaïment (pantalla de jugador): el que es descobreix (una paret, la sala on entres, la llum que
// passa per una porta que s'obre) i el que torna a la memòria ja no salta d'un fotograma a l'altre.
// La foscor que es veu és una mitjana mòbil de la de cada fotograma (`_emaCanvas`), que hi convergeix
// en uns `FADE_TAU` ms. Només mentre la càmera està quieta (si es mou, la capa d'abans no hi
// casaria: es pinta la d'ara tal qual) i només després d'un canvi (`FADE_MS`): la resta de
// fotogrames (flames, tokens que es mouen fora de la foscor) fan el blit de sempre.
let _emaCanvas: HTMLCanvasElement | null = null;
let _emaActive = false;
let _emaUntil = 0;
let _emaAt = 0;
let _emaSig = '';
const FADE_TAU = 45;
const FADE_MS = 300;
// Canvas temporal amb una còpia de la màscara d'UNIÓ (sala ∪ vessament) de cada llum, per
// poder fer-ne l'erosió morfològica sense llegir i escriure el mateix canvas alhora.
let _lightTmp2: HTMLCanvasElement | null = null;
// Rasteritzat ja acabat de cada llum (màscara erosionada + gradient), en coordenades locals
// del seu rectangle. Clau = `Light.key`. Es reutilitza mentre no canviï res que en determini
// els píxels, així moure UN token no obliga a refer la llum de tota la resta.
// `base` = la part de la firma que no depèn de la posició de la llum (parets + càmera) i `t` =
// instant del rasteritzat: serveixen al límit de ritme (veure `LIGHT_LEVELS`).
// `k` = escala del rasteritzat (1 = resolució de pantalla; <1 = baixa resolució, veure `LIGHT_LOD`);
// `bw`/`bh` = mida en píxels de pantalla del rectangle que cobreix (el canvas `cv` és `k` vegades més petit).
// A més: `wsig` (parets/portes), la transformació de càmera amb què es va fer (`Ta,Te,Tf`), la
// llum quantitzada en aquelles coordenades de pantalla (`cx,cy,rr,iv`) i si el rectangle és sencer
// (`full`, no retallat a la pantalla): amb això, un canvi NOMÉS de càmera es resol reprojectant
// el rasteritzat (un blit escalat) en lloc de refer-lo (veure `carveLights`).
const _maskCache = new Map<string, { sig: string; wsig: string; cv: HTMLCanvasElement; bx: number; by: number; bw: number; bh: number; k: number; t: number; Ta: number; Te: number; Tf: number; cx: number; cy: number; rr: number; iv: string; full: boolean }>();
// Última transformació de càmera vista i quan va canviar per última vegada: mentre la càmera es
// mou, les llums es reprojecten; quan s'atura (`LIGHT_SETTLE_MS`) es refan una vegada a resolució plena.
let _camSig = '';
let _camChangedAt = 0;
// Baixa resolució mentre la llum canvia (token en moviment, càmera, parets): el gradient és suau i
// la màscara es veu igual ampliada, i costa ¼ dels píxels (fills, erosió, gradient i blits). Quan
// la llum s'atura (`LIGHT_SETTLE_MS` sense canvis) es torna a rasteritzar UNA vegada a resolució plena.
const LIGHT_LOD = 0.5;
// Qualitat ADAPTATIVA: si mentre les llums canvien el dispositiu no arriba a ~33 fps (iPad,
// ordinador just), es baixa de nivell (més baixa resolució i més espai entre rasteritzats);
// si va sobrat (≥ ~55 fps), es torna a pujar. Es mesura el temps REAL entre fotogrames (el que
// veu l'usuari, també quan el coll d'ampolla és la GPU i el JS no ho nota), només en fotogrames
// on alguna llum ha canviat, i amb pausa entre canvis de nivell per no oscil·lar.
const LIGHT_LEVELS = [
  { lod: LIGHT_LOD, throttle: 24 },
  { lod: 0.35, throttle: 40 },
  { lod: 0.25, throttle: 66 },
] as const;
let _lodLevel = 0;
let _frameEma = 16;
let _lastMotionAt = 0;
let _levelChangedAt = 0;
const LIGHT_SETTLE_MS = 110;
// Llums petites (rectangle de pantalla < això, en px²) ja són barates: sempre a resolució plena.
const LIGHT_LOD_MIN_AREA = 160 * 160;
// Límit de ritme de la llum mentre un token es mou (~30 fps a 60 Hz): si només han canviat la
// posició/radi/intensitat d'una llum i el seu rasteritzat és de fa menys d'això, es reutilitza
// el de fa un instant (la diferència és d'un fotograma de moviment) i es demana un fotograma
// més amb `wake()` perquè l'últim sempre quedi exacte. Si el dispositiu ja va a poc més de
// 40 fps no entra mai en joc: el límit s'autoregula.
// Separació mínima entre dues acumulacions de la memòria d'explorat (cada una refà la memòria
// cau del terra explorat, veure `_memTerrain`). La llum és molt més gran que el que es mou en
// aquest temps: la vora de darrere sempre és dins de l'últim polígon acumulat.
const EXPLORED_THROTTLE_MS = 150;
let _exploredPending = false;
let _exploredLastAcc = 0;
// Versió de la màscara d'explorat: puja a cada canvi (acumular, esborrar, reiniciar).
let _exploredVer = 0;
// Terra explorat ja retallat («mapa ∩ explorat»), en coords de pantalla, reutilitzat entre
// frames. Abans es repintava el mapa sencer escalat + un `destination-in` a cada frame.
let _memTerrain: HTMLCanvasElement | null = null;
let _memTerrainSig = '';
let _memTerrainMedia: unknown = null;
let _memTerrainAt = 0;
// El terra explorat es guarda en COORDENADES DE MAPA (no de pantalla), a aquesta resolució com a
// molt: així no depèn de la càmera (moure-la o fer zoom no el refà, només l'escala en pintar-lo)
// i només es refà quan canvia la màscara d'explorat. Un vídeo de fons es refà com a molt cada
// `VIDEO_TERRAIN_MS`.
const TERRAIN_MAX = 2048;
const VIDEO_TERRAIN_MS = 100;

// ── Boira "explorada" (estil Age of Empires) ───────────────────────────────────────
// Màscara (alpha) en coords de MAP a resolució reduïda que acumula tot el que s'ha vist.
// A les zones explorades però no il·luminades ARA es mostra el mapa de fons ATENUAT (saps
// el terreny que hi ha) però NO els tokens (queden amagats sota la foscor). Persisteix per
// mapa (es reinicia quan canvia la mida). Local a cada pantalla.
let _exploredCanvas: HTMLCanvasElement | null = null;
let _exploredSig = '';
let _exploredScale = 1;
let _memCanvas: HTMLCanvasElement | null = null;
// Portes i peces que sobresurten ja descobertes: una porta que els jugadors han vist es continua veient
// quan la llum se'n va, com el terra explorat (la porta no és al terra memoritzat: és una part viva), i
// el tros d'una torxa o d'un objecte que surt de la sala deixa d'amagar-se. Clau → el punt, per poder-les
// oblidar en resetejar una sala: `d:<id>|0`/`d:<id>|1` (les dues bandes d'una porta), `i:<x>,<y>` (peça).
const _seen = new Map<string, Point>();
const EXPLORED_MAX = 1600;   // costat màxim (px) de la màscara d'explorat
// Visió a les fosques (v5.46): quanta foscor treu (la resta es queda: hi veu, però fosc) i el
// llenç on s'acumula on hi veu en gris (pantalla de jugador: es dessatura amb `saturation`).
const DV_CARVE = 0.5;
/** Mapa de caselles (v6.26): el terreny ja es pinta en gris amb detall (`drawTileDarkGround`), i la
 *  foscor que hi queda damunt és menys: hi veu com en penombra. */
const DV_TILE = 0.25;
let _dvCanvas: HTMLCanvasElement | null = null;
const MEM_DIM = 0.38;        // brillantor del terreny memoritzat (0..1)

function ensureExplored(mw: number, mh: number): { canvas: HTMLCanvasElement; scale: number } {
  const scale = Math.min(1, EXPLORED_MAX / Math.max(mw, mh, 1));
  const w = Math.max(1, Math.round(mw * scale)), h = Math.max(1, Math.round(mh * scale));
  const sig = `${w}x${h}`;
  if (!_exploredCanvas || _exploredSig !== sig) {
    _exploredCanvas = _exploredCanvas ?? document.createElement('canvas');
    _exploredCanvas.width = w; _exploredCanvas.height = h;
    _exploredCanvas.getContext('2d')!.clearRect(0, 0, w, h);
    _exploredSig = sig; _exploredScale = scale;
    _seen.clear();   // les portes i les peces descobertes van amb l'explorat
    // La màscara s'ha reiniciat (mapa nou): cal tornar a acumular encara que res s'hagi mogut.
    _exploredDirty = true;
    _exploredVer++;
  }
  return { canvas: _exploredCanvas, scale: _exploredScale };
}

// Acumula a la màscara d'explorat NOMÉS la llum que cau DINS de sales fosques i dins del
// radi. Així una zona oberta (encara sense sala) que un token il·lumina NO queda marcada
// com explorada: quan després s'hi crea una sala fosca, surt negra fins que s'hi entra.
//
// RENDIMENT: el retall de sales fosques es construeix PER LLUM amb només les sales que
// toquen el seu cercle (bbox), no amb totes les del mapa. Com que després es retalla al
// radi, les sales que no el toquen no hi podien aportar res: el resultat és idèntic, però
// el retall passa de cobrir el mapa sencer (mig segon de rasterització amb desenes de
// sales, a cada frame en què algú es mou) a cobrir només l'entorn de la llum.
function accumulateExplored(
  polys: LightPoly[],
  darkRooms: Room[],
  mw: number, mh: number,
  fog?: FogFrame | null,
): void {
  if (darkRooms.length === 0) return;
  _exploredVer++;
  const ex = ensureExplored(mw, mh);
  const ectx = ex.canvas.getContext('2d')!;
  ectx.save();
  ectx.setTransform(ex.scale, 0, 0, ex.scale, 0, 0);
  ectx.fillStyle = 'rgba(255,255,255,1)';
  for (const { li, poly } of polys) {
    const lx0 = li.x - li.r, ly0 = li.y - li.r, lx1 = li.x + li.r, ly1 = li.y + li.r;
    ectx.save();
    // Retall a la unió de les sales fosques que toquen el cercle de la llum...
    let anyRoom = false;
    ectx.beginPath();
    for (const rm of darkRooms) {
      const b = rm.bbox;
      if (b.right < lx0 || b.left > lx1 || b.bottom < ly0 || b.top > ly1) continue;
      if (rm.points.length < 3) continue;
      rm.points.forEach((p, i) => i === 0 ? ectx.moveTo(p.x, p.y) : ectx.lineTo(p.x, p.y));
      ectx.closePath();
      anyRoom = true;
    }
    // Parets que aquesta llum veu (`carveFog`): queden a la memòria senceres (v6.15).
    const fl = fog?.lit.get(li.key);
    if (fl && fog) {
      if (fl.full) ectx.fill(fl.full);
      ectx.beginPath();   // el `fill(Path2D)` no toca el camí actual, però el deixem net igualment
      for (const rm of darkRooms) {
        const b = rm.bbox;
        if (b.right < lx0 || b.left > lx1 || b.bottom < ly0 || b.top > ly1 || rm.points.length < 3) continue;
        rm.points.forEach((p, i) => i === 0 ? ectx.moveTo(p.x, p.y) : ectx.lineTo(p.x, p.y));
        ectx.closePath();
      }
    }
    if (!anyRoom) { ectx.restore(); continue; }
    ectx.clip();
    // ...i al radi de visió (perquè no marqui explorada la sala sencera més enllà del radi).
    ectx.beginPath(); ectx.arc(li.x, li.y, li.r, 0, Math.PI * 2); ectx.clip();
    if (poly.length >= 3) {
      ectx.beginPath();
      poly.forEach((p, i) => i === 0 ? ectx.moveTo(p.x, p.y) : ectx.lineTo(p.x, p.y));
      ectx.closePath(); ectx.fill();
    }
    ectx.restore();
  }
  ectx.restore();
}

interface Light { key: string; x: number; y: number; r: number; intensity: number; /** Visió a les fosques (v5.46): aclareix a mitges i en gris, no il·lumina. */ dv?: boolean; }
interface LightPoly { li: Light; poly: Point[]; roomPts?: Point[] }

// Estat animat de cada llum (radi + intensitat), per suavitzar canvis de distància de
// visió i l'esvaïment de la llum en morir. Clau = id del token (pl_*). Mòdul-level com
// _darkBuf (només corre una vista — DM o jugador — per finestra).
const _lightAnim = new Map<string, { r: number; i: number }>();
const LIGHT_R_LERP = 0.14;   // suavitzat del radi (canvi de visió)
const LIGHT_I_LERP = 0.09;   // suavitzat de la intensitat (esvaïment en morir)
// Obertura animada de cada porta (0 tancada … 1 oberta) NOMÉS per a la llum.
const _doorAnim = new Map<string, number>();
const DOOR_LERP = 0.16;

// Fonts de llum: cada token de jugador visible emet llum dins del seu radi de visió
// (`Player.visionFt`, per defecte DEFAULT_VISION_FT; 0 = sense llum). El radi és el de
// visió menys 1 casella (es veu una mica menys); el cegament el redueix a 1 casella. El
// centre segueix la posició suavitzada (LERP). En morir, la llum s'esvaeix a 0 DESPRÉS de
// l'animació de la X (defeatedAnimRef). Radi i intensitat s'animen suaument.
function collectLights(fc: FrameContext): Light[] {
  const gs = fc.rGridSize.current > 0 ? fc.rGridSize.current : 70;
  const lights: Light[] = [];
  const seen = new Set<string>();
  for (const pl of fc.rPlayers.current) {
    if (!pl.visible) continue;
    const key = `pl_${pl.id}`;
    const visionFt = pl.visionFt ?? DEFAULT_VISION_FT;
    const R = fc.rTokenSizeOverride.current[key] ?? 22;
    const pos = fc.visualPosRef.current[key] ?? fc.pp[key];
    if (!pos) continue;
    const blinded = (fc.rConditions.current[key] || []).includes('blinded');
    // Intensitat objectiu: derrotat → es manté a 1 mentre dura la X (defeatedAnimRef 0→1) i
    // després baixa a 0 (la llum s'esvaeix); viu → 1.
    const isDefeated = !!fc.rDefeated.current[key];
    const deathProg = fc.defeatedAnimRef.current[key] ?? (isDefeated ? 1 : 0);
    const targetI = isDefeated ? (deathProg >= 0.999 ? 0 : 1) : 1;
    const push = (lkey: string, targetCells: number, dv: boolean) => {
      const targetR = targetCells * gs;
      let a = _lightAnim.get(lkey);
      if (!a) { a = { r: targetR, i: targetI }; _lightAnim.set(lkey, a); }
      a.r += (targetR - a.r) * LIGHT_R_LERP;
      a.i += (targetI - a.i) * LIGHT_I_LERP;
      if (Math.abs(targetR - a.r) < 0.5) a.r = targetR;
      if (Math.abs(targetI - a.i) < 0.004) a.i = targetI;
      seen.add(lkey);
      if (a.i <= 0.01) return; // llum apagada del tot
      lights.push({ key: lkey, x: pos.x + R, y: pos.y + R, r: a.r, intensity: a.i, ...(dv ? { dv: true } : {}) });
    };
    // Llum que porta. Radi objectiu: cegat → 1 casella; si no, visionFt/5 − 1 casella (mínim 1).
    if (visionFt > 0) push(key, blinded ? 1 : Math.max(1, visionFt / 5 - 1), false);
    // Visió a les fosques (v5.46): mateix radi «una mica menys»; cegat, cap.
    const dvFt = blinded ? 0 : pl.darkvisionFt ?? 0;
    if (dvFt > 0) push(`dv_${pl.id}`, Math.max(1, dvFt / 5 - 1), true);
  }

  // Punts de llum (torxes/llànties): NOMÉS s'encenen si un token de jugador VISIBLE i no
  // derrotat és dins de la MATEIXA sala que la llum. Així una sala fosca sense ningú a dins
  // queda negra encara que hi hagi torxes; en entrar-hi un token, la seva zona s'il·lumina.
  const rooms = fc.rRooms?.current ?? [];
  const sources = fc.rLights?.current ?? [];
  if (sources.length > 0 && rooms.length > 0) {
    // Centres dels tokens de jugador visibles i vius (per comprovar "és dins de la sala").
    const tokenCenters: { x: number; y: number }[] = [];
    for (const pl of fc.rPlayers.current) {
      if (!pl.visible) continue;
      const key = `pl_${pl.id}`;
      if (fc.rDefeated.current[key]) continue;
      const R = fc.rTokenSizeOverride.current[key] ?? 22;
      const pos = fc.visualPosRef.current[key] ?? fc.pp[key];
      if (!pos) continue;
      tokenCenters.push({ x: pos.x + R, y: pos.y + R });
    }
    for (const ls of sources) {
      const key = `light_${ls.id}`;
      const room = roomAt(rooms, ls.x, ls.y);
      let active = false;
      if (room) {
        for (const t of tokenCenters) { if (pointInPoly(t.x, t.y, room.points)) { active = true; break; } }
      }
      const targetI = active ? 1 : 0;
      const targetR = Math.max(1, ls.radiusFt / 5) * gs;
      let a = _lightAnim.get(key);
      if (!a) { a = { r: targetR, i: targetI }; _lightAnim.set(key, a); }
      a.r += (targetR - a.r) * LIGHT_R_LERP;
      a.i += (targetI - a.i) * LIGHT_I_LERP;
      if (Math.abs(targetR - a.r) < 0.5) a.r = targetR;
      if (Math.abs(targetI - a.i) < 0.004) a.i = targetI;
      seen.add(key);
      if (a.i <= 0.01) continue;
      lights.push({ key, x: ls.x, y: ls.y, r: a.r, intensity: a.i });
    }
  }

  for (const k of _lightAnim.keys()) if (!seen.has(k)) _lightAnim.delete(k);
  return lights;
}

// Esborra de la memòria d'explorat el polígon d'una sala: torna a ser negra del tot (com si
// mai s'hi hagués entrat). Es crida al DM (localment) i al jugador (via RESET_EXPLORED).
/**
 * Oblida tota la boira explorada (canvi d'escena d'una missió: el mapa nou pot tenir la mateixa
 * mida que l'anterior i, si no, s'hi veuria el terreny memoritzat de l'altre lloc).
 */
export function resetExplored(): void {
  _seen.clear();
  if (_tf) { _tf.E.fill(0); _tf.dirty = [0, 0, _tf.cols - 1, _tf.rows - 1]; }
  _exploredDirty = true;
  _exploredVer++;
  _exploredSig = '';
}

export function clearExploredAt(points: { x: number; y: number }[]): void {
  // Força una acumulació d'explorat al proper frame encara que res no s'hagi mogut (si no,
  // la zona il·luminada ARA no es tornaria a memoritzar fins que algú es mogués).
  _exploredDirty = true;
  _exploredVer++;
  if (points.length >= 3) for (const [k, p] of _seen) if (pointInPoly(p.x, p.y, points)) _seen.delete(k);
  if (_tf && points.length >= 3) {
    // Foscor per caselles: les caselles de la sala i les parets que es veien des de dins.
    const tf = _tf;
    for (let i = 0; i < tf.cols * tf.rows; i++) {
      const c = i % tf.cols, r = (i - c) / tf.cols;
      let inside = pointInPoly((c + 0.5) * TILE, (r + 0.5) * TILE, points);
      const k = tf.fogOf[i];
      if (!inside && k >= 0) { const pts = tf.st.cells[k].pts; for (let q = 0; q < pts.length && !inside; q += 2) inside = pointInPoly(pts[q], pts[q + 1], points); }
      if (inside) tf.E[i] = 0;
    }
    tf.dirty = [0, 0, tf.cols - 1, tf.rows - 1];
  }
  if (!_exploredCanvas || points.length < 3) return;
  const ectx = _exploredCanvas.getContext('2d')!;
  ectx.save();
  ectx.setTransform(_exploredScale, 0, 0, _exploredScale, 0, 0);
  ectx.globalCompositeOperation = 'destination-out';
  ectx.beginPath();
  points.forEach((p, i) => i === 0 ? ectx.moveTo(p.x, p.y) : ectx.lineTo(p.x, p.y));
  ectx.closePath();
  ectx.fill();
  // Un traç ample per esborrar també qualsevol vora fina que quedi arran de paret.
  ectx.lineJoin = 'round'; ectx.lineWidth = 6; ectx.strokeStyle = '#000'; ectx.stroke();
  // I les parets que es veien des d'aquesta sala (`carveFog`): si no, en quedaria el contorn.
  if (_fogStatic) {
    ectx.beginPath();
    const cleared = new Uint8Array(_fogStatic.cells.length);
    _fogStatic.cells.forEach((cell, k) => {
      let inside = cell.parent >= 0 && !!cleared[cell.parent];
      for (let n = 0; n < cell.pts.length && !inside; n += 2) inside = pointInPoly(cell.pts[n], cell.pts[n + 1], points);
      if (inside) { cleared[k] = 1; ectx.rect(cell.x, cell.y, TILE, cell.h); }
    });
    ectx.fill();
  }
  ectx.restore();
}

// Versions de les geometries d'entrada: les mutacions de parets/portes sempre creen arrays
// NOUS (convenció del projecte), així que comparar la referència n'hi ha prou per saber si
// la geometria ha canviat. Serveix per a la signatura de la memòria cau de visibilitat.
let _wallsArrSeen: Wall[] | null = null;
let _wallsVer = 0;
let _doorsArrSeen: Door[] | null = null;
let _doorsVer = 0;
let _effWallsCache: { sig: string; walls: Wall[] } | null = null;
// Quantització de l'obertura animada de porta (passos per a l'animació completa): amb un
// valor continu, les parets efectives canviarien cada frame i la memòria cau de visibilitat
// no encertaria mai. 24 passos són prou suaus a ull nu.
const DOOR_STEPS = 24;

// Fa avançar l'obertura animada de les portes cap al seu estat (obert/tancat) i retorna
// les parets efectives per a la LLUM (forats de porta animats) + una signatura que canvia
// només quan aquestes parets canvien de veritat. La col·lisió usa a part la versió binària
// (effectiveWalls).
function lightWalls(fc: FrameContext): { walls: Wall[]; sig: string } {
  const allWalls = fc.rWalls?.current ?? [];
  const allDoors = fc.rDoors?.current ?? [];
  if (allWalls !== _wallsArrSeen) { _wallsArrSeen = allWalls; _wallsVer++; }
  if (allDoors !== _doorsArrSeen) { _doorsArrSeen = allDoors; _doorsVer++; }
  const present = new Set<string>();
  const quant = new Map<string, number>();
  let animKey = '';
  for (const d of allDoors) {
    present.add(d.id);
    const tgt = d.open !== false ? 1 : 0;
    let f = _doorAnim.get(d.id);
    if (f === undefined) f = tgt;
    f += (tgt - f) * DOOR_LERP;
    if (Math.abs(tgt - f) < 0.01) f = tgt;
    _doorAnim.set(d.id, f);
    const q = Math.round(f * DOOR_STEPS);
    quant.set(d.id, q / DOOR_STEPS);
    animKey += `${d.id}:${q};`;
  }
  for (const k of _doorAnim.keys()) if (!present.has(k)) _doorAnim.delete(k);
  const sig = `${_wallsVer}/${_doorsVer}/${animKey}`;
  if (_effWallsCache && _effWallsCache.sig === sig) return { walls: _effWallsCache.walls, sig };
  const walls = effectiveWallsAnimated(allWalls, allDoors, id => quant.get(id) ?? 0);
  _effWallsCache = { sig, walls };
  return { walls, sig };
}

// Memòria cau del polígon de visibilitat per llum: el raycasting és O(vèrtexs × parets) i
// es feia per llum i per frame, encara que ni la llum ni les parets s'haguessin mogut (el
// cas normal entre moviments). Amb molts tokens de jugador això era el pic de CPU.
const _visCache = new Map<string, { sig: string; ws: string; t: number; poly: Point[] }>();
let _exploredDirty = false;

// Sala que conté el punt (la primera, com feia `rooms.find`). El descart per bbox evita
// recórrer el polígon sencer de cada sala: amb desenes de sales, aquesta cerca es feia una
// vegada per llum i per frame i el ray casting hi era el gruix del cost.
function roomAt(rooms: Room[], x: number, y: number): Room | undefined {
  for (const rm of rooms) {
    const b = rm.bbox;
    if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
    if (rm.points.length >= 3 && pointInPoly(x, y, rm.points)) return rm;
  }
  return undefined;
}

// Punt dins d'un polígon (ray casting parell/senar).
function pointInPoly(px: number, py: number, pts: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

// Esborra de la capa de foscor la zona il·luminada per cada llum. La llum és la UNIÓ de:
//  (a) la SALA on és el token, retallada al radi (dins de la teva sala veus tot el radi,
//      sense ombres internes de mobles/murs/estructures — l'oclusió només compta per passar
//      a ALTRES sales), i
//  (b) el polígon de visibilitat (raycasting) per a la llum que s'escola per portes i
//      obertures cap a les sales del costat (allà sí que les parets fan ombra).
// Gradient radial (esvaïment al radi), aplicat UNA sola vegada sobre la unió.
//
// RENDIMENT (⚠️ no fer marxa enrere): el rasteritzat de la llum és, de llarg, el gruix del
// cost del frame a la pantalla de jugador, i creix amb el NOMBRE DE LLUMS (no amb el nombre
// de sales). Tres coses el mantenen a ratlla:
//  1. Cada llum només toca el seu propi rectangle de pantalla (rects explícits als
//     drawImage). Abans feia ~7 operacions sobre el canvas SENCER per llum.
//  2. El resultat de cada llum es guarda a `_maskCache` i es reutilitza mentre la seva
//     firma no canviï: moure UN token ja no obliga a rasteritzar la llum de tota la resta
//     (el cas normal a taula), i amb tothom quiet no se'n rasteritza cap.
//  3. Cada llum esborra la foscor directament (`destination-out`), sense capa de llum intermèdia.
// Els `drawImage` són el que costa; els `fill` no surten ni al perfil (per això la màscara
// es torna a traçar dues vegades en lloc de copiar-se amb un blit).
function carveLights(octx: CanvasRenderingContext2D, polys: LightPoly[], wallsSig: string, rooms: Room[], fnow: number, dvctx: CanvasRenderingContext2D | null = null): boolean {
  const lvl = LIGHT_LEVELS[_lodLevel];
  let changed = false;   // alguna llum no ha sortit de la memòria cau tal qual
  const off = octx.canvas;
  const T = octx.getTransform();
  const camSig = `${T.a.toFixed(5)},${T.e.toFixed(2)},${T.f.toFixed(2)}`;
  if (camSig !== _camSig) { _camSig = camSig; _camChangedAt = fnow; }
  if (!_lightTmp2) _lightTmp2 = document.createElement('canvas');
  const tmp2 = _lightTmp2;
  const t2ctx = tmp2.getContext('2d')!;
  const addPath = (c: CanvasRenderingContext2D, pts: { x: number; y: number }[]) => {
    c.beginPath();
    pts.forEach((p, i) => i === 0 ? c.moveTo(p.x, p.y) : c.lineTo(p.x, p.y));
    c.closePath();
  };
  // Cada llum esborra la foscor DIRECTAMENT (`destination-out` sobre `octx`): esborrar a, després
  // b, deixa (1−a)(1−b), el mateix que acumular-les a una capa i compositar-la. Així no cal ni
  // la capa de llum, ni netejar-la, ni el blit de la unió de rectangles.
  octx.save();
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.globalCompositeOperation = 'destination-out';
  // Visió a les fosques (v5.46): esborra la foscor a mitges (`DV_CARVE`). A `dvctx` (pantalla de
  // jugador) s'acumula on hi veu en gris: les màscares de visió s'hi sumen i les de llum de debò
  // s'hi resten; per això primer les de visió.
  const put = (li: Light, cv: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => {
    octx.globalAlpha = li.dv ? DV_CARVE : 1;
    octx.drawImage(cv, sx, sy, sw, sh, dx, dy, dw, dh);
    octx.globalAlpha = 1;
    if (dvctx) {
      // La vora del gradient: el gris ha de manar sobre el que s'aclareix (si no, queda un anell de
      // color). `lighter` tres cops ≈ alfa ×3: ple fins a ben a prop de la vora.
      dvctx.globalCompositeOperation = li.dv ? 'lighter' : 'destination-out';
      for (let n = li.dv ? 3 : 1; n > 0; n--) dvctx.drawImage(cv, sx, sy, sw, sh, dx, dy, dw, dh);
    }
  };
  const ordered = dvctx ? [...polys].sort((a, b) => (b.li.dv ? 1 : 0) - (a.li.dv ? 1 : 0)) : polys;
  const seen = new Set<string>();
  for (const { li, poly, roomPts } of ordered) {
    // 0) Rectangle de pantalla que ocupa aquesta llum (el gradient ja la retalla al radi,
    //    així que res del que es pinti fora d'aquí sobreviuria al `source-in`). Es deixa SENCER
    //    (també la part fora de pantalla) mentre no passi d'1,6 vegades la pantalla: així el
    //    rasteritzat es pot reprojectar en moure la càmera sense deixar un tall. Si és massa
    //    gran (zoom alt amb un radi gran) es retalla a la pantalla, com abans (`full` = false).
    const cx = T.a * li.x + T.c * li.y + T.e;
    const cy = T.b * li.x + T.d * li.y + T.f;
    const rr = li.r * Math.abs(T.a) + 3;   // +3px de marge per a l'erosió i l'antialiàsing
    const rx0 = Math.floor(cx - rr), ry0 = Math.floor(cy - rr), rx1 = Math.ceil(cx + rr), ry1 = Math.ceil(cy + rr);
    if (rx1 <= 0 || ry1 <= 0 || rx0 >= off.width || ry0 >= off.height) continue;   // fora de pantalla
    const full = (rx1 - rx0) * (ry1 - ry0) <= 1.6 * off.width * off.height;
    const bx = full ? rx0 : Math.max(0, rx0), by = full ? ry0 : Math.max(0, ry0);
    const bw = (full ? rx1 : Math.min(off.width, rx1)) - bx;
    const bh = (full ? ry1 : Math.min(off.height, ry1)) - by;
    if (bw <= 0 || bh <= 0) continue;
    seen.add(li.key);
    // 0b) Memòria cau del rasteritzat d'aquesta llum. Rasteritzar-la (màscara + erosió +
    //     gradient) és el gruix del cost del frame. La firma cobreix tot el que en determina
    //     els píxels: parets/portes, transformació de càmera, rectangle i posició/radi/
    //     intensitat de la llum (a ¼ de píxel de pantalla, per sota del que es pot distingir,
    //     perquè el LERP del token hi convergeixi de seguida).
    const ent = _maskCache.get(li.key);
    const q = (v: number) => Math.round(v * 4) / 4;
    const ivs = li.intensity.toFixed(3);
    const sig = `${wallsSig}|${T.a.toFixed(5)},${T.e.toFixed(2)},${T.f.toFixed(2)}|${bx},${by},${bw},${bh}|${q(cx)},${q(cy)},${q(rr)},${ivs}`;
    // ¿És la mateixa llum que es va rasteritzar (mirada amb la càmera d'aleshores)? Si és que sí
    // i només ha canviat la càmera, el rasteritzat és bo: només cal escalar-lo i moure'l.
    let lightSame = false;
    if (ent && ent.wsig === wallsSig && ent.Ta > 0) {
      lightSame = q(ent.Ta * li.x + ent.Te) === ent.cx && q(ent.Ta * li.y + ent.Tf) === ent.cy
        && q(li.r * ent.Ta + 3) === ent.rr && ivs === ent.iv;
    }
    const dimsOk = !!ent && ent.bw === bw && ent.bh === bh;
    if (ent && ent.sig === sig && dimsOk && (ent.k === 1 || fnow - ent.t < LIGHT_SETTLE_MS)) {
      put(li, ent.cv, 0, 0, ent.cv.width, ent.cv.height, bx, by, bw, bh);
      if (ent.k < 1) wake();   // en baixa resolució: un fotograma més per fer la passada final a resolució plena
      continue;
    }
    // Reprojecció: el rasteritzat anterior (parets iguals i rectangle sencer) es porta a la
    // càmera d'ara amb un sol blit escalat. Serveix (a) mentre només es mou la càmera (fins
    // que s'atura) i (b) com a límit de ritme si la llum ha canviat fa menys de
    // el `throttle` del nivell (la diferència és d'un fotograma de moviment). Si les dues coses
    // passen alhora, el límit de ritme també mana. `wake()` demana el fotograma següent perquè
    // l'últim sempre quedi exacte.
    if (ent && ent.wsig === wallsSig && ent.full && ((lightSame && fnow - _camChangedAt < LIGHT_SETTLE_MS) || (!lightSame && fnow - ent.t < lvl.throttle))) {
      changed = true;
      const r = T.a / ent.Ta;
      put(li, ent.cv, 0, 0, ent.cv.width, ent.cv.height, (ent.bx - ent.Te) * r + T.e, (ent.by - ent.Tf) * r + T.f, ent.bw * r, ent.bh * r);
      wake();
      continue;
    }
    // El rasteritzat es fa directament al canvas de la memòria cau, en coordenades locals
    // del rectangle (origen a bx,by): així guardar-lo no costa cap còpia extra.
    // Baixa resolució si la llum ja existia i ha CANVIAT (si la firma és la mateixa, és la passada
    // final d'assentament: resolució plena). Una llum nova també va a resolució plena.
    // Excepció: la càmera s'ha aturat i la llum no ha canviat → passada final a resolució plena.
    changed = true;
    const settled = lightSame && fnow - _camChangedAt >= LIGHT_SETTLE_MS;
    const k = (!settled && ent && ent.sig !== sig && bw * bh > LIGHT_LOD_MIN_AREA) ? lvl.lod : 1;
    const cw = k === 1 ? bw : Math.max(1, Math.ceil(bw * k));
    const ch = k === 1 ? bh : Math.max(1, Math.ceil(bh * k));
    // Transformació de mapa → píxels del canvas de la llum (origen a bx,by, escalada per k).
    const Tk = [T.a * k, T.b * k, T.c * k, T.d * k, (T.e - bx) * k, (T.f - by) * k] as const;
    // `tmp2` ha de cabre el rectangle (que pot sobresortir de la pantalla).
    if (tmp2.width < cw || tmp2.height < ch) { tmp2.width = Math.max(tmp2.width, cw); tmp2.height = Math.max(tmp2.height, ch); }
    const cv = ent?.cv ?? document.createElement('canvas');
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    const cvx = cv.getContext('2d')!;

    // 1) Màscara: NOMÉS el polígon de visió (v5.67), pla i opac. Abans era la unió amb la sala
    //    sencera on és el token: en travessar una porta, la sala s'encenia tota de cop (el salt).
    //    Ara es veu exactament el que el token veu i el revelat va al pas del moviment.
    //    Es pinta DUES vegades, al canvas de la llum i a `tmp2`: l'erosió necessita una
    //    còpia intacta per no llegir i escriure el mateix canvas alhora, i tornar a traçar
    //    els dos polígons és més barat que copiar el rectangle amb un `drawImage` (els
    //    blits són el gruix del cost per llum; els `fill` no surten ni al perfil).
    const paintMask = (c: CanvasRenderingContext2D) => {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, cw, ch);
      c.save();
      c.beginPath(); c.rect(0, 0, cw, ch); c.clip();
      c.setTransform(Tk[0], Tk[1], Tk[2], Tk[3], Tk[4], Tk[5]);
      c.globalCompositeOperation = 'source-over';
      c.fillStyle = '#fff';
      addPath(c, poly); c.fill();
    };
    paintMask(t2ctx);
    t2ctx.restore();
    paintMask(cvx);   // el `restore` d'aquest ve després del gradient (el retall hi val)

    // 1b) Erosió morfològica ~1px cap endins (smooth INTERIOR): la vora de la màscara
    //     s'endinsa 1px, així la llum s'atura ABANS de la paret i NO es pinta cap fil a la
    //     sala del costat (l'antialiàsing deixava d'esborrar foscor ~1px passada la paret).
    //     S'interseca la màscara amb ella mateixa desplaçada ±1px (destination-in), llegint
    //     de la còpia `tmp2`.
    cvx.setTransform(1, 0, 0, 1, 0, 0);
    cvx.globalCompositeOperation = 'destination-in';
    cvx.drawImage(tmp2, 0, 0, cw, ch, 1, 0, cw, ch);
    cvx.drawImage(tmp2, 0, 0, cw, ch, -1, 0, cw, ch);
    cvx.drawImage(tmp2, 0, 0, cw, ch, 0, 1, cw, ch);
    cvx.drawImage(tmp2, 0, 0, cw, ch, 0, -1, cw, ch);
    cvx.globalCompositeOperation = 'source-over';
    cvx.setTransform(Tk[0], Tk[1], Tk[2], Tk[3], Tk[4], Tk[5]);
    // 1c) El polígon de visió, sencer i 1px de pantalla cap enfora, però mai dins d'una ALTRA
    //     sala (abans era la sala del token sencera). L'erosió d'abans també s'emportava la vora de la sala pròpia, i el píxel de
    //     la vora (on l'antialiàsing de la foscor i el de la llum queden a mitges) quedava
    //     mig fosc: un fil negre arran de paret encara que el token hi veiés. Retallat fora
    //     de les altres sales, el mig píxel de més només cau a sobre de la paret (on l'única
    //     foscor és la vora antialiàsada d'aquesta mateixa sala): no hi ha cap fuga.
    {
      const own = roomPts ? rooms.find(r => r.points === roomPts) : undefined;
      const ob = own?.bbox;
      cvx.save();
      cvx.beginPath();
      cvx.rect(li.x - li.r - 4, li.y - li.r - 4, li.r * 2 + 8, li.r * 2 + 8);
      for (const r of rooms) {
        if (r.points === roomPts || r.points.length < 3) continue;
        // Una sala que conté la pròpia (contorn exterior) no es pot treure: la buidaria.
        if (ob && r.bbox.left <= ob.left && r.bbox.top <= ob.top && r.bbox.right >= ob.right && r.bbox.bottom >= ob.bottom) continue;
        const b = r.bbox;
        if (b.right < li.x - li.r || b.left > li.x + li.r || b.bottom < li.y - li.r || b.top > li.y + li.r) continue;
        r.points.forEach((p, i) => i === 0 ? cvx.moveTo(p.x, p.y) : cvx.lineTo(p.x, p.y));
        cvx.closePath();
      }
      cvx.clip('evenodd');
      addPath(cvx, poly);
      cvx.fillStyle = '#fff'; cvx.fill();
      cvx.strokeStyle = '#fff'; cvx.lineJoin = 'round'; cvx.lineWidth = 2 / Math.abs(T.a || 1);
      cvx.stroke();
      cvx.restore();
    }
    // 2) Aplicar el gradient radial UNA vegada sobre la unió (source-in).
    const g = cvx.createRadialGradient(li.x, li.y, 0, li.x, li.y, li.r);
    const iv = li.intensity;
    g.addColorStop(0, `rgba(0,0,0,${iv})`);
    g.addColorStop(0.9, `rgba(0,0,0,${iv})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    cvx.globalCompositeOperation = 'source-in';
    cvx.fillStyle = g;
    cvx.fillRect(li.x - li.r, li.y - li.r, li.r * 2, li.r * 2);
    cvx.globalCompositeOperation = 'source-over';
    cvx.restore();   // treu el retall
    _maskCache.set(li.key, { sig, wsig: wallsSig, cv, bx, by, bw, bh, k, t: fnow, Ta: T.a, Te: T.e, Tf: T.f, cx: q(cx), cy: q(cy), rr: q(rr), iv: ivs, full });
    // 3) Acumular aquesta llum a la capa de llum (només el seu rectangle: així el que hi
    //    hagi deixat una altra llum fora d'aquest rectangle no s'hi torna a sumar).
    put(li, cv, 0, 0, cw, ch, bx, by, bw, bh);
    if (k < 1) wake();
  }
  for (const k of _maskCache.keys()) if (!seen.has(k)) _maskCache.delete(k);
  octx.restore();
  return changed;
}

function roomPath(ctx: CanvasRenderingContext2D, room: Room): void {
  ctx.beginPath();
  room.points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
  ctx.closePath();
}

/**
 * Foscor de les sales: totes les que tenen el mateix alfa en UN SOL camí i un sol `fill`.
 * Així dues sales contigües no deixen cap fil del mapa a la paret compartida (el rasteritzador
 * calcula la cobertura de la unió) sense haver d'eixamplar-les cap enfora.
 * ⚠️ Abans cada sala es farcia i es traçava amb un contorn del mateix color: el contorn
 * sortia mig gruix fora del polígon, a sobre de la vora de la paret, i com que la llum del
 * token només esborra fins al polígon de la seva sala, quedava un fil negre arran de paret
 * encara que el token hi veiés (sobretot als mapes de caselles, on la paret és una casella).
 */
function fillDarkness(ctx: CanvasRenderingContext2D, fills: { room: Room; alpha: number }[]): void {
  const groups = new Map<number, Room[]>();
  for (const f of fills) {
    const a = Math.round(f.alpha * 1000) / 1000;
    const g = groups.get(a); if (g) g.push(f.room); else groups.set(a, [f.room]);
  }
  for (const [alpha, rooms] of groups) {
    ctx.fillStyle = `rgba(3,4,7,${alpha})`;
    ctx.beginPath();
    for (const room of rooms) {
      room.points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.closePath();
    }
    ctx.fill();
  }
}

// ── Parets per descobrir (pantalla de jugador, mapa de caselles) ─────────────────
// La foscor tapa l'interior de les sales, però les parets queden fora del polígon i es veien
// sempre: les sales fosques sortien com a rectangles negres voltats de parets i el plànol
// sencer quedava a la vista. Ara una casella de paret (o de buit) que toca una sala fosca
// es tapa amb la foscor, i només es descobreix quan es veu el terra que té AL DAVANT: si
// aquell terra és a la llum, la paret s'il·lumina (sencera, casella a casella, amb el mateix
// gradient de la llum) i queda a la memòria d'explorat (atenuada, com el terra). Una paret
// mai no surt sola: sempre hi ha el terra del davant a la vista. Una paret que toca terra
// fora de tota sala (el pati, un passadís sense sala) es veu sempre.
// Només amb mapa de caselles (`TileLive.solid`): amb un mapa d'imatge no se sap on és la paret.

/** Una casella que es pot tapar. `pts` = punts del terra del davant (x,y,…), a ¼ de casella de la vora. */
interface FogCell {
  /** `h`: alçada que es tapa. Mitja casella si la meitat de baix és la cara d'una sala (`extendRoomFace`):
   *  aquella meitat ja és del polígon de la sala, que la tapa i la descobreix ella mateixa. */
  i: number; x: number; y: number; h: number;
  pts: number[];
  /** Sales d'aquests punts (ids): la casella és tan fosca com la més clara d'elles. */
  rooms: string[];
  /** Casella de paret fonda (sense terra al voltant): fa el que faci la casella `parent` (índex a `cells`). */
  parent: number;
}
interface FogStatic { solid: NonNullable<TileLive['solid']>; rooms: Room[]; cells: FogCell[] }
let _fogStatic: FogStatic | null = null;
/** Profunditat (caselles) fins on es tapen les parets gruixudes, des de la casella que toca terra. */
const FOG_DEPTH = 3;

function fogStatic(solid: NonNullable<TileLive['solid']>, rooms: Room[], voids?: string): FogStatic {
  if (_fogStatic && _fogStatic.solid === solid && _fogStatic.rooms === rooms) return _fogStatic;
  const { cols, rows, cells: str } = solid;
  // El buit (v5.69) ja no és negre sinó gris amb l'ombra del mapa (`drawTileVoid`): no es tapa mai,
  // o hi sortirien taques negres al voltant de les parets que es tapen. Només es tapen les parets.
  const V = (i: number) => !!voids && voids.length === cols * rows && voids.charCodeAt(i) === 49;
  const S = (c: number, r: number) => c < 0 || r < 0 || c >= cols || r >= rows || str.charCodeAt(r * cols + c) === 49;
  // Fora del mapa o casella buida (sense res pintat): l'exterior de l'edifici quan no s'hi pinta res.
  const OUT = (c: number, r: number) => c < 0 || r < 0 || c >= cols || r >= rows || V(r * cols + c);
  const q = TILE / 4, K = [0.25, 0.5, 0.75];
  const ALWAYS = -2;
  const idx = new Int32Array(cols * rows).fill(-1);
  const cells: FogCell[] = [];
  // 1) Caselles sòlides amb terra al voltant: punts del terra del davant i sales d'aquests punts.
  const cand: { i: number; x: number; y: number; pts: number[]; ids: string[]; face: boolean }[] = [];
  const always = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!S(c, r) || V(r * cols + c)) continue;
    // Contorn de l'edifici sobre el buit (v6.15): una paret que toca el buit (o la vora del mapa) per
    // algun costat o cantonada és la cara de fora de l'edifici i es veu sempre, com la que dona a un
    // pati pintat. Des de la v5.69 l'exterior es deixa sense pintar i el buit és sòlid: aquestes parets
    // no tenien cap punt «fora de sala» i quedaven a la foscor, i ja no es veia la mida de l'edifici.
    {
      let edge = false;
      for (let dr = -1; dr <= 1 && !edge; dr++) for (let dc = -1; dc <= 1; dc++) if ((dc || dr) && OUT(c + dc, r + dr)) { edge = true; break; }
      if (edge) { always[r * cols + c] = 1; continue; }
    }
    const x = c * TILE, y = r * TILE, pts: number[] = [];
    if (!S(c, r - 1)) for (const k of K) pts.push(x + k * TILE, y - q);
    if (!S(c, r + 1)) for (const k of K) pts.push(x + k * TILE, y + TILE + q);
    if (!S(c - 1, r)) for (const k of K) pts.push(x - q, y + k * TILE);
    if (!S(c + 1, r)) for (const k of K) pts.push(x + TILE + q, y + k * TILE);
    if (!pts.length) {
      // Cantonada: només terra en diagonal.
      if (!S(c - 1, r - 1)) pts.push(x - q, y - q);
      if (!S(c + 1, r - 1)) pts.push(x + TILE + q, y - q);
      if (!S(c - 1, r + 1)) pts.push(x - q, y + TILE + q);
      if (!S(c + 1, r + 1)) pts.push(x + TILE + q, y + TILE + q);
    }
    if (!pts.length) continue;
    const i = r * cols + c;
    const ids = new Set<string>();
    let out = false;
    for (let k = 0; k < pts.length; k += 2) {
      const rm = roomAt(rooms, pts[k], pts[k + 1]);
      if (!rm) { out = true; break; }
      ids.add(rm.id);
    }
    if (out) { always[i] = 1; continue; }
    cand.push({ i, x, y, pts, ids: [...ids], face: !S(c, r + 1) && !!roomAt(rooms, x + TILE / 2, y + TILE * 0.75) });
  }
  // 2) Contorn de l'edifici: dues caselles que es veuen sempre i que es toquen en diagonal sempre estan
  //    unides per una altra (la paret fa la volta per la cantonada). Si l'altra cantonada del quadrat
  //    és terra, la casella sòlida que les uneix també es veu sempre: abans quedava a la foscor i, a la
  //    vora de la llum, mig descoberta entre dues parets que es veien senceres. Es repeteix per si una
  //    cantonada nova en fa aparèixer una altra.
  const AL = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows && always[r * cols + c] === 1;
  for (let pass = 0; pass < 4; pass++) {
    let added = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (always[i] || !S(c, r)) continue;
      for (const [dc, dr] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        // Veïnes de costat (c+dc, r) i de dalt/baix (c, r+dr), diagonals entre elles; l'altra
        // cantonada del quadrat és (c+dc, r+dr).
        if (AL(c + dc, r) && AL(c, r + dr) && !S(c + dc, r + dr)) { always[i] = 1; added++; break; }
      }
    }
    if (!added) break;
  }
  let frontier: number[] = [];
  for (let i = 0; i < cols * rows; i++) if (always[i]) idx[i] = ALWAYS;
  for (const cd of cand) {
    if (always[cd.i]) continue;
    idx[cd.i] = cells.length;
    cells.push({ i: cd.i, x: cd.x, y: cd.y, h: cd.face ? TILE / 2 : TILE, pts: cd.pts, rooms: cd.ids, parent: -1 });
    frontier.push(cd.i);
  }
  // Parets gruixudes: les caselles de dins fan el que faci la veïna tapada més propera que toca terra.
  // Les que es veuen sempre (cara a fora) NO s'hi propaguen: abans, la casella del mig d'un mur de
  // tres anava a la que arribava primer per ordre de lectura (la de dalt o l'esquerra), i des de
  // fora es veien trossos de mur ficats cap a dins (dents) que no seguien les sales. Ara del mur que
  // dona a fora només se'n veu la capa de fora; el gruix és de la foscor de dins.
  for (let d = 0; d < FOG_DEPTH && frontier.length; d++) {
    const next: number[] = [];
    for (const i of frontier) {
      const c = i % cols, r = (i - c) / cols;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows || !S(cc, rr)) continue;
        const j = rr * cols + cc;
        if (idx[j] !== -1 || V(j)) continue;
        idx[j] = cells.length; cells.push({ i: j, x: cc * TILE, y: rr * TILE, h: TILE, pts: [], rooms: [], parent: idx[i] });
        next.push(j);
      }
    }
    frontier = next;
  }
  _fogStatic = { solid, rooms, cells };
  return _fogStatic;
}

/**
 * Rectangles de les caselles `ks` (índexs a `st.cells`), units per files: menys rectangles a omplir.
 * `tall`: caselles que van senceres encara que la meitat de baix sigui la cara d'una sala.
 */
function fogRuns(st: FogStatic, ks: number[], tall?: Set<number>): number[] {
  const H = (k: number) => (tall?.has(k) ? TILE : st.cells[k].h);
  const cs = [...ks].sort((a, b) => st.cells[a].i - st.cells[b].i);
  const cols = st.solid.cols, out: number[] = [];
  for (let n = 0; n < cs.length;) {
    const a = st.cells[cs[n]], h = H(cs[n]);
    let b = a;
    while (n + 1 < cs.length && st.cells[cs[n + 1]].i === b.i + 1 && (b.i + 1) % cols !== 0 && H(cs[n + 1]) === h) { b = st.cells[cs[n + 1]]; n++; }
    n++;
    out.push(a.x, a.y, b.x + TILE - a.x, h);
  }
  return out;
}
function runsPath(runs: number[]): Path2D {
  const p = new Path2D();
  for (let k = 0; k < runs.length; k += 4) p.rect(runs[k], runs[k + 1], runs[k + 2], runs[k + 3]);
  return p;
}

interface FogFrame {
  /** Caselles a tapar, per alfa (el de la sala més clara de davant: en revelar una sala, la paret s'hi esvaeix amb ella). */
  groups: { alpha: number; path: Path2D; runs: number[] }[];
  /** Rectangle (coords de mapa) de totes les caselles tapades. */
  bbox: { x0: number; y0: number; x1: number; y1: number } | null;
  /** El que cada llum descobreix de les parets (clau = `Light.key`). */
  lit: Map<string, FogLit>;
  /** Canvia quan canvien les caselles descobertes (per a l'esvaïment, `FADE_MS`). */
  ver: number;
}
let _fogLitVer = 0;
let _fogFrameCache: { st: FogStatic; sig: string; groups: FogFrame['groups']; bbox: FogFrame['bbox'] } | null = null;
/**
 * Parets que veu una llum. `full`: les caselles de paret que veu, SENCERES (v6.15). Una casella es veu si
 * es veu algun punt del terra del davant o algun punt de la casella cau dins del polígon de visió allargat
 * per dins de la paret (`extendPoly`). Les de dins d'una paret gruixuda (`parent`) van amb la seva
 * casella de vora. Si la meitat de baix és la cara d'una sala i la llum és a sota, surt també la cara.
 * ⚠️ La v5.67 destapava només el tros de paret dins del polígon de visió: les parets sortien a trossos i
 * costava molt veure-les senceres. No tornar-hi.
 */
interface FogLit { full: Path2D | null }
const _fogLitCache = new Map<string, { st: FogStatic; poly: Point[]; r: number; lit: FogLit }>();

/**
 * El polígon de visió, amb cada vèrtex que topa amb una paret allargat cap enfora (per dins de la paret)
 * fins a una casella si el raig va cap amunt (es veu la cara i el damunt de la paret de dalt) i mitja si
 * va cap avall o de costat. Els vèrtexs del marc (sense paret, al límit del radi) no es mouen.
 */
function extendPoly(li: Light, poly: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of poly) {
    const dx = p.x - li.x, dy = p.y - li.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6 || Math.abs(dx) >= li.r - 0.5 || Math.abs(dy) >= li.r - 0.5) { out.push(p); continue; }
    const ux = dx / d, uy = dy / d;
    const D = TILE * (0.5 + 0.5 * Math.max(0, -uy));
    const e = Math.min(d + D, li.r * 1.5);
    out.push({ x: li.x + ux * e, y: li.y + uy * e });
  }
  return out;
}
/** Punts de mostra d'una casella (fraccions): centre i quatre punts a un quart de les vores. */
const CELL_SAMPLES = [0.5, 0.5, 0.25, 0.25, 0.75, 0.25, 0.25, 0.75, 0.75, 0.75];

function prepareFog(fc: FrameContext, rooms: Room[], fills: { room: Room; alpha: number }[], polys: LightPoly[]): FogFrame | null {
  const solid = fc.rTileLive?.current?.solid;
  if (fc.isDM || !solid || !fills.length) return null;
  const st = fogStatic(solid, rooms, fc.rTileLive?.current?.out);
  if (!st.cells.length) return null;
  const sig = fills.map(f => `${f.room.id}:${Math.round(f.alpha * 1000)}`).join(',');
  if (!_fogFrameCache || _fogFrameCache.st !== st || _fogFrameCache.sig !== sig) {
    const alphaOf = new Map<string, number>();
    for (const f of fills) alphaOf.set(f.room.id, Math.round(f.alpha * 1000) / 1000);
    const a = new Float32Array(st.cells.length);
    const byAlpha = new Map<number, number[]>();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    st.cells.forEach((cell, k) => {
      let v: number;
      if (cell.parent >= 0) v = a[cell.parent];
      else { v = 1; for (const id of cell.rooms) v = Math.min(v, alphaOf.get(id) ?? 0); }
      a[k] = v;
      if (v <= 0.004) return;
      const g = byAlpha.get(v); if (g) g.push(k); else byAlpha.set(v, [k]);
      x0 = Math.min(x0, cell.x); y0 = Math.min(y0, cell.y); x1 = Math.max(x1, cell.x + TILE); y1 = Math.max(y1, cell.y + TILE);
    });
    const groups = [...byAlpha].map(([alpha, ks]) => { const runs = fogRuns(st, ks); return { alpha, runs, path: runsPath(runs) }; });
    _fogFrameCache = { st, sig, groups, bbox: groups.length ? { x0, y0, x1, y1 } : null };
  }
  const lit = new Map<string, FogLit>();
  if (_fogFrameCache.groups.length) {
    for (const { li, poly } of polys) {
      // El polígon de visió es refà (objecte nou) quan la llum es mou: n'hi ha prou amb la referència.
      let ent = _fogLitCache.get(li.key);
      const r = Math.round(li.r);
      if (!ent || ent.st !== st || ent.poly !== poly || ent.r !== r) {
        const on = new Uint8Array(st.cells.length), ks: number[] = [], tall = new Set<number>();
        const r2 = li.r * li.r;
        const ext = poly.length >= 3 ? extendPoly(li, poly) : null;
        const inR = (x: number, y: number) => (x - li.x) ** 2 + (y - li.y) ** 2 <= r2;
        st.cells.forEach((cell, k) => {
          if (cell.parent >= 0) { if (on[cell.parent]) { on[k] = 1; ks.push(k); } return; }
          if (!ext || cell.x + TILE + TILE < li.x - li.r || cell.x - TILE > li.x + li.r || cell.y + TILE + TILE < li.y - li.r || cell.y - TILE > li.y + li.r) return;
          // `below`: es veu el terra de sota (la sala de la cara): la casella surt amb la cara.
          let seen = false, below = false;
          for (let n = 0; n < cell.pts.length && !below; n += 2) {
            const x = cell.pts[n], y = cell.pts[n + 1];
            if (inR(x, y) && pointInPoly(x, y, poly)) { seen = true; if (y > cell.y + TILE) below = true; }
          }
          for (let n = 0; n < CELL_SAMPLES.length && !seen; n += 2) {
            const x = cell.x + CELL_SAMPLES[n] * TILE, y = cell.y + CELL_SAMPLES[n + 1] * TILE;
            if (inR(x, y) && pointInPoly(x, y, ext)) seen = true;
          }
          if (!seen) return;
          on[k] = 1; ks.push(k);
          if (cell.h < TILE && (below || li.y > cell.y + TILE)) tall.add(k);
        });
        ent = { st, poly, r, lit: { full: ks.length ? runsPath(fogRuns(st, ks, tall)) : null } };
        _fogLitCache.set(li.key, ent);
        _fogLitVer++;
      }
      lit.set(li.key, ent.lit);
    }
  }
  for (const k of _fogLitCache.keys()) if (!polys.some(p => p.li.key === k)) { _fogLitCache.delete(k); _fogLitVer++; }
  return { groups: _fogFrameCache.groups, bbox: _fogFrameCache.bbox, lit, ver: _fogLitVer };
}

/**
 * Tapa les caselles de paret amb la foscor (al mateix color que `fillDarkness`). Són un camí a part
 * del de les sales: el contorn d'1 px de pantalla tapa el fil que deixaria l'antialiàsing on la casella
 * toca el polígon d'una sala (cadascun en cobreix mig píxel). Amb alfa < 1 (sala que es revela) no,
 * perquè la vora es doblaria.
 */
function fillFog(ctx: CanvasRenderingContext2D, fog: FogFrame | null, sc: number): void {
  if (!fog) return;
  ctx.save();
  ctx.lineWidth = 2 / sc;
  ctx.lineJoin = 'miter';
  for (const g of fog.groups) {
    ctx.fillStyle = ctx.strokeStyle = `rgba(3,4,7,${g.alpha})`;
    ctx.fill(g.path);
    if (g.alpha >= 0.999) ctx.stroke(g.path);
  }
  ctx.restore();
}

/**
 * Esborra de la capa de foscor les caselles de paret que veu cada llum, amb el gradient de la llum
 * (`carveLights`). El rectangle és el de la casella, exacte: cap píxel de la sala del costat.
 * A `dvctx` (visió a les fosques), com `carveLights`: la visió s'hi suma i la llum de debò s'hi resta.
 */
function carveFog(octx: CanvasRenderingContext2D, fog: FogFrame | null, polys: LightPoly[], dvctx: CanvasRenderingContext2D | null): void {
  if (!fog || !fog.lit.size) return;
  const T = octx.getTransform();
  const ordered = dvctx ? [...polys].sort((a, b) => (b.li.dv ? 1 : 0) - (a.li.dv ? 1 : 0)) : polys;
  const grad = (c: CanvasRenderingContext2D, li: Light) => {
    const g = c.createRadialGradient(li.x, li.y, 0, li.x, li.y, li.r);
    g.addColorStop(0, `rgba(0,0,0,${li.intensity})`);
    g.addColorStop(0.9, `rgba(0,0,0,${li.intensity})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    return g;
  };
  octx.save();
  octx.globalCompositeOperation = 'destination-out';
  if (dvctx) { dvctx.save(); dvctx.setTransform(T); }
  const carve = (c: CanvasRenderingContext2D, li: Light, fl: FogLit, times: number) => {
    c.fillStyle = grad(c, li);
    for (let n = times; n > 0; n--) {
      if (fl.full) c.fill(fl.full);
    }
  };
  for (const { li } of ordered) {
    const fl = fog.lit.get(li.key);
    if (!fl) continue;
    octx.globalAlpha = li.dv ? DV_CARVE : 1;
    carve(octx, li, fl, 1);
    if (dvctx) {
      dvctx.globalCompositeOperation = li.dv ? 'lighter' : 'destination-out';
      carve(dvctx, li, fl, li.dv ? 3 : 1);
    }
  }
  if (dvctx) dvctx.restore();
  octx.restore();
}


// ── Foscor per caselles (v6.16, pantalla de jugador amb mapa de caselles) ─────────────
// Com Age of Empires: el que es veu i el que s'ha explorat és per CASELLA, no per píxel. La visió
// de cada llum es compta des del centre de la casella on és (`prepareDarkness` hi quantitza
// l'origen), així que només es recalcula quan el token canvia de casella. Cada casella s'encén i
// s'apaga en uns 0,3 s (`TF_TAU`). La vora es pinta amb una trama Bayer 8×8 enganxada al mapa, a la
// mida del píxel de l'art (16 per casella): el valor de cada punt és la interpolació des de les
// cantonades de les caselles (mitjana de les quatre que hi toquen), de manera que on dues caselles
// es toquen en diagonal la vora es talla en diagonal. Les parets van senceres (dissolució amb la
// mateixa trama, sense vora). Abans (fins a la v6.15) la memòria d'explorat guardava cada cercle de
// llum al píxel i deixava un rastre de falques i mossegades.
const TF_PX = 32;                 // punts de trama per casella (v6.17: la meitat del píxel de l'art; a la v6.16, 16)
const TF_TAU = 260;               // ms: esvaïment de cada casella (~0,7 s; v6.16: 110, v6.17: 220)
const TF_SLOPE = 1.6;             // amplada de la vora (1.6 = «vora mitjana» de la maqueta)
/** Suavitat del llindar de la trama: com més baix, més es fonen els punts (v6.18). */
const TF_SOFT = 3;
const TF_W = 1 / TF_SOFT;      // amplada del tram de fosa de cada punt
const BAYER8 = (() => {
  let m = [[0, 2], [3, 1]];
  while (m.length < 8) {
    const n = m.length, o: number[][] = [];
    for (let r = 0; r < n * 2; r++) { o.push([]); for (let c = 0; c < n * 2; c++) o[r].push(4 * m[r % n][c % n] + [0, 2, 3, 1][(r >= n ? 2 : 0) + (c >= n ? 1 : 0)]); }
    m = o;
  }
  const out = new Float32Array(64);
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) out[r * 8 + c] = (m[r][c] + 0.5) / 64;
  return out;
})();
const TF_SAMPLES = [0.5, 0.5, 0.2, 0.2, 0.8, 0.2, 0.2, 0.8, 0.8, 0.8];

interface TileFog {
  solid: NonNullable<TileLive['solid']>; rooms: Room[]; st: FogStatic;
  cols: number; rows: number;
  /** Casella de terra → índex de la seva sala a `rooms` (−1: cap). */
  roomOf: Int32Array;
  /** Casella de paret tapable → índex a `st.cells` (−1: no es tapa mai). */
  fogOf: Int32Array;
  isSolid: Uint8Array;
  /** Paret amb la cara d'una sala a la meitat de baix (`extendRoomFace`): la casella de terra de sota (−1: cap).
   *  La cara és de la sala de sota: es tapa, es destapa i es recorda amb ella (v6.19). */
  faceOf: Int32Array;
  D: Float32Array;                 // foscor de base (la de la sala; ja porta l'animació de revelat)
  Vt: Uint8Array; DVt: Uint8Array; // es veu ara (llum / només visió a les fosques)
  V: Float32Array; DV: Float32Array; E: Float32Array;  // animats; E = explorat
  dD: Float32Array; dV: Float32Array; dDV: Float32Array; dE: Float32Array;  // l'últim que s'ha pintat
  sig: string; at: number;
  cv: HTMLCanvasElement; img: ImageData; dvCv: HTMLCanvasElement; dvImg: ImageData;
  /** Rectangle (caselles) per repintar. */
  dirty: [number, number, number, number] | null;
  anyDv: boolean;
  /** Puja cada cop que es repinta la trama (per refer el terreny en gris, `drawTileDarkGround`). */
  ver: number;
}
let _tf: TileFog | null = null;
const _polyIds = new WeakMap<Point[], number>();
let _polySeq = 0;

function tileFogFor(solid: NonNullable<TileLive['solid']>, rooms: Room[], voids?: string): TileFog {
  if (_tf && _tf.solid === solid && _tf.rooms === rooms) return _tf;
  const { cols, rows } = solid, n = cols * rows;
  const st = fogStatic(solid, rooms, voids);
  const isSolid = new Uint8Array(n), roomOf = new Int32Array(n).fill(-1), fogOf = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    isSolid[i] = solid.cells.charCodeAt(i) === 49 ? 1 : 0;
    if (isSolid[i]) continue;
    const c = i % cols, r = (i - c) / cols;
    const rm = roomAt(rooms, (c + 0.5) * TILE, (r + 0.5) * TILE);
    if (rm) roomOf[i] = rooms.indexOf(rm);
  }
  st.cells.forEach((cell, k) => { fogOf[cell.i] = k; });
  const faceOf = new Int32Array(n).fill(-1);
  for (let i = 0; i < n - cols; i++) if (isSolid[i] && !isSolid[i + cols] && roomOf[i + cols] >= 0) faceOf[i] = i + cols;
  // Si és el mateix mapa (només han canviat les sales), es conserva el que s'ha explorat.
  const keep = _tf && _tf.cols === cols && _tf.rows === rows ? _tf : null;
  const mk = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const cv = keep?.cv ?? mk(cols * TF_PX, rows * TF_PX), dvCv = keep?.dvCv ?? mk(cols * TF_PX, rows * TF_PX);
  _tf = {
    solid, rooms, st, cols, rows, roomOf, fogOf, isSolid, faceOf,
    D: new Float32Array(n), Vt: new Uint8Array(n), DVt: new Uint8Array(n),
    V: keep?.V ?? new Float32Array(n), DV: keep?.DV ?? new Float32Array(n), E: keep?.E ?? new Float32Array(n),
    dD: new Float32Array(n).fill(-1), dV: new Float32Array(n), dDV: new Float32Array(n), dE: new Float32Array(n),
    sig: '', at: 0,
    cv, img: keep?.img ?? cv.getContext('2d')!.createImageData(cv.width, cv.height),
    dvCv, dvImg: keep?.dvImg ?? dvCv.getContext('2d')!.createImageData(dvCv.width, dvCv.height),
    dirty: [0, 0, cols - 1, rows - 1], anyDv: false, ver: (keep?.ver ?? 0) + 1,
  };
  return _tf;
}

/** Què veu cada llum, per casella (només quan canvia algun polígon de visió) i un pas de l'animació. */
function updateTileFog(fc: FrameContext, rooms: Room[], fills: { room: Room; alpha: number }[], polys: LightPoly[]): void {
  const live = fc.rTileLive?.current;
  if (!live?.solid) return;
  const tf = tileFogFor(live.solid, rooms, live.out);
  const { cols, rows, st } = tf, n = cols * rows;
  // 1) Foscor de base de cada casella.
  const alphaOf = new Float32Array(rooms.length);
  const idxOf = new Map<string, number>();
  rooms.forEach((rm, i) => idxOf.set(rm.id, i));
  for (const f of fills) { const i = idxOf.get(f.room.id); if (i !== undefined) alphaOf[i] = f.alpha; }
  const wallD = new Float32Array(st.cells.length);
  st.cells.forEach((cell, k) => {
    if (cell.parent >= 0) { wallD[k] = wallD[cell.parent]; return; }
    let v = 1;
    for (const id of cell.rooms) { const i = idxOf.get(id); v = Math.min(v, i === undefined ? 0 : alphaOf[i]); }
    wallD[k] = v;
  });
  for (let i = 0; i < n; i++) tf.D[i] = tf.isSolid[i] ? (tf.fogOf[i] >= 0 ? wallD[tf.fogOf[i]] : 0) : (tf.roomOf[i] >= 0 ? alphaOf[tf.roomOf[i]] : 0);
  // 2) Què es veu (objectiu), només si ha canviat algun polígon.
  const sig = polys.map(({ li, poly }) => {
    let id = _polyIds.get(poly); if (id === undefined) { id = ++_polySeq; _polyIds.set(poly, id); }
    return `${li.key}:${id}:${li.intensity >= 0.5 ? 1 : 0}`;
  }).join('|');
  if (sig !== tf.sig) {
    tf.sig = sig;
    tf.Vt.fill(0); tf.DVt.fill(0);
    for (const { li, poly } of polys) {
      if (li.intensity < 0.5) continue;
      const T = li.dv ? tf.DVt : tf.Vt, r2 = li.r * li.r;
      const c0 = Math.max(0, Math.floor((li.x - li.r) / TILE) - 1), c1 = Math.min(cols - 1, Math.floor((li.x + li.r) / TILE) + 1);
      const r0 = Math.max(0, Math.floor((li.y - li.r) / TILE) - 1), r1 = Math.min(rows - 1, Math.floor((li.y + li.r) / TILE) + 1);
      const see = (x: number, y: number) => (x - li.x) ** 2 + (y - li.y) ** 2 <= r2 && pointInPoly(x, y, poly);
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
        const i = r * cols + c;
        if (T[i]) continue;
        if (tf.isSolid[i]) {
          // Paret: es veu (sencera) si es veu el terra del davant (com la v6.15).
          const k = tf.fogOf[i];
          if (k < 0 || st.cells[k].parent >= 0) continue;
          const pts = st.cells[k].pts;
          for (let q = 0; q < pts.length; q += 2) if (see(pts[q], pts[q + 1])) { T[i] = 1; break; }
        } else {
          for (let q = 0; q < TF_SAMPLES.length; q += 2) if (see((c + TF_SAMPLES[q]) * TILE, (r + TF_SAMPLES[q + 1]) * TILE)) { T[i] = 1; break; }
        }
      }
      // Parets gruixudes: les caselles de dins fan el que faci la seva de vora.
      st.cells.forEach(cell => { if (cell.parent >= 0 && T[st.cells[cell.parent].i]) T[cell.i] = 1; });
    }
  }
  // 3) Un pas de l'animació i el rectangle que cal repintar.
  const now = performance.now();
  const k = tf.at ? 1 - Math.exp(-Math.min(50, Math.max(1, now - tf.at)) / TF_TAU) : 1;
  tf.at = now;
  let anim = false, anyDv = false;
  let x0 = cols, y0 = rows, x1 = -1, y1 = -1;
  const step = (a: Float32Array, i: number, t: number) => {
    let v = a[i] + (t - a[i]) * k;
    if (Math.abs(v - t) < 0.01) v = t; else anim = true;
    a[i] = v;
  };
  for (let i = 0; i < n; i++) {
    step(tf.V, i, tf.Vt[i]);
    step(tf.DV, i, tf.DVt[i]);
    if (tf.Vt[i] || tf.DVt[i]) step(tf.E, i, 1);
    if (tf.DV[i] > 0) anyDv = true;
    if (Math.abs(tf.V[i] - tf.dV[i]) > 0.004 || Math.abs(tf.DV[i] - tf.dDV[i]) > 0.004 || Math.abs(tf.E[i] - tf.dE[i]) > 0.004 || Math.abs(tf.D[i] - tf.dD[i]) > 0.004) {
      const c = i % cols, r = (i - c) / cols;
      if (c < x0) x0 = c; if (c > x1) x1 = c; if (r < y0) y0 = r; if (r > y1) y1 = r;
    }
  }
  tf.anyDv = anyDv;
  if (x1 >= 0) {
    // La interpolació des de les cantonades fa que una casella toqui les veïnes.
    const d = [Math.max(0, x0 - 1), Math.max(0, y0 - 1), Math.min(cols - 1, x1 + 1), Math.min(rows - 1, y1 + 1)] as [number, number, number, number];
    tf.dirty = tf.dirty ? [Math.min(tf.dirty[0], d[0]), Math.min(tf.dirty[1], d[1]), Math.max(tf.dirty[2], d[2]), Math.max(tf.dirty[3], d[3])] : d;
  }
  if (anim) wake();
}

/** Repinta (a la trama) el rectangle de caselles brut. */
function paintTileFog(tf: TileFog): void {
  if (!tf.dirty) return;
  const [c0, r0, c1, r1] = tf.dirty;
  tf.dirty = null;
  tf.ver++;
  const { cols, rows } = tf, W = cols * TF_PX, P = TF_PX;
  const px = tf.img.data, dv = tf.dvImg.data;
  // Valor a la cantonada (cx, cy) = mitjana de les quatre caselles que hi toquen (vora: la de dins).
  // Una casella que no és fosca (paret del contorn, pati, passadís sense sala) compta com a vista:
  // si no, el terra il·luminat del costat d'una paret de fora sortia tramat, com si fos la vora.
  const corner = (a: Float32Array, cx: number, cy: number) => {
    const xa = Math.max(0, cx - 1), xb = Math.min(cols - 1, cx), ya = Math.max(0, cy - 1), yb = Math.min(rows - 1, cy);
    const v = (i: number) => (tf.D[i] <= 0.004 ? 1 : a[i]);
    return (v(ya * cols + xa) + v(ya * cols + xb) + v(yb * cols + xa) + v(yb * cols + xb)) / 4;
  };
  // Fins on pot arribar la vora en una casella de terra: el màxim del seu valor i el de les veïnes de
  // terra de la mateixa sala (les de la diagonal, només si no hi ha paret pel mig). Abans (v6.16–v6.19) la vora es
  // tallava en sec al límit de la casella fosca: la trama acabava a mig fer i saltava al gris ple.
  // Només dins de la mateixa sala: per una porta (tancada o oberta) no s'hi escola res.
  let room = -1;
  const floor = (cc: number, rr: number) => cc >= 0 && rr >= 0 && cc < cols && rr < rows && !tf.isSolid[rr * cols + cc] && tf.D[rr * cols + cc] > 0.004 && tf.roomOf[rr * cols + cc] === room;
  const gate = (a: Float32Array, cc: number, rr: number) => {
    room = tf.roomOf[rr * cols + cc];
    let g = a[rr * cols + cc];
    if (room < 0) return g;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nc = cc + dx, nr = rr + dy;
      if (!floor(nc, nr)) continue;
      if (dx && dy && !floor(cc + dx, rr) && !floor(cc, rr + dy)) continue;
      const v = a[nr * cols + nc];
      if (v > g) g = v;
    }
    return g;
  };
  const MEM_A = 1 - MEM_DIM;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const i = r * cols + c;
    tf.dD[i] = tf.D[i]; tf.dV[i] = tf.V[i]; tf.dDV[i] = tf.DV[i]; tf.dE[i] = tf.E[i];
    const solid0 = tf.isSolid[i];
    const cV = [corner(tf.V, c, r), corner(tf.V, c + 1, r), corner(tf.V, c, r + 1), corner(tf.V, c + 1, r + 1)];
    const cD = [corner(tf.DV, c, r), corner(tf.DV, c + 1, r), corner(tf.DV, c, r + 1), corner(tf.DV, c + 1, r + 1)];
    const cE = [corner(tf.E, c, r), corner(tf.E, c + 1, r), corner(tf.E, c, r + 1), corner(tf.E, c + 1, r + 1)];
    // Terra: la vora pot entrar dins d'aquesta casella si una veïna de terra (no a través d'una paret)
    // ja hi és; així la trama es fon de punta a punta (v6.20). Paret: només el seu propi valor.
    const ownV0 = solid0 ? tf.V[i] : gate(tf.V, c, r), ownDV0 = solid0 ? tf.DV[i] : gate(tf.DV, c, r);
    const ownE0 = solid0 ? tf.E[i] : gate(tf.E, c, r), D0 = tf.D[i];
    const fb = tf.faceOf[i];
    for (let y = 0; y < P; y++) {
      const fy = (y + 0.5) / P, gy = r * P + y;
      // Meitat de baix d'una paret amb cara: la de la casella de sota (dissolta sencera, com una paret).
      const face = fb >= 0 && y >= P / 2;
      const ownV = face ? tf.V[fb] : ownV0, ownDV = face ? tf.DV[fb] : ownDV0, ownE = face ? tf.E[fb] : ownE0;
      const D = face ? tf.D[fb] : D0, solid = face ? 1 : solid0;
      for (let x = 0; x < P; x++) {
        const fx = (x + 0.5) / P, gx = c * P + x;
        const o = (gy * W + gx) * 4;
        let a = 0, grey = 0;
        if (D > 0.004) {
          const th = BAYER8[(gy & 7) * 8 + (gx & 7)];
          // Cobertura (0..1) de cada capa en aquest punt. El llindar de la trama és suau (`TF_SOFT`):
          // un punt no salta de cop de fosc a clar, s'hi fon. El valor de la vora es multiplica pel
          // de la casella (o el de la veïna de terra més clara, `gate`): així res no apareix de cop
          // en el temps (v6.18) ni la vora no s'acaba en sec a l'espai (v6.20).
          // Parets: senceres, es dissolen amb la mateixa trama segons el seu propi valor.
          const cov = (own: number, cs: number[]) => {
            if (own <= 0.004) return 0;
            let f: number;
            if (solid) f = own;
            else {
              f = cs[0] * (1 - fx) * (1 - fy) + cs[1] * fx * (1 - fy) + cs[2] * (1 - fx) * fy + cs[3] * fx * fy;
              f = ((f - 0.5) * TF_SLOPE + 0.5) * own;
            }
            // Cada punt es fon en el seu tram [th·(1−w), th·(1−w)+w]: a f = 0 tots apagats i a f = 1
            // tots encesos. (La v6.18 feia (f − th)·3 + 0,5, que a f = 0 deixava els punts de llindar
            // baix mig encesos fins que el valor de la casella es tallava a zero: el salt final.)
            const v = (f - th * (1 - TF_W)) / TF_W;
            return v <= 0 ? 0 : v >= 1 ? 1 : v;
          };
          const sV = cov(ownV, cV), sDV = sV >= 1 ? 0 : cov(ownDV, cD), sE = sV + sDV >= 1 ? 0 : cov(ownE, cE);
          // Llum → transparent; visió a les fosques → `DV_TILE` en gris; explorat → memòria; resta → `D`.
          const rest = 1 - sV;
          a = D * rest * (sDV * DV_TILE + (1 - sDV) * (sE * MEM_A + (1 - sE)));
          if (D >= 0.5) grey = rest * sDV;
        }
        px[o] = 3; px[o + 1] = 4; px[o + 2] = 7; px[o + 3] = Math.round(a * 255);
        dv[o] = dv[o + 1] = dv[o + 2] = 128; dv[o + 3] = Math.round(grey * 255);
      }
    }
  }
  const sx = c0 * P, sy = r0 * P, sw = (c1 - c0 + 1) * P, sh = (r1 - r0 + 1) * P;
  tf.cv.getContext('2d')!.putImageData(tf.img, 0, 0, sx, sy, sw, sh);
  tf.dvCv.getContext('2d')!.putImageData(tf.dvImg, 0, 0, sx, sy, sw, sh);
}

/** Pinta la foscor per caselles (dins de la transformació de mapa). */
function drawTileFog(ctx: CanvasRenderingContext2D): void {
  const tf = _tf;
  if (!tf) return;
  paintTileFog(tf);
  const w = tf.cols * TILE, h = tf.rows * TILE;
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tf.cv, 0, 0, tf.cv.width, tf.cv.height, 0, 0, w, h);
  if (tf.anyDv) {
    // On només hi veu amb visió a les fosques: en gris (com abans).
    ctx.globalCompositeOperation = 'saturation';
    ctx.drawImage(tf.dvCv, 0, 0, tf.dvCv.width, tf.dvCv.height, 0, 0, w, h);
  }
  ctx.restore();
}

let _fogLayerCv: HTMLCanvasElement | null = null;
/**
 * Pantalla de jugador: la capa dels tokens (o dels noms) que es torna a posar damunt de les portes,
 * amb la mateixa foscor i el mateix gris que la resta (v6.27). Abans un token plantat al llindar d'una
 * porta sortia amb tots els colors, encara que només s'hi veiés amb visió a les fosques. `ctx` ha de
 * tenir la transformació de mapa. Sense foscor de caselles, torna la capa tal qual.
 */
export function fogTileLayer(ctx: CanvasRenderingContext2D, layer: HTMLCanvasElement): HTMLCanvasElement {
  const tf = _tf;
  if (!tf || !_prep?.tile || !_prep.dark.length || typeof document === 'undefined') return layer;
  paintTileFog(tf);
  const cv = _fogLayerCv ?? (_fogLayerCv = document.createElement('canvas'));
  if (cv.width !== layer.width || cv.height !== layer.height) { cv.width = layer.width; cv.height = layer.height; }
  const g = cv.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'copy';
  g.drawImage(layer, 0, 0);
  g.setTransform(ctx.getTransform());
  g.imageSmoothingEnabled = false;
  const w = tf.cols * TILE, h = tf.rows * TILE;
  g.globalCompositeOperation = 'source-atop';
  g.drawImage(tf.cv, 0, 0, tf.cv.width, tf.cv.height, 0, 0, w, h);
  if (tf.anyDv) {
    g.globalCompositeOperation = 'saturation';
    g.drawImage(tf.dvCv, 0, 0, tf.dvCv.width, tf.dvCv.height, 0, 0, w, h);
    // `saturation` també pinta on la capa era transparent: es torna a retallar a la capa.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(layer, 0, 0);
  }
  g.globalCompositeOperation = 'source-over';
  g.setTransform(1, 0, 0, 1, 0, 0);
  return cv;
}

// ── Terreny en gris de la visió a les fosques (v6.26) ────────────────────────────────────────────
/** El mapa de fons (la `<img>` de sota del llenç) i la seva còpia en gris (`darkvisionCanvas`). */
let _dvMapSrc: HTMLImageElement | null = null;
let _dvMapGrey: HTMLCanvasElement | null = null;
let _dvMapTried: HTMLImageElement | null = null;
/** Píxels màxims de la còpia en gris (i de la retallada): ~16 M, el límit d'àrea d'un llenç a l'iPhone. */
const DV_MAP_MAX_PX = 16e6;
/** La còpia en gris retallada a on només hi veu amb visió a les fosques (amb la trama). */
let _dvGround: HTMLCanvasElement | null = null;
let _dvGroundKey = '';

/** Pantalla de jugador: el fons del mapa, per fer-ne la còpia en gris de la visió a les fosques. */
export function setDarkvisionMap(img: HTMLImageElement | null): void {
  if (img === _dvMapSrc) return;
  _dvMapSrc = img; _dvMapGrey = null; _dvMapTried = null; _dvGroundKey = '';
}

function darkMapGrey(): HTMLCanvasElement | null {
  const img = _dvMapSrc;
  if (!img || !img.complete || !img.naturalWidth) return null;
  if (_dvMapGrey || _dvMapTried === img) return _dvMapGrey;
  _dvMapTried = img;
  // Mapes molt grans: la còpia es fa més petita (els navegadors de mòbil no volen llenços enormes).
  const k = Math.min(1, Math.sqrt(DV_MAP_MAX_PX / (img.naturalWidth * img.naturalHeight)));
  _dvMapGrey = darkvisionCanvas(img, Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
  return _dvMapGrey;
}

/**
 * Pantalla de jugador, mapa de caselles: on només hi veu amb visió a les fosques, pinta el terreny en
 * gris i amb detall (`darkvision.ts`) DAMUNT del fons. Va a sota de tot (abans de les parts vives i
 * dels tokens), perquè el que hi ha a sobre ho dessaturi la capa `saturation` de `drawTileFog`.
 * Abans no hi havia res a sota del llenç (el fons és una `<img>`) i el terra sortia d'un gris pla.
 */
export function drawTileDarkGround(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  if (fc.isDM) return;
  const p = prepSoFar(fc);
  const tf = _tf;
  if (!p.tile || !p.dark.length || !tf || !tf.anyDv) return;
  const grey = darkMapGrey();
  if (!grey) return;
  paintTileFog(tf);
  const key = `${tf.ver}|${grey.width}x${grey.height}|${tf.cols}x${tf.rows}`;
  if (!_dvGround || key !== _dvGroundKey) {
    if (!_dvGround) _dvGround = document.createElement('canvas');
    const g0 = _dvGround;
    if (g0.width !== grey.width || g0.height !== grey.height) { g0.width = grey.width; g0.height = grey.height; }
    const g = g0.getContext('2d')!;
    g.globalCompositeOperation = 'copy';
    g.drawImage(grey, 0, 0);
    g.globalCompositeOperation = 'destination-in';
    g.imageSmoothingEnabled = false;
    g.drawImage(tf.dvCv, 0, 0, grey.width, grey.height);
    g.globalCompositeOperation = 'source-over';
    _dvGroundKey = key;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(_dvGround, 0, 0, tf.cols * TILE, tf.rows * TILE);
  ctx.restore();
}

/**
 * Pantalla de jugador: les animacions del mapa de caselles (flama d'una torxa…) que són a la foscor o
 * només a la memòria s'aturen (v6.19): el que no es veu ara no es mou.
 */
export function tileStill(fc: FrameContext): ((x: number, y: number) => boolean) | undefined {
  const p = prepSoFar(fc);
  if (!p.tile || !p.dark.length || !_tf) return undefined;
  return (x, y) => tileHiddenAt(x, y) === true;
}

/**
 * El mateix que `tileStill`, però amb el càlcul de l'últim fotograma pintat i sense `FrameContext`:
 * per al ritme del bucle (`framePace` de `PlayerView`), que decideix ABANS de pintar si cal pintar.
 * No recalcula res; si la llum o les sales canvien, ja hi ha un `wake()` i el fotograma ho posa al dia.
 */
export function tileStillLast(): ((x: number, y: number) => boolean) | undefined {
  if (!_prep?.tile || !_prep.dark.length || !_tf) return undefined;
  return (x, y) => tileHiddenAt(x, y) === true;
}

/** Foscor per caselles: el punt és a la foscor (casella fosca que ara no veu cap llum)? */
function tileHiddenAt(x: number, y: number): boolean | null {
  const tf = _tf;
  if (!tf) return null;
  const c = Math.floor(x / TILE), r = Math.floor(y / TILE);
  if (c < 0 || r < 0 || c >= tf.cols || r >= tf.rows) return false;
  let i = r * tf.cols + c;
  if (tf.faceOf[i] >= 0 && y - r * TILE >= TILE / 2) i = tf.faceOf[i];
  return tf.D[i] >= 0.5 && !tf.Vt[i] && !tf.DVt[i];
}

// ── Què queda a la foscor (pantalla de jugador) ─────────────────────────────────
// La foscor tapa el polígon de cada sala, però un token, una torxa o un objecte que en sobresurt
// es veia per fora (el cap d'una figureta, la flama d'una torxa de paret), i les portes de caselles
// es pinten sempre per sobre de la foscor: una porta del fons d'una sala encara per explorar
// deia als jugadors per on havien d'anar. Per decidir-ho cal saber si un PUNT és a la foscor:
// dins d'una sala fosca (no revelada) i fora de tota llum. `prepareDarkness` fa aquest càlcul
// (animació de revelat, llums, polígons de visió) UN cop per fotograma i el guarda: `renderRooms`
// el fa servir per pintar, i els tokens (que es pinten abans) i les portes (després) per preguntar.

interface DarkPrep {
  /** El `FrameContext` del fotograma (cada fotograma en crea un de nou). */
  fc: FrameContext;
  rooms: Room[];
  anim: Record<string, number>;
  fills: { room: Room; alpha: number }[];
  /** Sales que són fosques de debò (revelat a mitges per sota de la meitat). */
  dark: Room[];
  lights: Light[];
  lw: { walls: Wall[]; sig: string } | null;
  polys: LightPoly[];
  anyRecomputed: boolean;
  /** Parets per descobrir (pantalla de jugador amb mapa de caselles); `null` si no n'hi ha. */
  fog: FogFrame | null;
  /** Foscor per caselles (v6.16): pantalla de jugador amb mapa de caselles. */
  tile: boolean;
}
let _prep: DarkPrep | null = null;

/**
 * Animació de revelat de les sales, llums i polígons de visió del fotograma (un sol cop per `fc`:
 * tot porta animacions que avancen a cada crida).
 */
function prepareDarkness(fc: FrameContext): DarkPrep {
  if (_prep && _prep.fc === fc) return _prep;
  const rooms = fc.rRooms?.current ?? [];
  const isDM = fc.isDM;
  const anim = fc.roomRevealAnimRef?.current ?? {};
  const fills: { room: Room; alpha: number }[] = [];
  const dark: Room[] = [];
  const animOut: Record<string, number> = fc.roomRevealAnimRef ? fc.roomRevealAnimRef.current : {};
  for (const room of rooms) {
    const tgt = room.dark && !room.revealed ? 1 : 0;
    const prev = anim[room.id] ?? tgt;
    const next = prev + (tgt - prev) * REVEAL_LERP;
    animOut[room.id] = Math.abs(next - tgt) < 0.004 ? tgt : next;
    const a = animOut[room.id] ?? tgt;
    if (room.dark && a > 0.004) {
      fills.push({ room, alpha: isDM ? 0.14 + a * 0.5 : a });
      if (a >= 0.5 && room.points.length >= 3) dark.push(room);
    }
  }
  let lights: Light[] = [];
  let lw: DarkPrep['lw'] = null;
  const polys: LightPoly[] = [];
  let anyRecomputed = false;
  // Pantalla de jugador amb mapa de caselles: foscor per caselles (v6.16).
  const tile = !isDM && !!fc.rTileLive?.current?.solid;
  if (fills.length > 0) {
    lights = collectLights(fc);
    // La visió es compta des del centre de la casella: només canvia quan el token canvia de casella.
    if (tile) lights = lights.map(li => ({ ...li, x: (Math.floor(li.x / TILE) + 0.5) * TILE, y: (Math.floor(li.y / TILE) + 0.5) * TILE, r: Math.round(li.r / (TILE / 4)) * (TILE / 4) }));
    // Parets efectives per a la llum: amb els forats de porta ANIMATS (obrir/tancar suau).
    lw = lights.length > 0 ? lightWalls(fc) : null;
    if (lw) {
      // Polígons de visibilitat de cada llum + la sala que conté el token (perquè dins de la
      // seva sala vegi tot el radi, sense ombres internes).
      // El polígon de cada llum es recalcula NOMÉS si la llum s'ha mogut / ha canviat de
      // radi o si les parets efectives han canviat; si no, es reutilitza el de la memòria
      // cau (cas normal: entre moviments res no canvia i el raycasting era gratuït).
      const fnow = performance.now();
      const wallsSig = lw.sig;
      const seenVis = new Set<string>();
      for (const li of lights) {
        seenVis.add(li.key);
        const vsig = `${wallsSig}|${Math.round(li.x)},${Math.round(li.y)},${Math.round(li.r)}`;
        let ent = _visCache.get(li.key);
        if (ent && ent.sig !== vsig && ent.ws === wallsSig && fnow - ent.t < LIGHT_LEVELS[_lodLevel].throttle) {
          wake();   // polígon de fa un instant (mateix límit de ritme que el rasteritzat)
        } else if (!ent || ent.sig !== vsig) {
          ent = { sig: vsig, ws: wallsSig, t: fnow, poly: visibilityPolygon({ x: li.x, y: li.y }, lw.walls, li.r) };
          _visCache.set(li.key, ent);
          anyRecomputed = true;
        }
        if (ent.poly.length < 3) continue;
        const room = roomAt(rooms, li.x, li.y);
        polys.push({ li, poly: ent.poly, roomPts: room?.points });
      }
      for (const k of _visCache.keys()) if (!seenVis.has(k)) { _visCache.delete(k); anyRecomputed = true; }
    }
  }
  const fog = tile ? null : prepareFog(fc, rooms, fills, polys);
  if (tile) updateTileFog(fc, rooms, fills, polys);
  _prep = { fc, rooms, anim: animOut, fills, dark, lights, lw, polys, anyRecomputed, fog, tile };
  return _prep;
}

/** El punt (px de mapa) és a la foscor: dins d'una sala fosca i on cap llum no hi arriba. */
function hiddenAt(p: DarkPrep, x: number, y: number): boolean {
  if (p.tile) { const h = tileHiddenAt(x, y); if (h !== null) return h; }
  let inDark = false;
  for (const rm of p.dark) {
    const b = rm.bbox;
    if (x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
    if (pointInPoly(x, y, rm.points)) { inDark = true; break; }
  }
  if (!inDark) return false;
  for (const { li, poly } of p.polys) {
    if (li.intensity < 0.5) continue;
    // El gradient és ple fins al 90% del radi i s'esvaeix fins a la vora: a mig camí ja és fosc.
    const dx = x - li.x, dy = y - li.y, rr = li.r * 0.95;
    if (dx * dx + dy * dy > rr * rr) continue;
    if (pointInPoly(x, y, poly)) return false;
  }
  return true;
}

/**
 * Pantalla de jugador: el punt (px de mapa, el centre d'un token) queda a la foscor? Els tokens es
 * pinten ABANS que la foscor: es fa servir el càlcul del fotograma anterior (la llum va un fotograma
 * enrere, imperceptible) i només es refà ara si encara no n'hi ha o les sales han canviat (partida
 * nova, jugador que acaba d'entrar), perquè un enemic d'una sala fosca no es vegi ni un instant.
 */
export function inDarkness(fc: FrameContext, x: number, y: number): boolean {
  if (!(fc.rRooms?.current ?? []).length) return false;
  return hiddenAt(prepSoFar(fc), x, y);
}

/** El càlcul d'aquest fotograma si ja s'ha fet; si no, el de l'anterior mentre les sales siguin les mateixes. */
function prepSoFar(fc: FrameContext): DarkPrep {
  const rooms = fc.rRooms?.current ?? [];
  return _prep && (_prep.fc === fc || _prep.rooms === rooms) ? _prep : prepareDarkness(fc);
}

/**
 * Quines portes es veuen a la pantalla de jugador (`drawTileLive`, `drawTileDoorsOver`): les que
 * tenen alguna banda a la vista (fora de les sales fosques o il·luminada) o que ja s'havien vist.
 * Una porta amb les dues bandes a la foscor i mai vista no es pinta (si no, una porta al fons d'una
 * sala gran explorada a mitges ensenyava per on s'havia d'anar). Es calcula un cop per fotograma,
 * amb el càlcul de foscor del fotograma anterior (com `inDarkness`): les portes es pinten abans i
 * després de `renderRooms` i totes dues vegades han de dir el mateix.
 */
export function doorsShown(fc: FrameContext, doors: readonly Door[]): (id: string) => boolean {
  return doorState(fc, doors).shown;
}

/**
 * Pantalla de jugador: com es veu cada porta (0 = gens, 1 = plena). S'esvaeix (`FADE_TAU`) quan una
 * banda entra a la llum o en surt, i la que ja s'ha vist i ara és a la foscor queda com el terreny
 * de la memòria (`MEM_DIM`). Abans una porta vista es pintava sempre plena per sobre de la foscor:
 * semblava il·luminada tota l'estona, surant enmig del negre.
 */
export function doorsLight(fc: FrameContext, doors: readonly Door[]): (id: string) => number {
  return doorState(fc, doors).light;
}

/**
 * Pantalla de jugador: quant es veu en gris cada porta (0 = colors, 1 = gris de visió a les fosques):
 * la que es veu només amb visió a les fosques (cap banda a la llum de debò). Abans (fins a la v6.23)
 * sortia amb els seus colors enmig del terreny gris.
 */
export function doorsGrey(fc: FrameContext, doors: readonly Door[]): (id: string) => number {
  return doorState(fc, doors).grey;
}

/** Llum animada de cada porta (0..1). */
const _doorLv = new Map<string, number>();
/** Gris animat de cada porta (0..1, `doorsGrey`). */
const _doorGv = new Map<string, number>();
/** Una porta queda vista (memòria) quan ha arribat a aquesta llum. */
const DOOR_SEEN = 0.7;
let _doorFc: FrameContext | null = null;
let _doorAt = 0;
type DoorRes = { shown: (id: string) => boolean; light: (id: string) => number; grey: (id: string) => number };
let _doorRes: DoorRes | null = null;
const ALL_DOORS: DoorRes = { shown: () => true, light: () => 1, grey: () => 0 };

/** Mapa de caselles: el punt (que ja es veu) és a la llum de debò, no només a la visió a les fosques? */
function litByLight(p: DarkPrep, x: number, y: number): boolean {
  const tf = _tf;
  if (!p.tile || !tf) return true;
  const c = Math.floor(x / TILE), r = Math.floor(y / TILE);
  if (c < 0 || r < 0 || c >= tf.cols || r >= tf.rows) return true;
  let i = r * tf.cols + c;
  if (tf.faceOf[i] >= 0 && y - r * TILE >= TILE / 2) i = tf.faceOf[i];
  return tf.D[i] < 0.5 || !!tf.Vt[i];
}

function doorState(fc: FrameContext, doors: readonly Door[]): DoorRes {
  if (_doorFc === fc && _doorRes) return _doorRes;
  _doorFc = fc;
  const p = prepSoFar(fc);
  if (!p.dark.length) { _doorLv.clear(); _doorGv.clear(); _doorRes = ALL_DOORS; return ALL_DOORS; }
  const now = performance.now();
  // Pas de l'animació: el temps real des de l'últim fotograma, però com a molt 50 ms (després d'una
  // estona quieta, el primer canvi també ha de fondre's).
  const k = 1 - Math.exp(-Math.min(50, Math.max(1, now - _doorAt)) / FADE_TAU);
  _doorAt = now;
  const shown = new Set<string>(), light = new Map<string, number>(), grey = new Map<string, number>();
  let anim = false;
  // A cada banda de la porta, a un quart de casella del tram (dins de la casella de la porta).
  const q = (fc.rGridSize.current > 0 ? fc.rGridSize.current : 48) / 4;
  for (const d of doors) {
    const dx = d.b.x - d.a.x, dy = d.b.y - d.a.y, len = Math.hypot(dx, dy);
    if (len < 1e-6) { shown.add(d.id); light.set(d.id, 1); continue; }
    const mx = (d.a.x + d.b.x) / 2, my = (d.a.y + d.b.y) / 2, nx = -dy / len * q, ny = dx / len * q;
    const side = [{ x: mx + nx, y: my + ny }, { x: mx - nx, y: my - ny }];
    const lit = side.map(pt => !hiddenAt(p, pt.x, pt.y));
    const tgt = lit[0] || lit[1] ? 1 : 0;
    // Porta que no s'havia vist mai en aquest fotograma (partida carregada, jugador que entra): directa.
    const lv0 = _doorLv.get(d.id) ?? tgt;
    let lv = lv0 + (tgt - lv0) * k;
    if (Math.abs(lv - tgt) < 0.004) lv = tgt; else anim = true;
    _doorLv.set(d.id, lv);
    let seen = false;
    for (let s = 0; s < 2; s++) {
      const key = `d:${d.id}|${s}`;
      if (lit[s] && lv >= DOOR_SEEN) _seen.set(key, side[s]);
      if (_seen.has(key)) seen = true;
    }
    // Visió a les fosques: en gris i amb la mateixa penombra que el terreny (`DV_TILE`).
    const gt = tgt && !side.some((pt, s) => lit[s] && litByLight(p, pt.x, pt.y)) ? 1 : 0;
    const gv0 = _doorGv.get(d.id) ?? gt;
    let gv = gv0 + (gt - gv0) * k;
    if (Math.abs(gv - gt) < 0.004) gv = gt; else anim = true;
    _doorGv.set(d.id, gv);
    const b = Math.max(lv, seen ? MEM_DIM : 0) * (1 - gv * DV_TILE);
    if (b > 0.004) { shown.add(d.id); light.set(d.id, b); if (gv > 0.004) grey.set(d.id, gv); }
  }
  for (const id of _doorLv.keys()) if (!doors.some(d => d.id === id)) { _doorLv.delete(id); _doorGv.delete(id); }
  if (anim) wake();
  _doorRes = { shown: id => shown.has(id), light: id => light.get(id) ?? 0, grey: id => grey.get(id) ?? 0 };
  return _doorRes;
}

/**
 * Peces del mapa de caselles que sobresurten d'una sala (`TileLive.hide`): s'amaguen mentre el seu punt
 * de dins de la sala (`x, y`) és a la foscor i encara no s'ha descobert. Un cop il·luminat, queda
 * descobert (com les portes). Abans de `renderRooms` fa servir el càlcul del fotograma anterior.
 */
export function itemsHidden(fc: FrameContext): (x: number, y: number) => boolean {
  const p = prepSoFar(fc);
  if (!p.dark.length) return () => false;
  return (x, y) => {
    const key = `i:${x},${y}`;
    if (_seen.has(key)) return false;
    if (hiddenAt(p, x, y)) return true;
    _seen.set(key, { x, y });
    return false;
  };
}

/**
 * Sales detectades. Al jugador: foscor opaca a les sales fosques no revelades (fade suau
 * en revelar). Al DM: overlay semitransparent (per veure-hi a través) + contorn + nom +
 * ull en passar-hi per sobre. Les sales normals (no fosques) només es marquen al DM.
 * Es dibuixa dins de la transformació de mapa (ctx ja translladat/escalat).
 */
export function renderRooms(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  _darkFrame++;   // també quan no hi ha sales: l'esvaïment no pot partir d'una capa vella
  const rRooms = fc.rRooms; if (!rRooms) return;
  const rooms = rRooms.current;
  if (!rooms || rooms.length === 0) return;
  const { isDM, sc, ox, oy } = fc;
  const hovId = fc.rHoveredRoomId?.current ?? null;
  const fnow = performance.now();

  // Marge (coords de mapa) per al culling i el rectangle de compòsit: la foscor ja no surt
  // del polígon (veure `fillDarkness`), però l'antialiàsing de la vora sí que toca un píxel.
  const seamW = Math.max(2, 2.5 / sc);

  // Rectangle visible en coords de mapa: tot el que hi queda fora no pot pintar ni un
  // píxel, però amb desenes de sales el cost de traçar-les totes (fill + stroke, i els
  // contorns/etiquetes del DM) es pagava igualment a cada frame. Es cullen només per a
  // PINTAR: la llista sencera (`fills`) segueix alimentant la memòria d'explorat, perquè
  // una sala que s'explora fora de pantalla ha de quedar memoritzada igualment.
  const vpad = seamW + 2;
  const vx0 = -ox / sc - vpad, vy0 = -oy / sc - vpad;
  const vx1 = (ctx.canvas.width - ox) / sc + vpad, vy1 = (ctx.canvas.height - oy) / sc + vpad;
  const onScreen = (room: Room): boolean => {
    const b = room.bbox;
    return !(b.right < vx0 || b.left > vx1 || b.bottom < vy0 || b.top > vy1);
  };

  // 1) Animació de revelat, llums i polígons de visió (`prepareDarkness`: els tokens ja l'han pogut
  //    demanar abans, per saber si són a la foscor) i, aquí, la part que es pinta a la pantalla.
  const prep = prepareDarkness(fc);
  const { fills, lights, lw, polys, anyRecomputed, fog } = prep;
  const animOut = prep.anim;
  const visFills = fills.filter(f => onScreen(f.room));

  // 2) Capa de foscor amb la llum dels tokens de jugador retallada (línia de visió).
  if (fills.length > 0 && prep.tile) drawTileFog(ctx);
  else if (fills.length > 0) {
    const walls = lw?.walls ?? [];
    if (lights.length === 0) {
      // Sense fonts de llum: pintar la foscor directament (com sempre).
      ctx.save();
      fillDarkness(ctx, visFills);
      fillFog(ctx, fog, sc);
      ctx.restore();
    } else {
      // Amb llums: la foscor es pinta en una capa fora de pantalla, s'hi esborren les
      // zones il·luminades (destination-out) i es composita el resultat sobre el mapa.
      const main = ctx.canvas;
      const prevIdx = _darkIdx;
      _darkIdx ^= 1;
      const off = _darkBuf[_darkIdx] ?? (_darkBuf[_darkIdx] = document.createElement('canvas'));
      if (off.width !== main.width || off.height !== main.height) { off.width = main.width; off.height = main.height; }
      const camNow = (() => { const t = ctx.getTransform(); return `${main.width}x${main.height}|${t.a.toFixed(5)},${t.e.toFixed(2)},${t.f.toFixed(2)}`; })();
      _darkCam[_darkIdx] = camNow;
      _darkFrameOf[_darkIdx] = _darkFrame;
      const octx = off.getContext('2d')!;
      octx.setTransform(1, 0, 0, 1, 0, 0);
      octx.clearRect(0, 0, off.width, off.height);
      octx.setTransform(ctx.getTransform());
      fillDarkness(octx, visFills);
      fillFog(octx, fog, sc);
      const wallsSig = lw!.sig;
      // Visió a les fosques a la pantalla de jugador: llenç d'on hi veu en gris.
      let dvctx: CanvasRenderingContext2D | null = null;
      if (!isDM && lights.some(l => l.dv)) {
        if (!_dvCanvas) _dvCanvas = document.createElement('canvas');
        if (_dvCanvas.width !== main.width || _dvCanvas.height !== main.height) { _dvCanvas.width = main.width; _dvCanvas.height = main.height; }
        dvctx = _dvCanvas.getContext('2d')!;
        dvctx.setTransform(1, 0, 0, 1, 0, 0);
        dvctx.globalCompositeOperation = 'source-over';
        dvctx.clearRect(0, 0, main.width, main.height);
      }
      // Esborra la llum actual del tot: unió de la sala pròpia + vessament per portes.
      const carved = carveLights(octx, polys, wallsSig, rooms, fnow, dvctx);
      if (carved) {
        // Qualitat adaptativa: veure `LIGHT_LEVELS`.
        const dt = fnow - _lastMotionAt;
        if (dt < 100) {
          _frameEma = _frameEma * 0.85 + dt * 0.15;
          if (fnow - _levelChangedAt > 1200) {
            if (_frameEma > 30 && _lodLevel < LIGHT_LEVELS.length - 1) { _lodLevel++; _levelChangedAt = fnow; }
            else if (_frameEma < 18 && _lodLevel > 0) { _lodLevel--; _levelChangedAt = fnow; }
          }
        }
        _lastMotionAt = fnow;
      }
      // Parets que es veuen ara (el terra del davant és a la llum).
      carveFog(octx, fog, polys, dvctx);

      // Rectangle de pantalla que cobreixen les sales fosques visibles. Fora d'aquí `off`
      // no té alpha (no s'hi ha pintat cap sala), o sigui que ni el compòsit de la foscor
      // ni el del terreny memoritzat hi poden canviar res: limitar-hi les passades de
      // pantalla completa estalvia reescalar el mapa sencer a cada frame quan la vista
      // no és tota fosca.
      let sbx0 = Infinity, sby0 = Infinity, sbx1 = -Infinity, sby1 = -Infinity;
      for (const f of visFills) {
        const b = f.room.bbox;
        sbx0 = Math.min(sbx0, ox + (b.left - seamW) * sc);
        sby0 = Math.min(sby0, oy + (b.top - seamW) * sc);
        sbx1 = Math.max(sbx1, ox + (b.right + seamW) * sc);
        sby1 = Math.max(sby1, oy + (b.bottom + seamW) * sc);
      }
      if (fog?.bbox) {
        sbx0 = Math.min(sbx0, ox + (fog.bbox.x0 - seamW) * sc);
        sby0 = Math.min(sby0, oy + (fog.bbox.y0 - seamW) * sc);
        sbx1 = Math.max(sbx1, ox + (fog.bbox.x1 + seamW) * sc);
        sby1 = Math.max(sby1, oy + (fog.bbox.y1 + seamW) * sc);
      }
      const dx0 = Math.max(0, Math.floor(sbx0)), dy0 = Math.max(0, Math.floor(sby0));
      const dw = Math.min(main.width, Math.ceil(sbx1)) - dx0;
      const dh = Math.min(main.height, Math.ceil(sby1)) - dy0;
      const hasDark = (visFills.length > 0 || !!fog?.bbox) && dw > 0 && dh > 0;

      // ── Terra explorat (memòria estil AoE) ──────────────────────────────────────
      // A les zones ja vistes però ARA fosques (no il·luminades) es mostra el mapa de fons
      // ATENUAT: saps el terreny, però els tokens (dibuixats sota la foscor opaca) queden
      // amagats. Regió = explorat ∩ fosc-no-il·luminat (= on `off` encara té alpha). Les
      // zones no explorades es queden negres; les il·luminades ara es veuen en viu.
      const media = fc.mediaEl;
      const mediaReady = !!media && ((media.tagName === 'IMG' && (media as HTMLImageElement).naturalWidth > 0) || (media.tagName === 'VIDEO' && (media as HTMLVideoElement).videoWidth > 0));
      let terr: HTMLCanvasElement | null = null;
      if (media && mediaReady && polys.length > 0) {
        // Acumula l'explorat NOMÉS dins de sales fosques (fills, TOTES, també les de fora
        // de pantalla: el que s'explora sense mirar-s'hi ha de quedar memoritzat igual) i
        // dins del radi. Si cap polígon de visió ha canviat, la màscara ja conté exactament
        // el mateix: saltar-ho estalvia un clip + fill per llum a cada frame quiet.
        // Amb límit de ritme (`EXPLORED_THROTTLE_MS`): mentre un token es mou, el polígon
        // canvia a cada frame i cada acumulació invalida la memòria cau del terra explorat.
        if (anyRecomputed || _exploredDirty) { _exploredPending = true; _exploredDirty = false; }
        if (_exploredPending) {
          if (fnow - _exploredLastAcc >= EXPLORED_THROTTLE_MS) {
            _exploredPending = false; _exploredLastAcc = fnow;
            accumulateExplored(polys, fills.map(f => f.room), fc.mw, fc.mh, fog);
          } else wake();   // l'última acumulació ha de fer-se encara que el token s'aturi
        }
        // Totes les passades següents es limiten al rectangle de les sales fosques
        // visibles: el terreny memoritzat només es veu on `off` té alpha.
        if (hasDark) {
          const ex = ensureExplored(fc.mw, fc.mh);
          if (!_memTerrain) _memTerrain = document.createElement('canvas');
          terr = _memTerrain;
          // «mapa ∩ explorat» (ja atenuat a `MEM_DIM`), en coordenades de mapa: no depèn de la
          // càmera, només del mapa i de la màscara d'explorat. Es refà quan canvien (un vídeo,
          // com a molt cada `VIDEO_TERRAIN_MS`).
          const ts = Math.min(1, TERRAIN_MAX / Math.max(fc.mw, fc.mh, 1));
          const tw = Math.max(1, Math.round(fc.mw * ts)), th = Math.max(1, Math.round(fc.mh * ts));
          const tsig = `${tw}x${th}|${_exploredVer}|${(media as HTMLImageElement).currentSrc ?? ''}`;
          const isVideo = media.tagName === 'VIDEO';
          if (_memTerrainMedia !== media || _memTerrainSig !== tsig || (isVideo && fnow - _memTerrainAt >= VIDEO_TERRAIN_MS)) {
            if (terr.width !== tw || terr.height !== th) { terr.width = tw; terr.height = th; }
            const tctx = terr.getContext('2d')!;
            tctx.setTransform(1, 0, 0, 1, 0, 0);
            tctx.globalCompositeOperation = 'source-over';
            tctx.clearRect(0, 0, tw, th);
            // 1) el terreny (mapa de fons), atenuat
            tctx.globalAlpha = MEM_DIM;
            tctx.drawImage(media, 0, 0, tw, th);
            tctx.globalAlpha = 1;
            // 2) retallat a les zones explorades
            tctx.globalCompositeOperation = 'destination-in';
            tctx.drawImage(ex.canvas, 0, 0, tw, th);
            tctx.globalCompositeOperation = 'source-over';
            _memTerrainSig = tsig; _memTerrainMedia = media; _memTerrainAt = fnow;
          }
        }
      }

      if (hasDark && terr && !isDM) {
        // Pantalla de jugador: la foscor és opaca (alfa 1) allà on no hi ha llum, així que el
        // terreny memoritzat es pot pintar DINS de la capa de foscor amb `source-atop` (només
        // hi cau on `off` té alfa) i tot va a la pantalla en un sol blit. Abans eren tres
        // blits de pantalla (còpia, `destination-in`, compòsit). Només la vora suau de la
        // llum i les sales que s'estan revelant (alfa < 1) difereixen, i per poc.
        octx.save();
        octx.globalCompositeOperation = 'source-atop';
        octx.drawImage(terr, 0, 0, terr.width, terr.height, 0, 0, fc.mw, fc.mh);   // `octx` ja porta la transformació de mapa
        octx.restore();
      }
      if (hasDark) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const prev = _darkBuf[prevIdx];
        if (isDM || !prev || _darkCam[prevIdx] !== camNow || _darkFrameOf[prevIdx] !== _darkFrame - 1) {
          // DM, primer fotograma, càmera que s'ha mogut o capa d'abans que no és la del fotograma
          // anterior (n'hi ha hagut sense llums o sense foscor): la capa d'ara, tal qual.
          _emaActive = false;
          ctx.drawImage(off, dx0, dy0, dw, dh, dx0, dy0, dw, dh);
        } else {
          // Ha canviat res del que es veu? Llums (polígons, rasteritzat), parets descobertes, foscor
          // de les sales (revelat a mitges) o memòria d'explorat.
          const sig = `${fills.map(f => `${f.room.id}:${Math.round(f.alpha * 100)}`).join(',')}|${fog?.ver ?? ''}|${_exploredVer}`;
          const changed = anyRecomputed || carved || sig !== _emaSig;
          _emaSig = sig;
          if (changed) {
            if (!_emaActive) {
              // Comença des del que es veia al fotograma anterior.
              if (!_emaCanvas) _emaCanvas = document.createElement('canvas');
              if (_emaCanvas.width !== main.width || _emaCanvas.height !== main.height) { _emaCanvas.width = main.width; _emaCanvas.height = main.height; }
              const e = _emaCanvas.getContext('2d')!;
              e.setTransform(1, 0, 0, 1, 0, 0);
              e.globalAlpha = 1;
              e.globalCompositeOperation = 'copy';
              e.drawImage(prev, 0, 0);
              e.globalCompositeOperation = 'source-over';
              _emaActive = true; _emaAt = fnow;
            }
            _emaUntil = fnow + FADE_MS;
          }
          if (_emaActive && _emaCanvas) {
            // ema = ema·(1−k) + ara·k (alfa premultiplicat: `destination-in` escala, `lighter` suma).
            const k = 1 - Math.exp(-Math.max(1, fnow - _emaAt) / FADE_TAU);
            _emaAt = fnow;
            const e = _emaCanvas.getContext('2d')!;
            e.setTransform(1, 0, 0, 1, 0, 0);
            e.globalAlpha = 1;
            e.globalCompositeOperation = 'destination-in';
            e.fillStyle = `rgba(0,0,0,${1 - k})`;
            e.fillRect(0, 0, main.width, main.height);
            e.globalCompositeOperation = 'lighter';
            e.globalAlpha = k;
            e.drawImage(off, 0, 0);
            e.globalAlpha = 1;
            e.globalCompositeOperation = 'source-over';
            ctx.drawImage(_emaCanvas, 0, 0);
            if (fnow < _emaUntil) wake(); else _emaActive = false;
          } else ctx.drawImage(off, dx0, dy0, dw, dh, dx0, dy0, dw, dh);
        }
        ctx.restore();
      } else _emaActive = false;
      if (hasDark && dvctx && _dvCanvas) {
        // On només hi veu amb visió a les fosques (dins de sales fosques, fora de la llum): en gris.
        // La màscara es retalla a les sales fosques visibles i es tenyeix de gris; amb
        // `saturation`, el gris pren la tonalitat i la lluminositat del que hi ha a sota.
        dvctx.save();
        dvctx.setTransform(ctx.getTransform());
        dvctx.globalCompositeOperation = 'destination-in';
        dvctx.beginPath();
        for (const f of visFills) { if (f.alpha < 0.5) continue; f.room.points.forEach((pt, i) => i === 0 ? dvctx!.moveTo(pt.x, pt.y) : dvctx!.lineTo(pt.x, pt.y)); dvctx.closePath(); }
        // Les parets tapades també (els rectangles van en el mateix sentit que les sales: s'hi sumen).
        for (const g of fog?.groups ?? []) { if (g.alpha < 0.5) continue; for (let k = 0; k < g.runs.length; k += 4) dvctx.rect(g.runs[k], g.runs[k + 1], g.runs[k + 2], g.runs[k + 3]); }
        dvctx.fillStyle = '#fff'; dvctx.fill();
        dvctx.setTransform(1, 0, 0, 1, 0, 0);
        dvctx.globalCompositeOperation = 'source-in';
        dvctx.fillStyle = '#808080';
        dvctx.fillRect(dx0, dy0, dw, dh);
        dvctx.restore();
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = 'saturation';
        ctx.drawImage(_dvCanvas, dx0, dy0, dw, dh, dx0, dy0, dw, dh);
        ctx.restore();
      }
      if (hasDark && terr && isDM) {
        // DM: la foscor és semitransparent, així que cal respectar-ne l'alfa: còpia del terreny,
        // retall amb `off` (fosc-no-il·luminat) i compòsit a sobre.
        if (!_memCanvas) _memCanvas = document.createElement('canvas');
        const mem = _memCanvas;
        if (mem.width !== main.width || mem.height !== main.height) { mem.width = main.width; mem.height = main.height; }
        const mctx = mem.getContext('2d')!;
        mctx.save();
        mctx.setTransform(1, 0, 0, 1, 0, 0);
        mctx.beginPath(); mctx.rect(dx0, dy0, dw, dh); mctx.clip();
        mctx.globalCompositeOperation = 'source-over';
        mctx.clearRect(dx0, dy0, dw, dh);
        mctx.setTransform(ctx.getTransform());
        mctx.drawImage(terr, 0, 0, terr.width, terr.height, 0, 0, fc.mw, fc.mh);
        mctx.setTransform(1, 0, 0, 1, 0, 0);
        mctx.globalCompositeOperation = 'destination-in';
        mctx.drawImage(off, dx0, dy0, dw, dh, dx0, dy0, dw, dh);
        mctx.restore();
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(mem, dx0, dy0, dw, dh, dx0, dy0, dw, dh);
        ctx.restore();
      }

      // DEBUG (tecla L): parets efectives (magenta) + polígon de visió (cian) + radi (groc).
      if (_lightDebug) {
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(255,0,255,0.95)'; ctx.lineWidth = Math.max(2 / sc, 4 / sc);
        ctx.beginPath();
        for (const w of walls) { ctx.moveTo(w.a.x, w.a.y); ctx.lineTo(w.b.x, w.b.y); }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(0,255,255,0.9)'; ctx.lineWidth = 1.5 / sc; ctx.setLineDash([6 / sc, 4 / sc]);
        for (const { poly } of polys) {
          ctx.beginPath();
          poly.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
          ctx.closePath(); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255,255,0,0.5)'; ctx.lineWidth = 1.5 / sc;
        for (const { li } of polys) { ctx.beginPath(); ctx.arc(li.x, li.y, li.r, 0, Math.PI * 2); ctx.stroke(); }
        ctx.restore();
      }
    }
  }

  if (!isDM) return;

  // 3) DM: contorns i noms per sobre de la foscor (només les sales visibles).
  // Jugant, les sales normals no porten contorn ni nom (són línies de preparar i molesten a la
  // taula); les fosques sí, perquè el DM sàpiga quines són (es revelen amb el clic dret, v6.22).
  const playing = fc.rDmMode?.current === 'jugar';
  for (const room of rooms) {
    if (!onScreen(room)) continue;
    if (playing && !room.dark && hovId !== room.id) continue;
    const tgt = room.dark && !room.revealed ? 1 : 0;
    const a = animOut[room.id] ?? tgt;
    const isHov = hovId === room.id;
    if (room.dark) {
      roomPath(ctx, room);
      ctx.strokeStyle = isHov ? 'rgba(255,255,255,0.85)' : `rgba(88,166,255,${0.55 + a * 0.25})`;
      ctx.lineWidth = (isHov ? 2.4 : 1.6) / sc; ctx.setLineDash([]);
      ctx.stroke();
    } else {
      roomPath(ctx, room);
      ctx.strokeStyle = isHov ? 'rgba(255,255,255,0.7)' : `${C.room}77`;
      ctx.lineWidth = (isHov ? 2 : 1.4) / sc;
      ctx.setLineDash([7 / sc, 5 / sc]); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = `${C.room}0d`; ctx.fill();
    }

    // Nom al centroide (abans, en hover, un ull que convidava a clicar: ja no es revela amb un clic).
    const { cx, cy } = room.bbox;
    {
      ctx.font = `600 ${12 / sc}px system-ui`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = room.dark ? (room.revealed ? 'rgba(255,255,255,0.4)' : 'rgba(180,205,255,0.7)') : `${C.room}cc`;
      const label = room.dark ? (room.revealed ? `${room.name} · obert` : `${room.name} · fosc`) : room.name;
      ctx.fillText(label, cx, cy);
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    }
  }
}

// Marca de porta (només DM): rectangle de traç gruixut muntat sobre la paret, amb el
// MATEIX daurat que les parets. Oberta → buit per dins (el forat de la paret es veu a
// dins del rectangle); tancada → l'interior es pinta ple. En hover (mode selecció) es
// ressalta com un botó (traç més brillant i gruixut + halo), perquè es vegi que és
// clicable. Es dibuixa dins la transformació de mapa; `alpha` permet fer-la de preview.
function drawDoorMark(ctx: CanvasRenderingContext2D, d: { a: { x: number; y: number }; b: { x: number; y: number } }, sc: number, alpha: number, open: boolean, hovered = false): void {
  const dx = d.b.x - d.a.x, dy = d.b.y - d.a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const nx = -dy / len, ny = dx / len;
  const h = 7 / sc;  // semi-gruix del rectangle (perpendicular a la paret)
  ctx.save();
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(d.a.x + nx * h, d.a.y + ny * h);
  ctx.lineTo(d.b.x + nx * h, d.b.y + ny * h);
  ctx.lineTo(d.b.x - nx * h, d.b.y - ny * h);
  ctx.lineTo(d.a.x - nx * h, d.a.y - ny * h);
  ctx.closePath();
  if (hovered) {
    // Halo exterior (reactiu de cursor, com un botó web)
    ctx.strokeStyle = 'rgba(255,220,90,0.35)';
    ctx.lineWidth = 9 / sc;
    ctx.stroke();
  }
  if (!open) {
    ctx.fillStyle = hovered ? 'rgba(240,190,50,0.72)' : `rgba(214,160,23,${0.55 * alpha})`;
    ctx.fill();
  }
  ctx.strokeStyle = hovered ? 'rgba(255,224,102,1)' : `rgba(214,160,23,${0.9 * alpha})`;
  ctx.lineWidth = (hovered ? 4 : 3) / sc;
  ctx.stroke();
  ctx.restore();
}

/**
 * Parets dibuixades pel DM (no es mostren al jugador). Dins de la transformació de mapa.
 * El traç sòlid usa les parets EFECTIVES (amb el forat de cada porta retallat) i cada
 * porta es dibuixa amb la seva marca (rectangle groc buit; tancada → farciment tènue).
 */
// Tancaments dels forats, recalculats només quan canvien les parets o la graella.
// Amb mapa de caselles no n'hi ha: les seves sales es detecten pel seu camí (`tileRoomFaces`).
let _gapsCache: { walls: Wall[]; gs: number; skip: Point | null; gaps: Wall[] } | null = null;
function gapsOf(walls: Wall[], gs: number, skip: Point | null): Wall[] {
  if (!_gapsCache || _gapsCache.walls !== walls || _gapsCache.gs !== gs || _gapsCache.skip !== skip) {
    _gapsCache = { walls, gs, skip, gaps: walls.some(w => w.tile) ? [] : gapClosures(walls, gs, skip) };
  }
  return _gapsCache.gaps;
}

export function renderWalls(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  const rWalls = fc.rWalls; if (!rWalls) return;
  // El traç daurat de les parets i els punts dels vèrtexs són d'editar: només surten amb l'eina
  // Parets (o col·locant una porta, que s'enganxa a una paret). Amb qualsevol altra eina, el DM
  // només veu les marques de les portes, que sí que fan falta per obrir-les i tancar-les jugant.
  // Les parets que genera el mapa de caselles ja es veuen (són les peces de paret pintades).
  const showTile = fc.rDrawTool?.current === 'wall';
  const editing = showTile || !!fc.rDoorPlacement?.current;
  const allWalls = editing ? rWalls.current?.filter(w => showTile || !w.tile) : [];
  if (!allWalls || allWalls.length === 0) {
    const doors = fc.rDoors?.current ?? [];
    const hovDoor = fc.rHoveredDoorId?.current ?? null;
    if (!editing) {
      for (const d of doors) {
        if (d.id.startsWith('td_') && d.id !== hovDoor) continue;
        drawDoorMark(ctx, d, fc.sc, 1, d.open !== false, d.id === hovDoor);
      }
      return;
    }
    const hd = fc.rHoveredDoorId?.current;
    const d = hd ? fc.rDoors?.current.find(x => x.id === hd) : null;
    if (d) drawDoorMark(ctx, d, fc.sc, 1, d.open !== false, true);
    return;
  }
  const doors = fc.rDoors?.current ?? [];
  const walls = effectiveWalls(allWalls, doors);
  const { sc } = fc;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(214,160,23,0.85)';
  ctx.lineWidth = Math.max(1.5 / sc, 3 / sc);
  ctx.beginPath();
  for (const w of walls) { ctx.moveTo(w.a.x, w.a.y); ctx.lineTo(w.b.x, w.b.y); }
  ctx.stroke();
  // Forats que tanquen sala (`gapClosures`): amb punts, perquè el DM vegi on acaba la sala.
  const gaps = gapsOf(rWalls.current, fc.rGridSize.current, fc.rWallPenLast?.current ?? null);
  if (gaps.length) {
    ctx.save();
    ctx.setLineDash([0, 9 / sc]);
    ctx.lineWidth = 5 / sc;
    ctx.strokeStyle = 'rgba(255,220,90,0.95)';
    ctx.beginPath();
    for (const w of gaps) { ctx.moveTo(w.a.x, w.a.y); ctx.lineTo(w.b.x, w.b.y); }
    ctx.stroke();
    ctx.restore();
  }
  // Vèrtexs (de les parets originals: els extrems de porta no són vèrtexs editables).
  // Amb l'eina Parets i sense cap cadena en curs es pinten més grossos: són nanses que
  // es poden agafar i moure, i si no es veuen ningú no ho endevina.
  const editable = fc.rDrawTool?.current === 'wall' && !fc.rWallPenLast?.current;
  ctx.fillStyle = 'rgba(255,220,90,0.95)';
  const r = (editable ? 4.5 : 3) / sc;
  for (const w of allWalls) {
    ctx.beginPath(); ctx.arc(w.a.x, w.a.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w.b.x, w.b.y, r, 0, Math.PI * 2); ctx.fill();
  }
  // Nansa del vèrtex sota el cursor (o del que s'està movent).
  const hovV = fc.rWallVertexHover?.current ?? null;
  if (editable && hovV) {
    const dragging = !!fc.rWallVertexDrag?.current;
    ctx.beginPath(); ctx.arc(hovV.x, hovV.y, 8 / sc, 0, Math.PI * 2);
    ctx.fillStyle = dragging ? 'rgba(255,235,150,0.95)' : 'rgba(255,235,150,0.75)';
    ctx.fill();
    ctx.beginPath(); ctx.arc(hovV.x, hovV.y, 11 / sc, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2 / sc;
    ctx.stroke();
  }
  ctx.restore();
  const hovDoor = fc.rHoveredDoorId?.current ?? null;
  for (const d of doors) {
    // Les portes del mapa de caselles ja tenen el seu sprite: la marca només en passar-hi.
    if (!showTile && d.id.startsWith('td_') && d.id !== hovDoor) continue;
    drawDoorMark(ctx, d, sc, 1, d.open !== false, d.id === hovDoor);
  }
}

/**
 * Mode de col·locació de porta (s'activa sol en tancar una sala): previsualització de la
 * porta imantada a la paret sota el cursor + rètol d'ajuda. Espai de pantalla (després de
 * ctx.restore()), com renderWallDraft.
 */
export function renderDoorDraft(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  const placement = fc.rDoorPlacement?.current;
  if (!placement) return;
  const prev = fc.rDoorPreview?.current ?? null;
  if (!prev) return;
  const { sc, ox, oy } = fc;
  const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 240);
  const hasAnchor = !!placement.anchor;
  const len = Math.hypot(prev.b.x - prev.a.x, prev.b.y - prev.a.y);

  ctx.save();
  ctx.translate(ox, oy); ctx.scale(sc, sc);
  if (hasAnchor && len > 1e-3) {
    // Segon pas: previsualització del segment de porta (interior pintat = tancada).
    drawDoorMark(ctx, prev, sc, pulse, false);
  } else {
    // Primer pas: marca del punt d'inici imantat a la paret.
    ctx.fillStyle = `rgba(255,220,90,${0.85 * pulse})`;
    ctx.beginPath(); ctx.arc(prev.a.x, prev.a.y, 5 / sc, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(214,160,23,0.9)'; ctx.lineWidth = 2 / sc;
    ctx.beginPath(); ctx.arc(prev.a.x, prev.a.y, 10 / sc, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();

  const mx = ox + ((prev.a.x + prev.b.x) / 2) * sc;
  const my = oy + ((prev.a.y + prev.b.y) / 2) * sc;
  ctx.save();
  ctx.font = 'bold 12px system-ui';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const gs = fc.rGridSize.current > 0 ? fc.rGridSize.current : 70;
  const ft = Math.round((len / gs) * 5);
  const text = hasAnchor
    ? `🚪 Porta ${ft} ft · Clic: fixa el final · Maj+clic: una altra · Esc: desfés l'inici`
    : `🚪 Clic: marca l'inici de la porta · Esc: ometre`;
  const tw = ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(10,13,18,0.85)';
  ctx.fillRect(mx - tw / 2 - 8, my - 36, tw + 16, 20);
  ctx.strokeStyle = 'rgba(63,185,80,0.55)'; ctx.lineWidth = 1;
  ctx.strokeRect(mx - tw / 2 - 8, my - 36, tw + 16, 20);
  ctx.fillStyle = '#7ee787';
  ctx.fillText(text, mx, my - 26);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.restore();
}

/**
 * Punts de llum (torxes/llànties) — NOMÉS al DM. Un solet groc de mida < mitja casella
 * amb un anell tènue que mostra el radi que il·lumina. El jugador no veu el marcador (només
 * la zona il·luminada, gestionada a renderRooms). La llum seleccionada es ressalta.
 * Es dibuixa dins la transformació de mapa (ctx ja translladat/escalat).
 */
export function renderLightSources(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  const rLights = fc.rLights; if (!rLights) return;
  const lights = rLights.current;
  if (!lights || lights.length === 0) return;
  const { sc } = fc;
  const gs = fc.rGridSize.current > 0 ? fc.rGridSize.current : 70;
  const selId = fc.rLightSelected?.current ?? null;
  const rad = gs * 0.22;            // mida del solet: menys de mitja casella
  const ray = gs * 0.34;            // llargada dels raigs
  // L'anell del radi és d'editar: jugant no surt (només el solet, per saber on és la llum).
  const showRadius = fc.rDmMode?.current !== 'jugar';
  for (const ls of lights) {
    const sel = ls.id === selId;
    // Anell tènue del radi d'il·luminació (referència pel DM).
    if (showRadius) {
      ctx.save();
      ctx.setLineDash([6 / sc, 5 / sc]);
      ctx.strokeStyle = sel ? 'rgba(255,210,80,0.55)' : 'rgba(255,210,80,0.28)';
      ctx.lineWidth = 1.4 / sc;
      ctx.beginPath(); ctx.arc(ls.x, ls.y, Math.max(1, ls.radiusFt / 5) * gs, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // Raigs del sol.
    ctx.save();
    ctx.strokeStyle = sel ? '#ffe066' : 'rgba(255,200,50,0.95)';
    ctx.lineWidth = 2 / sc; ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const c = Math.cos(ang), s = Math.sin(ang);
      ctx.beginPath();
      ctx.moveTo(ls.x + c * rad * 1.15, ls.y + s * rad * 1.15);
      ctx.lineTo(ls.x + c * ray, ls.y + s * ray);
      ctx.stroke();
    }
    // Disc central.
    const g = ctx.createRadialGradient(ls.x, ls.y, 0, ls.x, ls.y, rad);
    g.addColorStop(0, '#fff4c0'); g.addColorStop(0.6, '#ffd24a'); g.addColorStop(1, '#f2a900');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(ls.x, ls.y, rad, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = sel ? '#ffffff' : 'rgba(180,120,0,0.9)';
    ctx.lineWidth = (sel ? 2.2 : 1.4) / sc;
    ctx.beginPath(); ctx.arc(ls.x, ls.y, rad, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
}

/**
 * Paret en curs (eina "Parets") en espai de pantalla: línia elàstica de l'últim vèrtex al
 * cursor, distància en peus i anell d'imant quan el cursor s'enganxa a un vèrtex existent
 * (tancament). Es crida després de ctx.restore() (com la regla de mesura).
 */
export function renderWallDraft(ctx: CanvasRenderingContext2D, fc: FrameContext): void {
  if (fc.rDrawTool?.current !== 'wall') return;
  const last = fc.rWallPenLast?.current ?? null;
  const cur = fc.rWallCursor?.current ?? null;
  const { sc, ox, oy, rGridSize } = fc;
  ctx.save();
  if (cur) {
    const cx = ox + cur.x * sc, cy = oy + cur.y * sc;
    if (last) {
      const lx = ox + last.x * sc, ly = oy + last.y * sc;
      ctx.strokeStyle = 'rgba(255,210,0,0.7)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.setLineDash([8, 5]);
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(cx, cy); ctx.stroke();
      ctx.setLineDash([]);
      const gs = rGridSize.current > 0 ? rGridSize.current : 70;
      const ft = Math.round((Math.hypot(cur.x - last.x, cur.y - last.y) / gs) * 5);
      const mx = (lx + cx) / 2, my = (ly + cy) / 2;
      ctx.font = 'bold 12px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const text = `${ft}ft`; const tw = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(10,13,18,0.82)'; ctx.fillRect(mx - tw / 2 - 6, my - 19, tw + 12, 16);
      ctx.fillStyle = '#ffd200'; ctx.fillText(text, mx, my - 11);
      ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    }
    // Punt del cursor / anell d'imant de tancament
    ctx.fillStyle = cur.onVertex ? '#3fb950' : 'rgba(255,220,60,0.95)';
    ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
    if (cur.onVertex) {
      ctx.strokeStyle = 'rgba(63,185,80,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx, cy, 10, 0, Math.PI * 2); ctx.stroke();
    }
  }
  if (last) {
    const lx = ox + last.x * sc, ly = oy + last.y * sc;
    ctx.fillStyle = 'rgba(255,210,0,0.95)';
    ctx.beginPath(); ctx.arc(lx, ly, 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
