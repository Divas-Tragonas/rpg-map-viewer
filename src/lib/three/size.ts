/**
 * Mida de 5e d'un token per a l'escala del seu model 3D (`modelScaleFor`, v6.50).
 * La dona el bloc d'estadístiques de la plantilla o, si el DM ha canviat la mida del token
 * (`rTokenSizeOverride`, menú del token), el radi que hi ha posat. `null` = sense mida coneguda
 * (el model a la seva mida natural).
 *
 * Compte: la «mida automàtica» de la graella també escriu `rTokenSizeOverride` per a tothom, amb el
 * radi de `sm` de la plantilla (`round(gs · sm / 2)`), que no és la mida de 5e (l'ós bru, Large, hi té
 * 1,1 caselles). Aquest radi no compta com a mida triada pel DM.
 */
import { findTemplate, monsterForTemplate } from '@/lib/bestiary';
import { sizeFromRadius } from './coords';

/** Enemic: mida canviada pel DM (radi en px de mapa) o la lletra del seu bloc de 5e (`M`, `L`…). */
export function enemySize3d(en: { templateId?: string }, overrideR?: number, gridSize = 70): string | null {
  const block = monsterForTemplate(en.templateId)?.size ?? null;
  if (overrideR == null) return block;
  const gs = gridSize > 0 ? gridSize : 70;
  const sm = (en.templateId && findTemplate(en.templateId)?.sm) || 0.9;
  const auto = Math.max(8, Math.round((gs * sm) / 2));
  if (block && Math.abs(overrideR - auto) <= 1) return block;
  return sizeFromRadius(overrideR, gs);
}

/** Jugador: només la mida que el DM li ha posat; sense, el model a la seva mida natural. */
export function playerSize3d(overrideR: number | undefined, gridSize: number): string | null {
  return overrideR != null ? sizeFromRadius(overrideR, gridSize) : null;
}
