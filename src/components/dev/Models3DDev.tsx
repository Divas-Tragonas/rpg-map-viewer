'use client';
/**
 * /dev/models3d — banc de proves: carrega un model del catàleg amb el seu rig, reixeta d'1 m,
 * cilindre de referència d'1,8 m i llums. Paràmetres d'URL:
 *   ?model=<id>&slot=<slot>&t=<0..1>&view=front|34|side|face|magia&q=hi|lo
 *   &arma=<espasa|arc|…> (v6.45: l'arma a la mà, `attackFx.WEAPON_KINDS`)
 *   &magia=<fireball|ray_of_frost|…> (v6.45: llança la màgia cap a un punt davant, cada 2,5 s)
 *   &dist=<m> distància del destí (per defecte 8 m, com als vídeos del joc; view=magiaprop: 3,2 m i la càmera d'abans)
 *   &prep=<s> segons de preparar abans de llançar (per defecte 1; el personatge s'atura a l'inici del gest)
 * Imatge (v6.95 ronda 2): renderitzador HDR (outputBufferType HalfFloat, MSAA), efectes del joc en una passada HDR
 * pròpia amb la profunditat de l'escena (bg3fx/materials/hdr.ts) i un sol tonemapping ACES + sRGB al final.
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
import { preloadGameSpell } from '@/lib/three/bg3fx/spell';
import { loadFxSpells } from '@/lib/three/bg3fx/data';
import { fxPostProcess, withFxShake } from '@/lib/three/bg3fx/player';
import { FX_BLOOM, FX_CURVE, setFxExposure, FxHdr } from '@/lib/three/bg3fx/material';
import { isWeaponKind, spellLook } from '@/lib/three/attackFx';

/** Màgies que a la demo es fan sobre un mateix (com el vídeo del joc de la Invisibilitat); a l'app ho diu on clica el DM. */
const SELF_DEMO = new Set(['vanish', 'mage_armor']);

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
  // màgies d'una criatura (ronda 3, petició d'agent 4): si les claus de text de la màgia (spells.json `claus`) no tenen
  // l'esquelet del model (p. ex. eye_ray només SPEC_A), qui llança passa a ser un model del catàleg amb aquell esquelet
  // (l'espectador): els ossos Dummy_* i el gest són els seus. &rigmagia=0 ho desactiva.
  useEffect(() => {
    const mg = params.get('magia');
    if (!cat || !modelId || !mg || params.get('rigmagia') === '0') return;
    let off = false;
    void loadFxSpells().then(sp => {
      const claus = sp?.[mg]?.claus;
      const rig = modelById(cat, modelId)?.rig;
      if (off || !claus || !rig || claus[rig]) return;
      const alt = cat.models.find(m => claus[m.rig]);
      if (alt) { console.info(`[3D] ${mg}: només té claus de ${Object.keys(claus).join(', ')} → qui llança és ${alt.id}`); setModelId(alt.id); }
    });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat, modelId]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !cat || !modelId) return;
    let disposed = false;
    // HDR: three pinta l'escena en un target HalfFloat amb MSAA i fa el tonemapping + sRGB un sol cop al final
    // (WebGLOutput de three 0.187); els efectes s'hi afegeixen en lineal (FxHdr) abans del tonemapping, com al joc
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true, outputBufferType: THREE.HalfFloatType });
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
    const fxHdr = new FxHdr();
    // màgies (view=magia*): l'escena exposada com la del joc de dia (mitjana logarítmica 0,104, `__m3dLum`), perquè la
    // claror dels efectes, que és la del joc, hi tingui el mateix pes (docs/3d-bg3-lsfx.md §7.2)
    const fxView = view.startsWith('magia'), expo = fxView ? 0.452 : 1;
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3020, 1.2 * expo));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2 * expo);
    sun.position.set(3, 6, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    scene.add(sun);
    const grid = new THREE.GridHelper(10, 10, 0x8899aa, 0x556070);
    scene.add(grid);
    const floor = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: 0.35 }));
    // màgies (view=magia*): terra gris il·luminat de 60 m i fons de cel apagat, com els exteriors dels vídeos del joc
    if (fxView) {
      floor.geometry = new THREE.PlaneGeometry(60, 60);
      floor.material = new THREE.MeshStandardMaterial({ color: 0x8a8984, roughness: 0.95, metalness: 0 });
      sun.shadow.camera.left = -12; sun.shadow.camera.right = 12; sun.shadow.camera.top = 12; sun.shadow.camera.bottom = -12;
      sun.shadow.camera.far = 60; sun.position.set(6, 12, 3);
      sun.shadow.camera.updateProjectionMatrix();
    }
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const ref = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.8, 16), new THREE.MeshStandardMaterial({ color: 0xd04040 }));
    ref.position.set(-1.5, 0.9, 0);
    scene.add(ref);
    if (!showUi) { grid.visible = false; ref.visible = false; scene.background = fxView ? new THREE.Color(0x7d8a99).multiplyScalar(expo) : null; }
    const bg = params.get('bg');   // p. ex. bg=8a8f99: fons clar per veure cabells foscos
    if (bg && /^[0-9a-f]{6}$/i.test(bg)) scene.background = new THREE.Color('#' + bg);

    const camera = new THREE.PerspectiveCamera(35, host.clientWidth / host.clientHeight, 0.05, 200);
    const fxEffect = fxHdr.outputEffect(scene, camera);
    renderer.setEffects([fxEffect]);
    // els efectes (capa FX_LAYER) només a la seva passada; sense efectes visibles, la passada no es fa
    const render = () => { fxHdr.tag(scene); fxHdr.post = fxPostProcess(scene); fxEffect.enabled = fxHdr.needed(); withFxShake(scene, camera, false, () => renderer.render(scene, camera)); };
    // calibratge de l'exposició dels efectes (docs/3d-bg3-lsfx.md §7.1): luminància de l'escena (sense efectes) al buffer
    // HDR abans del tonemapping, mitjana aritmètica i logarítmica (la del PPExposure del joc és d'histograma en log2)
    (window as unknown as { __m3dLum?: () => { mean: number; logMean: number } }).__m3dLum = () => {
      fxHdr.tag(scene);
      const rt = new THREE.WebGLRenderTarget(160, 90, { type: THREE.FloatType });
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      const px = new Float32Array(160 * 90 * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, 160, 90, px);
      renderer.setRenderTarget(null);
      rt.dispose();
      let m = 0, lg = 0;
      for (let i = 0; i < px.length; i += 4) { const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; m += l; lg += Math.log2(Math.max(l, 1e-4)); }
      const n = px.length / 4;
      return { mean: m / n, logMean: 2 ** (lg / n) };
    };
    scene.userData.bg3fxCamera = camera;   // cintes dels efectes del joc (bg3fx)
    const m = modelById(cat, modelId);
    const h = m?.alcada ?? 1.8;
    const dist = Math.max(3.5, h * 2.6);
    // back / back34: esquena (revisar capes, pelatge i roba del darrere)
    const ang = ({ front: 0, side: Math.PI / 2, back: Math.PI, back34: Math.PI * 0.75 } as Record<string, number>)[view] ?? Math.PI / 4;
    // distància del destí de les màgies: 8 m (els vídeos del joc: 6-12 m) o la d'abans (3,2 m) a view=magiaprop
    const DIST = Number(params.get('dist')) || (view === 'magiaprop' ? 3.2 : 8);
    if (view === 'magia') {
      // com els vídeos del joc: des de dalt i de biaix, qui llança a l'esquerra i el destí a la dreta
      const k = h / 1.8;
      camera.fov = 40;
      camera.position.set(-DIST * 0.95 * k, DIST * 0.62 * k, DIST * 0.05 * k);
      camera.lookAt(0, 0.6 * k, DIST * 0.5 * k);
      camera.updateProjectionMatrix();
    } else if (view === 'magiaprop') {
      // de costat i a prop: es veu qui llança i el destí de les màgies (3,2 m davant), v6.89
      const k = h / 1.8;
      camera.position.set(5 * k, 2.2 * k, 2.4 * k);
      camera.lookAt(0, 0.9 * k, 1.6 * k);
    } else if (view === 'magiadalt') {
      // des de dalt (decals i formes a terra de les màgies)
      const k = h / 1.8;
      camera.position.set(0.01, 14 * k, 1.6 * k);
      camera.lookAt(0, 0, 1.6 * k);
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
      // &cam=x,y,z&at=x,y,z[&fov=35]: càmera lliure (primers plans de detall, p. ex. les dents de l'espectador)
      const camQ = params.get('cam')?.split(',').map(Number), atQ = params.get('at')?.split(',').map(Number);
      if (camQ?.length === 3 && atQ?.length === 3 && [...camQ, ...atQ].every(Number.isFinite)) {
        if (params.get('fov')) { camera.fov = Number(params.get('fov')) || camera.fov; camera.updateProjectionMatrix(); }
        camera.position.set(camQ[0], camQ[1], camQ[2]);
        camera.lookAt(atQ[0], atQ[1], atQ[2]);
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
      const mg = new URLSearchParams(window.location.search).get('magia');
      const only = new URLSearchParams(window.location.search).get('fxonly');
      if (only) (globalThis as { __bg3fxOnly?: string }).__bg3fxOnly = only;
      const hora = new URLSearchParams(window.location.search).get('fxhora');
      if (hora !== null) (globalThis as { __bg3fxEpoch?: number }).__bg3fxEpoch = Number(hora);
      // exposició dels efectes abans del tonemapping (proves de calibratge): ?fxexp=0.3
      const fxexp = Number(new URLSearchParams(window.location.search).get('fxexp'));
      if (fxexp > 0) setFxExposure(fxexp);
      const fxcurve = new URLSearchParams(window.location.search).get('fxcurve');
      if (fxcurve !== null) FX_CURVE.value = Number(fxcurve);
      // resplendor dels efectes: ?fxbloom=0 la treu, 1 = la del joc
      const fxbloom = new URLSearchParams(window.location.search).get('fxbloom');
      if (fxbloom !== null) FX_BLOOM.value = Number(fxbloom);
      // els efectes del joc (bg3fx) es carreguen abans de donar la pàgina per a punt (captures)
      void (mg ? preloadGameSpell(mg) : Promise.resolve(false)).then(() => { (window as unknown as { __m3dReady?: boolean }).__m3dReady = true; });
    }).catch(err => { console.error('[3D] error carregant', modelId, err); setInfo('ERROR: ' + String(err)); });

    // ?diana=<model>: un segon personatge al destí de les màgies (3,2 m davant), per a impactes i capes sobre el cos
    const dianaId = params.get('diana');
    let diana: Token3D | null = null;
    if (dianaId) {
      const dt0 = new Token3D(dianaId);
      diana = dt0;
      scene.add(dt0.root);
      instantiateModel(cat, dianaId, q).then(inst => {
        if (disposed) return;
        applyModelEnv(inst.inner, envI > 0 ? modelEnvMap(renderer) : null, envI);
        dt0.gameWeapons = gameWeaponsFor(cat, dianaId, q);
        dt0.attach(inst);
        // Light encén l'arma de qui la rep: al joc cal que en porti una (HasWeaponInMainHand)
        if (params.get('magia') === 'light') dt0.holdWeapon(dt0.ownWeaponKind() ?? 'espasa');
        const k0 = (modelById(cat, modelId)?.alcada ?? 1.8) / 1.8;
        dt0.root.position.set(0, 0, DIST * k0);
        // de cara a qui llança (sense faceTowards, `update` la tornava a girar d'esquena)
        dt0.heading = Math.PI; dt0.root.rotation.y = Math.PI; dt0.faceTowards(0, -1);
        dt0.play('idle' as Slot, true);
        dt0.forceBase = 'idle' as Slot;
      }).catch(err => console.error('[3D] diana', err));
    }
    const vfx = new Vfx(scene);
    const magia = params.get('magia');
    let nextCast = 0.6, tt = 0;
    const PREP = params.get('prep') !== null ? Math.max(0, Number(params.get('prep')) || 0) : 1;
    let prepLeft = 0;
    const prepTick = (dt: number) => { if (prepLeft > 0 && (prepLeft -= dt) <= 0) tok.frozen = false; };
    const castOnce = () => {
      if (!magia || !tok.inst) return;
      const look: GameLook = { ...spellLook(magia), game: cat?.vfx?.[magia] ?? null };
      // preparar: el gest de llançar s'atura PREP s al principi (el joc hi fa la fase de preparar) i després continua
      // (spell.ts: la preparació va de 0 a `prep` i el clip de llançar comença llavors; la clau Cast cau a prep + d)
      const d = Math.max(0.3, tok.attack(magia.startsWith('breath') ? 'cast_long' : 'cast', null, magia));
      if (PREP > 0) { tok.frozen = true; prepLeft = PREP; }
      (window as unknown as { __m3dD?: number }).__m3dD = d + PREP;
      const k = (tok.inst.model.alcada || 1.8) / 1.8;
      const hand = () => tok.handWorld('dreta');
      const target = new THREE.Vector3(0, 1 * k, DIST * k).applyAxisAngle(new THREE.Vector3(0, 1, 0), tok.heading);
      const to = () => (diana?.inst ? diana.chestWorld(new THREE.Vector3()) : target);
      const feet = () => tok.root.getWorldPosition(new THREE.Vector3());
      // Màgies amb els efectes del joc sencers (bg3fx).
      const facing = () => new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), tok.heading);
      if (vfx.gameSpell(magia, { hand, handL: () => tok.handWorld('esquerra'), feet, mouth: () => tok.mouthWorld(), to: SELF_DEMO.has(magia) ? null : to, facing, casterObj: () => tok.root, targetObj: () => (diana?.inst ? diana.root : null), prep: PREP, rig: tok.inst.rig?.id }, d, k, look.count) !== null) return;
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
    const recMode = params.get('rec') !== null;
    const clock = new THREE.Clock();
    let raf = 0;
    let frozenFx = false;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      let dt = clock.getDelta();
      if (magia && tok.inst && tParam === null && (window as unknown as { __m3dReady?: boolean }).__m3dReady) {
        if (recMode) {
          // ?rec=1: gravació de vídeo, el rellotge només avança amb window.__m3dStep(s) (passos de 1/60 s)
          if (!frozenFx) {
            frozenFx = true;
            castOnce();
            const w = window as unknown as { __m3dStep?: (s: number) => void; __m3dRec?: boolean; __m3dBusy?: () => boolean };
            w.__m3dBusy = () => vfx.busy;   // capture_fx.mjs: quan parar de gravar
            w.__m3dStep = (sec: number) => {
              for (let t = 0; t < sec - 1e-6; t += 1 / 60) { prepTick(1 / 60); tok.update(1 / 60); diana?.update(1 / 60); vfx.update(1 / 60); }
              render();
            };
            w.__m3dRec = true;
          }
          dt = 0;
        } else if (fxAt !== null) {
          if (!frozenFx) {
            castOnce();
            for (let t = 0; t < Number(fxAt); t += 1 / 60) { prepTick(1 / 60); tok.update(1 / 60); vfx.update(1 / 60); }
            frozenFx = true;
            (window as unknown as { __m3dFx?: boolean }).__m3dFx = true;
          }
          dt = 0;
        } else {
          tt += dt;
          // ?cada=<s>: interval entre llançaments (per mesurar fps amb diverses màgies alhora)
          if (tt > nextCast) { nextCast = tt + (Number(params.get('cada')) || 2.5); castOnce(); }
        }
      }
      prepTick(dt);
      tok.update(dt);
      diana?.update(dt);
      vfx.update(dt);
      render();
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
      diana?.dispose();
      vfx.dispose();
      fxHdr.dispose();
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
