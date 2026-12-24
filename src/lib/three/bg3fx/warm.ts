/**
 * Una màgia a punt abans que surti. La primera vegada que una peça es pinta, el navegador n'ha de compilar el programa i
 * pujar-ne les textures, i amb desenes de peces la imatge s'encalla just quan surt l'efecte; a més, amb el primer efecte
 * l'escena passa a pintar-se en HDR, i cada material dels personatges i del mapa necessita un altre programa.
 *
 * Aquí es fa abans (mentre el DM apunta), a trossos i en les estones mortes entre fotogrames. Les peces de cada màgia es
 * queden amagades: mentre existeixen, three no llença els programes entre un llançament i el següent.
 */
import * as THREE from 'three';
import { fxTexture } from './data';
import type { FxHdr } from './materials/hdr';
import { playLoaded, type FxInstance } from './player';
import { preloadGameSpell, readySpell } from './spell';

/** ms de feina seguida quan no hi ha cap estona morta: poc més de mig fotograma */
const SLICE = 10;

export class FxWarmer {
  private jobs: (() => void)[] = [];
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
        for (const L of R.fx.values()) this.jobs.push(() => {
          const f = playLoaded(this.holder, L, { k: 1, at: () => null, body });
          list.push(f);
          for (const o of f.prepare()) this.jobs.push(() => this.hdr.compile(this.renderer, o, this.scene, this.camera));
        });
        for (const t of R.tex) this.jobs.push(() => this.renderer.initTexture(fxTexture(t)));
      }
      this.run();
    });
  }

  /** les passades de pantalla i els materials de l'escena que encara no tenen el programa per pintar-se en HDR */
  private sceneJobs(): void {
    if (!this.passes) { this.passes = true; this.jobs.push(() => this.hdr.compilePasses(this.renderer)); }
    this.scene.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      const list = m ? (Array.isArray(m) ? m : [m]) : [];
      if (!list.length || list.some(x => x.userData.bg3fx) || list.every(x => this.seen.has(x))) return;
      for (const x of list) this.seen.add(x);
      this.jobs.push(() => this.hdr.compile(this.renderer, o, this.scene, this.camera));
    });
  }

  private run(): void {
    if (this.running || !this.jobs.length) return;
    this.running = true;
    const work = (left: () => number) => {
      this.running = false;
      const t0 = performance.now();
      while (!this.dead && this.jobs.length && (left() > 3 || performance.now() - t0 < 1)) {
        try { this.jobs.shift()!(); } catch (e) { console.warn('[bg3fx] preparar', e); }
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
