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
 * preparen en obrir-la (`primeScene`), no en apuntar.
 */
import * as THREE from 'three';
import { fxTexture } from './data';
import type { FxHdr } from './materials/hdr';
import { playLoaded, type FxInstance } from './player';
import { preloadGameSpell, readySpell } from './spell';

/** ms de feina seguida quan no hi ha cap estona morta: poc més de mig fotograma */
const SLICE = 10;

export class FxWarmer {
  private jobs: { tag: string; run: () => unknown }[] = [];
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
          for (const o of f.prepare()) this.jobs.push({ tag: type, run: () => this.hdr.compile(this.renderer, o, this.scene, this.camera) });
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
      this.jobs.push({ tag: 'scene', run: () => this.hdr.compile(this.renderer, o, this.scene, this.camera) });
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
    p.then(r => { if (Array.isArray(r)) this.firstUse(tag, r as THREE.Material[]); end(); }, end);
  }

  /**
   * Primer ús de cada programa ja enllaçat (v7.73). Amb ANGLE/D3D11 el primer `getUniforms` (three hi demana el registre
   * del compilador i les posicions dels uniforms) encara costava ~27 ms per programa encara que ja estigués enllaçat: 14
   * programes de l'escena = 0,4 s de parada al primer fotograma amb efectes. Es fa aquí, un per feina.
   */
  private touched = new WeakSet<object>();
  private firstUse(tag: string, mats: THREE.Material[]): void {
    if (this.dead) return;
    for (const m of mats) {
      const progs = (this.renderer.properties.get(m) as { programs?: Map<string, { getUniforms(): unknown; getAttributes(): unknown }> }).programs;
      for (const p of progs?.values() ?? []) {
        if (this.touched.has(p)) continue;
        this.touched.add(p);
        this.jobs.push({ tag, run: () => { p.getUniforms(); p.getAttributes(); } });
      }
    }
    this.run();
  }

  private run(): void {
    if (this.running || !this.jobs.length) return;
    this.running = true;
    const work = (left: () => number) => {
      this.running = false;
      const t0 = performance.now();
      while (!this.dead && this.jobs.length && (left() > 3 || performance.now() - t0 < 1)) {
        const j = this.jobs.shift()!;
        try { this.track(j.tag, j.run()); } catch (e) { console.warn('[bg3fx] preparar', e); }
      }
      if (!this.dead) this.run();
    };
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
