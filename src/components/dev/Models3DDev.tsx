'use client';
/**
 * /dev/models3d — banc de proves: carrega un model del catàleg amb el seu rig, reixeta d'1 m,
 * cilindre de referència d'1,8 m i llums. Paràmetres d'URL:
 *   ?model=<id>&slot=<slot>&t=<0..1>&view=front|34|side|face|magia&q=hi|lo
 *   &arma=<espasa|arc|…> (v6.45: l'arma a la mà, `attackFx.WEAPON_KINDS`)
 *   &magia=<fireball|ray_of_frost|…> (v6.45: llança la màgia cap a un punt 3 m davant, cada 2,5 s)
 * Amb `t`, la posa queda congelada en aquell moment del clip (per a captures). Sense, en bucle.
 * Errors (textures, ossos, clips) a la consola amb el prefix [3D].
 */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { loadCatalog, modelById, slotsOf, ALL_SLOTS, MANDATORY_SLOTS, type Catalog, type Slot } from '@/lib/three/catalog';
import { instantiateModel, auditModel, gameWeaponsFor, type Quality } from '@/lib/three/loader';
import { applyModelEnv, modelEnvMap, MODEL_ENV_INTENSITY } from '@/lib/three/env';
import { Token3D } from '@/lib/three/Token3D';
import { Vfx, type GameLook } from '@/lib/three/vfx';
import { isWeaponKind, spellLook } from '@/lib/three/attackFx';

export function Models3DDev() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [cat, setCat] = useState<Catalog | null | undefined>(undefined);
  const [info, setInfo] = useState<string>('');
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const [modelId, setModelId] = useState(params.get('model') ?? '');
  const [slot, setSlot] = useState<string>(params.get('slot') ?? 'idle');
  const tParam = params.get('t');
  const showUi = params.get('ui') !== '0';
  const view = params.get('view') ?? '34';
  const q = (params.get('q') === 'lo' ? 'lo' : 'hi') as Quality;
  // ?env=0..1: pes de l'entorn als models (per comparar; per defecte el de l'app)
  const envI = params.get('env') !== null ? Number(params.get('env')) : MODEL_ENV_INTENSITY;
  const tokRef = useRef<Token3D | null>(null);

  useEffect(() => { loadCatalog().then(c => { setCat(c); if (c && !modelId && c.models[0]) setModelId(c.models[0].id); }); }, [modelId]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !cat || !modelId) return;
    let disposed = false;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(renderer.domElement);
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    console.info('[3D] WEBGL renderer:', dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x2a2d33);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3020, 1.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(3, 6, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    scene.add(sun);
    const grid = new THREE.GridHelper(10, 10, 0x8899aa, 0x556070);
    scene.add(grid);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.35 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const ref = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.8, 16), new THREE.MeshStandardMaterial({ color: 0xd04040 }));
    ref.position.set(-1.5, 0.9, 0);
    scene.add(ref);
    if (!showUi) { grid.visible = false; ref.visible = false; scene.background = null; }
    const bg = params.get('bg');   // p. ex. bg=8a8f99: fons clar per veure cabells foscos
    if (bg && /^[0-9a-f]{6}$/i.test(bg)) scene.background = new THREE.Color('#' + bg);

    const camera = new THREE.PerspectiveCamera(35, host.clientWidth / host.clientHeight, 0.05, 100);
    const m = modelById(cat, modelId);
    const h = m?.alcada ?? 1.8;
    const dist = Math.max(3.5, h * 2.6);
    // back / back34: esquena (revisar capes, pelatge i roba del darrere)
    const ang = ({ front: 0, side: Math.PI / 2, back: Math.PI, back34: Math.PI * 0.75 } as Record<string, number>)[view] ?? Math.PI / 4;
    if (view === 'magia') {
      // de costat i lluny: es veu qui llança i el destí de les màgies (3,2 m davant), v6.89
      const k = h / 1.8;
      camera.position.set(5 * k, 2.2 * k, 2.4 * k);
      camera.lookAt(0, 0.9 * k, 1.6 * k);
    } else if (view === 'face') {
      // primer pla del cap (fase 9: revisar cara, cabells i barba)
      camera.position.set(h * 0.15, h * 0.95, h * 0.5);
      camera.lookAt(0, h * 0.92, 0);
    } else {
      camera.position.set(Math.sin(ang) * dist, h * 0.9, Math.cos(ang) * dist);
      camera.lookAt(0, h * 0.45, 0);
    }

    const tok = new Token3D(modelId);
    tokRef.current = tok;
    (window as unknown as { __tok?: Token3D }).__tok = tok;   // consola: __tok.weaponKind(), __tok.gripInfo()
    scene.add(tok.root);
    instantiateModel(cat, modelId, q).then(inst => {
      if (disposed) return;
      applyModelEnv(inst.inner, envI > 0 ? modelEnvMap(renderer) : null, envI);
      tok.weaponEnv = envI > 0 ? modelEnvMap(renderer) : null;
      tok.gameWeapons = gameWeaponsFor(cat, modelId, q);
      tok.attach(inst);
      { const bb = new THREE.Box3().setFromObject(inst.root); console.info(`[3D] ${modelId}: alçada real ${(bb.max.y - bb.min.y).toFixed(2)} m (catàleg ${inst.model.alcada})`); }
      // &arma=<tipus>, o &arma=propia: la de l'equip de la criatura al joc (armesModel).
      const arma = params.get('arma');
      if (isWeaponKind(arma)) tok.holdWeapon(arma);
      else if (arma === 'propia') tok.holdWeapon(tok.ownWeaponKind());
      console.info(`[3D] ${modelId}: punys → ${tok.gripInfo()}`);
      if (view === 'face') {
        // enquadra el cap amb la mida real del model a l'escena (l'alçada del catàleg no inclou l'escala del token)
        const box = new THREE.Box3().setFromObject(tok.root);
        const H = box.max.y - box.min.y;
        // centre al cap: l'os Head_M si el model en té (nans i mitjans tenen el cap més gran que la proporció humana)
        tok.root.updateMatrixWorld(true);
        const head = tok.root.getObjectByName('Head_M');
        const y = head ? head.getWorldPosition(new THREE.Vector3()).y + 0.035 : box.max.y - H * 0.075;
        camera.position.set(0.18, y + 0.02, 0.55);   // els caps fan gairebé la mateixa mida a totes les races
        camera.lookAt(0, y, 0);
      }
      const problems = auditModel(modelId, inst.inner);
      const have = slotsOf(cat, modelId);
      const missing = MANDATORY_SLOTS.filter(s => !have.includes(s));
      if (!have.includes('attack_melee_1') && !have.includes('attack_ranged')) missing.push('attack_melee_1');
      for (const s of missing) console.error(`[3D] ${modelId}: falta el slot obligatori ${s}`);
      for (const s of have) {
        const name = inst.rig?.slots[s];
        if (name && !inst.clips.has(name)) console.error(`[3D] ${modelId}: el clip ${name} (${s}) no és a la llibreria`);
      }
      let bones = 0;
      inst.inner.traverse(o => { if ((o as THREE.Bone).isBone) bones++; });
      setInfo(`${inst.model.nom} · ${bones} ossos · ${have.length}/${ALL_SLOTS.length} slots · ${inst.clips.size} clips` +
        (problems.length ? ` · avisos: ${problems.length}` : '') + (missing.length ? ` · FALTEN: ${missing.join(', ')}` : ''));
      if (tParam !== null) {
        const dur = tok.duration(slot as Slot);
        tok.pose(slot as Slot, Number(tParam) * dur);
        tok.frozen = true;
      } else {
        tok.play(slot as Slot, true);
        tok.forceBase = slot as Slot;   // que no torni a idle (no hi ha estat de joc)
      }
      (window as unknown as { __m3dReady?: boolean }).__m3dReady = true;
    }).catch(err => { console.error('[3D] error carregant', modelId, err); setInfo('ERROR: ' + String(err)); });

    const vfx = new Vfx(scene);
    const magia = params.get('magia');
    let nextCast = 0.6, tt = 0;
    const castOnce = () => {
      if (!magia || !tok.inst) return;
      const look: GameLook = { ...spellLook(magia), game: cat?.vfx?.[magia] ?? null };
      const d = Math.max(0.3, tok.attack(magia.startsWith('breath') ? 'cast_long' : 'cast', null, magia));
      const k = (tok.inst.model.alcada || 1.8) / 1.8;
      const hand = () => tok.handWorld('dreta');
      const target = new THREE.Vector3(0, 1 * k, 3.2 * k).applyAxisAngle(new THREE.Vector3(0, 1, 0), tok.heading);
      const to = () => target;
      const feet = () => tok.root.getWorldPosition(new THREE.Vector3());
      // Com Scene3D.attackFx: flaix de llançar, preparar a la mà i la forma de la màgia.
      vfx.castFlash(hand, look, d, k, feet);
      if (look.shape === 'aura') { vfx.handGlow(hand, look, d, k, feet); vfx.aura(feet, look, 0.8, k); }
      else if (look.shape === 'breath') vfx.breath(() => tok.mouthWorld(), to, look, d * 0.85, k);
      else {
        vfx.handGlow(hand, look, d + 0.1, k, feet);
        if (look.shape === 'ray') vfx.ray(hand, to, look, d, k);
        else if (look.shape === 'bolt') vfx.bolt(hand, to, look, d, k);
        else if (look.shape === 'touch') vfx.burst(target, look, k, 1, d);
      }
    };
    // ?fx=<s>: congela l'efecte en aquell instant (captures): s'hi arriba a passos de 1/60 s.
    const fxAt = params.get('fx');
    const clock = new THREE.Clock();
    let raf = 0;
    let frozenFx = false;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      let dt = clock.getDelta();
      if (magia && tok.inst && tParam === null) {
        if (fxAt !== null) {
          if (!frozenFx) {
            castOnce();
            for (let t = 0; t < Number(fxAt); t += 1 / 60) { tok.update(1 / 60); vfx.update(1 / 60); }
            frozenFx = true;
            (window as unknown as { __m3dFx?: boolean }).__m3dFx = true;
          }
          dt = 0;
        } else {
          tt += dt;
          if (tt > nextCast) { nextCast = tt + 2.5; castOnce(); }
        }
      }
      tok.update(dt);
      vfx.update(dt);
      renderer.render(scene, camera);
    };
    loop();
    const onResize = () => {
      renderer.setSize(host.clientWidth, host.clientHeight);
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
    };
    window.addEventListener('resize', onResize);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      tok.dispose();
      vfx.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
    // slot només s'aplica a la càrrega (els botons fan servir tokRef)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, modelId, view, q]);

  if (cat === undefined) return <div style={{ padding: 20, color: '#ccc', background: '#111', height: '100vh' }}>Carregant catàleg…</div>;
  if (cat === null) return <div style={{ padding: 20, color: '#f88', background: '#111', height: '100vh' }}>Sense catàleg: cal DIVAS_ASSETS_DIR a .env.local.</div>;
  const have = modelId ? slotsOf(cat, modelId) : [];
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#111', color: '#ddd', font: '13px system-ui' }}>
      <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} />
      {showUi && <div style={{ position: 'absolute', left: 8, top: 8, background: '#000a', padding: 8, borderRadius: 6, maxWidth: 420 }}>
        <select value={modelId} onChange={e => setModelId(e.target.value)}>
          {cat.models.map(m => <option key={m.id} value={m.id}>{m.nom} ({m.id})</option>)}
        </select>
        <div data-testid="m3d-info" style={{ margin: '6px 0' }}>{info}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {ALL_SLOTS.map(s => (
            <button key={s} disabled={!have.includes(s)}
              onClick={() => { setSlot(s); if (tokRef.current) tokRef.current.frozen = false; tokRef.current?.play(s, true); }}
              style={{ fontSize: 11, padding: '2px 5px', opacity: have.includes(s) ? 1 : 0.35, background: s === slot ? '#468' : '#333', color: '#eee', border: 0, borderRadius: 3 }}>
              {s}
            </button>
          ))}
        </div>
      </div>}
    </div>
  );
}
