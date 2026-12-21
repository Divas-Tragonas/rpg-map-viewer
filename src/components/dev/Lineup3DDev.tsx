'use client';
/**
 * /dev/models3d?lineup=… — filera de models a l'escala de l'app (v6.50), per comparar proporcions.
 *   ?lineup=pc_jaume,goblin_melee:S,ogre:L@53   (model[:mida 5e del token][@radi del token en px])
 *   &gs=<px de casella> (70)   &old=1 (escala d'abans: pel radi del token, 22 per defecte)   &h=<m visibles> (4)
 *
 * Mesura cada model (caixa de les malles visibles, deformades: `Box3.setFromObject(…, true)`) en posa de
 * repòs i al primer fotograma de l'idle, i l'alçada final a l'app. Ho deixa a `window.__lineup` (ho fa
 * servir `tools/divas3d/check_proportions.mjs`). Càmera fixa: totes les captures són comparables.
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { loadCatalog, modelById, type Catalog } from '@/lib/three/catalog';
import { instantiateModel } from '@/lib/three/loader';
import { applyModelEnv, modelEnvMap } from '@/lib/three/env';
import { Token3D } from '@/lib/three/Token3D';
import { modelScaleFor, SIZE_CELLS, size5e } from '@/lib/three/coords';

export interface LineupRow {
  id: string; R: number; tokenSize: string | null; mida: string; escala: number;
  alcadaCataleg: number; restH: number; idleH: number; scale: number; appH: number;
}

interface Item { id: string; size: string | null; R: number }

function parseSpec(spec: string): Item[] {
  return spec.split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const [head, r] = s.split('@');
    const [id, size] = head.split(':');
    return { id, size: size ?? null, R: Number(r) || 22 };
  });
}

/** L'escala d'abans de la v6.50: caselles del token (pel radi en px) / caselles del model. */
function legacyScale(R: number, gs: number, mida: string | undefined, escala: number): number {
  const k = ((2 * R) / (gs * 0.9)) / (SIZE_CELLS[size5e(mida) ?? 'Medium'] ?? 1);
  return Math.min(6, Math.max(0.25, k)) * escala;
}

/** Alçada de les malles que es pinten, amb la deformació de l'esquelet. */
function measure(o: THREE.Object3D): number {
  o.updateMatrixWorld(true);
  const b = new THREE.Box3();
  const shown = (x: THREE.Object3D | null): boolean => !x || (x.visible && shown(x.parent));
  o.traverse(x => {
    const m = x as THREE.Mesh;
    if (m.isMesh && shown(m)) b.union(new THREE.Box3().setFromObject(m, true));
  });
  return b.isEmpty() ? 0 : b.max.y - b.min.y;
}

export function Lineup3DDev({ spec, gs, legacy }: { spec: string; gs: number; legacy: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [cat, setCat] = useState<Catalog | null | undefined>(undefined);
  const [rows, setRows] = useState<(LineupRow & { left: number })[]>([]);

  useEffect(() => { loadCatalog().then(setCat); }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !cat) return;
    let disposed = false;
    const items = parseSpec(spec);
    const maxH = Number(new URLSearchParams(window.location.search).get('h')) || 4;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8a8f99);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3020, 1.3));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 8, 6);
    scene.add(sun);

    // Una casella = 1,5 m (com al mapa); cada model ocupa les caselles de la seva mida, amb marge.
    const cell = 1.5;
    const widths = items.map(it => Math.max(1, SIZE_CELLS[size5e(it.size ?? modelById(cat, it.id)?.mida) ?? 'Medium'] ?? 1) * cell);
    const total = widths.reduce((a, b) => a + b, 0);
    // Regles horitzontals cada 0,5 m darrere de la filera i la d'1,8 m en vermell.
    for (let y = 0.5; y <= maxH + 0.01; y += 0.5) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-total / 2 - 1, y, -2), new THREE.Vector3(total / 2 + 1, y, -2)]);
      scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x50555e })));
    }
    const g18 = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-total / 2 - 1, 1.8, -2), new THREE.Vector3(total / 2 + 1, 1.8, -2)]);
    scene.add(new THREE.Line(g18, new THREE.LineBasicMaterial({ color: 0xc03030 })));
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(total + 4, 6), new THREE.MeshStandardMaterial({ color: 0x6b7078 }));
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const camera = new THREE.PerspectiveCamera(20, host.clientWidth / host.clientHeight, 0.1, 400);
    const vf = THREE.MathUtils.degToRad(20);
    const dist = Math.max((maxH * 1.1) / 2 / Math.tan(vf / 2), (total + 1) / 2 / Math.tan(vf / 2) / camera.aspect);
    camera.position.set(0, maxH * 0.5, dist);
    camera.lookAt(0, maxH * 0.5, 0);
    camera.updateMatrixWorld();

    const env = modelEnvMap(renderer);
    const toks: Token3D[] = [];
    let x = -total / 2;
    const jobs = items.map(async (it, i) => {
      const cx = x + widths[i] / 2;
      x += widths[i];
      const m = modelById(cat, it.id);
      if (!m) { console.error(`[3D] lineup: ${it.id} no és al catàleg`); return null; }
      const inst = await instantiateModel(cat, it.id, 'hi');
      applyModelEnv(inst.inner, env);
      const restH = measure(inst.root);
      const tok = new Token3D(`l${i}`);
      toks.push(tok);
      tok.root.position.set(cx, 0, 0);
      scene.add(tok.root);
      tok.attach(inst);
      tok.pose('idle', 0);
      tok.frozen = true;
      const idleH = measure(inst.root);
      const scale = legacy ? legacyScale(it.R, gs, m.mida, m.escala || 1) : modelScaleFor(m.mida, m.escala || 1, it.size);
      tok.scale = scale;
      inst.root.scale.setScalar(scale);
      const row: LineupRow = {
        id: it.id, R: it.R, tokenSize: it.size, mida: m.mida, escala: m.escala || 1, alcadaCataleg: m.alcada,
        restH: +restH.toFixed(3), idleH: +idleH.toFixed(3), scale: +scale.toFixed(3), appH: +(idleH * scale).toFixed(3),
      };
      console.info(`[3D] lineup ${row.id}: ${row.appH} m (×${row.scale})`);
      const sp = new THREE.Vector3(cx, 0, 0).project(camera);
      return { ...row, left: (sp.x + 1) * 50 };
    });
    Promise.all(jobs).then(r => {
      if (disposed) return;
      const ok = r.filter((v): v is LineupRow & { left: number } => !!v);
      setRows(ok);
      const w = window as unknown as { __lineup?: LineupRow[]; __m3dReady?: boolean; __lineupScene?: THREE.Scene };
      w.__lineup = ok.map(x => { const c: Partial<typeof x> = { ...x }; delete c.left; return c as LineupRow; });
      w.__lineupScene = scene;   // diagnòstic (malla per malla) des de Playwright
      w.__m3dReady = true;
    }).catch(err => console.error('[3D] lineup', err));

    let raf = 0;
    const loop = () => { raf = requestAnimationFrame(loop); for (const t of toks) t.update(0); renderer.render(scene, camera); };
    loop();
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      for (const t of toks) t.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [cat, spec, gs, legacy]);

  if (cat === undefined) return <div style={{ padding: 20, color: '#ccc', background: '#111', height: '100vh' }}>Carregant catàleg…</div>;
  if (cat === null) return <div style={{ padding: 20, color: '#f88', background: '#111', height: '100vh' }}>Sense catàleg: cal DIVAS_ASSETS_DIR a .env.local.</div>;
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#111' }}>
      <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />
      <div style={{ position: 'absolute', left: 8, top: 6, font: '13px system-ui', color: '#111' }}>
        {legacy ? 'Escala d\'abans (radi del token)' : 'Escala v6.50 (mida real; mida de 5e)'} · casella {gs} px · línia vermella 1,8 m
      </div>
      <div data-testid="lineup" style={{ position: 'absolute', left: 0, right: 0, bottom: 6, height: 34, font: '12px system-ui', color: '#111' }}>
        {rows.map((r, i) => <span key={i} style={{ position: 'absolute', left: `${r.left}%`, transform: 'translateX(-50%)', textAlign: 'center', whiteSpace: 'nowrap' }}>{r.id}<br />{r.appH.toFixed(2)} m</span>)}
      </div>
    </div>
  );
}
