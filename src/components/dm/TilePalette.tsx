'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { C, FS, RADIUS, SHADOW, tint } from '@/constants';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { Button } from '@/components/ui/Button';
import { useSpritePack } from '@/hooks/useSpritePack';
import { FLOORS, WATERS, WALL_SETS, DECOR, OBJECT_KEYS, LOOT_KEYS, OBJECTS, PACK_OBJECT_GROUPS, objectDef, wallPiece } from '@/lib/tilemap/palette';
import { tileThumb, worldTiles } from '@/lib/tilemap/render';
import type { TileBrush } from '@/lib/tilemap/editor';
import { Move, RedoIcon, Eraser, PenLine, ChevronDown, SearchIcon, X } from '@/components/icons';
import { useCompactLayout } from '@/hooks/useCompact';

// v5.87: de 8 pestanyes a 5 (Sales amb les parets i la porta; Terra i aigua; Objectes amb el botí).
type Tab = 'sala' | 'terra' | 'objectes' | 'decorat' | 'mon';
const TABS: [Tab, string][] = [
  ['sala', 'Sales'], ['terra', 'Terra i aigua'], ['objectes', 'Objectes'], ['decorat', 'Decorat'], ['mon', 'Món'],
];
const fold = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

interface Props {
  brush: TileBrush;
  onBrush: (b: TileBrush) => void;
  /** Subeines de Construir que no són pinzells de casella (v5.92): terreny difícil i paret de segment. */
  onTool?: (t: 'terrain' | 'wall') => void;
}

/** Una peça de la paleta (miniatura del full, a pixel art). */
function Swatch({ thumb, label, active, onClick }: { thumb: string | null; label: string; active: boolean; onClick: () => void }) {
  // Al dit, 44 px (la mida mínima de toc d'Apple): set per fila a l'amplada d'un iPhone.
  const big = useCompactLayout();
  return (
    <button onClick={onClick} title={label} aria-label={label} aria-pressed={active}
      style={{
        width: big ? 42 : 40, height: big ? 42 : 40, padding: big ? 4 : 3, borderRadius: RADIUS.sm, cursor: 'pointer', flexShrink: 0,
        border: `1px solid ${active ? C.accent : C.border}`, background: active ? tint(C.accent, 0.14) : C.dark,
      }}>
      {thumb && <img src={thumb} alt="" style={{ width: '100%', height: '100%', imageRendering: 'pixelated', display: 'block' }} />}
    </button>
  );
}

/**
 * Fila fixa de la paleta (v5.87), com les eines de Tiled o Photoshop: **Pintar** (la peça triada),
 * **Goma**, **Moure** (un objecte ja posat, fora de la graella) i **Girar** (90° el de sota).
 */
function ModeBar({ brush, onBrush, lastPaint, big }: { brush: TileBrush; onBrush: (b: TileBrush) => void; lastPaint: TileBrush; big?: boolean }) {
  const modes: [TileBrush['kind'] | 'paint', string, React.ReactNode, () => void][] = [
    ['paint', 'Pintar', <PenLine key="p" size={13} />, () => onBrush(lastPaint)],
    ['erase', 'Goma', <Eraser key="e" size={13} />, () => onBrush({ kind: 'erase' })],
    ['move', 'Moure', <Move key="m" size={13} />, () => onBrush({ kind: 'move' })],
    ['rotate', 'Girar', <RedoIcon key="r" size={13} />, () => onBrush({ kind: 'rotate' })],
  ];
  const cur = brush.kind === 'erase' || brush.kind === 'move' || brush.kind === 'rotate' ? brush.kind : 'paint';
  return (
    <div role="radiogroup" aria-label="Què fa el clic" style={{ flex: 1, display: 'flex', gap: 2, padding: 2, margin: big ? 0 : '6px 6px 0', borderRadius: RADIUS.md, background: C.dark, border: `1px solid ${C.border}` }}>
      {modes.map(([id, label, icon, run]) => (
        <button key={id} role="radio" aria-checked={cur === id} onClick={run}
          title={id === 'rotate' ? 'Girar 90° (R)' : id === 'move' ? 'Maj: a la casella' : undefined}
          style={{ flex: 1, height: big ? 36 : 26, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, border: 'none', borderRadius: RADIUS.sm, cursor: 'pointer',
            background: cur === id ? tint(C.accent, 0.18) : 'transparent', color: cur === id ? C.bright : C.dim, fontSize: FS.sm, fontWeight: 600, fontFamily: 'inherit' }}>
          {icon}{label}
        </button>
      ))}
    </div>
  );
}

/** Miniatura i nom de la peça amb què es pinta (la fila plegada de la paleta al mòbil). */
function brushThumb(b: TileBrush): { thumb: string | null; label: string } {
  switch (b.kind) {
    case 'room': { const f = FLOORS.find(x => x.id === b.floor); return { thumb: f ? tileThumb(f.tiles[0]) : null, label: `Sala · ${f?.label ?? ''}` }; }
    case 'floor': { const f = FLOORS.find(x => x.id === b.floor); return { thumb: f ? tileThumb(f.tiles[0]) : null, label: f?.label ?? 'Terra' }; }
    case 'water': { const w = WATERS.find(x => x.id === b.water); return { thumb: w ? tileThumb(w.base) : null, label: w?.label ?? 'Aigua' }; }
    case 'wall': { const w = WALL_SETS.find(x => x.id === b.wall); return { thumb: w ? tileThumb(wallPiece(w, 1, 2)) : null, label: `Paret · ${w?.label ?? ''}` }; }
    case 'object': return { thumb: tileThumb(b.key), label: objectDef(b.key)?.label ?? b.key };
    case 'decor': case 'world': return { thumb: tileThumb(b.tile), label: 'Decorat' };
    case 'door': return { thumb: null, label: 'Porta' };
    default: return { thumb: null, label: '' };
  }
}

const Grid = ({ children }: { children: React.ReactNode }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>{children}</div>
);
/**
 * Secció d'un grup dels paquets de decorat. Els grups grans (més de 40 peces: les textures de CraftPix)
 * surten plegats i només es dibuixen en obrir-los: milers de miniatures alhora feien pesada la paleta.
 */
function PackGroupSection({ label, keys, is, pick }: { label: string; keys: string[]; is: (b: TileBrush) => boolean; pick: (b: TileBrush) => void }) {
  const big = keys.length > 40;
  const [open, setOpen] = useState(!big);
  return (
    <>
      <div onClick={big ? () => setOpen(o => !o) : undefined} style={{ cursor: big ? 'pointer' : 'default' }}>
        <Label>{big ? `${open ? '▾' : '▸'} ` : ''}{label}{big ? ` (${keys.length})` : ''}</Label>
      </div>
      {open && <Grid>{keys.map(k => <Swatch key={k} thumb={tileThumb(k)} label={objectDef(k)?.label ?? k} active={is({ kind: 'object', key: k })} onClick={() => pick({ kind: 'object', key: k })} />)}</Grid>}
    </>
  );
}
/** Seccions dels paquets de decorat nous (`assets/decor-packs/`) d'una pestanya. */
function PackGroups({ tab, is, pick }: { tab: 'objectes' | 'boti'; is: (b: TileBrush) => boolean; pick: (b: TileBrush) => void }) {
  return PACK_OBJECT_GROUPS.filter(g => g.tab === tab).map(g => <PackGroupSection key={g.label} label={g.label} keys={g.keys} is={is} pick={pick} />);
}

const Label = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: FS.xs, fontWeight: 700, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.06em', margin: '8px 0 5px' }}>{children}</div>
);

/**
 * Paleta de l'eina Caselles (flyout de la barra d'eines, mode Preparar i estil Píxel).
 * «Sales» és el pinzell principal: un rectangle amb terra a dins i paret a la vora.
 */
export function TilePalette({ brush, onBrush, onTool }: Props) {
  const pack = useSpritePack();
  // Mòbil (v5.97): la paleta va al full inferior i es plega sola en triar una peça, perquè es
  // vegi el mapa per pintar-hi. Plegada només queda la fila Pintar · Goma · Moure · Girar i la
  // peça triada (tocar-la la torna a obrir). Abans tapava tot el mapa d'un iPhone dret.
  const compact = useCompactLayout();
  const [open, setOpen] = useState(true);
  const folded = compact && !open;
  // v6.02: la cerca, al mòbil, és una lupa a la fila de pestanyes (un camp sempre visible menjava una fila).
  const [searching, setSearching] = useState(false);
  // Tocar el mapa amb la paleta oberta la plega: el gest de tornar al mapa és tocar-lo.
  useEffect(() => {
    if (!compact || !open) return;
    const onDown = (e: PointerEvent) => { if (e.target instanceof HTMLCanvasElement) setOpen(false); };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [compact, open]);
  // Lliscar la fila de dalt: avall plega, amunt obre. Si el dit s'ha mogut, el toc no compta com a clic.
  const swipe = useRef<{ y: number; moved: boolean } | null>(null);
  const swipeProps = compact ? {
    onPointerDown: (e: React.PointerEvent) => { swipe.current = { y: e.clientY, moved: false }; },
    onPointerMove: (e: React.PointerEvent) => {
      const sw = swipe.current; if (!sw || sw.moved) return;
      const dy = e.clientY - sw.y;
      if (Math.abs(dy) > 24) { sw.moved = true; setOpen(dy < 0); }
    },
    onPointerUp: () => { setTimeout(() => { swipe.current = null; }, 0); },
    onClickCapture: (e: React.MouseEvent) => { if (swipe.current?.moved) { e.stopPropagation(); e.preventDefault(); } },
    style: { touchAction: 'none' as const },
  } : {};
  const [tab, setTab] = useState<Tab>('sala');
  const [q, setQ] = useState('');
  // Terra i paret triats per a l'eina Sala (es recorden encara que es pinti amb un altre pinzell).
  const [roomFloor, setRoomFloor] = useState(brush.kind === 'room' ? brush.floor : 'dirt');
  const [roomWall, setRoomWall] = useState(brush.kind === 'room' ? brush.wall : 'dungeon');
  // L'últim pinzell que pinta: «Pintar» hi torna des de Goma, Moure o Girar.
  const [lastPaint, setLastPaint] = useState<TileBrush>(() =>
    brush.kind === 'erase' || brush.kind === 'move' || brush.kind === 'rotate' ? { kind: 'room', floor: 'dirt', wall: 'dungeon' } : brush);
  const ready = pack.status === 'ready';
  const world = useMemo(() => (ready && tab === 'mon' ? worldTiles() : []), [ready, tab]);

  const is = (b: TileBrush) => JSON.stringify(b) === JSON.stringify(brush);
  // `keep`: la tria no plega la paleta al mòbil (el tipus de pinzell, o la paret d'una sala, que
  // encara demana el terra).
  const pick = (b: TileBrush, keep = false) => { setLastPaint(b); onBrush(b); if (!keep) setOpen(false); };
  const cur = brushThumb(brush.kind === 'erase' || brush.kind === 'move' || brush.kind === 'rotate' ? lastPaint : brush);

  // Cerca: totes les peces amb nom (terres, aigües, parets, objectes, botí, paquets, decorat).
  const found = useMemo(() => {
    const f = fold(q.trim());
    if (!f || !ready) return null;
    const out: { key: string; thumb: string | null; label: string; brush: TileBrush }[] = [];
    const add = (key: string, thumb: string | null, label: string, b: TileBrush) => { if (fold(label).includes(f)) out.push({ key, thumb, label, brush: b }); };
    FLOORS.forEach(x => add(`f:${x.id}`, tileThumb(x.tiles[0]), `${x.label} (terra)`, { kind: 'floor', floor: x.id }));
    WATERS.forEach(x => add(`w:${x.id}`, tileThumb(x.base), x.label, { kind: 'water', water: x.id }));
    WALL_SETS.forEach(x => add(`p:${x.id}`, tileThumb(wallPiece(x, 1, 2)), `${x.label} (paret)`, { kind: 'wall', wall: x.id }));
    [...OBJECT_KEYS, ...LOOT_KEYS, ...PACK_OBJECT_GROUPS.flatMap(g => g.keys)].forEach(k => {
      const d = objectDef(k); if (d) add(`o:${k}`, null, d.label, { kind: 'object', key: k });
    });
    DECOR.forEach(g => { if (fold(g.label).includes(f)) g.tiles.forEach(tile => out.push({ key: `d:${tile}`, thumb: tileThumb(tile), label: g.label, brush: { kind: 'decor', tile } })); });
    return out.slice(0, 120);
  }, [q, ready]);

  return (
    <div style={compact
      ? { width: '100%', display: 'flex', flexDirection: 'column', pointerEvents: 'auto' }
      : { width: 312, borderRadius: RADIUS.lg, background: C.float, border: `1px solid ${C.border}`, boxShadow: SHADOW.float, pointerEvents: 'auto', display: 'flex', flexDirection: 'column', maxHeight: 'min(560px, calc(100vh - 140px))' }}>
      {compact ? (
        <div {...swipeProps} style={{ display: 'flex', gap: 6, alignItems: 'center', ...swipeProps.style }}>
          <button onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label={open ? 'Plegar la paleta' : `Canviar la peça (${cur.label})`} title={cur.label}
            style={{ height: 40, display: 'flex', alignItems: 'center', gap: 4, padding: '0 6px 0 3px', borderRadius: RADIUS.md, cursor: 'pointer', flexShrink: 0,
              border: `1px solid ${open ? C.border : C.accent}`, background: C.dark, color: C.dim }}>
            <span style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: FS.xs, color: C.text }}>
              {cur.thumb ? <img src={cur.thumb} alt="" style={{ width: 32, height: 32, imageRendering: 'pixelated', display: 'block' }} /> : cur.label.slice(0, 5)}
            </span>
            <ChevronDown size={14} style={{ transform: open ? 'none' : 'rotate(180deg)', transition: 'transform .15s' }} />
          </button>
          <ModeBar brush={brush} onBrush={b => { onBrush(b); setOpen(false); }} lastPaint={lastPaint} big />
        </div>
      ) : <ModeBar brush={brush} onBrush={onBrush} lastPaint={lastPaint} />}
      {!folded && <>
      {(!compact || searching) && <input autoFocus={compact} value={q} onChange={e => setQ(e.target.value)} placeholder="Cercar (cofre, torxa, aigua…)" aria-label="Cercar una peça"
        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setQ(''); }}
        style={{ margin: compact ? '8px 0 0' : '6px 6px 0', height: compact ? 36 : 28, padding: '0 8px', borderRadius: RADIUS.sm, border: `1px solid ${C.border}`, background: C.bg, color: C.bright, fontSize: compact ? 16 : FS.sm, outline: 'none', fontFamily: 'inherit' }} />}
      {compact && searching && (
        <Button size="sm" variant="ghost" onClick={() => { setQ(''); setSearching(false); }} style={{ height: 32, marginTop: 4, gap: 4 }}><X size={12} /> Tancar la cerca</Button>
      )}
      {!found && !(compact && searching) && (
        <div style={{ display: 'flex', flexWrap: compact ? 'nowrap' : 'wrap', overflowX: compact ? 'auto' : undefined, gap: 2, padding: compact ? '6px 0' : 6, borderBottom: `1px solid ${C.border}` }}>
          {compact && (
            <Button size="sm" variant="ghost" onClick={() => setSearching(true)} aria-label="Cercar una peça" style={{ height: 32, width: 36, padding: 0, flexShrink: 0 }}><SearchIcon size={14} /></Button>
          )}
          {TABS.map(([id, label]) => (
            <Button key={id} size="sm" active={tab === id} variant="ghost" onClick={() => setTab(id)} style={{ height: compact ? 32 : 24, padding: '0 7px', flexShrink: 0 }}>{label}</Button>
          ))}
          {/* Al mòbil, les dues subeines van al final de la mateixa fila (una fila menys). */}
          {compact && onTool && <>
            <Button size="sm" variant="ghost" onClick={() => onTool('terrain')} style={{ height: 32, padding: '0 7px', flexShrink: 0, color: C.dim }}>Terreny difícil</Button>
            <Button size="sm" variant="ghost" onClick={() => onTool('wall')} style={{ height: 32, padding: '0 7px', flexShrink: 0, color: C.dim }}>Paret invisible</Button>
          </>}
        </div>
      )}
      {!ready ? (
        <div style={{ padding: 12, fontSize: FS.sm, color: C.dim, lineHeight: 1.5 }}>
          Cal el paquet de sprites. Carrega&apos;l a la pestanya <b style={{ color: C.text }}>Mapa</b> del lateral.
        </div>
      ) : (
        <ScrollArea style={compact ? { maxHeight: '24dvh' } : { flex: 1, minHeight: 0 }}>
          <div style={{ padding: compact ? '0 0 8px' : '4px 10px 10px' }}>
            {found && (
              <>
                <Label>{found.length ? `${found.length}${found.length === 120 ? '+' : ''} peces` : 'Cap peça'}</Label>
                <Grid>{found.map(x => <Swatch key={x.key} thumb={x.thumb ?? (x.brush.kind === 'object' ? tileThumb(x.brush.key) : null)} label={x.label} active={is(x.brush)} onClick={() => pick(x.brush)} />)}</Grid>
              </>
            )}
            {!found && tab === 'sala' && (
              <>
                <div style={{ display: 'flex', gap: 4, marginTop: compact ? 4 : 8 }}>
                  <Button size="sm" active={brush.kind === 'room'} onClick={() => pick({ kind: 'room', floor: roomFloor, wall: roomWall }, true)} style={{ flex: 1, height: compact ? 36 : 28 }}
                    title="Arrossega un rectangle: terra a dins i paret a la vora">Sala</Button>
                  <Button size="sm" active={brush.kind === 'wall'} onClick={() => pick({ kind: 'wall', wall: roomWall }, true)} style={{ flex: 1, height: compact ? 36 : 28 }}
                    title="Paret casella a casella (s'ajusta sola)">Paret</Button>
                  <Button size="sm" active={brush.kind === 'door'} onClick={() => pick({ kind: 'door' })} style={{ flex: 1, height: compact ? 36 : 28 }}
                    title="Clica una paret recta entre dues sales">Porta</Button>
                </div>
                <Label>Paret</Label>
                <Grid>
                  {WALL_SETS.map(w => (
                    <Swatch key={w.id} thumb={tileThumb(wallPiece(w, 1, 2))} label={w.label} active={roomWall === w.id}
                      onClick={() => { setRoomWall(w.id); if (brush.kind === 'wall') pick({ kind: 'wall', wall: w.id }); else { setRoomFloor(w.floor); pick({ kind: 'room', floor: w.floor, wall: w.id }, true); } }} />
                  ))}
                </Grid>
                <Label>Terra de la sala</Label>
                <Grid>
                  {FLOORS.map(f => (
                    <Swatch key={f.id} thumb={tileThumb(f.tiles[0])} label={f.label} active={roomFloor === f.id}
                      onClick={() => { setRoomFloor(f.id); pick({ kind: 'room', floor: f.id, wall: roomWall }); }} />
                  ))}
                </Grid>
              </>
            )}
            {!found && tab === 'terra' && (
              <>
                <Label>Terra</Label><Grid>
                  {FLOORS.map(f => <Swatch key={f.id} thumb={tileThumb(f.tiles[0])} label={f.label} active={is({ kind: 'floor', floor: f.id })} onClick={() => pick({ kind: 'floor', floor: f.id })} />)}
                </Grid>
                <Label>Aigua i lava</Label><Grid>
                  {WATERS.map(w => <Swatch key={w.id} thumb={tileThumb(w.base)} label={w.label} active={is({ kind: 'water', water: w.id })} onClick={() => pick({ kind: 'water', water: w.id })} />)}
                </Grid>
              </>
            )}
            {!found && tab === 'objectes' && (
              <>
                <Label>Mobles i detalls</Label><Grid>
                  {OBJECT_KEYS.map(k => <Swatch key={k} thumb={tileThumb(k)} label={OBJECTS[k].label + (OBJECTS[k].lightFt ? ' · fa llum' : '')} active={is({ kind: 'object', key: k })} onClick={() => pick({ kind: 'object', key: k })} />)}
                </Grid>
                <PackGroups tab="objectes" is={is} pick={pick} />
                <Label>Botí</Label><Grid>
                  {LOOT_KEYS.map(k => <Swatch key={k} thumb={tileThumb(k)} label={objectDef(k)?.label ?? k} active={is({ kind: 'object', key: k })} onClick={() => pick({ kind: 'object', key: k })} />)}
                </Grid>
                <PackGroups tab="boti" is={is} pick={pick} />
              </>
            )}
            {!found && tab === 'decorat' && DECOR.map(g => (
              <React.Fragment key={g.label}>
                <Label>{g.label}</Label>
                <Grid>{g.tiles.map(tile => <Swatch key={tile} thumb={tileThumb(tile)} label={g.label} active={is({ kind: 'decor', tile })} onClick={() => pick({ kind: 'decor', tile })} />)}</Grid>
              </React.Fragment>
            ))}
            {!found && tab === 'mon' && (
              <><Label>Mapa del món</Label><Grid>
                {world.map(tile => <Swatch key={tile} thumb={tileThumb(tile)} label="Mapa del món" active={is({ kind: 'world', tile })} onClick={() => pick({ kind: 'world', tile })} />)}
              </Grid></>
            )}
          </div>
        </ScrollArea>
      )}
      {onTool && !compact && (
        <div style={{ display: 'flex', gap: 4, padding: 6, borderTop: `1px solid ${C.border}` }}>
          <Button size="sm" variant="ghost" onClick={() => onTool('terrain')} style={{ flex: 1, height: compact ? 36 : 26 }} title="Caselles que costen el doble de moviment (8)">Terreny difícil</Button>
          <Button size="sm" variant="ghost" onClick={() => onTool('wall')} style={{ flex: 1, height: compact ? 36 : 26 }} title="Paret de segment que no es dibuixa: vidre, penya-segat… (5)">Paret invisible</Button>
        </div>
      )}
      </>}
    </div>
  );
}
