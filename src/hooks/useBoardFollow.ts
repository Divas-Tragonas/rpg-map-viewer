'use client';
import { useCallback, useEffect, useRef } from 'react';
import type { DMRefs } from '@/hooks/useDMRefs';
import { boardCam, bodiesOutside, followCenter, type BoardBody } from '@/lib/board';

/** El grup ha d'estar quiet aquesta estona abans de lliscar el tauler (ningú no té la figureta a la mà). */
const CALM_MS = 2500;
/** Temps mínim entre dos lliscaments automàtics (la recol·locació de l'anterior ha d'haver acabat). */
const COOLDOWN_MS = 6000;

/** Tokens de jugador visibles que són al mapa. */
function partyBodies(R: DMRefs): BoardBody[] {
  const out: BoardBody[] = [];
  for (const p of R.rPlayers.current) {
    if (p.visible === false) continue;
    const id = `pl_${p.id}`, at = R.rPos.current[id];
    if (!at) continue;
    const r = R.rTokenSizeOverride.current[id] ?? 22;
    out.push({ x: at.x + r, y: at.y + r, r });
  }
  return out;
}

/** Els del combat que veuen els jugadors: el grup i els enemics visibles de l'ordre de torn. */
function combatBodies(R: DMRefs): BoardBody[] {
  const out = partyBodies(R);
  for (const raw of R.rTurn.current.order) {
    const id = String(raw);
    if (!id.startsWith('lib_')) continue;
    const e = R.rLibEnemies.current.find(x => `lib_${x.id}` === id);
    const at = R.rPos.current[id];
    if (!e || e.visible === false || !at) continue;
    const r = R.rTokenSizeOverride.current[id] ?? e.R ?? 22;
    out.push({ x: at.x + r, y: at.y + r, r });
  }
  return out;
}

/** Rectangle de mapa que mostra ara la pantalla de figures (`null` si no se sap). */
function currentRect(R: DMRefs) {
  const b = R.rBoard.current;
  const tables = Object.values(R.rPlayerScreens.current).filter(x => x.tauler).sort((x, y) => y.ts - x.ts);
  const t = tables[0];
  return b && t ? boardCam(b, t.w, t.h, R.rGridSize.current) : null;
}

/**
 * **Seguir el grup** (mode tauler, v5.56). Les figuretes no es poden moure més enllà de la vora del
 * monitor: quan el grup hi arriba, la pantalla de figures ha de lliscar. Aquí es decideix quan i
 * quant, sense que el DM hi hagi de pensar:
 * - **Fora de combat**: quan algú queda a la casella de la vora (i el mapa continua) i el grup fa
 *   `CALM_MS` que no es mou, el tauler llisca a pàgines (`followCenter` en mode `edge`): el grup
 *   queda a la banda d'on ve, amb espai endavant. Caselles senceres.
 * - **En començar un combat**: si algú del combat (jugadors i enemics visibles) no hi cap, un sol
 *   lliscament per encabir-los. **Durant el combat no llisca mai sol** (només si un token de jugador
 *   queda fora del tauler, que no es podria jugar), i el DM té «Centrar al grup».
 * - Un token de jugador fora del tauler (mapa nou, el DM l'ha portat lluny) → el grup centrat.
 *
 * El tauler es mou canviant-ne el centre; el tracker hi veu un enquadrament nou i entra sol a
 * «Recol·locar» (no mou cap token fins que cada figureta és a la seva marca), i la pantalla de
 * figures anima el lliscament i dibuixa una fletxa de cada figureta a la seva marca.
 */
export function useBoardFollow(R: DMRefs, o: {
  /** Mode tauler encès i «Seguir el grup». */
  follow: boolean;
  /** Mode tauler encès sense centre (recordat encès d'una altra sessió): es posa al grup o on mira el DM. */
  needCenter: boolean;
  setCenter: (p: { x: number; y: number }) => void;
  centerHere: () => void;
}) {
  const { setCenter, centerHere } = o;
  const followRef = useRef(o.follow), needRef = useRef(o.needCenter);
  useEffect(() => { followRef.current = o.follow; needRef.current = o.needCenter; }, [o.follow, o.needCenter]);

  useEffect(() => {
    let lastSig = '', lastChange = 0, lastShift = 0, wasCombat = R.rTurn.current.active;
    const id = window.setInterval(() => {
      const now = Date.now();
      const party = partyBodies(R);
      const sig = party.map(b => `${Math.round(b.x)},${Math.round(b.y)}`).join('|');
      if (sig !== lastSig) { lastSig = sig; lastChange = now; }
      const combat = R.rTurn.current.active;
      const started = combat && !wasCombat;
      wasCombat = combat;
      // Centre fora del mapa (mapa nou, o encès abans de carregar-ne cap): de nou al grup.
      const b = R.rBoard.current, ms = R.rMapSize.current;
      const lost = !!b && !!ms && (b.cx < 0 || b.cy < 0 || b.cx > ms.width || b.cy > ms.height);
      if (needRef.current || lost) {
        needRef.current = false;
        const n = party.length;
        if (n) setCenter({ x: party.reduce((a, b) => a + b.x, 0) / n, y: party.reduce((a, b) => a + b.y, 0) / n });
        else if (lost && ms) setCenter({ x: ms.width / 2, y: ms.height / 2 });
        else centerHere();
        return;
      }
      if (!followRef.current) return;
      const cur = currentRect(R);
      if (!cur) return;
      const gs = R.rGridSize.current;
      const map = R.rMapSize.current ? { w: R.rMapSize.current.width, h: R.rMapSize.current.height } : null;
      let next: { cx: number; cy: number } | null = null;
      if (started) {
        const all = combatBodies(R);
        if (bodiesOutside(cur, all)) next = followCenter(cur, all, gs, map, 'fit');
      } else {
        if (now - lastChange < CALM_MS || now - lastShift < COOLDOWN_MS) return;
        const outside = bodiesOutside(cur, party);
        if (combat && !outside) return;
        next = followCenter(cur, party, gs, map, outside ? 'fit' : 'edge');
      }
      if (next) { lastShift = now; setCenter({ x: next.cx, y: next.cy }); }
    }, 400);
    return () => window.clearInterval(id);
  }, [R, setCenter, centerHere]);

  /** «Centrar al grup»: el grup al mig del tauler (si no n'hi ha cap, on mira el DM). */
  const centerOnParty = useCallback((): boolean => {
    const cur = currentRect(R);
    const party = partyBodies(R);
    if (!cur || !party.length) return false;
    const map = R.rMapSize.current ? { w: R.rMapSize.current.width, h: R.rMapSize.current.height } : null;
    const next = followCenter(cur, party, R.rGridSize.current, map, 'fit');
    if (next) setCenter({ x: next.cx, y: next.cy });
    return true;
  }, [R, setCenter]);

  return { centerOnParty };
}
