'use client';
import { useEffect } from 'react';
import { renderPaintedZones, renderShapePreview } from '@/lib/render/zones';
import { advanceStrokeAnim, hasInk } from '@/lib/render/drawing';
import { renderSpells, spellShake } from '@/lib/render/spells';
import { renderTokenScene, renderTokens, renderNameTags, renderDestRing } from '@/lib/render/tokens';
import { scene3dFor, hide3D, begin3D, finish3D, sinkCtx, busy3D, project3D, view3d, effectiveCam, faces3D, cutOf, spellIn3D, flatLive, relief3D } from '@/lib/three/bridge';
import { advanceTokenSpread } from '@/lib/render/token-geom';
import { renderGrid, renderDifficult, renderGridCalib, renderMeasureRuler } from '@/lib/render/grid';
import { renderRooms, renderWalls, renderWallDraft, renderDoorDraft, renderLightSources } from '@/lib/render/darkrooms';
import { viewRect, clampCamToMap, camToView } from '@/lib/camera';
import { drawTileLive, drawTileVoid, drawTileDoorsOver, drawTileDoorEdgesOver, doorOpenById, drawObject, drawDecor } from '@/lib/tilemap/render';
import { TILE, decorCode } from '@/lib/tilemap/model';
import { objectBox } from '@/lib/tilemap/objects';
import { itemAt, itemBox, refreshItem } from '@/lib/tilemap/layers';
import { WALL_BY_ID } from '@/lib/tilemap/palette';
import { tileLiveMoves } from '@/lib/tilemap/flies';
import { FramePacer, wake, installWakeListeners, anyKey } from '@/lib/render/wake';
import { perfRaf, perfFrameStart, perfFrameEnd } from '@/lib/three/perf';
import { benchEnabled, benchInstall, benchStep } from '@/lib/three/bench';
import { renderBoardOverlay } from '@/lib/render/board';
import { spellsSettled } from '@/lib/render/spells';
import { subscribePack } from '@/lib/sprites/pack';
import type { DMRefs } from './useDMRefs';
import type { Spell, SpellPreview } from '@/types';

interface RafLoopOpts {
  setActiveSpells: (s: Spell[]) => void;
  setDmPrivateActive: (v: boolean) => void;
  broadcastDmPreview: () => void;
}

export function useRafLoop(R: DMRefs, opts: RafLoopOpts) {
  const { setActiveSpells, setDmPrivateActive, broadcastDmPreview } = opts;

  // Qualsevol render de React (un `setState` de qualsevol panell) pot haver canviat el que
  // es pinta: ritme ple una estona (veure `lib/render/wake.ts`).
  useEffect(() => { wake(); });

  useEffect(() => {
    const canvas = R.canvasRef.current; if (!canvas) return;
    let alive = true;
    const pacer = new FramePacer();
    const unWake = installWakeListeners();
    const unPack = subscribePack(wake);
    let paceSig = '';
    let prevBgStyle = '';
    let prevBgEl: HTMLElement | null = null;
    let prevBgOpacity = -1;
    let prevPixelated: boolean | null = null;
    let prevWH = '';
    let resizeBcastAt = 0;
    let sentPreview: SpellPreview | null = null;
    let previewBcastAt = 0;
    let sentCamSig = '', sentFaceSig = '';
    let camBcastAt = 0;
    // Banc de proves de fluïdesa del 3D (`/?bench=1`, `lib/three/bench.ts`).
    const unBench = benchEnabled() ? benchInstall(R, broadcastDmPreview) : null;

    const tick = () => {
      if (!alive) return;
      R.rafRef.current = requestAnimationFrame(tick);
      perfRaf();
      if (unBench) benchStep(performance.now());
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (!W || !H) return;
      // ── Ritme (veure `lib/render/wake.ts`): toca pintar aquest fotograma? ──
      {
        const md = R.mediaRef.current as (HTMLImageElement & HTMLVideoElement) | null;
        // Mida de la finestra o fons nou (o que acaba de saber la seva mida): despertar.
        const sig = `${W}x${H}|${md ? (md.naturalWidth || md.videoWidth || 0) : -1}`;
        if (sig !== paceSig) { paceSig = sig; wake(); }
        if (R.rSpellPreview.current !== sentPreview) wake();
        const spells = R.rActiveSpells.current;
        const tool = R.rDrawTool.current;
        const hot = R.dmPrivateReturnAnim.current || R.cinematicCamRef.current.active || !!R.cinematicRef.current
          || !!R.dialogHostRef.current?.active || !!R.dragRef.current
          || !!R.activeStrokeAnim.current || R.strokeQueueRef.current.length > 0
          || anyKey(R.rMovePath.current)
          || !!R.rEnemyHighlight.current || R.rHighlightAlpha.current > 0
          || !!R.rSpellPreview.current || tool === 'pointer' || R.rGridCalibrating.current
          || (spells.length > 0 && !spellsSettled(spells)) || busy3D();
        const ambient = hot || tool !== 'none'
          || R.rSelectedToken.current != null || R.rMultiSelected.current.size > 0
          || !!R.rTurn.current?.active || anyKey(R.rConditions.current)
          || R.rPaintedZones.current.length > 0 || spells.length > 0
          || tileLiveMoves(R.rTileLive.current)
          || !!R.rLightSelected.current
          || ((R.rAppStyle.current === 'pixel' || R.rAppStyle.current === '3d') && (R.rPlayers.current.length > 0 || R.rLibEnemies.current.length > 0));
        if (!pacer.due(performance.now(), hot, ambient)) return;
      }
      perfFrameStart('dm');
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; R._ctx2dRef.current = null; }
      if (!R._ctx2dRef.current) R._ctx2dRef.current = canvas.getContext('2d');
      const screenCtx = R._ctx2dRef.current!;
      let ctx = screenCtx;
      ctx.clearRect(0, 0, W, H);

      const hasMap = !!R.rMapSize.current;
      const pp = R.rPos.current;
      const media = R.mediaRef.current;
      let mw = 1920, mh = 1080;
      if (media?.tagName === 'IMG' && (media as HTMLImageElement).naturalWidth) { mw = (media as HTMLImageElement).naturalWidth; mh = (media as HTMLImageElement).naturalHeight; }
      if (media?.tagName === 'VIDEO' && (media as HTMLVideoElement).videoWidth) { mw = (media as HTMLVideoElement).videoWidth; mh = (media as HTMLVideoElement).videoHeight; }

      // DM private view return animation
      if (R.dmPrivateReturnAnim.current) {
        const RL = 0.12;
        R.dmLocalPan.current.x *= (1 - RL);
        R.dmLocalPan.current.y *= (1 - RL);
        R.dmLocalZoom.current += (1 - R.dmLocalZoom.current) * RL;
        // Throttle a ~20Hz: broadcastejar l'estat sencer a 60Hz durant l'animació era el
        // cas més car de tots. L'estat final exacte s'envia sempre en acabar.
        const nowB = Date.now();
        if (nowB - R.dmPreviewBcastRef.current > 48) { R.dmPreviewBcastRef.current = nowB; broadcastDmPreview(); }
        if (Math.abs(R.dmLocalPan.current.x) < 0.4 && Math.abs(R.dmLocalPan.current.y) < 0.4 && Math.abs(R.dmLocalZoom.current - 1) < 0.002) {
          R.dmLocalPan.current = { x: 0, y: 0 }; R.dmLocalZoom.current = 1;
          R.dmPrivateReturnAnim.current = false; setDmPrivateActive(false);
          broadcastDmPreview();
        }
      }

      // Zoom & pan (DM: cinematic cam or local+shared)
      let z: number, pan: { x: number; y: number };
      const cinCam = R.cinematicCamRef.current;
      const normZ = R.rZoom.current * R.dmLocalZoom.current;
      const normPan = { x: R.rPanOffset.current.x + R.dmLocalPan.current.x, y: R.rPanOffset.current.y + R.dmLocalPan.current.y };
      // Càmera d'un diàleg (veure `useDialog`): fa servir la mateixa interpolació que la
      // cinemàtica, que té prioritat si totes dues volen la càmera alhora.
      const dlgCam = R.dialogHostRef.current?.cam ?? null;
      if (dlgCam && !cinCam.active) { cinCam.active = true; cinCam.curZoom = normZ; cinCam.curPan = { ...normPan }; }
      const camRect = cinCam.rect ?? dlgCam;
      if (cinCam.active) {
        // Objectiu en coords de mapa (`rect`) traduït a aquesta finestra; sense `rect`,
        // torna suau a la vista normal i llavors s'apaga.
        const tgt = camRect ? camToView(camRect, W, H, mw, mh) : { zoom: normZ, pan: normPan };
        const CL = 0.035;
        const dz = tgt.zoom - cinCam.curZoom;
        const dx = tgt.pan.x - cinCam.curPan.x, dy = tgt.pan.y - cinCam.curPan.y;
        if (Math.abs(dz) < 0.0005 && Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) {
          cinCam.curZoom = tgt.zoom; cinCam.curPan = { ...tgt.pan };
          if (!camRect) cinCam.active = false;
        } else { cinCam.curZoom += dz * CL; cinCam.curPan.x += dx * CL; cinCam.curPan.y += dy * CL; }
        z = cinCam.curZoom; pan = cinCam.curPan;
      } else {
        z = normZ; pan = normPan;
      }
      let sc = Math.min(W / mw, H / mh) * z;
      // Sacsejada de càmera dels spells (explosió de la bola de foc, llamp): mou fons, mapa i tokens junts.
      // (En 3D, la de les màgies del joc la fa l'escena.)
      const shake = spellShake(R.rActiveSpells.current.filter(sp => !spellIn3D(sp)), performance.now(), R.rAppStyle.current === 'pixel');
      let ox = (W - mw * sc) / 2 + pan.x + shake.x, oy = (H - mh * sc) / 2 + pan.y + shake.y;

      // Enquadrament COMPARTIT en coordenades de MAPA: sense la vista privada (Ctrl) ni
      // la càmera de la cinemàtica, que són locals del DM. És el que viatja al jugador
      // dins `cam` i el que fa que totes les pantalles enquadrin el mateix tros de mapa
      // sigui quina sigui la seva mida o el seu format (veure `src/lib/camera.ts`).
      R.rDmCam.current = clampCamToMap(viewRect(W, H, mw, mh, R.rZoom.current, R.rPanOffset.current), mw, mh);
      // Redimensionar la finestra del DM canvia l'enquadrament sense passar per cap
      // interacció: si no es reenvia, els jugadors es queden amb el marc antic.
      const whNow = `${W}x${H}`;
      // (Throttle amb reintent: si es descarta l'enviament, `prevWH` NO s'actualitza i el
      // frame següent hi torna, així la mida final sempre acaba arribant.)
      if (whNow !== prevWH) {
        const nowR = Date.now();
        if (!prevWH) prevWH = whNow;
        else if (nowR - resizeBcastAt > 120) { resizeBcastAt = nowR; prevWH = whNow; broadcastDmPreview(); }
      }
      // Màgia que s'està apuntant: els jugadors en veuen el radi, l'abast i la punta del raig.
      // Es detecta aquí, un sol lloc per a tots els camins que la canvien (ratolí, roda,
      // grimori, Esc…), que sempre hi escriuen un objecte nou. Mateix throttle amb reintent:
      // `sentPreview` només s'actualitza en enviar, així l'últim valor (també el `null` en
      // llançar-la o cancel·lar-la) sempre acaba arribant.
      if (R.rSpellPreview.current !== sentPreview) {
        const nowP = Date.now();
        if (nowP - previewBcastAt > 48) { previewBcastAt = nowP; sentPreview = R.rSpellPreview.current; broadcastDmPreview(); }
      }
      // Càmera 3D (gir, inclinació, cenital): els jugadors la segueixen (`cam3d`, lleuger, ~20 Hz).
      {
        const ec = effectiveCam(), camSig = R.rAppStyle.current === '3d' ? `${ec.yaw.toFixed(3)},${ec.pitch.toFixed(3)},${(ec.lift ?? 0).toFixed(2)}` : '';
        if (camSig !== sentCamSig) {
          const nowC = Date.now();
          if (nowC - camBcastAt > 48) { camBcastAt = nowC; sentCamSig = camSig; broadcastDmPreview(); } else wake();
        }
        // Cap on miren els models quiets (`face3d`): les pantalles de jugador hi giren els seus. Només canvia quan un
        // model s'atura o arrenca, o es gira per un atac.
        const faceSig = R.rAppStyle.current === '3d' ? JSON.stringify(faces3D() ?? {}) : '';
        if (faceSig !== sentFaceSig) {
          const nowC = Date.now();
          if (nowC - camBcastAt > 48) { camBcastAt = nowC; sentFaceSig = faceSig; sentCamSig = camSig; broadcastDmPreview(); } else wake();
        }
      }

      // Sync background DOM element position
      if (media) {
        const bgW = Math.round(mw * sc), bgH = Math.round(mh * sc);
        const bgL = Math.round(ox), bgT = Math.round(oy);
        const ns = `${bgW},${bgH},${bgL},${bgT}`;
        // Comparar també l'element: si s'ha carregat un fons nou amb la mateixa
        // geometria, el <img>/<video> nou neix sense estils i cal reposicionar-lo.
        if (ns !== prevBgStyle || media !== prevBgEl) {
          media.style.width = bgW + 'px'; media.style.height = bgH + 'px';
          media.style.left = bgL + 'px'; media.style.top = bgT + 'px';
          prevBgStyle = ns;
          prevBgEl = media;
          prevBgOpacity = -1; // un fons nou neix sense estil: cal reaplicar l'opacitat
          prevPixelated = null;
        }
        // Opacitat del fons NOMÉS al DM (ajuda visual; els jugadors el veuen sempre opac).
        const bgOp = R.rBgDmOpacity.current;
        if (bgOp !== prevBgOpacity) { media.style.opacity = String(bgOp); prevBgOpacity = bgOp; }
        // Estil Píxel: el fons (sovint un mapa de caselles de 48 px ampliat) sense desenfocar.
        const pix = R.rAppStyle.current === 'pixel';
        if (pix !== prevPixelated) { media.style.imageRendering = pix ? 'pixelated' : ''; prevPixelated = pix; }
      }

      // Mode 3D (app «3D» en Jugar): la mateixa escena pintada per three.js (`lib/three/bridge.ts`).
      // Les fases 2D de sota pinten en una capa de mapa (`sc = k`, `ox = oy = 0`) que es projecta al
      // terra; els tokens són models. La càmera surt del mateix tros de mapa que mostraria el 2D.
      const s3 = hasMap && R.rAppStyle.current === '3d' && !view3d.dmPrep ? scene3dFor(R.stageRef.current, R.canvasRef.current) : null;
      if (!s3) hide3D(R.stageRef.current);
      if (media && media.style.visibility !== (s3 ? 'hidden' : '')) media.style.visibility = s3 ? 'hidden' : '';
      if (s3) {
        const c3 = begin3D(s3, { W, H, mw, mh, gridSize: R.rGridSize.current, rect: { cx: (W / 2 - ox) / sc, cy: (H / 2 - oy) / sc, w: W / sc, h: H / sc } });
        if (c3) { ctx = c3; sc = s3.k; ox = 0; oy = 0; }
      }

      // Diàleg: caixa, text que s'escriu i globus sobre el token (en píxels de l'escenari).
      // Abans del `if (!hasMap)`: el narrador també funciona sense mapa.
      const dsc = sc, dox = ox, doy = oy;
      R.dialogHostRef.current?.tick(performance.now(), p => (s3 && project3D(p)) || ({ x: dox + p.x * dsc, y: doy + p.y * dsc }));

      if (!hasMap) {
        const oc2pre = R.drawCanvasRef.current;
        if (hasInk(oc2pre) && oc2pre.width > 1) {
          ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);
          ctx.globalAlpha = 0.92; ctx.drawImage(oc2pre, 0, 0); ctx.globalAlpha = 1; ctx.restore();
        }
        const toolPre = R.rDrawTool.current;
        if ((toolPre === 'pen' || toolPre === 'eraser') && R.rCursorScreenPos.current) {
          const { x: cx, y: cy } = R.rCursorScreenPos.current;
          const ds = R.rDrawSize.current;
          const radius = Math.max(3, (toolPre === 'eraser' ? ds * 4 : ds / 2) * sc);
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          if (toolPre === 'eraser') { ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
          else { ctx.fillStyle = R.rDrawColor.current + '55'; ctx.strokeStyle = R.rDrawColor.current + 'ee'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke(); }
          ctx.restore();
        }
        return;
      }

      const fc = {
        sc, ox, oy, mw, mh, isDM: true, pp,
        rPaintedZones: R.rPaintedZones, rContextMenu: R.rContextMenu, zoneAppearRef: R.zoneAppearRef,
        isShapeDrawingRef: R.isShapeDrawingRef, shapePointsRef: R.shapePointsRef,
        activeStrokeAnim: R.activeStrokeAnim, strokeQueueRef: R.strokeQueueRef, drawCanvasRef: R.drawCanvasRef,
        rActiveSpells: R.rActiveSpells, setActiveSpells,
        rConditions: R.rConditions, rDefeated: R.rDefeated,
        defeatedAnimRef: R.defeatedAnimRef, invisAlphaRef: R.invisAlphaRef,
        rEnemyHighlight: R.rEnemyHighlight, rHighlightAlpha: R.rHighlightAlpha,
        rHighlightLocked: R.rHighlightLocked, highlightStartRef: R.highlightStartRef,
        visualPosRef: R.visualPosRef, rMovePath: R.rMovePath, rPlayers: R.rPlayers, rTokenSizeOverride: R.rTokenSizeOverride,
        rGridVisible: R.rGridVisible, rGridSize: R.rGridSize, rGridLineWidth: R.rGridLineWidth,
        rGridOriginX: R.rGridOriginX, rGridOriginY: R.rGridOriginY,
        rGridCalibrating: R.rGridCalibrating, rGridDmAlpha: R.rGridDmAlpha,
        gridCalibRef: R.gridCalibRef, gridCalibCurrRef: R.gridCalibCurrRef, gridCalibHoverRef: R.gridCalibHoverRef,
        rPointerPos: R.rPointerPos, rMeasure: R.rMeasure, rDrawTool: R.rDrawTool, rSelectedToken: R.rSelectedToken, rMultiSelected: R.rMultiSelected, rTurn: R.rTurn,
        rLibEnemies: R.rLibEnemies,
        zoneDragRef: R.zoneDragRef,
        rHoveredPaintedZoneId: R.rHoveredPaintedZoneId,
        rSelectedPaintedZoneId: R.rSelectedPaintedZoneId,
        rSpellPreview: R.rSpellPreview,
        rWalls: R.rWalls, rRooms: R.rRooms, rWallPenLast: R.rWallPenLast,
        rWallCursor: R.rWallCursor, rWallVertexHover: R.rWallVertexHover, rWallVertexDrag: R.rWallVertexDrag,
        rHoveredRoomId: R.rHoveredRoomId, roomRevealAnimRef: R.roomRevealAnimRef,
        rDoors: R.rDoors, rDoorPlacement: R.rDoorPlacement, rDoorPreview: R.rDoorPreview,
        rHoveredDoorId: R.rHoveredDoorId,
        rLights: R.rLights, rLightSelected: R.rLightSelected, rDmMode: R.rDmMode,
        mediaEl: media as HTMLImageElement | HTMLVideoElement | null,
        rAppStyle: R.rAppStyle, rTileLive: R.rTileLive,
        spellIn3D: s3 ? spellIn3D : undefined,
        nameTags: [] as import('@/lib/render/tokens').NameTag[],
      };

      ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);
      // Mapa de caselles mentre s'edita: el cuinat local es veu a l'instant (el fons <img>
      // s'actualitza un moment després, quan s'envia als jugadors).
      const tileTool = R.rDrawTool.current === 'tiles';
      if (tileTool && R.rTileCanvas.current) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(R.rTileCanvas.current, 0, 0);
        ctx.imageSmoothingEnabled = true;
      }
      // Parts vives del mapa de caselles (aigua, torxes, portes obertes o tancades).
      if (R.rTileLive.current) {
        const doors = R.rDoors.current;
        drawTileLive(ctx, s3 ? flatLive(R.rTileLive.current) : R.rTileLive.current, doorOpenById(doors), performance.now());
        // El buit del mapa, gris fosc amb l'ombra del que hi ha pintat (com al jugador). Mentre s'edita
        // amb l'eina Caselles no: el que es pinta no tindria ombra fins que es regeneri la geometria.
        if (!tileTool) drawTileVoid(ctx, R.rTileLive.current);
      }
      renderRooms(ctx, fc);
      // Portes del mapa de caselles per sobre del vel de les sales fosques (com al jugador).
      if (R.rTileLive.current) {
        const doors = R.rDoors.current;
        drawTileDoorsOver(ctx, s3 ? flatLive(R.rTileLive.current) : R.rTileLive.current, doorOpenById(doors));
      }
      renderWalls(ctx, fc);
      renderLightSources(ctx, fc);
      renderPaintedZones(ctx, fc);
      renderShapePreview(ctx, fc);
      advanceStrokeAnim(fc);
      renderSpells(ctx, fc, 'ground');

      const oc2 = R.drawCanvasRef.current;
      if (hasInk(oc2)) { ctx.globalAlpha = 0.92; ctx.drawImage(oc2, 0, 0); ctx.globalAlpha = 1; }

      // Highlight alpha animation
      {
        const FADE = 0.35, TOTAL = 3.5;
        if (R.rEnemyHighlight.current) {
          if (R.rHighlightLocked.current) {
            R.rHighlightAlpha.current = Math.min(1, R.rHighlightAlpha.current + 0.08);
          } else {
            const el = R.highlightStartRef.current ? (performance.now() - R.highlightStartRef.current) / 1000 : 0;
            if (el < FADE) R.rHighlightAlpha.current = el / FADE;
            else if (el < TOTAL - FADE) R.rHighlightAlpha.current = 1;
            else R.rHighlightAlpha.current = Math.max(0, 1 - (el - (TOTAL - FADE)) / FADE);
          }
        } else {
          R.rHighlightAlpha.current = Math.max(0, R.rHighlightAlpha.current - 0.08);
        }
      }

      // Seleccionat a sobre de tot (mateix ordre que el hit-test, `render/token-geom.ts`); el
      // ventall dels apilats avança aquí, un cop per frame.
      advanceTokenSpread(performance.now());
      // Tokens, la paret de les portes (per sobre del token que hi passa) i els noms, com al jugador.
      // En 3D, els tokens són models: la lògica 2D (camins, LERP, opacitat, noms) corre igual contra un llenç buit.
      if (s3) { const sink = sinkCtx(); if (sink) renderTokens(sink, fc); }
      else renderTokenScene(ctx, fc, {
        between: () => { if (R.rTileLive.current) drawTileDoorEdgesOver(ctx, R.rTileLive.current, doorOpenById(R.rDoors.current)); },
      });
      renderSpells(ctx, fc, 'air');  // projectiles/bolts/cones fly OVER the tokens
      // En 3D, on anirà cada token que s'arrossega: un cercle a terra a la casella (v7.46). El model hi camina darrere.
      if (s3 && R.dragRef.current) {
        for (const k of [R.dragRef.current.id, ...(R.groupDragRef.current?.keys() ?? [])]) {
          const key = String(k), p = R.rPos.current[key];
          if (!p) continue;
          if (key.startsWith('pl_')) {
            const Rp = R.rTokenSizeOverride.current[key] ?? 22;
            const pl = R.rPlayers.current.find(q => `pl_${q.id}` === key);
            renderDestRing(ctx, fc, p.x + Rp, p.y + Rp, Rp, pl?.color ?? '#e8c15a');
          } else {
            const en = R.rLibEnemies.current.find(e => `lib_${e.id}` === key);
            renderDestRing(ctx, fc, p.x, p.y, R.rTokenSizeOverride.current[key] ?? en?.R ?? 22, en?.color ?? '#e05555');
          }
        }
      }
      ctx.restore();

      // Grid DM alpha — also surfaces while measuring (tool 4) so the DM has a grid
      // reference, even if the grid isn't toggled on ("Activar") for players.
      {
        const isDragging = !!R.dragRef.current;
        const measuring = R.rDrawTool.current === 'pointer' || R.rDrawTool.current === 'wall' || R.rDrawTool.current === 'terrain';
        const tgt = (R.rGridVisible.current && (isDragging || R.rGridCalibrating.current)) || measuring ? 1 : 0;
        R.rGridDmAlpha.current += (tgt - R.rGridDmAlpha.current) * 0.25;
        if (Math.abs(tgt - R.rGridDmAlpha.current) < 0.004) R.rGridDmAlpha.current = tgt;
      }

      renderGrid(ctx, fc, !!s3 && relief3D(R.rTileLive.current));
      renderDifficult(ctx, R.rDifficult.current, fc);
      renderGridCalib(ctx, fc);
      // Figuretes físiques: rectangle del tauler i moviments rebutjats que esperen el DM.
      if (R.rBoard.current || Object.keys(R.rPhysPending.current).length > 0) {
        const tables = Object.values(R.rPlayerScreens.current).filter(x => x.tauler).sort((x, y) => y.ts - x.ts);
        ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);
        renderBoardOverlay(ctx, {
          board: R.rBoard.current, table: tables[0] ?? null, gs: R.rGridSize.current,
          pending: R.rPhysPending.current, players: R.rPlayers.current, pos: R.rPos.current,
          tokenSize: R.rTokenSizeOverride.current, sc, t: performance.now() / 1000,
        });
        ctx.restore();
      }

      // Eina Caselles: casella sota el cursor i rectangle en curs (sala o Maj).
      if (tileTool && R.rTileMap.current) {
        const m = R.rTileMap.current, brush = R.rTileBrush.current;
        const drag = R.rTileDrag.current, hv = R.rTileHover.current;
        // Pinzells «Moure» i «Girar»: vora a l'element de sota el cursor i, més marcada, al triat amb
        // «Moure» (la R el gira) i al del menú de capes obert.
        const moving = ((brush.kind === 'move' || brush.kind === 'rotate') && !drag?.erase) || !!drag?.move;
        const box = (bx: { x0: number; y0: number; x1: number; y1: number } | null, strong: boolean) => {
          if (!bx) return;
          ctx.save();
          ctx.strokeStyle = strong ? 'rgba(212,160,23,0.95)' : 'rgba(230,237,243,0.6)';
          ctx.lineWidth = strong ? 2 : 1.5; ctx.setLineDash(strong ? [6, 4] : []);
          ctx.strokeRect(ox + bx.x0 * sc + 1, oy + bx.y0 * sc + 1, (bx.x1 - bx.x0) * sc - 2, (bx.y1 - bx.y0) * sc - 2);
          ctx.restore();
        };
        if (moving) {
          const hp = R.rTileHoverPx.current, sel = R.rTileSel.current;
          if (hp && !drag) {
            if (brush.kind === 'rotate') { const it = itemAt(m, hp.x, hp.y); if (it) box(itemBox(m, it), false); }
            else { const it = itemAt(m, hp.x, hp.y); if (it && !(it.kind === 'object' && it.idx === sel)) box(itemBox(m, it), false); }
          }
          if ((brush.kind === 'move' || drag?.move) && sel != null && m.objects[sel]) box(objectBox(m.objects[sel]), true);
        }
        const focus = R.rTileFocus.current && refreshItem(m, R.rTileFocus.current);
        if (focus) box(itemBox(m, focus), true);
        // Previsualització del decorat o de l'objecte que es posarà (amb la rotació triada).
        if (!drag && hv && (brush.kind === 'decor' || brush.kind === 'object')) {
          ctx.save(); ctx.translate(ox, oy); ctx.scale(sc, sc);
          ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 0.6;
          if (brush.kind === 'decor') drawDecor(ctx, decorCode(brush.tile), hv.c * TILE, hv.r * TILE);
          else drawObject(ctx, { c: hv.c, r: hv.r, k: brush.key }, 'all', performance.now());
          ctx.restore();
        }
        const a = drag?.rect ? drag.start : hv, b = drag?.rect ? drag.last : hv;
        if (a && b && !moving) {
          const x0 = ox + Math.min(a.c, b.c) * TILE * sc, y0 = oy + Math.min(a.r, b.r) * TILE * sc;
          const x1 = ox + (Math.max(a.c, b.c) + 1) * TILE * sc, y1 = oy + (Math.max(a.r, b.r) + 1) * TILE * sc;
          const erase = drag?.erase;
          ctx.save();
          ctx.fillStyle = erase ? 'rgba(248,81,73,0.12)' : 'rgba(212,160,23,0.10)';
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
          ctx.strokeStyle = erase ? 'rgba(248,81,73,0.9)' : 'rgba(212,160,23,0.95)';
          ctx.lineWidth = 2; ctx.setLineDash(drag?.rect ? [6, 4] : []);
          ctx.strokeRect(x0 + 1, y0 + 1, x1 - x0 - 2, y1 - y0 - 2);
          ctx.setLineDash([]);
          if (drag?.rect && !erase && R.rTileBrush.current.kind === 'room') {
            const br = R.rTileBrush.current;
            const w = Math.abs(a.c - b.c) + 1, h = Math.abs(a.r - b.r) + 1;
            const label = `${WALL_BY_ID.get(br.wall)?.label ?? ''} · ${w}×${h}`;
            ctx.font = '600 12px system-ui'; const tw = ctx.measureText(label).width;
            ctx.fillStyle = 'rgba(10,13,18,.9)'; ctx.fillRect(x0, y0 - 22, tw + 12, 20);
            ctx.fillStyle = '#e6edf3'; ctx.fillText(label, x0 + 6, y0 - 8);
          }
          ctx.restore();
        }
      }

      // Area (marquee) selection rectangle — drawn in screen space so it stays crisp at any zoom
      if (R.rAreaSelectRect.current) {
        const r = R.rAreaSelectRect.current;
        const x0 = ox + Math.min(r.x0, r.x1) * sc, y0 = oy + Math.min(r.y0, r.y1) * sc;
        const x1 = ox + Math.max(r.x0, r.x1) * sc, y1 = oy + Math.max(r.y0, r.y1) * sc;
        ctx.save();
        ctx.fillStyle = 'rgba(88,166,255,0.12)';
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        ctx.strokeStyle = 'rgba(88,166,255,0.9)';
        ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]);
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        ctx.setLineDash([]);
        ctx.restore();
      }

      // DM cursors — rendered last so they appear above everything
      {
        const tool = R.rDrawTool.current;
        if (!s3 && (tool === 'pen' || tool === 'eraser') && R.rCursorScreenPos.current) {
          const { x: cx, y: cy } = R.rCursorScreenPos.current;
          const ds = R.rDrawSize.current;
          const radius = Math.max(3, (tool === 'eraser' ? ds * 4 : ds / 2) * sc);
          ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          if (tool === 'eraser') { ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
          else { ctx.fillStyle = R.rDrawColor.current + '55'; ctx.strokeStyle = R.rDrawColor.current + 'ee'; ctx.lineWidth = 1.5; ctx.fill(); ctx.stroke(); }
          ctx.restore();
        }
        if (tool === 'pointer' && R.rPointerPos.current) {
          const ptr = R.rPointerPos.current;
          const sx = ox + ptr.x * sc, sy = oy + ptr.y * sc;
          const pT = performance.now() / 1000, pulse = 0.5 + 0.5 * Math.sin(pT * 5.5);
          ctx.save();
          ctx.strokeStyle = `rgba(255,60,80,${0.75 + 0.2 * pulse})`; ctx.lineWidth = 8;
          ctx.beginPath(); ctx.arc(sx, sy, 22 + 5 * pulse, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = `rgba(255,80,100,${0.85 + 0.15 * pulse})`; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(sx, sy, 11 + 2 * pulse, 0, Math.PI * 2); ctx.stroke();
          const ch = 13;
          ctx.strokeStyle = `rgba(255,60,80,0.9)`; ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx - ch, sy); ctx.lineTo(sx - 5, sy); ctx.moveTo(sx + 5, sy); ctx.lineTo(sx + ch, sy);
          ctx.moveTo(sx, sy - ch); ctx.lineTo(sx, sy - 5); ctx.moveTo(sx, sy + 5); ctx.lineTo(sx, sy + ch);
          ctx.stroke();
          ctx.fillStyle = `rgba(255,60,80,${0.9 + 0.1 * pulse})`;
          ctx.beginPath(); ctx.arc(sx, sy, 3.5, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        renderMeasureRuler(ctx, fc);
        renderWallDraft(ctx, fc);
        renderDoorDraft(ctx, fc);
        if (!s3 && tool === 'shape' && R.rCursorScreenPos.current) {
          const { x: cx, y: cy } = R.rCursorScreenPos.current;
          const pT = performance.now() / 1000, pulse = 0.5 + 0.5 * Math.sin(pT * 4.5);
          ctx.save();
          ctx.strokeStyle = `rgba(168,85,247,${0.12 + 0.08 * pulse})`; ctx.lineWidth = 12;
          ctx.beginPath(); ctx.arc(cx, cy, 26 + 6 * pulse, 0, Math.PI * 2); ctx.stroke();
          ctx.strokeStyle = `rgba(168,85,247,${0.60 + 0.30 * pulse})`; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(cx, cy, 13 + 3 * pulse, 0, Math.PI * 2); ctx.stroke();
          const ch = 13;
          ctx.strokeStyle = `rgba(192,132,252,0.85)`; ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx - ch, cy); ctx.lineTo(cx - 5, cy); ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + ch, cy);
          ctx.moveTo(cx, cy - ch); ctx.lineTo(cx, cy - 5); ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + ch);
          ctx.stroke();
          ctx.fillStyle = `rgba(192,132,252,${0.9 + 0.1 * pulse})`;
          ctx.beginPath(); ctx.arc(cx, cy, 3.5, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }

      // Mode 3D: escena i noms (a la pantalla, damunt dels models).
      if (s3) finish3D(s3, screenCtx, fc, { W, H, mw, mh, gridSize: R.rGridSize.current, media: media as HTMLImageElement | HTMLVideoElement | null, renderNames: renderNameTags, map3d: R.rScene3d.current?.mapId ?? null, cut: cutOf(R.rScene3d.current), talkKey: R.dialogHostRef.current?.speaker(performance.now()) ?? null });

      // Cinematic tick
      R.cinematicRef.current?.tick(performance.now());
      perfFrameEnd();

    };

    R.rafRef.current = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(R.rafRef.current); unWake(); unPack(); unBench?.(); };
  }, []);
}
