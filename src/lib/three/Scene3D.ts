/**
 * Mode 3D: l'escena. Un `WebGLRenderer` en un <canvas> propi, darrere del canvas 2D (que continua
 * rebent el ratolí i on es pinten els noms). No té estat de joc: cada fotograma rep què ha de
 * pintar (rectangle de mapa visible, tokens ja resolts) des del `tick()` del DM o del bucle de
 * `PlayerView` — vegeu `bridge.ts`. Només es carrega al client (importació dinàmica).
 *
 * Terra: el fons del mapa (imatge o vídeo) com a pla texturat, i a sobre la capa 2D (zones,
 * màgies, graella, dibuix, foscor de les sales…) pintada en un canvas fora de pantalla en
 * coordenades de mapa i projectada des de dalt.
 *
 * Escenari 3D (`map3d`, un mapa del catàleg obert amb «Obrir escenari 3D»): el GLB ocupa el lloc
 * del pla del fons (la imatge cenital és el mateix escenari vist des de dalt, i el 2D la fa servir
 * de fons), les torxes de l'escenari són llums, i els tokens s'alcen a l'alçada del terra segons el
 * mapa d'alçades (`heightmap.ts`).
 *
 * Amb escenari, la capa 2D no va en un pla: s'injecta als materials de l'escenari (`mapShader`).
 * Les cares que miren amunt (terres, la tarima) la reben sencera, projectada des de dalt; la resta
 * (parets, columnes) només en prenen la **foscor**, mirant la capa un pam davant de la cara: així la
 * paret d'una sala no revelada és tan negra com el seu terra (la mateixa lògica de visibilitat que el
 * 2D, sense cap màscara nova). El tall de sostre és un pla de retall a `alçada + tallSostre`.
 */
import * as THREE from 'three';
import { Walls3D, type Body, type DoorView } from './walls3d';
import { Props3D, patchedGround } from './props3d';
import type { TileLive } from '@/lib/tilemap/render';
import { sheet, tilesReady } from '@/lib/sprites/pack';
import { wake } from '@/lib/render/wake';
import { CAM_CLEAR_M, VFOV_DEG, PITCH_MIN, PITCH_MAX, cameraFromRect, frameForGrid, mapToWorld, worldToMap, modelScaleFor, screenScaleAt, rayHitsToken, rayAxis, type Cam3D, type MapFrame } from './coords';
import { assetUrl, catalogNow, mapById, modelById, type Catalog, type CatalogMap, type Slot } from './catalog';
import { gameWeaponsFor, instantiateModel, loadGLB, type Quality } from './loader';
import { applyModelEnv, modelEnvMap } from './env';
import { decodeHeightmap, heightAt, type HeightMap } from './heightmap';
import { Token3D } from './Token3D';
import { Miniature, MINI_BASE_H } from './miniature';
import { diag3d, errText } from './diag';
import { Vfx, type Anchor, type GameLook } from './vfx';
import { GAME_FX_TYPES, gameSpellReady, hasSurface, preloadGameSpell, type SurfaceArea } from './bg3fx/spell';
import { FxWarmer } from './bg3fx/warm';
import { FxHdr } from './bg3fx/material';
import { fxPostProcess, withFxShake } from './bg3fx/player';
import { isWeaponKind, NO_WEAPON, spellLook, RANGED_WEAPONS, THROWN_WEAPONS, type WeaponKind } from './attackFx';
import { makeProjectile } from './weapons';
import { cruiseFor, frameCues, HUMAN_GAITS, locoRoute, locoStep, newLoco, routeLength, tokenAtPoint, type CueFrame, type CueToken, type GaitSpeeds, type Loco, type LocoRoute, type TokenSnap } from './events';
import { perf3d, perfOverlayDone, knobs } from './perf';
import { TokenHalo } from './halo';
import { StatusFx3D, statusTint, type Anchors } from './statusFx3d';
import { reducedMotion } from '@/lib/sprites/states';

export const VFOV = VFOV_DEG;
/** Destí que canvia de cop (m): per sobre del mínim el model hi camina en recte (`locoRoute`); per sobre del màxim, hi salta. */
const WALK_JUMP_MIN = 2, WALK_JUMP_MAX = 30;
/** Model tan enrere del punt que arrossega el DM (m) que l'atrapa més de pressa. */
const CATCH_UP_M = 4;

export interface TokenInput {
  key: string;
  /** Centre del token (px de mapa) i radi (px de mapa). */
  x: number; y: number; R: number;
  modelId: string | null;
  scale: number;
  /** Mida de 5e del token (`token3dSize`): si no és la del model, l'escala (`modelScaleFor`). */
  size?: string | null;
  color: string;
  image: string | null;
  /** Figureta de l'app Píxel (criatura coneguda): sense model, la miniatura de taula la porta dreta (v7.13). */
  sprite?: string | null;
  side: 'pl' | 'enemy' | 'ally';
  hp: number | null; hpMax: number | null;
  defeated: boolean;
  conditions: readonly string[];
  /** 0 = amagat (foscor, invisible per als jugadors…), 1 = sencer. */
  alpha: number;
  selected: boolean;
  activeTurn: boolean;
  /** Halos com al 2D (v6.69): resplendor del color (torn o ressaltar enemics, 0–1) i desfasament del pols. */
  glow: number; phase: number;
  /** Aro de color discontinu (invisible) i anell dels estats visible (al jugador, no als enemics invisibles). */
  invis: boolean; showStates: boolean;
  /** Recol·locat pel DM (salt, no camina): el model s'hi posa sense locomoció. */
  snap?: boolean;
  /** Últim cop del DM (`HpHit`): comptador, tipus i qui l'ha fet. */
  hitN?: number;
  /** Punts del cop o de la curació que ha demanat el DM (`HpHit.d`): només per al número (`hpFx3d.ts`). */
  hitD?: number;
  hitK?: 'melee' | 'ranged' | 'spell'; hitA?: string;
  /** Amb què (v6.45): arma o tipus de màgia (`HpHit.w`). */
  hitW?: string;
  /** Empès o estirat: llisca seguint el 2D, sense caminar. */
  forced?: boolean;
  /** Camí que voreja parets fins a (x, y), en px de mapa, quan el moviment en porta (`rMovePath`). */
  path?: readonly { x: number; y: number }[] | null;
}

export interface FrameInput {
  W: number; H: number;
  /** Rectangle de mapa que la vista 2D mostraria (centre i mida en px de mapa). */
  rect: { cx: number; cy: number; w: number; h: number };
  cam: Cam3D;
  mw: number; mh: number; gridSize: number;
  media: HTMLImageElement | HTMLVideoElement | null;
  tokens: TokenInput[];
  combat: boolean;
  activeKey: string | null;
  isDM: boolean;
  /** Escenari 3D del catàleg (null = el pla amb la imatge del mapa). */
  map3d?: string | null;
  /** Tall de sostre (m sobre el terra); null/undefined = sense tall. */
  cut?: number | null;
  /** Fonts de llum de l'app (Preparar): centre en px de mapa i radi en peus. */
  lights?: readonly { x: number; y: number; radiusFt: number }[];
  spells?: readonly SpellInput[];
  /** Màgies que poden sortir d'aquí a no res (la que el DM apunta, les del menú obert): es preparen abans (`bg3fx/warm.ts`). */
  soon?: readonly string[];
  /** Token que parla ara mateix (diàleg). */
  talkKey?: string | null;
  /** Gestos demanats des de fora (cinemàtica de boss: `emote_taunt`). */
  cues?: readonly { key: string; slot: Slot }[];
  /** Mapa de caselles amb relleu: parets i portes en 3D (`walls3d.ts`). */
  relief?: { live: TileLive; doors: DoorView } | null;
  /**
   * Cap on miren els models quiets a la pantalla del DM (`face3d` del STATE, radians del món; `null` = encara
   * camina). Només a la pantalla de jugador: sense això cada pantalla deixava cada model mirant cap on l'havia vist
   * caminar per últim cop, i el mateix token mirava de cara en una i d'esquena a l'altra.
   */
  faces?: Readonly<Record<string, number | null>> | null;
}

/** Una màgia activa (`rActiveSpells`): d'on surt i on va, en px de mapa. */
export interface SpellInput {
  id: string;
  x: number; y: number;
  /** Àrea o concentració (`cast_long`). */
  long: boolean;
  type?: string;
  to?: { x: number; y: number };
  color?: string;
  /** Es queda al mapa fins que el DM l'esborra (Greix, Son). */
  keep?: boolean;
  /** Radi de l'àrea, en peus. */
  areaFt?: number;
  /** Pantalla de jugador: comença i acaba en una sala fosca, no s'ha de veure. */
  dark?: boolean;
}

/** D'on surt una màgia: el token que la llança o, si neix lluny de cap, el punt del mapa (`pointCaster`). */
interface Caster {
  hand: Anchor; handL: Anchor; feet: Anchor; mouth: Anchor;
  facing: () => THREE.Vector3;
  obj: () => THREE.Object3D | null;
  rig?: string;
  /** Alçada respecte dels 1,8 m d'un humà. */
  k: number;
}

/** Una àrea del mapa que l'escena pinta amb la superfície del joc. */
interface Area { at: THREE.Vector3; radius?: number; on: boolean; shown: boolean }

/** Com a màxim tantes llums de l'escenari a la vegada (les més properes al centre de la vista). */
const MAX_MAP_LIGHTS = 8;

interface Entry {
  tok: Token3D;
  /** Halos de terra, els mateixos del 2D (`halo.ts`). */
  halo: TokenHalo;
  /** Partícules dels estats al model (`statusFx3d.ts`). */
  fx: StatusFx3D;
  modelId: string | null;
  loadingId: string | null;
  /** Locomoció pròpia del model (segueix la posició 2D; `events.ts`, locoStep). */
  loco: Loco | null;
  /** Camí que segueix ara (vorejant parets), fins que hi arriba o el destí canvia. */
  route: LocoRoute | null;
  heightM: number;
  scale: number;
  /** De què està feta la miniatura que porta ara (figureta, imatge, color), per refer-la si canvia. */
  miniSrc: string | null;
  input: TokenInput | null;
  /** Quan arriba l'última màgia que ha llançat (s, rellotge de `performance.now`). */
  lands: number;
  /** Alçada extra del model sobre la base (m, `FLY_SAME_HEIGHT`): voladors petits a l'alçada dels grans. */
  lift: number;
  /** Pantalla de jugador: l'últim `face3d` del DM que s'ha aplicat (undefined = cap encara) i si era quiet. */
  faced?: number;
  resting?: boolean;
}

const _head = new THREE.Vector3();

/**
 * Voladors que volen a la mateixa alçada siguin de la mida que siguin (v7.57): esquelet → centre del cos en vol (m, a
 * la mida natural del model, mesurat al clip idle), dalt del vol (m, per al clic i el nom) i la mida de referència. El
 * ratpenat (Tiny, ×0,5) volava a 0,42 m i el ratpenat gegant (Large, ×2) a 1,68 m: el petit es puja fins a l'alçada del
 * gran. Estirat o mort baixa a terra.
 */
const FLY_SAME_HEIGHT: Record<string, { hover: number; top: number; size: string }> = {
  BAT: { hover: 0.84, top: 1.3, size: 'Large' },
};
/** Alçada del cos d'un token per al clic, el nom i la vida: la del model (o la del vol) i el que l'hem pujat. */
const bodyH = (e: Entry): number => {
  const fly = e.tok.inst ? FLY_SAME_HEIGHT[e.tok.inst.model.rig] : undefined;
  return Math.max(e.heightM, fly?.top ?? 0) * e.scale + e.lift;
};


/** Alçada d'un token respecte dels 1,8 m d'un humà. */
const bodyK = (e: Entry) => Math.min(2.5, Math.max(0.5, ((e.tok.inst?.model.alcada || 1.6) * e.scale) / 1.8));

/** Distància (m) de la càmera fins on es simula la roba dels models (v6.78). */
const CLOTH_DIST = 25;

/** El que s'espera, com a molt, que una màgia estigui enllaçada abans de sortir (`FxWarmer.whenReady`). */
const WARM_WAIT_MS = 1500;

export class Scene3D {
  readonly canvas: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(VFOV, 1, 0.1, 2000);
  private sun: THREE.DirectionalLight;
  private ground = new THREE.Group();
  private bgMesh: THREE.Mesh;
  private ovMesh: THREE.Mesh;
  private shadowMesh: THREE.Mesh;
  private bgTex: THREE.Texture | null = null;
  private bgSrc = '';
  /** Imatge (i adreça) de la qual s'està fent el bitmap. */
  private bgWait: { img: HTMLImageElement; src: string } | null = null;
  /** Bitmap ja fet de l'adreça `src` (el terra es puja d'aquí, mai del `<img>`). */
  private bgBitmap: { img: HTMLImageElement; src: string; bmp: ImageBitmap } | null = null;
  /** Píxels de la imatge per casella amb què es va decidir el filtre (pixel art = sense interpolar). */
  private bgPixelArt = false;
  /** Mapa els objectes amb volum del qual s'han esborrat del fons (`patchedGround`). */
  private bgLive: TileLive | null = null;
  private bgEl: HTMLElement | null = null;
  private ovTex: THREE.CanvasTexture;
  private groundSig = '';
  private frame: MapFrame = frameForGrid(70);
  private entries = new Map<string, Entry>();
  /** Parets i portes del mapa de caselles. */
  private walls: Walls3D | null = null;
  private props: Props3D | null = null;
  private lastT = performance.now();
  private dtAvg = 0;
  private camDist = 10;
  private viewH = 1;
  private prevCue: CueFrame | null = null;
  /** Màgies actives: true = la pinta l'escena amb els efectes del joc; false = la dibuixa la capa 2D, a terra. */
  private spells3d = new Map<string, boolean>();
  /** Quan arriba cada màgia activa que ha llançat l'escena (ms, `performance.now`). */
  private landing = new Map<string, number>();
  private areas = new Map<string, Area>();
  /** Escenari 3D carregat (o carregant-se) i el seu mapa d'alçades. */
  private mapRoot: THREE.Object3D | null = null;
  private mapId: string | null = null;
  private mapLoading: string | null = null;
  private mapFailed: string | null = null;
  private hm: HeightMap | null = null;
  private mapLights: { light: THREE.PointLight; x: number; z: number }[] = [];
  private lightSig = '';
  /** Uniforms compartits pels materials de l'escenari (capa 2D i mida del mapa en metres). */
  private mapU = { uOv: { value: null as THREE.Texture | null }, uOvSize: { value: new THREE.Vector2(1, 1) } };
  /** Tall de sostre: es retalla el que queda per sobre (constant enorme = sense tall). */
  private cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
  private mapLlums: NonNullable<CatalogMap['llums']> = [];
  private target = new THREE.Vector3();
  /** Efectes dels atacs i de les màgies (v6.45). */
  private vfx = new Vfx(this.scene);
  private readonly _bg3fxCam = (this.scene.userData.bg3fxCamera = this.camera);   // cintes dels efectes del joc (bg3fx)
  /**
   * Efectes del joc en HDR (v6.95 ronda 2): només quan n'hi ha de visibles, l'escena es pinta en un target HalfFloat
   * amb profunditat, els efectes en un altre (color premultiplicat + transmitància) i es componen amb un sol
   * tonemapping (bg3fx/materials/hdr.ts). Sense efectes, pintat directe com sempre.
   */
  private fxHdr = new FxHdr();
  private warmer: FxWarmer | null = null;
  /** les que ja s'han demanat (`FrameInput.soon`), per no repetir-ho a cada fotograma */
  private soon = '';
  quality: Quality = 'hi';
  k = 1;

  constructor(host: HTMLElement, before: Element | null) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none';
    // Just darrere del canvas 2D, al seu mateix pare (a la pantalla de jugador no penja de l'escenari).
    const parent = before?.parentElement ?? host;
    parent.insertBefore(this.canvas, before && before.parentElement === parent ? before : null);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: knobs.aa, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(knobs.pixelRatio ?? Math.min(2, window.devicePixelRatio || 1));
    if (knobs.quality) this.quality = knobs.quality;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = knobs.shadow;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.localClippingEnabled = true;
    this.fxHdr.samples = knobs.aa ? 4 : 0;
    // valor pintat d'una superfície blanca, per a les llums de les màgies: el mapa és una imatge sense llum (un terra clar hi
    // fa ~0,5) i els models, amb el cel i el sol d'aquí sota, ~0,87; un de sol per a tots dos
    this.fxHdr.whiteLevel = 0.6;
    this.scene.background = new THREE.Color(0x05070a);

    this.scene.add(new THREE.HemisphereLight(0xe8eeff, 0x40382c, 1.25));
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.scene.add(this.sun, this.sun.target);

    this.overlay = document.createElement('canvas');
    this.overlay.width = this.overlay.height = 2;
    this.ovTex = this.makeOverlayTex();

    const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0.5);
    this.bgMesh = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: 0x222222 }));
    this.bgMesh.name = 'ground';
    const ovMat = new THREE.MeshBasicMaterial({ map: this.ovTex, transparent: true, depthWrite: false });
    // La textura de la capa 2D es puja a cada fotograma i en format intern sRGB (SRGB8_ALPHA8)
    // Chrome/ANGLE la copia pel camí lent: ~10 ms de GPU per megapíxel (118 ms amb una capa de
    // 3732×3052). Es puja «tal qual» (RGBA8) i l'sRGB es descodifica al shader, com fa three.js
    // amb els vídeos (DECODE_VIDEO_TEXTURE): 5 ms. Mesures a docs/3d.md (Fluïdesa).
    if (!knobs.ovSrgb) ovMat.defines = { DECODE_VIDEO_TEXTURE: '' };
    this.ovMesh = new THREE.Mesh(plane, ovMat);
    this.ovMesh.position.y = 0.01;
    this.ovMesh.renderOrder = 1;
    this.shadowMesh = new THREE.Mesh(plane, new THREE.ShadowMaterial({ opacity: 0.38, depthWrite: false }));
    this.shadowMesh.position.y = 0.005;
    this.shadowMesh.receiveShadow = true;
    this.ground.add(this.bgMesh, this.shadowMesh, this.ovMesh);
    this.scene.add(this.ground);
  }

  private makeOverlayTex(): THREE.CanvasTexture {
    const t = new THREE.CanvasTexture(this.overlay);
    t.colorSpace = knobs.ovSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    return t;
  }

    setVisible(on: boolean): void {
    const d = on ? 'block' : 'none';
    if (this.canvas.style.display !== d) this.canvas.style.display = d;
  }

  /**
   * Canvas de la capa 2D, en coordenades de mapa a escala `k` (costat màxim `maxPx`), buidat.
   * El `tick` hi pinta amb `sc = k` i `ox = oy = 0`.
   */
  beginOverlay(mw: number, mh: number, maxPx = 4096): CanvasRenderingContext2D | null {
    const k = Math.min(knobs.ovScale, maxPx / Math.max(mw, mh, 1));
    const w = Math.max(2, Math.ceil(mw * k)), h = Math.max(2, Math.ceil(mh * k));
    if (this.overlay.width !== w || this.overlay.height !== h) {
      this.overlay.width = w; this.overlay.height = h;
      this.ovTex.dispose();
      this.ovTex = this.makeOverlayTex();
      (this.ovMesh.material as THREE.MeshBasicMaterial).map = this.ovTex;
      (this.ovMesh.material as THREE.MeshBasicMaterial).needsUpdate = true;
    }
    this.k = k;
    const ctx = this.overlay.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return ctx;
  }

  /** Prepara la càmera d'aquest fotograma (abans de `project`/`pick` i de `render`). */
  /** Últim `setView` (gir al voltant del punt clicat: `groundUnder`). */
  lastView: Pick<FrameInput, 'W' | 'H' | 'rect' | 'cam' | 'gridSize'> | null = null;

  setView(f: Pick<FrameInput, 'W' | 'H' | 'rect' | 'cam' | 'gridSize'>): void {
    this.lastView = { W: f.W, H: f.H, rect: { ...f.rect }, cam: { ...f.cam }, gridSize: f.gridSize };
    this.frame = frameForGrid(f.gridSize);
    const W = Math.max(1, f.W), H = Math.max(1, f.H);
    // El terra limita la inclinació segons el zoom i on és la càmera (v7.44).
    const cam = { ...f.cam, pitch: Math.max(f.cam.pitch, this.minPitch(f)) };
    const c = cameraFromRect(this.frame, f.rect, W / H, cam, VFOV);
    this.camera.aspect = W / H;
    this.camera.fov = VFOV;
    this.camera.near = Math.max(0.05, c.distance / 200);
    this.camera.far = c.distance * 20 + 100;
    this.camera.position.set(...c.position);
    this.camera.lookAt(...c.target);
    this.target.set(...c.target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    this.camDist = c.distance;
    this.viewH = H;
    const sz = this.renderer.getSize(new THREE.Vector2());
    if (sz.x !== W || sz.y !== H) this.renderer.setSize(W, H, false);
    // Ombres: la càmera de la llum segueix el que es veu.
    const span = Math.max(4, c.distance * 0.9);
    this.sun.position.set(c.target[0] - span * 0.45, span * 1.2, c.target[2] - span * 0.7);
    this.sun.target.position.set(...c.target);
    const sc = this.sun.shadow.camera;
    if (sc.right !== span) {
      sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span;
      sc.near = 0.5; sc.far = span * 4;
      sc.updateProjectionMatrix();
    }
  }

  /** Punt de mapa (px) → pantalla (px CSS dins del canvas). */
  project(p: { x: number; y: number }, yM = 0): { x: number; y: number } {
    const w = mapToWorld(this.frame, p);
    const v = new THREE.Vector3(w.x, this.groundY(w.x, w.z) + yM, w.z).project(this.camera);
    const W = this.canvas.clientWidth || 1, H = this.canvas.clientHeight || 1;
    return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
  }

  /**
   * Punt de mapa que hi hauria sota el píxel (sx, sy) del canvas amb la vista `v` (rectangle i
   * gir), al pla horitzontal d'alçada `planeY` (m). No toca la càmera de l'escena. Per girar la
   * càmera al voltant del punt clicat: amb el gir nou, on cau el clic, i se'n corregeix el pan.
   */
  groundUnder(v: Pick<FrameInput, 'W' | 'H' | 'rect' | 'cam' | 'gridSize'>, sx: number, sy: number, planeY = 0): { x: number; y: number } | null {
    const W = Math.max(1, v.W), H = Math.max(1, v.H);
    const f = frameForGrid(v.gridSize);
    // La mateixa inclinació que pintarà `setView` (el terra la pot aixecar).
    const c = cameraFromRect(f, v.rect, W / H, { ...v.cam, pitch: Math.max(v.cam.pitch, this.minPitch(v)) }, VFOV);
    const cam = new THREE.PerspectiveCamera(VFOV, W / H, 0.05, c.distance * 20 + 100);
    cam.position.set(...c.position);
    cam.lookAt(...c.target);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(sx / W * 2 - 1, -(sy / H) * 2 + 1), cam);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY), hit)) return null;
    return worldToMap(f, { x: hit.x, z: hit.z });
  }

  /**
   * Inclinació més baixa que deixa la càmera a `CAM_CLEAR_M` per sobre del terra que té a sota (el
   * del mapa d'alçades amb escenari), amb el zoom i el gir de `v`. Com més a prop, més alta.
   */
  minPitch(v: Pick<FrameInput, 'W' | 'H' | 'rect' | 'cam' | 'gridSize'>): number {
    const f = frameForGrid(v.gridSize);
    const aspect = Math.max(1, v.W) / Math.max(1, v.H);
    const ok = (pitch: number) => {
      const c = cameraFromRect(f, v.rect, aspect, { ...v.cam, pitch }, VFOV);
      return c.position[1] >= this.groundY(c.position[0], c.position[2]) + CAM_CLEAR_M;
    };
    if (ok(PITCH_MIN)) return PITCH_MIN;
    let lo = PITCH_MIN, hi = PITCH_MAX;
    if (!ok(hi)) return hi;
    for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
    return hi;
  }

  /**
   * Eixos de la càmera d'ara (dreta, amunt i endavant, unitaris), la seva posició, px de mapa per
   * metre i l'alçada de la vista en px: per al desplaçament amb el botó del mig en el pla de la
   * pantalla (`track3DStart`).
   */
  viewBasis(): { pos: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; fwd: THREE.Vector3; ppm: number; H: number; dist: number } {
    const m = this.camera.matrixWorld;
    const right = new THREE.Vector3().setFromMatrixColumn(m, 0).normalize();
    const up = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
    const fwd = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize().negate();
    return { pos: this.camera.position.clone(), right, up, fwd, ppm: this.frame.pxPerMetre, H: this.viewH || 1, dist: this.camDist };
  }

  /** Punt del món (m) d'un punt de mapa a l'alçada `h`. */
  worldOf(p: { x: number; y: number }, h = 0): THREE.Vector3 {
    const w = mapToWorld(this.frame, p);
    return new THREE.Vector3(w.x, h, w.z);
  }

  /**
   * Centre del cos del token `key`: el seu punt de mapa i l'alçada (m) de mig model sobre el seu terra.
   * És el pivot del gir de càmera amb un token seleccionat (v7.52).
   */
  tokenPivot(key: string): { x: number; y: number; y3: number } | null {
    const e = this.entries.get(key);
    if (!e?.input) return null;
    const rM = e.input.R / this.frame.pxPerMetre;
    const h = Math.max(rM * 1.2, bodyH(e));
    const p = { x: e.input.x, y: e.input.y };
    return { ...p, y3: this.groundYAtMap(p) + h * 0.5 };
  }

  /** On és ara (punt de mapa, el del 2D) el token `key`, o null. */
  tokenMapPos(key: string): { x: number; y: number } | null {
    const e = this.entries.get(key);
    return e?.input ? { x: e.input.x, y: e.input.y } : null;
  }

  /** Alçada del terra (m) sota un punt de mapa. */
  groundYAtMap(p: { x: number; y: number }): number {
    const w = mapToWorld(this.frame, p);
    return this.groundY(w.x, w.z);
  }

  /** Escala px de pantalla per px de mapa al voltant d'un punt de mapa (marges de clic, noms). */
  scaleAt(p: { x: number; y: number }): number {
    const w = mapToWorld(this.frame, p);
    const d = this.camera.position.distanceTo(new THREE.Vector3(w.x, this.groundY(w.x, w.z), w.z));
    return screenScaleAt(this.frame, d, this.viewH, VFOV);
  }

  /**
   * Clic de pantalla → mapa: primer els tokens (esfera simple al voltant del model), després el terra.
   * `cx, cy`: px dins del canvas. Torna també l'escala equivalent per als marges de clic.
   * `groundOnly`: només el terra (arrossegant un token: si no, el raig toca el mateix model i no avança).
   */
  pick(cx: number, cy: number, groundOnly = false, precise = false): { mx: number; my: number; sc: number; key: string | null } | null {
    const W = this.canvas.clientWidth || 1, H = this.canvas.clientHeight || 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(cx / W * 2 - 1, -(cy / H) * 2 + 1), this.camera);
    let best: { d: number; e: Entry } | null = null;
    const hit = new THREE.Vector3();
    // El cos de cada model: càpsula vertical del radi del token (rayHitsToken). Una esfera de mig model
    // agafava el terra de fins a 1,3 m al voltant (models a la mida real) i el ratolí saltava al token.
    const ro = ray.ray.origin, rd = ray.ray.direction;
    for (const e of groundOnly ? [] : this.entries.values()) {
      if (!e.input || e.input.alpha < 0.05 || !e.tok.root.visible) continue;
      const rM = e.input.R / this.frame.pxPerMetre;
      const h = Math.max(rM * 1.2, bodyH(e));
      const p = e.tok.root.position;
      // `precise` (clic per agafar un token, v7.44): la càpsula, una mica més ampla perquè no deixi
      // fora braços ni armes, només tria candidats; el que mana és el raig contra la malla del model
      // tal com es veu (posa animada inclosa). Amb la càpsula sola, clicar el terra a ~0,7 m del
      // model l'agafava, i girar la càmera a prop d'un token l'arrossegava.
      const inst = precise ? e.tok.inst?.root ?? null : null;
      let d = rayHitsToken([ro.x, ro.y - p.y, ro.z], [rd.x, rd.y, rd.z], { x: p.x, z: p.z }, inst ? h * 1.15 : h, inst ? Math.max(rM, h * 0.6) : rM);
      if (d !== null && inst) d = meshHit(ray, inst);
      // També el centre del cercle de terra (v7.64): fins al 60 % del radi del token. Amb models prims
      // o petits (el ratpenat) calia encertar el cos; el cercle sencer tornaria a agafar el token
      // clicant al costat, quan es vol girar la càmera.
      if (inst && d === null && Math.abs(rd.y) > 1e-4) {
        const t = (p.y - ro.y) / rd.y;
        if (t > 0 && Math.hypot(ro.x + rd.x * t - p.x, ro.z + rd.z * t - p.z) <= rM * GROUND_GRAB) d = t;
      }
      if (d !== null && (!best || d < best.d)) best = { d, e };
    }
    if (best?.e.input) {
      const p = { x: best.e.input.x, y: best.e.input.y };
      return { mx: p.x, my: p.y, sc: this.scaleAt(p), key: best.e.input.key };
    }
    // Una porta tancada fa gairebé una casella d'alt: clicar-la és clicar la seva casella, no el terra de darrere.
    const door = groundOnly ? null : this.walls?.pickDoor(ray.ray);
    if (door) {
      const m = worldToMap(this.frame, door);
      return { mx: m.x, my: m.y, sc: this.scaleAt(m), key: null };
    }
    // Escenari 3D: el primer terra que toca el raig (una cara que mira amunt: ni parets ni sostres).
    // El raig no sap res del tall de sostre (és un pla de retall del shader) ni de les malles
    // amagades: sense filtrar-les, tocava la teulada o el pis de dalt, que no es veuen, i el token
    // i la fletxa de l'atac anaven a parar molt lluny del ratolí (més com més inclinada la càmera).
    if (this.mapRoot) {
      const cutY = this.cutPlane.constant + 1e-3;
      for (const it of ray.intersectObject(this.mapRoot, true)) {
        const n = it.face?.normal;
        if (!n) continue;
        if (it.point.y > cutY || !visibleChain(it.object)) continue;
        const ny = n.clone().transformDirection(it.object.matrixWorld).y;
        if (ny > 0.5) {
          const m = worldToMap(this.frame, { x: it.point.x, z: it.point.z });
          return { mx: m.x, my: m.y, sc: this.scaleAt(m), key: null };
        }
      }
    }
    const g = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    if (!ray.ray.intersectPlane(g, hit)) return null;
    const m = worldToMap(this.frame, { x: hit.x, z: hit.z });
    return { mx: m.x, my: m.y, sc: this.scaleAt(m), key: null };
  }

  /**
   * Agafar un token (v6.67): alçada del món (y, metres) del punt del cos que hi ha sota el cursor, o
   * null si el cursor no és sobre el model (llavors el drag segueix el terra, com sempre).
   */
  grabY(cx: number, cy: number, p: { x: number; y: number }): number | null {
    // El token més proper a `p` (alguns gestors donen el centre i d'altres la cantonada: fins a 1,5 R).
    let e: Entry | null = null, best = Infinity;
    for (const q of this.entries.values()) {
      if (!q.input) continue;
      const d = Math.hypot(q.input.x - p.x, q.input.y - p.y);
      if (d <= q.input.R * 1.5 && d < best) { best = d; e = q; }
    }
    if (!e?.input) return null;
    const W = this.canvas.clientWidth || 1, H = this.canvas.clientHeight || 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(cx / W * 2 - 1, -(cy / H) * 2 + 1), this.camera);
    const rM = e.input.R / this.frame.pxPerMetre;
    const h = Math.max(rM * 1.2, bodyH(e));
    const b = e.tok.root.position, o = ray.ray.origin, d = ray.ray.direction;
    const c = rayAxis([o.x, o.y - b.y, o.z], [d.x, d.y, d.z], { x: b.x, z: b.z }, h);
    return c.dist <= rM * 1.5 && c.u > 0.05 ? b.y + c.u : null;
  }

  /** Punt de mapa on el raig del cursor talla el pla horitzontal y (metres). */
  pickAtY(cx: number, cy: number, y: number): { mx: number; my: number; sc: number } | null {
    const W = this.canvas.clientWidth || 1, H = this.canvas.clientHeight || 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(cx / W * 2 - 1, -(cy / H) * 2 + 1), this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), hit)) return null;
    // Raig gairebé paral·lel al pla (cursor per sobre de l'horitzó): massa lluny, no serveix.
    if (hit.distanceTo(ray.ray.origin) > this.camDist * 20) return null;
    const m = worldToMap(this.frame, { x: hit.x, z: hit.z });
    return { mx: m.x, my: m.y, sc: this.scaleAt(m) };
  }

  /** Algun token fent una cosa que cal veure a ritme ple (caminar, atacar, caure…). */
  busy(): boolean {
    if (this.vfx.busy || this.walls?.busy()) return true;
    for (const e of this.entries.values()) {
      if (e.tok.isBusy() || (e.loco && (e.loco.v > 0 || e.loco.x !== e.loco.tx || e.loco.z !== e.loco.tz))) return true;
      // Qualitat alta: un model animat visible demana el ritme del monitor (a ~30 fps «ambient»
      // la respiració i la cua es veuen a salts). En baixa (tauletes), n'hi ha prou amb l'ambient.
      if (this.quality === 'hi' && e.tok.animating()) return true;
    }
    return false;
  }

  /**
   * L'escena pinta aquesta màgia amb els efectes del joc: el dibuix 2D no hi ha de ser, que la capa 2D es projecta a terra i es
   * veurien tots dos. Una que encara no ha vist (surt en aquest fotograma) compta com a seva: ho dirà quan pinti.
   */
  playsSpell(id: string): boolean { return this.spells3d.get(id) !== false; }

  /** Segons que falten perquè arribi una màgia activa que ha llançat l'escena; null si no la fa ella. */
  landsIn(id: string): number | null {
    const t = this.landing.get(id);
    return t === undefined ? null : Math.max(0, (t - performance.now()) / 1000);
  }

  /** Posició a pantalla dels peus d'un token i el seu radi en px (per als noms). */
  screenOf(key: string): { x: number; y: number; r: number; headY: number } | null {
    const e = this.entries.get(key);
    if (!e?.input || !e.tok.root.visible) return null;
    // On és el model (la locomoció el pot tenir uns passos enrere del punt 2D), no el punt 2D:
    // el nom i la vida van amb el llop.
    const p = e.loco ? worldToMap(this.frame, e.loco) : { x: e.input.x, y: e.input.y };
    const s = this.project(p);
    const head = this.project(p, Math.max(0.3, bodyH(e)));
    return { x: s.x, y: s.y, r: e.input.R * this.scaleAt(p), headY: head.y };
  }

  private syncGround(mw: number, mh: number, media: FrameInput['media'], gridSize: number, live: TileLive | null): void {
    const ppm = this.frame.pxPerMetre;
    const sig = `${mw}x${mh}@${ppm}`;
    if (sig !== this.groundSig) {
      this.groundSig = sig;
      const sx = mw / ppm, sz = mh / ppm;
      for (const m of [this.bgMesh, this.ovMesh, this.shadowMesh]) m.scale.set(sx, 1, sz);
    }
    // El mateix `<img>` es reutilitza en canviar de mapa (o en recuperar la partida): també cal mirar el src.
    const img = media?.tagName === 'IMG' ? media as HTMLImageElement : null;
    const src = img ? img.currentSrc || img.src || '' : '';
    const mat = this.bgMesh.material as THREE.MeshBasicMaterial;
    if (img) {
      // El terra es puja d'un ImageBitmap fet amb `createImageBitmap`, no del `<img>`: el bitmap ja té els
      // píxels descodificats per força. Pujant el `<img>` (fins a la v7.06, esperant `decode()`), en carregar una
      // partida el terra a vegades quedava negre per sempre: el navegador pot tenir la imatge «carregada» i
      // descartar-ne els píxels (està amagada), o l'element canvia d'adreça just quan es puja (v7.08).
      const bm = this.bgBitmap;
      if (!bm || bm.img !== img || bm.src !== src) {
        if (mat.map && (this.bgEl !== img || this.bgSrc !== src)) { mat.map = null; mat.color.set(0x222222); mat.needsUpdate = true; }
        this.requestBitmap(img, src);
        return; // es torna a provar quan el bitmap sigui a punt
      }
      const pixelArt = this.isPixelArt(bm.bmp.width, mw, gridSize);
      if (img === this.bgEl && src === this.bgSrc && pixelArt === this.bgPixelArt && live === this.bgLive) return;
      this.bgEl = img; this.bgSrc = src; this.bgPixelArt = pixelArt; this.bgLive = live;
      this.bgTex?.dispose();
      // `imageOrientation: 'flipY'` al bitmap + `flipY = false`: el mateix sentit que la textura del `<img>`.
      const tex = new THREE.Texture((live && patchedGround(bm.bmp, live)) ?? bm.bmp);
      tex.flipY = false;
      this.setGroundFilter(tex, pixelArt);
      tex.needsUpdate = true;
      this.bgTex = tex;
      mat.map = tex; mat.color.set(0xffffff); mat.needsUpdate = true;
      return;
    }
    if (media !== this.bgEl) {
      this.bgEl = media; this.bgSrc = '';
      this.bgTex?.dispose();
      this.bgTex = null;
      if (media) {
        const tex = new THREE.VideoTexture(media as HTMLVideoElement);
        this.setGroundFilter(tex, false);
        tex.needsUpdate = true;
        this.bgTex = tex;
        mat.map = tex; mat.color.set(0xffffff);
      } else {
        mat.map = null; mat.color.set(0x222222);
      }
      mat.needsUpdate = true;
    }
  }

  /**
   * Fa el bitmap de l'`<img>` amb l'adreça `src` (un sol cop per adreça). Si l'element encara no té la imatge, o
   * `createImageBitmap` falla, s'espera el `load` o es torna a provar al cap d'un moment: mai es dona per bo un
   * bitmap buit.
   */
  private requestBitmap(img: HTMLImageElement, src: string): void {
    if (this.bgWait?.img === img && this.bgWait.src === src) return;
    const w = this.bgWait = { img, src };
    const current = () => this.bgWait === w && (img.currentSrc || img.src) === src;
    const retry = () => { setTimeout(() => { if (this.bgWait === w) { this.bgWait = null; wake(); } }, 250); };
    const make = () => {
      if (!current()) return;
      if (!img.complete || !img.naturalWidth) { img.addEventListener('load', make, { once: true }); img.addEventListener('error', retry, { once: true }); return; }
      createImageBitmap(img, { imageOrientation: 'flipY', premultiplyAlpha: 'none' }).then(bmp => {
        if (!current() || bmp.width < 2) { bmp.close(); if (this.bgWait === w) retry(); return; }
        this.bgWait = null;
        const old = this.bgBitmap;
        this.bgBitmap = { img, src, bmp };
        // L'anterior es tanca quan la textura nova ja l'ha substituït (al proper fotograma ja no es fa servir).
        if (old) setTimeout(() => old.bmp.close(), 1000);
        wake();
      }, retry);
    };
    make();
  }

  /**
   * Pixel art (mapa de caselles del DivasRPG, 48 px per casella): de prop, sense interpolar (cada píxel del mapa és
   * un quadrat net); de lluny, mipmaps com sempre perquè no espurnegi. Un mapa d'imatge normal (≥ 70 px per
   * casella) continua amb el filtre suau.
   */
  private isPixelArt(texW: number, mw: number, gridSize: number): boolean {
    const perCell = gridSize * texW / Math.max(1, mw);
    return perCell > 0 && perCell <= 64;
  }

  private setGroundFilter(tex: THREE.Texture, pixelArt: boolean): void {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = pixelArt ? THREE.NearestFilter : THREE.LinearFilter;
  }

  /** Alçada del terra (m) en un punt del món: el mapa d'alçades de l'escenari, o 0. */
  groundY(x: number, z: number): number {
    return this.hm ? heightAt(this.hm, x, z, 0) : 0;
  }

  /** Escenari que hi ha d'haver: el carrega (un cop), o torna al pla amb la imatge. */
  private syncMap(id: string | null | undefined, cat: Catalog | null): void {
    const m = id ? mapById(cat, id) : null;
    const want = m && (m.hi || m.lo) ? m.id : null;
    if (want === this.mapId || (want && (want === this.mapLoading || want === this.mapFailed))) return;
    this.clearMap();
    if (!want || !m) return;
    this.mapLoading = want;
    const glb = (this.quality === 'lo' ? m.lo ?? m.hi : m.hi ?? m.lo)!;
    Promise.all([loadGLB(glb), m.alcades ? loadHeightmap(m) : Promise.resolve(null)]).then(([g, hm]) => {
      if (this.mapLoading !== want) return;
      // Una còpia per escena (el GLB és a la memòria cau de `loadGLB`; els materials es modifiquen).
      const root = g.scene.clone(true);
      const done = new Map<THREE.Material, THREE.Material>();
      root.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = this.quality === 'hi';
        mesh.receiveShadow = true;
        const patch = (mat: THREE.Material) => {
          let c = done.get(mat);
          if (!c) { c = mapMaterial(mat, this.mapU, this.cutPlane); done.set(mat, c); }
          return c;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(patch) : patch(mesh.material);
      });
      this.scene.add(root);
      this.mapRoot = root; this.mapId = want; this.mapLoading = null; this.hm = hm;
      this.mapLlums = m.llums ?? [];
      this.lightSig = '';
      // El GLB fa de terra: fora el pla amb la imatge, el de les ombres (rep ombres ell mateix) i el
      // de la capa 2D (va dins dels materials).
      this.bgMesh.visible = false; this.shadowMesh.visible = false; this.ovMesh.visible = false;
      wake();
    }).catch(err => {
      console.error('[3D] escenari', want, err);
      if (this.mapLoading === want) { this.mapLoading = null; this.mapFailed = want; }
    });
  }

  private clearMap(): void {
    if (this.mapRoot) this.mapRoot.removeFromParent();
    for (const l of this.mapLights) { l.light.removeFromParent(); l.light.dispose(); }
    this.mapLights = [];
    this.mapRoot = null; this.mapId = null; this.mapLoading = null; this.hm = null;
    this.mapLlums = []; this.lightSig = '';
    this.bgMesh.visible = true; this.shadowMesh.visible = true; this.ovMesh.visible = true;
  }

  /**
   * Fonts de llum de l'app (les de Preparar; les torxes d'un escenari hi entren en importar-lo) →
   * `PointLight`. Si n'hi ha una de l'escenari a menys d'1 m, se'n pren el color i l'alçada.
   */
  private syncAppLights(list: FrameInput['lights']): void {
    const ls = this.mapRoot ? list ?? [] : [];
    const ppm = this.frame.pxPerMetre;
    const sig = ls.map(l => `${Math.round(l.x)},${Math.round(l.y)},${l.radiusFt}`).join(';') + '@' + ppm;
    if (sig === this.lightSig) return;
    this.lightSig = sig;
    for (const l of this.mapLights) { l.light.removeFromParent(); l.light.dispose(); }
    this.mapLights = [];
    for (const l of ls.slice(0, 48)) {
      const w = mapToWorld(this.frame, l);
      const near = this.mapLlums.find(m => Math.hypot(m.x - w.x, m.z - w.z) < 1);
      const abast = Math.max(2, (l.radiusFt / 5) * 1.5);
      const light = new THREE.PointLight(new THREE.Color(near?.color ?? '#ff9e4d'), 0, abast * 1.15, 1.6);
      light.position.set(w.x, near?.y ?? this.groundY(w.x, w.z) + 1.9, w.z);
      this.scene.add(light);
      this.mapLights.push({ light, x: w.x, z: w.z });
    }
  }

  /** Les llums més properes al centre de la vista s'encenen; la resta, apagades. */
  private syncMapLights(): void {
    if (!this.mapLights.length) return;
    const max = this.quality === 'hi' ? MAX_MAP_LIGHTS : 2;
    const t = this.target;
    const order = this.mapLights.map((l, i) => ({ i, d: (l.x - t.x) ** 2 + (l.z - t.z) ** 2 })).sort((a, b) => a.d - b.d);
    const on = new Set(order.slice(0, max).map(o => o.i));
    this.mapLights.forEach((l, i) => { l.light.intensity = on.has(i) ? 14 : 0; });
  }

  /** El mapa obert té parets amb relleu (la capa 2D no hi ha de pintar les portes). */
  hasWalls(live: TileLive | null | undefined): boolean { return !!live && !this.mapRoot && this.walls?.live === live; }

  /** El mapa amb objectes amb volum, si aquest fotograma en pinta. */
  private propsLive(f: FrameInput): TileLive | null {
    const live = this.mapRoot ? null : f.relief?.live;
    return live?.relief?.props && live.solid && tilesReady() ? live : null;
  }

  /** Parets i portes amb relleu: es refan en canviar el mapa i es posen al dia a cada fotograma. */
  private syncWalls(f: FrameInput, dt: number): void {
    const live = this.mapRoot || !f.relief?.live.relief ? null : f.relief.live;
    if (this.walls && this.walls.live !== live) { this.walls.dispose(); this.walls = null; this.props?.dispose(); this.props = null; }
    if (live && !this.walls) {
      this.walls = Walls3D.build(live);
      if (this.walls) {
        this.scene.add(this.walls.group);
        this.props = Props3D.build(live, this.walls);
        if (this.props) this.scene.add(this.props.group);
        wake();
      }
    }
    if (!this.walls || !f.relief) return;
    const bodies: Body[] = [];
    for (const e of this.entries.values()) {
      const t = e.input;
      if (!t || t.alpha < 0.2 || !e.tok.root.visible) continue;
      const lying = t.defeated || (t.hp !== null && t.hp <= 0) || t.conditions.includes('unconscious') || t.conditions.includes('prone');
      const h = Math.max(0.6, bodyH(e)), p = e.tok.root.position;
      bodies.push({ key: t.key, x: p.x, z: p.z, h: lying ? Math.min(h, 0.5) : h });
    }
    const cell = f.gridSize > 0 ? f.gridSize : 48;
    const size = { cols: f.mw / cell, rows: f.mh / cell };
    this.walls.update({
      dt, camera: this.camera.position, ov: this.ovTex, bg: this.bgTex, size,
      player: !f.isDM, doors: f.relief.doors, bodies, pixelRatio: this.renderer.getPixelRatio(), boxes: this.props?.boxes,
    });
    this.props?.update({ ov: this.ovTex, size, player: !f.isDM });
  }

  /** Cap on mira cada model (radians del món, 2 decimals); `null` mentre camina. El DM l'envia als jugadors (`face3d`). */
  faces(): Record<string, number | null> {
    const out: Record<string, number | null> = {};
    for (const [k, e] of this.entries) {
      if (!e.loco) continue;
      const h = e.tok.facingTarget();
      out[k] = e.loco.v <= 0.02 && !e.route ? Math.round(Math.atan2(Math.sin(h), Math.cos(h)) * 100) / 100 : null;
    }
    return out;
  }

  private entry(t: TokenInput): Entry {
    let e = this.entries.get(t.key);
    if (!e) {
      const tok = new Token3D(t.key);
      const halo = new TokenHalo();
      tok.root.add(halo.mesh);
      const fx = new StatusFx3D();
      this.scene.add(tok.root, fx.group);
      e = { tok, halo, fx, modelId: null, loadingId: null, loco: null, route: null, heightM: 1.8, scale: 1, miniSrc: null, input: null, lands: -Infinity, lift: 0 };
      this.entries.set(t.key, e);
    }
    return e;
  }

  private ensureModel(e: Entry, t: TokenInput, cat: Catalog | null): void {
    const want = t.modelId && modelById(cat, t.modelId) ? t.modelId : null;
    if (want && want !== e.modelId && want !== e.loadingId && cat) {
      e.loadingId = want;
      instantiateModel(cat, want, this.quality).then(inst => {
        if (e.loadingId !== want) return;
        if (e.tok.inst) e.tok.inst.root.removeFromParent();
        applyModelEnv(inst.inner, modelEnvMap(this.renderer));
        e.tok.weaponEnv = modelEnvMap(this.renderer);
        e.tok.gameWeapons = gameWeaponsFor(cat, want, this.quality);
        e.tok.attach(inst);
        e.modelId = want; e.loadingId = null;
        e.heightM = inst.model.alcada || 1.8;
        e.miniSrc = null;
      }).catch(err => { diag3d(`ERROR model ${want}: ${errText(err)}`); if (e.loadingId === want) e.loadingId = null; });
    }
    // Sense model (o mentre carrega): miniatura de taula, base i figureta de l'app Píxel (`miniature.ts`).
    if (!e.tok.inst) {
      const src = `${t.sprite ?? ''}|${t.sprite ? '' : t.image ?? ''}|${t.color}`;
      if (src !== e.miniSrc) {
        e.miniSrc = src;
        let seed = 0;
        for (let i = 0; i < t.key.length; i++) seed = (seed * 31 + t.key.charCodeAt(i)) % 997;
        e.tok.setMini(new Miniature({ sprite: t.sprite ?? null, image: t.image, color: t.color, seed: seed / 97 }));
      }
    }
  }

  private gpuQ: { ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; pending: WebGLQuery[] } | null = null;

  /** GPU (ms) amb EXT_disjoint_timer_query_webgl2, només amb el banc de proves engegat. */
  private gpuBegin(): WebGLQuery | null {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!this.gpuQ) {
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
      this.gpuQ = { ext, pending: [] };
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      perf3d.info.gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'desconegut';
      perf3d.info.timerQuery = !!ext;
      perf3d.info.pixelRatio = this.renderer.getPixelRatio();
    }
    const ext = this.gpuQ.ext;
    // Resultats dels fotogrames anteriors (arriben amb retard): s'apunten al fotograma més recent.
    while (ext && this.gpuQ.pending.length && gl.getQueryParameter(this.gpuQ.pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const qq = this.gpuQ.pending.shift()!;
      const ns = gl.getQueryParameter(qq, gl.QUERY_RESULT) as number;
      gl.deleteQuery(qq);
      const last = perf3d.frames[perf3d.frames.length - 1];
      if (last && !gl.getParameter(ext.GPU_DISJOINT_EXT)) last.gpu = ns / 1e6;
    }
    if (!ext) return null;
    const qq = gl.createQuery();
    if (!qq) return null;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, qq);
    return qq;
  }

  render(f: FrameInput): void {
    const pc = perf3d.on ? perf3d.cur : null;
    const tScene = pc ? performance.now() : 0;
    if (pc) perfOverlayDone();
    const now = performance.now();
    const raw = Math.min(0.1, Math.max(0, (now - this.lastT) / 1000));
    // Pas de temps estable: el moment en què corre el codi tremola ±0,5 ms respecte a la
    // sincronia de pantalla, i amb dt cru la posició i l'animació avancen a pas irregular (soroll
    // de velocitat). Si el fotograma dura el de sempre (±20 %), es fa servir la mitjana.
    this.dtAvg = this.dtAvg > 0 ? this.dtAvg + (raw - this.dtAvg) * 0.05 : raw;
    const dt = Math.abs(raw - this.dtAvg) < this.dtAvg * 0.2 ? this.dtAvg : raw;
    this.lastT = now;
    this.syncGround(f.mw, f.mh, f.media, f.gridSize, this.propsLive(f));
    const cat0 = catalogNow();
    this.syncMap(f.map3d, cat0);
    this.syncAppLights(f.lights);
    this.syncMapLights();
    // Capa 2D dins dels materials de l'escenari, i tall de sostre.
    this.mapU.uOv.value = this.ovTex;
    this.mapU.uOvSize.value.set(Math.max(1, f.mw) / ppm0(this.frame), Math.max(1, f.mh) / ppm0(this.frame));
    this.cutPlane.constant = f.cut != null && f.cut > 0 ? f.cut : 1e6;
    if (knobs.overlay || !this.ovTex.image || !this.ovTex.version) this.ovTex.needsUpdate = true;
    const cat = catalogNow();
    const ppm = this.frame.pxPerMetre;
    const seen = new Set<string>();
    const snaps = new Map<string, TokenSnap>();
    for (const t of f.tokens) {
      seen.add(t.key);
      snaps.set(t.key, { hp: t.hp, hpMax: t.hpMax, defeated: t.defeated, conditions: t.conditions, combat: f.combat });
    }
    // Esdeveniments d'escena (`frameCues`): atacs, conjurs, torn, empentes, victòria.
    const delays = new Map<string, number>();
    const cueNow: CueFrame = {
      combat: f.combat, activeKey: f.activeKey,
      tokens: f.tokens.map(t => ({
        key: t.key, x: t.x / ppm, z: t.y / ppm, r: t.R / ppm, side: t.side, hp: t.hp,
        down: t.defeated || (t.hp !== null && t.hp <= 0) || t.conditions.includes('unconscious') || t.conditions.includes('dying'),
        hitN: t.hitN, hitK: t.hitK, hitA: t.hitA, hitW: t.hitW, forced: t.forced,
      })),
      spells: (f.spells ?? []).map(s => ({ id: s.id, x: s.x / ppm, z: s.y / ppm, long: s.long })),
    };
    // efectes del joc (bg3fx): la màgia que s'apunta es prepara abans que surti
    this.primeFx(now);
    const soon = (f.soon ?? []).join();
    if (soon !== this.soon) { this.soon = soon; for (const type of f.soon ?? []) this.warm(type); }
    const cues = frameCues(this.prevCue, cueNow);
    this.prevCue = cueNow;
    const pos = new Map(f.tokens.map(t => [t.key, t]));
    const spells = new Map((f.spells ?? []).map(s => [s.id, s]));
    this.syncAreas(f);
    for (const a of cues.attacks) {
      const ae = this.entries.get(a.attacker), at = pos.get(a.attacker);
      if (!ae || !at) continue;
      const cast = a.spell ? spells.get(a.spell) : undefined;
      // Qui rep la màgia: el token on l'ha llançada el DM (els efectes de la diana van als seus ossos i al seu cos).
      const onTok = cast?.to ? tokenAtPoint(cueNow.tokens, cast.to.x / ppm, cast.to.y / ppm) : null;
      const victim = a.victim ?? (onTok !== a.attacker ? onTok : null);
      const aim = (victim ? pos.get(victim) : undefined) ?? cast?.to;
      if (aim && Math.hypot(aim.x - at.x, aim.y - at.y) > at.R * 0.5) ae.tok.faceTowards((aim.x - at.x) / ppm, (aim.y - at.y) / ppm);
      const weapon = isWeaponKind(a.weapon) ? a.weapon : null;
      const spellType = a.spell ? cast?.type : a.weapon && !weapon && a.weapon !== NO_WEAPON ? a.weapon : undefined;
      // El dany de la màgia que acaba de llançar li arriba quan l'efecte hi toca, que pot ser força després: ni gest ni efecte nous.
      const ofCast = !cast && a.kind === 'cast' && now / 1000 < ae.lands + 2;
      let d = ofCast ? Math.max(0, ae.lands - now / 1000) : ae.tok.attack(a.kind, a.weapon === NO_WEAPON ? NO_WEAPON : weapon, spellType);
      // Una màgia nova surt encara que el token no tingui el gest (sense model, o a mig d'un altre conjur). Un atac entre dos que
      // aquesta pantalla no veu (una sala fosca) no ha de delatar-los.
      const vt = victim ? pos.get(victim) : undefined, unseen = at.alpha <= 0.02 && !!vt && vt.alpha <= 0.02;
      if (cast ? !cast.dark : !ofCast && ae.tok.lastAttackNew && !unseen) {
        d = this.attackFx(ae, { ...a, victim }, d, cast, weapon, f.tokens);
        if (a.kind === 'cast' || a.kind === 'cast_long') ae.lands = now / 1000 + d;
      }
      if (a.victim) delays.set(a.victim, d);
    }
    for (const id of cues.loose) {
      const cast = spells.get(id);
      if (cast && !cast.dark) this.looseFx(cast, cueNow.tokens);
    }
    this.settleSpells(f.spells ?? []);
    for (const c of [...cues.ones, ...(f.cues ?? [])]) this.entries.get(c.key)?.tok.cue(c.slot);
    for (const t of f.tokens) {
      const e = this.entry(t);
      e.input = t;
      this.ensureModel(e, t, cat);
      const w = mapToWorld(this.frame, { x: t.x, y: t.y });
      const model = e.modelId ? modelById(cat, e.modelId) : null;
      const rM = t.R / ppm;
      e.scale = model ? modelScaleFor(model.mida, (model.escala || 1) * (t.scale || 1), t.size) : 1;
      e.tok.scale = e.scale;
      // El model segueix el punt 2D amb el seu controlador (velocitat que l'animació pot seguir,
      // acceleració i frenada curtes); el primer cop, o després d'un salt, s'hi col·loca.
      // Empès o estirat: llisca amb el 2D, sense caminar (velocitat 0 → espera).
      // Velocitat: la del joc per a la criatura (`Token3D.gaits`), caminant en desplaçaments curts i
      // corrent en els llargs (`cruiseFor`). Amb un camí (parets pel mig), el model el segueix sencer
      // al seu pas, encara que el 2D ja hagi arribat; si el destí canvia, el deixa.
      const gaits: GaitSpeeds = e.tok.gaits() ?? HUMAN_GAITS;
      if (t.path && t.path.length > 1 && !t.snap && !t.forced) {
        const end = t.path[t.path.length - 1];
        const r = e.route, last = r?.pts[r.pts.length - 1], we = mapToWorld(this.frame, end);
        if (!r || !last || Math.hypot(last.x - we.x, last.z - we.z) > 0.05) {
          e.route = { pts: t.path.map(p => mapToWorld(this.frame, p)), i: 0 };
          if (e.loco) e.route.pts[0] = { x: e.loco.x, z: e.loco.z };
          e.route.v = cruiseFor(gaits, routeLength(e.route.pts), f.combat);
        }
      }
      const re = e.route?.pts[e.route.pts.length - 1];
      if (re && (t.snap || t.forced || Math.hypot(re.x - w.x, re.z - w.z) > 0.05)) e.route = null;
      // Un destí nou d'un cop sense camí (moviment rebut sense parets): hi camina en recte al seu
      // pas, en lloc de saltar-hi quan és lluny (el salt de `locoStep` queda per als salts de debò).
      if (!e.route && e.loco && !t.snap && !t.forced) {
        const jump = Math.hypot(w.x - e.loco.tx, w.z - e.loco.tz);
        if (jump > WALK_JUMP_MIN && jump < WALK_JUMP_MAX) {
          const pts = [{ x: e.loco.x, z: e.loco.z }, w];
          e.route = { pts, i: 0, v: cruiseFor(gaits, routeLength(pts), f.combat) };
        }
      }
      if (!e.loco || t.snap || t.forced) e.loco = newLoco(w.x, w.z);
      else if (e.route) { if (locoRoute(e.loco, e.route, dt, e.route.v ?? gaits.walk)) e.route = null; }
      // Seguint el punt mentre el DM l'arrossega: fins a córrer (la marxa surt de la velocitat del punt);
      // si queda més de 4 m enrere, atrapa'l una mica més de pressa (esprint, o córrer ×1,4).
      else {
        const run = gaits.run ?? gaits.walk, far = Math.hypot(w.x - e.loco.x, w.z - e.loco.z) > CATCH_UP_M;
        locoStep(e.loco, w.x, w.z, dt, far ? Math.max(run, gaits.sprint ?? run * 1.4) : run);
      }
      if (e.loco.v > 0.02) e.tok.faceTowards(e.loco.dx, e.loco.dz);
      // Pantalla de jugador: un model quiet mira on mira al DM. S'aplica quan el DM en diu un de nou o quan el model
      // s'acaba d'aturar aquí (no a cada fotograma: un gir local, com el d'un atac, no torna enrere abans d'hora).
      // El primer cop (pantalla que acaba d'obrir) s'hi posa de cop.
      const resting = e.loco.v <= 0.02 && !e.route;
      const want = f.faces?.[t.key];
      if (resting && typeof want === 'number' && (want !== e.faced || !e.resting)) {
        if (e.faced === undefined) e.tok.setHeading(want); else e.tok.faceTowards(Math.sin(want), Math.cos(want));
        e.faced = want;
      }
      e.resting = resting;
      e.tok.speed = e.loco.v;
      e.tok.intent = e.loco.intent;
      e.tok.root.position.set(e.loco.x, this.groundY(e.loco.x, e.loco.z), e.loco.z);
      if (e.tok.inst) e.tok.inst.root.scale.setScalar(e.scale);
      // voladors petits a l'alçada dels grans (`FLY_SAME_HEIGHT`); estirat o mort, a terra (llisca, no salta)
      {
        const fly = model ? FLY_SAME_HEIGHT[model.rig] : undefined;
        const lying = t.defeated || (t.hp !== null && t.hp <= 0) || t.conditions.includes('unconscious') || t.conditions.includes('prone');
        const want = fly && model && !lying ? Math.max(0, fly.hover * (modelScaleFor(model.mida, (model.escala || 1) * (t.scale || 1), fly.size) - e.scale)) : 0;
        e.lift += (want - e.lift) * Math.min(1, dt * 3);
        if (Math.abs(want - e.lift) < 0.002) e.lift = want;
        if (e.tok.inst) e.tok.inst.root.position.y = e.lift;
      }
      const mini = e.tok.mini;
      if (mini) {
        const p = e.tok.root.position, cp = this.camera.position;
        const down = t.defeated || (t.hp !== null && t.hp <= 0) || t.conditions.includes('unconscious') || t.conditions.includes('prone');
        mini.update(dt, rM, e.tok.root.rotation.y, Math.atan2(cp.x - p.x, cp.z - p.z), e.tok.heading, down, e.loco?.v ?? 0, now);
        e.heightM = mini.height() * rM;
      }
      // Halos a terra com al 2D: estats, color (torn, ressaltar enemics) i selecció del DM. Amb miniatura,
      // a la cara de dalt de la base (la base els tapava).
      e.halo.mesh.rotation.y = -e.tok.root.rotation.y;
      e.halo.mesh.position.y = mini ? MINI_BASE_H * rM + 0.006 : 0.03;
      e.halo.update({ ...t, selected: t.selected && f.isDM }, ppm, t.alpha, now);
      e.tok.root.visible = t.alpha > 0.02;
      e.tok.setOpacity(Math.min(1, t.alpha));
      e.tok.frozen = t.conditions.includes('petrified');
      this.statusLook(e, t, rM);
      e.tok.talking = f.talkKey === t.key;
      e.tok.setState(snaps.get(t.key)!, delays.get(t.key) ?? 0);
      // roba simulada (v6.78): només a prop de la càmera (lluny no es veu i costa ~0,2 ms per model)
      e.tok.clothNear = this.camera.position.distanceToSquared(e.tok.root.position) < CLOTH_DIST * CLOTH_DIST;
      if (pc) {
        const t0 = performance.now();
        e.tok.update(dt);
        pc.mixer += performance.now() - t0;
        if (t.key === perf3d.track) {
          const ai = e.tok.animInfo();
          pc.track = { x: e.tok.root.position.x, z: e.tok.root.position.z, ts: ai?.ts ?? 0, clip: ai?.clip ?? '', at: ai?.at ?? 0, dur: ai?.dur ?? 0, native: ai?.native ?? 0, lag: e.loco ? Math.hypot(e.loco.tx - e.loco.x, e.loco.tz - e.loco.z) : 0, pose: e.tok.poseStepDeg() };
        }
      } else e.tok.update(dt);
    }
    this.syncWalls(f, dt);
    this.vfx.update(dt);
    for (const [k, e] of this.entries) {
      if (!seen.has(k)) { e.tok.dispose(); e.halo.dispose(); e.fx.dispose(); this.entries.delete(k); }
    }
    // postprocés dels efectes del joc (Darken Environment, Radial Blur, Color Grading…), a la composició HDR
    this.fxHdr.post = fxPostProcess(this.scene);
    const draw = () => withFxShake(this.scene, this.camera, reducedMotion(), () => this.fxHdr.renderScene(this.renderer, this.scene, this.camera));
    if (!pc) { draw(); return; }
    pc.dt = dt;
    const tR = performance.now();
    pc.scene = tR - tScene;
    const qq = knobs.gpuTimer ? this.gpuBegin() : null;
    draw();
    if (qq) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      gl.endQuery(this.gpuQ!.ext!.TIME_ELAPSED_EXT);
      this.gpuQ!.pending.push(qq);
    }
    pc.render = performance.now() - tR;
    pc.calls = this.renderer.info.render.calls;
    pc.tris = this.renderer.info.render.triangles;
    perf3d.info.textures = this.renderer.info.memory.textures;
    perf3d.info.geometries = this.renderer.info.memory.geometries;
    perf3d.info.programs = this.renderer.info.programs?.length ?? 0;
    perf3d.info.overlayPx = `${this.overlay.width}x${this.overlay.height}`;
  }

  /**
   * Estats al model (v6.69): partícules (estrelles, cors, bombolles…) i el tint de la pell, com les
   * figuretes de l'app Píxel. No a les derrotades ni a les que el jugador no ha de veure.
   */
  private statusLook(e: Entry, t: TokenInput, rM: number): void {
    const show = !t.defeated && !t.invis && t.alpha > 0.02;
    const tt = reducedMotion() ? 0.4 : performance.now() / 1000;
    const tint = t.alpha > 0.02 ? statusTint(t.conditions, tt) : null;
    e.tok.setTint(tint);
    e.tok.mini?.setTint(tint, t.defeated);
    if (!show && !e.fx.group.visible) return;
    const feet = e.tok.root.position;
    const h = bodyH(e);
    if (e.tok.inst) e.tok.mouthWorld(_head); else _head.set(feet.x, feet.y + h, feet.z);
    const a: Anchors = { head: _head, feet, h, r: rM };
    e.fx.update(show ? t.conditions : [], a, tt, Math.min(1, t.alpha));
  }

  /**
   * Efectes d'un atac que acaba de començar (v6.45): la fletxa o l'arma llançada, i de les màgies la
   * llum a la mà i el projectil, el raig, l'alè o l'aura. Torna el retard del cop de la víctima, que
   * espera que el projectil arribi.
   */
  private attackFx(ae: Entry, a: { victim: string | null; kind: string; weapon?: string }, d: number, sp: SpellInput | undefined, weapon: WeaponKind | null, tokens: readonly TokenInput[]): number {
    const tok = ae.tok;
    const k = bodyK(ae);
    const victim = a.victim ? this.entries.get(a.victim) : undefined;
    const vChest: Anchor | null = victim ? () => victim.tok.chestWorld(new THREE.Vector3(), 0, 0.55) : null;
    if (a.kind === 'ranged') {
      const w = weapon ?? tok.weaponKind();
      if (!w || !vChest || !(RANGED_WEAPONS.has(w) || THROWN_WEAPONS.has(w))) return d;
      const from: Anchor = () => tok.handWorld(w === 'arc' ? 'esquerra' : 'dreta');
      const obj = makeProjectile(w);
      obj.scale.setScalar(k);
      const flight = this.vfx.missile(obj, from, vChest, Math.max(0, d - 0.1), THROWN_WEAPONS.has(w) && w !== 'llança' && w !== 'javelina');
      return Math.max(d, d - 0.1 + flight);
    }
    if (a.kind !== 'cast' && a.kind !== 'cast_long') return d;
    const type = sp?.type ?? (a.weapon && !isWeaponKind(a.weapon) ? a.weapon : undefined);
    const look: GameLook = { ...spellLook(type, sp?.color), game: type ? catalogNow()?.vfx?.[type] ?? null : null };
    const hand: Anchor = () => tok.handWorld('dreta');
    const feetA: Anchor = () => tok.root.getWorldPosition(new THREE.Vector3());
    const lead = Math.max(0.25, d);
    tok.root.updateMatrixWorld(true);
    // Destí: el pit de qui la rep, o el punt on s'ha llançat l'efecte (a l'alçada del pit). Una àrea (Bola de foc) cau on
    // s'ha clicat encara que hi hagi algú; la resta s'enganxa al centre del token (`spellAimPoint`).
    let to: Anchor | null = vChest;
    const pt = sp?.to;
    const vPos = a.victim ? tokens.find(t => t.key === a.victim) : undefined;
    if (pt && (!to || !vPos || Math.hypot(vPos.x - pt.x, vPos.y - pt.y) > 0.2 * ppm0(this.frame))) {
      const v = this.chestAt(pt, k);
      // Un efecte que acaba on comença (sobre el mateix que el llança) no viatja.
      const me = tok.root.getWorldPosition(new THREE.Vector3());
      if (Math.hypot(v.x - me.x, v.z - me.z) > 1.2 * k) to = () => v;
    }
    if (type && GAME_FX_TYPES.has(type)) {
      const by: Caster = {
        hand, handL: () => tok.handWorld('esquerra'), feet: feetA, mouth: () => tok.mouthWorld(),
        facing: () => new THREE.Vector3(Math.sin(tok.heading), 0, Math.cos(tok.heading)), obj: () => tok.root, rig: tok.inst?.rig?.id, k,
      };
      return Math.max(d, this.gameCast(type, by, to, victim ?? null, lead, look.count, sp, left => this.plainSpell(ae, look, type, hand, feetA, to, left, k, d)));
    }
    return this.plainSpell(ae, look, type, hand, feetA, to, lead, k, d);
  }

  /** Un punt del mapa a l'alçada del pit. */
  private chestAt(p: { x: number; y: number }, k: number): THREE.Vector3 {
    const w = mapToWorld(this.frame, p);
    return new THREE.Vector3(w.x, this.groundY(w.x, w.z) + 0.9 * k, w.z);
  }

  /**
   * Màgies amb els efectes del joc sencers (bg3fx, v6.95): preparar, llançar, raig/projectil, impacte i capes. Torna quan
   * arriba (s). El primer cop s'ha de carregar (sense apuntar no s'ha pogut fer abans): el gest ja comença i els efectes s'hi
   * afegeixen quan arriben. Si els fitxers del joc no hi són, `plain`: les formes d'abans, i el dibuix 2D a terra.
   */
  private gameCast(type: string, by: Caster, to: Anchor | null, victim: Entry | null, lead: number, count: number, sp: SpellInput | undefined, plain: (left: number) => void): number {
    const area = sp ? this.areas.get(sp.id) : undefined;
    if (area) area.shown = true;
    const cast = (left: number) => this.vfx.gameSpell(type, {
      hand: by.hand, handL: by.handL, feet: by.feet, mouth: by.mouth, to, facing: by.facing,
      casterObj: by.obj, targetObj: () => victim?.tok.root ?? null, rig: by.rig, targetK: victim ? bodyK(victim) : 1,
      near: sp?.to && (() => this.chestAt(sp.to!, by.k)),
    }, left, by.k, count, area ? surfaceOf(area) : { radius: this.areaRadius(sp) });
    // El dibuix 2D es queda a les àrees que segueixen al mapa sense superfície al joc (Son). La Mà de mag ja és la criatura
    // invocada del joc, animada (v7.57): fora la mà 2D.
    const mine = (ok: boolean) => { if (sp) this.spells3d.set(sp.id, ok && (!sp.keep || hasSurface(type))); };
    const t0 = performance.now();
    const land = (s: number) => { if (sp) this.landing.set(sp.id, performance.now() + s * 1000); return s; };
    // Carregada però amb els programes encara per enllaçar: esperar-los (com a molt 1,5 s) en lloc d'encallar la imatge
    // al primer fotograma (v7.72).
    const warmed = !GAME_FX_TYPES.has(type) || !!this.warmer?.ready(type);
    const arrive = warmed ? cast(lead) : null;
    if (arrive !== null) { mine(true); return land(arrive) + 0.1; }
    if (sp) this.spells3d.set(sp.id, true);
    this.warm(type);
    void preloadGameSpell(type).then(async ok => {
      if (ok && !this.dead && this.warmer) await this.warmer.whenReady(type, WARM_WAIT_MS);
      if (this.dead) return;
      const left = Math.max(0.1, lead - (performance.now() - t0) / 1000);
      const late = ok ? cast(left) : null;
      mine(late !== null);
      if (late !== null) land(late);
      else { if (sp) this.landing.delete(sp.id); plain(left); }
      wake();
    });
    const from = by.hand(), at = to?.();
    return land(lead + (from && at ? from.distanceTo(at) / 14 : 0));
  }

  /** Una màgia que no surt de cap token (un parany, un traç lliure del DM): neix sobre el punt, a l'alçada d'una mà. */
  private looseFx(sp: SpellInput, tokens: readonly CueToken[]): void {
    const type = sp.type;
    if (!type || !GAME_FX_TYPES.has(type)) return;
    const w = mapToWorld(this.frame, sp), ppm = ppm0(this.frame);
    const feet = new THREE.Vector3(w.x, this.groundY(w.x, w.z), w.z), hand = feet.clone().add(new THREE.Vector3(0, 1.2, 0));
    const end = sp.to && Math.hypot(sp.to.x - sp.x, sp.to.y - sp.y) > 0.5 * ppm ? this.chestAt(sp.to, 1) : null;
    const dir = end ? end.clone().sub(hand).setY(0).normalize() : new THREE.Vector3(0, 0, 1);
    const onTok = sp.to ? tokenAtPoint(tokens, sp.to.x / ppm, sp.to.y / ppm) : null;
    const victim = (onTok && this.entries.get(onTok)) || null;
    const by: Caster = { hand: () => hand.clone(), handL: () => hand.clone(), feet: () => feet.clone(), mouth: () => hand.clone(), facing: () => dir.clone(), obj: () => null, k: 1 };
    this.gameCast(type, by, end && (() => end.clone()), victim, 0.4, spellLook(type, sp.color).count, sp, () => {});
  }

  /** Radi (m) de l'àrea d'una màgia a l'app. */
  private areaRadius(sp: SpellInput | undefined): number | undefined {
    return sp?.areaFt ? sp.areaFt / 5 * (this.lastView?.gridSize ?? 0) / ppm0(this.frame) || undefined : undefined;
  }

  /** Les àrees que es queden al mapa: on és cada una (el DM les arrossega) i si encara hi és. */
  private syncAreas(f: FrameInput): void {
    const here = new Set<string>();
    for (const s of f.spells ?? []) {
      if (!s.keep || s.dark) continue;
      here.add(s.id);
      const w = mapToWorld(this.frame, s.to ?? s), y = this.groundY(w.x, w.z);
      const a = this.areas.get(s.id);
      if (a) a.at.set(w.x, y, w.z);
      else this.areas.set(s.id, { at: new THREE.Vector3(w.x, y, w.z), radius: this.areaRadius(s), on: true, shown: false });
    }
    for (const [id, a] of this.areas) if (!here.has(id)) { a.on = false; this.areas.delete(id); }
  }

  /**
   * Després dels conjurs d'aquest fotograma: les àrees que ningú ha llançat (ja eren al mapa en obrir l'escena, o s'acaben
   * d'il·luminar) hi surten soles, i les màgies que l'escena no ha pogut fer queden per a la capa 2D.
   */
  private settleSpells(spells: readonly SpellInput[]): void {
    for (const s of spells) {
      const a = this.areas.get(s.id), type = s.type;
      if (a && !a.shown && type && GAME_FX_TYPES.has(type)) {
        a.shown = true;
        const put = () => a.on && this.vfx.gameSurface(type, surfaceOf(a));
        if (gameSpellReady(type)) this.spells3d.set(s.id, put());
        else {
          this.spells3d.set(s.id, true);
          void preloadGameSpell(type).then(ok => {
            if (this.dead || !this.spells3d.has(s.id)) return;
            this.spells3d.set(s.id, ok && put());
            wake();
          });
        }
      } else if (!this.spells3d.has(s.id)) this.spells3d.set(s.id, false);
    }
    const here = new Set(spells.map(s => s.id));
    for (const id of this.spells3d.keys()) if (!here.has(id)) { this.spells3d.delete(id); this.landing.delete(id); }
  }

  /** Una màgia sense els efectes del joc: llum a la mà i una forma (projectil, raig, alè, aura). Torna quan arriba. */
  private plainSpell(ae: Entry, look: GameLook, type: string | undefined, hand: Anchor, feetA: Anchor, to: Anchor | null, lead: number, k: number, d: number): number {
    const tok = ae.tok;
    // Flaix del joc a la mà quan surt el conjur (el `CastEffect`), sigui quina sigui la forma.
    this.vfx.castFlash(hand, look, lead, k, feetA);
    if (look.shape === 'aura') {
      this.vfx.handGlow(hand, look, lead, k, feetA);
      const feet: Anchor = () => tok.root.getWorldPosition(new THREE.Vector3());
      this.vfx.aura(feet, look, Math.max(0.6, (ae.input?.R ?? 30) / this.frame.pxPerMetre) * 1.2, k);
      return d;
    }
    if (look.shape === 'breath') {
      const mouth: Anchor = type === 'burning_hands' ? hand : () => tok.mouthWorld();
      if (type === 'burning_hands') this.vfx.handGlow(hand, look, lead, k);
      if (to) this.vfx.breath(mouth, to, look, lead * 0.85, k);
      return to ? Math.max(d, lead * 0.85 + 0.3) : d;
    }
    this.vfx.handGlow(hand, look, lead + 0.1, k, feetA);
    if (!to || look.shape === 'hands') return d;
    if (look.shape === 'touch') {
      const tt = to;
      window.setTimeout(() => { const p = tt(); if (p) this.vfx.burst(p, look, k); }, lead * 1000);
      return d;
    }
    if (look.shape === 'ray') { this.vfx.ray(hand, to, look, lead, k); return Math.max(d, lead + 0.12); }
    const arrive = this.vfx.bolt(hand, to, look, lead, k);
    return Math.max(d, arrive);
  }

  /** Passades i materials de l'escena a punt per als efectes, abans de la primera màgia (cada 2 s, barat si no hi ha res nou). */
  private primeAt = 0;
  private primeFx(now: number): void {
    if (now - this.primeAt < 2000 || !this.entries.size) return;
    this.primeAt = now;
    this.warmer ??= new FxWarmer(this.renderer, this.fxHdr, this.scene, this.camera);
    this.warmer.primeScene();
  }

  /** que una màgia estigui a punt abans de sortir */
  private warm(type: string): void {
    if (!GAME_FX_TYPES.has(type)) return;
    this.warmer ??= new FxWarmer(this.renderer, this.fxHdr, this.scene, this.camera);
    this.warmer.add(type, () => [...this.entries.values()].find(e => e.tok.inst)?.tok.root ?? null);
  }

  private dead = false;
  dispose(): void {
    this.dead = true;
    this.vfx.dispose();
    this.warmer?.dispose();
    this.fxHdr.dispose();
    this.clearMap();
    this.walls?.dispose();
    this.props?.dispose();
    for (const e of this.entries.values()) e.tok.dispose();
    this.entries.clear();
    this.bgTex?.dispose();
    this.bgBitmap?.bmp.close();
    this.bgBitmap = null;
    this.ovTex.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

const ppm0 = (f: MapFrame) => f.pxPerMetre > 0 ? f.pxPerMetre : 1;

const surfaceOf = (a: Area): SurfaceArea => ({ at: () => a.at, radius: a.radius, stay: () => a.on });

/**
 * Material de l'escenari amb la capa 2D. Terres (normal amunt): la capa es barreja amb el color,
 * projectada des de dalt (uv = x, z del món / mida del mapa). Parets i objectes: només la foscor
 * (capa gairebé opaca i fosca) mirada 35 cm davant de la cara, que apaga el color i l'emissió.
 */
function mapMaterial(src: THREE.Material, u: Record<string, THREE.IUniform>, cut: THREE.Plane): THREE.Material {
  const m = src.clone();
  m.clippingPlanes = [cut];
  // Amb el sostre tallat es veu l'interior de les parets: les cares del darrere es pinten com una
  // tapa negra (vegeu `gl_FrontFacing` més avall), com el tall de BG3.
  m.side = THREE.DoubleSide;
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos3;\nvarying vec3 vWNrm3;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos3 = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm3 = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos3;
varying vec3 vWNrm3;
uniform sampler2D uOv;
uniform vec2 uOvSize;
float ovDark3 = 0.0;
vec4 ovAt3(vec2 xz) {
  vec2 uv = xz / uOvSize;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  vec4 c = texture2D(uOv, vec2(uv.x, 1.0 - uv.y));
  return vec4(pow(c.rgb, vec3(2.2)), c.a);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
{
  vec3 n3 = normalize(vWNrm3);
  if (n3.y > 0.5) {
    vec4 ov = ovAt3(vWPos3.xz);
    diffuseColor.rgb = mix(diffuseColor.rgb, ov.rgb, ov.a);
    float lum = dot(ov.rgb, vec3(0.2126, 0.7152, 0.0722));
    ovDark3 = smoothstep(0.6, 0.95, ov.a) * (1.0 - smoothstep(0.03, 0.2, lum));
  } else {
    vec2 h = length(n3.xz) > 0.01 ? normalize(n3.xz) : vec2(0.0);
    vec4 ov = ovAt3(vWPos3.xz + h * 0.35);
    float lum = dot(ov.rgb, vec3(0.2126, 0.7152, 0.0722));
    ovDark3 = smoothstep(0.6, 0.95, ov.a) * (1.0 - smoothstep(0.03, 0.2, lum));
    diffuseColor.rgb *= 1.0 - ovDark3;
  }
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 - ovDark3;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n// La foscor apaga també els reflexos (un terra negre amb rugositat encara brillava).\ngl_FragColor.rgb *= 1.0 - ovDark3;\nif (!gl_FrontFacing) gl_FragColor = vec4(vec3(0.035, 0.032, 0.03) * (1.0 - ovDark3), 1.0);');
  };
  m.customProgramCacheKey = () => 'divas-map3d';
  return m;
}

/** Mapa d'alçades d'un escenari: el PNG (RGBA, 16 bits en R i G) llegit per un canvas. */
function loadHeightmap(m: CatalogMap): Promise<HeightMap | null> {
  const lim = m.limits;
  if (!m.alcades || !lim) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        // Sense premultiplicar ni gestió de color: els bytes han de sortir tal qual.
        const ctx = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
        if (!ctx) { resolve(null); return; }
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        resolve(decodeHeightmap(d, c.width, c.height, m.alcadaMax || 1, lim));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = assetUrl(m.alcades!);
  });
}

/** Part del cercle de terra (del radi del token) que també agafa el token amb el clic (v7.64). */
const GROUND_GRAB = 0.6;

/** L'objecte i tots els seus pares són visibles (el raycaster de three.js no ho mira). */
function visibleChain(o: THREE.Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/**
 * Distància al primer triangle visible del model que toca el raig (malles amb esquelet amb la posa
 * del moment), o null. Les capses i esferes de la geometria són les de la posa de repòs i podrien
 * descartar un braç estirat: durant la crida es desactiven (es restauren a l'acte).
 */
function meshHit(ray: THREE.Raycaster, root: THREE.Object3D): number | null {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && visibleChain(m)) meshes.push(m); });
  const saved = meshes.map(m => [m.geometry.boundingSphere, m.geometry.boundingBox] as const);
  const big = new THREE.Sphere(new THREE.Vector3(), 1e9);
  try {
    for (const m of meshes) { m.geometry.boundingSphere = big; m.geometry.boundingBox = null; }
    let best: number | null = null;
    for (const it of ray.intersectObjects(meshes, false)) {
      const mat = (it.object as THREE.Mesh).material as THREE.Material | THREE.Material[];
      const mm = Array.isArray(mat) ? mat[it.face?.materialIndex ?? 0] : mat;
      if (mm && (mm.visible === false || (mm.transparent && mm.opacity < 0.05))) continue;
      best = it.distance; break;
    }
    return best;
  } finally {
    meshes.forEach((m, i) => { m.geometry.boundingSphere = saved[i][0]; m.geometry.boundingBox = saved[i][1]; });
  }
}
