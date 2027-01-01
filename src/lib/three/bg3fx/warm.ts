/**
 * Una màgia a punt abans que surti. La primera vegada que una peça es pinta, el navegador n'ha de compilar el programa i
 * pujar-ne les textures, i amb desenes de peces la imatge s'encalla just quan surt l'efecte; a més, amb el primer efecte
 * l'escena passa a pintar-se en HDR, i cada material dels personatges i del mapa necessita un altre programa.
 *
 * Aquí es fa abans (mentre el DM apunta), a trossos i en les estones mortes entre fotogrames. Les peces de cada màgia es
 * queden amagades: mentre existeixen, three no llença els programes entre un llançament i el següent.
 *
 * v7.72 (banc del 3D, RTX 3060): `renderer.compile` només encarrega la feina; l'espera de debò es pagava al primer fotograma
 * que pintava la peça (`onFirstUse`: 665 ms la primera Bola de foc, 337 ms l'explosió). Ara es compila amb `compileAsync`,
 * es porta el compte del que falta per a cada màgia (`ready`, `whenReady`) i les passades i els materials de l'escena es
 * preparen en obrir-la (`primeScene`), no en apuntar. v7.74–v7.75: i, un cop enllaçat, un dibuix de prova de cada peça de
 * l'escena, espaiats.
 */
import * as THREE from 'three';
import { fxTexture } from './data';
import type { FxHdr } from './materials/hdr';
import { playLoaded, type FxInstance } from './player';
import { preloadGameSpell, readySpell } from './spell';

/** ms de feina seguida quan no hi ha cap estona morta: poc més de mig fotograma */
const SLICE = 10;
/**
 * ms entre dos dibuixos de prova (v7.75). Cada un encalla el fil 25–60 ms (l'espera és de la GPU, no cap en cap estona morta:
 * el bucle demana un fotograma a cada refresc). Seguits, mentre s'apuntava, la imatge anava a salts; així és un fotograma
 * de tant en tant. I només els de l'escena (personatges, mapa: 0,37 s dels 0,45 de la parada); els de les peces de la
 * màgia (0,07 s) es deixen per al llançament.
 */
const BIG_GAP = 200;

export class FxWarmer {
  /** `big`: feina que encalla el fil ~25–60 ms (el dibuix de prova): com a molt una cada `BIG_GAP` ms */
  private jobs: { tag: string; run: () => unknown; big?: boolean }[] = [];
  /** compilacions encarregades que el controlador encara no ha acabat, per etiqueta (el tipus de màgia o `scene`) */
  private busy = new Map<string, number>();
  /** peces amagades de cada màgia; `of`: la càrrega que preparen (una màgia oblidada i tornada a carregar es prepara de nou) */
  private kept = new Map<string, { of: unknown; list: FxInstance[] }>();
  private seen = new WeakSet<THREE.Material>();
  private holder = new THREE.Group();
  private running = false;
  private passes = false;
  private dead = false;

  constructor(private renderer: THREE.WebGLRenderer, private hdr: FxHdr, private scene: THREE.Scene, private camera: THREE.Camera) {}

  /** Prepara una màgia. `body`: un personatge qualsevol, per als materials de les capes (depenen de com és la malla). */
  add(type: string, body: () => THREE.Object3D | null): void {
    void preloadGameSpell(type).then(ok => {
      const R = ok && !this.dead ? readySpell(type) : null;
      if (!R) return;
      this.sceneJobs();
      for (const [t, k] of this.kept) if (readySpell(t) !== k.of) { for (const f of k.list) f.dispose(); this.kept.delete(t); }
      if (!this.kept.has(type)) {
        const list: FxInstance[] = [];
        this.kept.set(type, { of: R, list });
        for (const L of R.fx.values()) this.jobs.push({ tag: type, run: () => {
          const f = playLoaded(this.holder, L, { k: 1, at: () => null, body });
          list.push(f);
          for (const o of f.prepare()) this.jobs.push({ tag: type, run: () => this.compileAndDraw(type, o) });
        } });
        for (const t of R.tex) this.jobs.push({ tag: type, run: () => this.renderer.initTexture(fxTexture(t)) });
      }
      this.run();
    });
  }

  /** les passades de pantalla i els materials de l'escena que encara no tenen el programa per pintar-se en HDR */
  private sceneJobs(): void {
    if (!this.passes) { this.passes = true; this.jobs.push({ tag: 'scene', run: () => this.hdr.compilePasses(this.renderer) }); }
    this.scene.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      const list = m ? (Array.isArray(m) ? m : [m]) : [];
      if (!list.length || list.some(x => x.userData.bg3fx) || list.every(x => this.seen.has(x))) return;
      for (const x of list) this.seen.add(x);
      this.jobs.push({ tag: 'scene', run: () => this.compileAndDraw('scene', o) });
    });
  }

  /** Passades i materials de l'escena (els personatges nous també): abans que ningú llanci res. Barat si no hi ha res de nou. */
  primeScene(): void {
    if (this.dead) return;
    this.sceneJobs();
    this.run();
  }

  /** La màgia ja es pot pintar sense encallar la imatge (carregada, preparada i enllaçada, i l'escena també). */
  ready(type: string): boolean {
    if (!this.kept.has(type) || readySpell(type) !== this.kept.get(type)!.of) return false;
    const open = (t: string) => (this.busy.get(t) ?? 0) > 0 || this.jobs.some(j => j.tag === t);
    return !open(type) && !open('scene');
  }

  /** Espera `ready(type)`, com a molt `maxMs` (després, que surti igualment). */
  whenReady(type: string, maxMs: number): Promise<void> {
    const t0 = performance.now();
    return new Promise(res => {
      const look = () => (this.dead || this.ready(type) || performance.now() - t0 > maxMs ? res() : setTimeout(look, 30));
      look();
    });
  }

  private track(tag: string, p: unknown): void {
    if (!(p instanceof Promise)) return;
    this.busy.set(tag, (this.busy.get(tag) ?? 0) + 1);
    const end = () => this.busy.set(tag, (this.busy.get(tag) ?? 1) - 1);
    p.then(end, end);
  }

  /**
   * Compila sense esperar (`compileAsync`) i, quan el controlador ha enllaçat, un dibuix de debò a un target petit
   * (`FxHdr.warmDraw`, v7.74): amb ANGLE/D3D11 l'executable final del programa encara es feia al primer dibuix (~27 ms de
   * GPU per programa), i la primera màgia s'encallava igualment. Tot dins del compte de la màgia (`ready`).
   */
  private compileAndDraw(tag: string, o: THREE.Object3D): Promise<void> {
    return this.hdr.compile(this.renderer, o, this.scene, this.camera).then(() => {
      if (this.dead || tag !== 'scene') return;
      let inHolder = false;
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === this.holder) { inHolder = true; break; }
      // fora del compte de la màgia (`ready`): no la fa esperar; si no hi ha hagut estona morta, surt com abans de la v7.74
      this.jobs.push({ tag: 'draw', big: true, run: () => this.hdr.warmDraw(this.renderer, o, this.scene, this.camera, inHolder ? this.holder : undefined) });
      this.run();
    });
  }

  private lastBig = 0;
  private run(): void {
    if (this.running || !this.jobs.length) return;
    this.running = true;
    const work = (left: () => number) => {
      this.running = false;
      const t0 = performance.now();
      while (!this.dead && (left() > 3 || performance.now() - t0 < 1)) {
        // primer la feina curta; un dibuix de prova, com a molt un cada BIG_GAP ms
        let i = this.jobs.findIndex(j => !j.big);
        if (i < 0) { i = performance.now() - this.lastBig >= BIG_GAP ? this.jobs.findIndex(j => j.big) : -1; if (i < 0) break; }
        const j = this.jobs.splice(i, 1)[0];
        if (j.big) this.lastBig = performance.now();
        try { this.track(j.tag, j.run()); } catch (e) { console.warn('[bg3fx] preparar', e); }
        if (j.big) break;
      }
      if (!this.dead) this.run();
    };
    if (this.jobs.every(j => j.big)) {
      setTimeout(() => { const t0 = performance.now(); work(() => SLICE - (performance.now() - t0)); }, Math.max(16, BIG_GAP - (performance.now() - this.lastBig)));
      return;
    }
    if (typeof requestIdleCallback === 'function') requestIdleCallback(d => {
      const t0 = performance.now();
      work(() => d.didTimeout ? SLICE - (performance.now() - t0) : d.timeRemaining());
    }, { timeout: 60 });
    else setTimeout(() => { const t0 = performance.now(); work(() => SLICE - (performance.now() - t0)); }, 16);
  }

  dispose(): void {
    this.dead = true;
    this.jobs = [];
    for (const { list } of this.kept.values()) for (const f of list) f.dispose();
    this.kept.clear();
  }
}
