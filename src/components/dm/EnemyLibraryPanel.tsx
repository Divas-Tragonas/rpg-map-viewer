'use client';
import { ENEMY_TEMPLATES, creatureTemplate, extraCreatures, type EnemyTemplate } from '@/lib/bestiary';
import React, { useEffect, useMemo, useState } from 'react';
import { BookIcon, DatabaseIcon, Shield } from '@/components/icons';
import { C, FS, RADIUS } from '@/constants';
import { SidebarSection } from '@/components/ui/SidebarSection';
import { api, isApiConfigured } from '@/lib/api';
import { creatureThumb, creatureNames } from '@/lib/sprites/draw';
import { isKit } from '@/lib/sprites/kit';
import { useSpritePack } from '@/hooks/useSpritePack';
import { useCoarsePointer } from '@/hooks/useCompact';
import { rememberDbEnemies } from '@/lib/db-enemies';
import type { ApiEnemy } from '@/lib/api';
import { groupKey } from '@/lib/enemy-groups';
import type { LibEnemy } from '@/types';
import { ForgeSection } from '@/components/dm/ForgePanel';
import { useJsonStore } from '@/lib/localStore';
import { forgeStore, forgedTemplate } from '@/lib/forge-store';
import { loadCatalog } from '@/lib/three/catalog';

/**
 * Arrossegar una criatura de la Biblioteca al mapa (v5.84): el botó diu què s'arrossega amb aquest
 * tipus MIME i deixa aquí com afegir-la; l'escenari de `DMView` la crida amb el punt on es deixa anar.
 */
export const CREATURE_MIME = 'application/x-rpg-creature';
export const creatureDrag: { add: ((at: { x: number; y: number }) => void) | null } = { add: null };

interface Props {
  /** Enemics ja afegits a l'escena: només per mostrar quants n'hi ha de cada plantilla. */
  libEnemies: LibEnemy[];
  onAddEnemy: (tmpl: EnemyTemplate, at?: { x: number; y: number }) => void;
  onAddDbEnemy: (enemy: ApiEnemy, at?: { x: number; y: number }) => void;
  /** App Píxel: figureta a les plantilles i el bestiari sencer del paquet Oryx. */
  pixel?: boolean;
}

function TemplateButton({ name, color, hpMax, inScene, onClick, onDrop, thumb, detail, fromDb, touch }: { name: string; color: string; hpMax: number; inScene: number; onClick: () => void; onDrop: (at: { x: number; y: number }) => void; thumb?: string | null; detail?: string; fromDb?: boolean; touch: boolean }) {
  // Al dit: botons de 40 px i sense arrossegar (el calaix tapa el mapa i el toc ja l'afegeix).
  const ts = touch ? 26 : 20;
  return (
    <button onClick={onClick} draggable={!touch}
      onDragStart={e => { e.dataTransfer.setData(CREATURE_MIME, name); e.dataTransfer.effectAllowed = 'copy'; creatureDrag.add = onDrop; }}
      onDragEnd={() => { creatureDrag.add = null; }} title={`${name} · ${hpMax} de vida${detail ? ` · ${detail}` : ''}${fromDb ? ' · de la base de dades' : ''}\nClic o arrossega-la al mapa`}
      style={{
        display: 'flex', alignItems: 'center', gap: touch ? 7 : 5, padding: '5px 7px', minWidth: 0, minHeight: touch ? 40 : undefined,
        // Sempre dues columnes: un nom llarg s'escurça amb «…» (sencer al `title`). Fer-lo ocupar
        // la fila sencera deixava forats i desordenava la graella.
        background: 'rgba(255,255,255,.04)', border: `1px solid ${C.border}`,
        borderRadius: RADIUS.sm, cursor: 'pointer', color: C.text, fontSize: touch ? FS.md : FS.sm, textAlign: 'left',
      }}>
      {thumb
        ? <img src={thumb} alt="" style={{ width: ts, height: ts, margin: -4, imageRendering: 'pixelated', flexShrink: 0, objectFit: 'cover', borderRadius: fromDb ? '50%' : 0 }} />
        : <span style={{ width: 12, height: 12, borderRadius: '50%', background: color, flexShrink: 0 }} />}
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
      {fromDb && <span style={{ color: C.dim, display: 'flex', flexShrink: 0 }}><DatabaseIcon size={11} /></span>}
      {inScene > 0
        ? <span title={`${inScene} a l'escena`} style={{ color: C.enemy, fontSize: FS.xs, fontWeight: 700 }}>×{inScene}</span>
        : <span style={{ color: C.dim, fontSize: FS.xs }}>{hpMax}</span>}
    </button>
  );
}

// `minmax(0, 1fr)`: amb `1fr` a pèl la columna no baixa de la mida del nom més llarg i la graella
// sortia del lateral.
const GRID: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 4 };

const CASTLE = 'Castell de la Fumarola';
const BESTIARY = 'Bestiari';
const FORGE = 'Forja';

/** Una entrada del bestiari únic: plantilla del codi o enemic de la BD (`db`, només amb connexió). */
interface Entry { t: EnemyTemplate; db?: ApiEnemy; group: string }

/** Enemic de la BD com a plantilla (per a la cerca i el botó). El grup és el seu projecte. */
function dbEntry(en: ApiEnemy): Entry {
  const detail = [en.project, en.category].map(v => v?.trim()).filter(Boolean).join(' · ') || undefined;
  return {
    t: { id: en.id, name: en.name, color: en.color, hpMax: en.hpMax, R: en.R, sm: en.sm, xp: en.xp ?? 0, group: BESTIARY, detail },
    db: en,
    group: en.project?.trim() || BESTIARY,
  };
}

/**
 * Pestanya Biblioteca: plantilles per AFEGIR enemics. Els que ja són a l'escena es gestionen
 * (vida, visibilitat, eliminar) a la pestanya Escena, junt amb els jugadors.
 *
 * Un sol bestiari: les plantilles del codi i, si hi ha connexió amb la API, els enemics de la BD
 * barrejats per projecte (amb la icona de la BD). Sense connexió, els de la BD simplement no hi són.
 * Els aliats van a part.
 */
export function EnemyLibraryPanel({ libEnemies, onAddEnemy, onAddDbEnemy, pixel }: Props) {
  useSpritePack();
  const touch = useCoarsePointer();
  const [beastQ, setBeastQ] = useState('');
  const [dbEnemies, setDbEnemies] = useState<ApiEnemy[]>([]);
  // `isApiConfigured` és una variable d'entorn pública: dona el mateix al servidor i al client.
  const [dbLoading, setDbLoading] = useState(isApiConfigured);

  useEffect(() => {
    if (!isApiConfigured()) return;
    api.enemies.list()
      .then(list => { rememberDbEnemies(list); setDbEnemies(list); })
      .catch(() => {})   // sense connexió: el bestiari queda només amb les plantilles del codi
      .finally(() => setDbLoading(false));
  }, []);

  // Criatures que només eren a l'App Píxel però que ja tenen model 3D al catàleg (minotaure, mòmia…):
  // fora del píxel també surten, perquè el DM les pugui posar al mapa 3D.
  const [with3d, setWith3d] = useState<Set<string>>(new Set());
  useEffect(() => {
    loadCatalog().then(c => setWith3d(new Set(Object.keys(c?.bestiari ?? {}))));
  }, []);

  const forged = useJsonStore(forgeStore);
  const countOf = (templateId: string) => libEnemies.filter(e => e.templateId === templateId).length;
  const entries = useMemo<Entry[]>(() => [
    ...forged.map(f => ({ t: forgedTemplate(f), group: FORGE })),
    ...ENEMY_TEMPLATES.map(t => ({ t, group: t.group })),
    ...extraCreatures(creatureNames()).filter(n => pixel || with3d.has(`oryx_${n}`))
      .map(creatureTemplate).map(t => ({ t, group: t.group })),
    ...dbEnemies.map(dbEntry),
  ], [pixel, dbEnemies, forged, with3d]);
  const q = beastQ.trim().toLowerCase().replace(/_/g, ' ');
  const shown = entries.filter(({ t, group }) => !q
    || `${t.name} ${t.detail ?? ''} ${t.sprite ?? ''} ${group}`.toLowerCase().replace(/_/g, ' ').includes(q));
  const allyList = shown.filter(e => e.t.ally);
  const foes = shown.filter(e => !e.t.ally);

  // Grups: les figuretes de la Forja, el Castell, els projectes de la BD per ordre alfabètic i el Bestiari l'últim.
  // Mateixa clau que el back office (`groupKey`): «Cripta» i «cripta » van junts.
  const groups = new Map<string, { label: string; items: Entry[] }>();
  for (const e of foes) {
    const k = groupKey(e.group);
    const g = groups.get(k) ?? { label: e.group, items: [] };
    g.items.push(e); groups.set(k, g);
  }
  const rank = (label: string) => label === FORGE ? -1 : label === CASTLE ? 0 : label === BESTIARY ? 2 : 1;
  const ordered = [...groups.values()].sort((a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label, 'ca'));
  for (const g of ordered) {
    if (g.label !== CASTLE && g.label !== FORGE) g.items.sort((x, y) => x.t.name.localeCompare(y.t.name, 'ca'));
  }

  const button = ({ t, db }: Entry) => (
    <TemplateButton key={db ? `db:${t.id}` : t.id} name={t.name} color={t.color} hpMax={t.hpMax} detail={t.detail}
      inScene={countOf(t.id)} fromDb={!!db} touch={touch}
      onClick={() => (db ? onAddDbEnemy(db) : onAddEnemy(t))}
      onDrop={at => (db ? onAddDbEnemy(db, at) : onAddEnemy(t, at))}
      thumb={db ? (db.imageData || null) : ((pixel || isKit(t.sprite)) && t.sprite ? creatureThumb(t.sprite) : null)} />
  );
  const templateGroup = (label: string, items: Entry[]) => (
    <div key={label} style={{ marginTop: 6 }}>
      <div style={{ fontSize: FS.xs, color: C.dim, fontWeight: 700, textTransform: 'uppercase', letterSpacing: .5, margin: '2px 0 4px' }}>{label} · {items.length}</div>
      <div style={GRID}>{items.map(button)}</div>
    </div>
  );

  return (
    <>
      <SidebarSection title="Enemics" icon={<BookIcon size={13} />} count={foes.length} defaultOpen maxBodyHeight={touch ? undefined : 420} bodyPadding="0 8px 8px">
        <input value={beastQ} onChange={e => setBeastQ(e.target.value)} placeholder="Cerca (goblin, Jalil, dragon…)"
          style={{ width: '100%', boxSizing: 'border-box', height: touch ? 40 : 26, margin: '2px 0 6px', padding: '0 8px', borderRadius: RADIUS.sm, border: `1px solid ${C.border}`, background: C.dark, color: C.bright, fontSize: FS.sm, outline: 'none' }} />
        {dbLoading && <div style={{ fontSize: FS.xs, color: C.dim }}>carregant la base de dades…</div>}
        {foes.length === 0 && <div style={{ fontSize: FS.xs, color: C.dim }}>Cap resultat</div>}
        {ordered.map(g => templateGroup(g.label, g.items))}
      </SidebarSection>
      {allyList.length > 0 && (
        <SidebarSection title="Aliats" icon={<Shield size={13} />} count={allyList.length} defaultOpen bodyPadding="0 8px 8px">
          <div style={GRID}>{allyList.map(button)}</div>
        </SidebarSection>
      )}
      <ForgeSection onAdd={onAddEnemy} />
    </>
  );
}
