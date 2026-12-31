'use client';
import React, { useEffect, useRef, useState } from 'react';
import { Switch } from '@/components/ui/Switch';
import { C, FS, RADIUS, DEFAULT_SPEED_FT, DEFAULT_VISION_FT, feetFromRadius, FONT_SERIF, tint } from '@/constants';
import type { LibEnemy, Player, TokenSizeMap, DefeatedMap } from '@/types';
import type { DeathSaveAction } from '@/lib/rules/death-saves';
import { Button } from '@/components/ui/Button';
import { SpritePicker, PortraitBuilder } from '@/components/dm/PixelPickers';
import { ForgeControls } from '@/components/dm/ForgePanel';
import { DEFAULT_KIT, kitSprite, parseKit } from '@/lib/sprites/kit';
import { creatureThumb, creatureVariants, parseSprite, spriteName } from '@/lib/sprites/draw';
import { useSpritePack } from '@/hooks/useSpritePack';
import { monsterForTemplate } from '@/lib/bestiary';
import { assetUrl, catalogNow, loadCatalog, resolveModelId, type Catalog } from '@/lib/three/catalog';

/** Dades i accions per editar un token des del menú del clic dret. */
export interface TokenEditProps {
  players: Player[];
  libEnemies: LibEnemy[];
  tokenSizeOverride: TokenSizeMap;
  gridSize: number;
  onRenamePlayer: (id: number, name: string) => void;
  onAdjustPlayerHp: (id: number, delta: number) => void;
  /** Tirades de salvació contra la mort (`DeathSavesPanel`). */
  defeated?: DefeatedMap;
  onDeathSave?: (id: number, a: DeathSaveAction) => void;
  onSetPlayerHpMax: (id: number, hpMax: number) => void;
  onSetPlayerSpeed: (id: number, speed: number) => void;
  onSetPlayerVision: (id: number, visionFt: number) => void;
  onSetPlayerDarkvision: (id: number, ft: number) => void;
  onSetPlayerCanMove: (id: number, canMove: boolean) => void;
  onAdjustLibHp: (id: number, delta: number) => void;
  onSetLibProps: (id: number, props: Partial<LibEnemy>) => void;
  onSetTokenSize: (id: string, feet: number) => void;
  /** App Píxel: figureta de qualsevol token i retrat dels jugadors. */
  pixel?: boolean;
  /** App 3D: els que canvien de forma (Doppelgänger…) poden triar el model 3D (`ShapeLook3D`). */
  three?: boolean;
  onSetPlayerLook?: (id: number, look: { sprite?: string; portrait?: string }) => void;
}

/** Un token resolt, sigui de quina família sigui (jugador o biblioteca). */
export interface ResolvedToken {
  key: string;
  name: string;
  hp: number;
  hpMax: number;
  /** Radi en píxels de mapa (el de l'override de mida si en té). */
  radius: number;
  player?: Player;
  lib?: LibEnemy;
  /** Figureta actual (app Píxel) i com canviar-la. */
  sprite?: string;
  setSprite: (s: string | undefined) => void;
  adjustHp: (d: number) => void;
  setHpMax: (v: number) => void;
  rename: (v: string) => void;
  /** Enemics: XP que donen en ser derrotats (es reparteix en acabar el combat). */
  xp?: number;
  setXp?: (v: number) => void;
}

/** Troba el token per l'id (`pl_*` o `lib_*`) i en prepara les accions. */
export function resolveToken(id: string | number, p: TokenEditProps): ResolvedToken | null {
  const key = String(id);
  if (key.startsWith('pl_')) {
    const pl = p.players.find(x => `pl_${x.id}` === key);
    if (!pl) return null;
    return {
      key, name: pl.name, hp: pl.hp ?? pl.hpMax, hpMax: pl.hpMax, radius: p.tokenSizeOverride[key] ?? 22, player: pl,
      sprite: pl.sprite, setSprite: s => p.onSetPlayerLook?.(pl.id, { sprite: s }),
      adjustHp: d => p.onAdjustPlayerHp(pl.id, d),
      setHpMax: v => p.onSetPlayerHpMax(pl.id, v),
      rename: v => p.onRenamePlayer(pl.id, v),
    };
  }
  if (key.startsWith('lib_')) {
    const en = p.libEnemies.find(e => `lib_${e.id}` === key);
    if (!en) return null;
    return {
      key, name: en.name, hp: en.hp ?? en.hpMax, hpMax: en.hpMax, radius: p.tokenSizeOverride[key] ?? en.R ?? 25, lib: en,
      sprite: en.sprite, setSprite: s => p.onSetLibProps(en.id, { sprite: s }),
      adjustHp: d => p.onAdjustLibHp(en.id, d),
      setHpMax: v => p.onSetLibProps(en.id, { hpMax: v, hp: Math.min(en.hp ?? v, v) }),
      rename: v => p.onSetLibProps(en.id, { name: v }),
      xp: en.xp ?? 0, setXp: v => p.onSetLibProps(en.id, { xp: v }),
    };
  }
  return null;
}

/** Atura l'Esc d'un camp: cancel·la l'edició però no tanca el menú (que l'escolta a `window`). */
function fieldKeys(e: React.KeyboardEvent<HTMLInputElement>, cancelled: React.MutableRefObject<boolean>) {
  if (e.key === 'Enter') e.currentTarget.blur();
  else if (e.key === 'Escape') { e.stopPropagation(); cancelled.current = true; e.currentTarget.blur(); }
}

/** Espera abans d'aplicar el que s'escriu a mà: «60» no ha de passar per «6» (fletxes i roda, al moment). */
const TYPE_DELAY_MS = 350;

/**
 * Camp numèric que s'aplica sol, sense Enter: les fletxes del camp (o ↑/↓ del teclat) al moment
 * i el que s'escriu a mà al cap d'un instant. Un valor buit o fora de límits no s'aplica (esborrar
 * el número per escriure'n un altre no deixa el token a 0) i, en sortir del camp, torna a ensenyar
 * el valor de debò. Enter aplica i surt; Esc torna al valor que hi havia en entrar-hi.
 */
function NumField({ label, value, min, max, step = 1, color, title, onCommit }: {
  label: string; value: number; min: number; max: number; step?: number; color?: string; title?: string;
  onCommit: (v: number) => void;
}) {
  // Mentre el camp té el focus s'hi ensenya el que s'escriu (no el valor que torna de l'estat).
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null); // el que s'ha escrit i encara espera el temporitzador
  const sent = useRef(value);       // últim valor aplicat (per no repetir-lo)
  const original = useRef(value);   // el que hi havia en entrar-hi (per a l'Esc)
  // L'`onCommit` canvia a cada render: el temporitzador ha de cridar el d'ara.
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const apply = (text: string) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    pending.current = null;
    const v = parseFloat(text.replace(',', '.'));
    if (!Number.isFinite(v) || v < min || v > max || v === sent.current) return;
    sent.current = v;
    commitRef.current(v);
  };
  const flush = () => { if (pending.current !== null) apply(pending.current); };
  // Si el menú es tanca mentre s'escriu, el que s'ha escrit no es perd.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => flushRef.current(), []);
  return (
    <label title={title} style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
      <span style={{ fontSize: FS.xs, color: C.dim, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      <input type="number" inputMode="decimal" min={min} max={max} step={step}
        value={draft ?? String(value)}
        onFocus={e => { sent.current = original.current = value; setDraft(String(value)); e.target.select(); }}
        onChange={e => {
          const text = e.target.value;
          setDraft(text);
          // Les fletxes del camp i ↑/↓ no porten `inputType`; teclejar, sí (`insertText`, `deleteContent…`).
          const typed = !!(e.nativeEvent as InputEvent).inputType;
          if (!typed) { apply(text); return; }
          if (timer.current) clearTimeout(timer.current);
          pending.current = text;
          timer.current = setTimeout(() => apply(text), TYPE_DELAY_MS);
        }}
        onBlur={() => { flush(); setDraft(null); }}
        onKeyDown={e => {
          if (e.key === 'Enter') { flush(); e.currentTarget.blur(); }
          else if (e.key === 'Escape') {
            e.stopPropagation(); // tanca l'edició però no el menú (que escolta l'Esc a `window`)
            if (timer.current) { clearTimeout(timer.current); timer.current = null; }
            pending.current = null;
            if (sent.current !== original.current) { sent.current = original.current; commitRef.current(original.current); }
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
        style={{
          width: '100%', minWidth: 0, height: 24, boxSizing: 'border-box', background: C.bg, border: `1px solid ${C.border}`,
          borderRadius: RADIUS.sm, color: color ?? C.text, fontSize: FS.md, fontWeight: 700, textAlign: 'center', outline: 'none', padding: '0 2px',
        }} />
    </label>
  );
}

/** Nom editable (capçalera del menú): s'aplica en confirmar; buit, torna al que hi havia. */
export function NameField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const commit = () => {
    const skip = cancelled.current;
    cancelled.current = false;
    if (draft === null) return;
    setDraft(null);
    const v = draft.trim();
    if (!skip && v && v !== value) onCommit(v);
  };
  return (
    <input value={draft ?? value} aria-label="Nom del token" title="Clic per canviar el nom"
      onFocus={() => setDraft(value)}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => fieldKeys(e, cancelled)}
      style={{ flex: 1, minWidth: 0, height: 26, background: 'transparent', border: '1px solid transparent', borderRadius: RADIUS.sm, color: C.bright, fontFamily: FONT_SERIF, fontSize: 17, fontWeight: 600, outline: 'none', padding: '0 4px', marginLeft: -5 }}
      onMouseEnter={e => { if (draft === null) e.currentTarget.style.borderColor = C.border; }}
      onMouseLeave={e => { if (draft === null) e.currentTarget.style.borderColor = 'transparent'; }} />
  );
}

/**
 * Camps de la fitxa d'un token, compactes per cabre al menú del clic dret: vida màxima i mida
 * a tots i, als jugadors, velocitat, visió a les fosques i si es poden moure des de la seva
 * pantalla. Una sola fila de camps (dos als enemics, quatre als jugadors).
 */
export function TokenFields({ t, p }: { t: ResolvedToken; p: TokenEditProps }) {
  const pl = t.player;
  const sizeFt = feetFromRadius(t.radius, p.gridSize);
  const speed = pl?.speed ?? DEFAULT_SPEED_FT;
  const vision = pl?.visionFt ?? DEFAULT_VISION_FT;
  const darkvision = pl?.darkvisionFt ?? 0;
  const canMove = pl?.canMove !== false;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${pl ? 5 : t.setXp ? 4 : 2}, minmax(0, 1fr))`, gap: 6 }}>
        <NumField label="Vida màx." value={t.hpMax} min={pl ? 1 : 0} max={9999} color={C.hpHigh}
          title={pl ? 'Vida màxima' : 'Vida màxima (0 = sense vida)'} onCommit={t.setHpMax} />
        <NumField label="Mida · ft" value={sizeFt} min={1} max={100} step={0.5}
          title="Diàmetre del token en peus" onCommit={v => p.onSetTokenSize(t.key, v)} />
        {pl && (
          <>
            <NumField label="Vel. · ft" value={speed} min={0} max={995} step={5}
              title={`Velocitat: ${speed} ft = ${Math.floor(speed / 5)} caselles`} onCommit={v => p.onSetPlayerSpeed(pl.id, v)} />
            <NumField label="Llum · ft" value={vision} min={0} max={995} step={5}
              title="Llum que porta, en peus (torxa 40)"
              onCommit={v => p.onSetPlayerVision(pl.id, v)} />
            <NumField label="Fosc · ft" value={darkvision} min={0} max={995} step={5}
              title="Visió a les fosques, en peus (elfs i nans 60)"
              onCommit={v => p.onSetPlayerDarkvision(pl.id, v)} />
          </>
        )}
        {!pl && t.setXp && (
          <NumField label="XP" value={t.xp ?? 0} min={0} max={155000} step={5}
            title="XP que dona en ser derrotat" onCommit={t.setXp} />
        )}
      </div>
      {p.pixel && <PixelLook t={t} p={p} />}
      {p.three && t.lib && canShapeshift(t.lib) && <ShapeLook3D en={t.lib} p={p} />}
      {pl && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ flex: 1, fontSize: FS.sm, color: canMove ? C.text : C.dim }}>Es mou des de la seva pantalla</span>
          <Switch on={canMove} onChange={() => p.onSetPlayerCanMove(pl.id, !canMove)} label="Es mou des de la seva pantalla"
            title={canMove ? 'El jugador pot moure el token des de /player' : 'Bloquejat: només el DM el pot moure'} />
        </div>
      )}
    </div>
  );
}

/** Criatura que canvia de forma (rasgo «Canviar de forma» del seu bloc: Doppelgänger, el Vyerith…). */
export function canShapeshift(en: LibEnemy): boolean {
  const mo = en.block ?? monsterForTemplate(en.templateId);
  return !!mo?.traits?.some(x => /canviar de forma|shapechanger/i.test(x));
}

/** Ordre del selector: humanoides (personatges i NPC) primer, la resta després, per nom. */
const shapeOrder = (id: string) => (/^(npcf?|pc)_/.test(id) ? 0 : 1);

/**
 * App 3D (v7.57): la «skin» d'un que canvia de forma, com la figureta de l'app Píxel. Desa `model3d` al token (viatja als
 * jugadors amb la resta del token); «Forma real» l'esborra i torna al model de la plantilla.
 */
function ShapeLook3D({ en, p }: { en: LibEnemy; p: TokenEditProps }) {
  const [cat, setCat] = useState<Catalog | null>(catalogNow());
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => { if (!cat) void loadCatalog().then(c => c && setCat(c)); }, [cat]);
  if (!cat) return null;
  const real = resolveModelId(cat, { key: `lib_${en.id}`, templateId: en.templateId });
  const cur = resolveModelId(cat, { model3d: en.model3d, key: `lib_${en.id}`, templateId: en.templateId });
  const curM = cat.models.find(m => m.id === cur);
  const set = (id: string | undefined) => p.onSetLibProps(en.id, { model3d: id && id !== real ? id : undefined });
  const ql = q.trim().toLowerCase();
  const list = cat.models
    .filter(m => !ql || `${m.nom} ${m.id}`.toLowerCase().includes(ql))
    .sort((a, b) => shapeOrder(a.id) - shapeOrder(b.id) || a.nom.localeCompare(b.nom));
  const box: React.CSSProperties = { width: 32, height: 32, borderRadius: RADIUS.sm, background: C.dark, border: `1px solid ${C.border}`, objectFit: 'cover', flexShrink: 0 };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {curM?.thumb ? <img src={assetUrl(curM.thumb)} alt="" style={box} /> : <div style={box} />}
        <Button size="sm" variant="secondary" onMouseDown={e => { e.stopPropagation(); setOpen(o => !o); }} style={{ flex: 1, height: 26 }}
          title="Canvia de forma: tria el model 3D que veuen el DM i els jugadors">
          {en.model3d ? `Forma: ${curM?.nom ?? en.model3d}` : 'Canviar de forma'}
        </Button>
        {en.model3d && (
          <Button size="sm" variant="ghost" onMouseDown={e => { e.stopPropagation(); set(undefined); }} style={{ height: 26 }}
            title="Torna al seu model de debò">Forma real</Button>
        )}
      </div>
      {open && (
        <div onMouseDown={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 6, borderRadius: RADIUS.sm, background: C.dark, border: `1px solid ${C.border}` }}>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cerca un model…" aria-label="Cerca un model 3D"
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }}
            style={{ height: 24, fontSize: FS.sm, padding: '0 6px', borderRadius: RADIUS.sm, background: C.bg, color: C.text, border: `1px solid ${C.border}` }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(56px, 1fr))', gap: 4, maxHeight: 220, overflowY: 'auto' }}>
            {list.map(m => {
              const on = m.id === cur;
              return (
                <button key={m.id} onClick={() => { set(m.id); setOpen(false); }} title={m.nom} aria-pressed={on}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, padding: 2, cursor: 'pointer', borderRadius: RADIUS.sm, background: on ? tint(C.accent, 0.12) : 'transparent', border: `1px solid ${on ? C.accent : 'transparent'}` }}>
                  {m.thumb ? <img src={assetUrl(m.thumb)} alt="" loading="lazy" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: RADIUS.sm }} /> : <div style={{ width: 44, height: 44 }} />}
                  <span style={{ fontSize: 10, color: on ? C.accent : C.dim, lineHeight: 1.1, textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', width: '100%', whiteSpace: 'nowrap' }}>
                    {m.id === real ? `${m.nom} ★` : m.nom}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** App Píxel: la figureta del token (tots) i el retrat (jugadors), amb el seu selector. */
function PixelLook({ t, p }: { t: ResolvedToken; p: TokenEditProps }) {
  useSpritePack();
  const [open, setOpen] = useState<'sprite' | 'portrait' | null>(null);
  const pl = t.player;
  const thumb = t.sprite ? creatureThumb(t.sprite) : null;
  // Figureta de la Forja: en lloc de les variants de color, l'equipament.
  const kit = parseKit(t.sprite);
  const box: React.CSSProperties = { width: 32, height: 32, borderRadius: RADIUS.sm, background: C.dark, border: `1px solid ${C.border}`, imageRendering: 'pixelated', flexShrink: 0 };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {thumb ? <img src={thumb} alt="" style={box} /> : <div style={box} />}
      <Button size="sm" variant="secondary" onMouseDown={e => { e.stopPropagation(); setOpen('sprite'); }} style={{ flex: 1, height: 26 }}>
        {t.sprite ? 'Canviar la figureta' : 'Triar figureta'}
      </Button>
      {pl && (
        <>
          {pl.portrait ? <img src={pl.portrait} alt="" style={box} /> : <div style={box} />}
          <Button size="sm" variant="secondary" onMouseDown={e => { e.stopPropagation(); setOpen('portrait'); }} style={{ flex: 1, height: 26 }}>Retrat</Button>
        </>
      )}
      {open === 'sprite' && <SpritePicker value={t.sprite} onPick={t.setSprite} onClose={() => setOpen(null)} />}
      {open === 'portrait' && pl && <PortraitBuilder onPick={url => p.onSetPlayerLook?.(pl.id, { portrait: url })} onClose={() => setOpen(null)} />}
    </div>
    {kit
      ? <ForgeControls recipe={kit} onChange={r => t.setSprite(kitSprite(r))} />
      : t.sprite && <SpriteVariants sprite={t.sprite} onChange={t.setSprite} />}
    {!kit && (
      <Button size="sm" variant="ghost" onMouseDown={e => { e.stopPropagation(); t.setSprite(kitSprite(DEFAULT_KIT)); }}
        title="Triar una figureta de la Forja">Equipar a la Forja</Button>
    )}
    </div>
  );
}

/**
 * Variants de color de la figureta (`uf_heroes_v1/2.png`, fetes amb `scripts/oryx-variants.py`):
 * l'original i les que tingui, en miniatura. Només canvien la roba o el cos, amb colors triats
 * per a cada criatura (res de paleta lliure: amb colors a l'atzar les figures quedaven empastades).
 */
function SpriteVariants({ sprite, onChange }: { sprite: string; onChange: (s: string) => void }) {
  const { name, variant } = parseSprite(sprite);
  const names = creatureVariants(name);
  if (!names.length) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: FS.sm, color: C.dim, flex: 1 }}>Variant</span>
      {['original', ...names].map((label, v) => {
        const on = v === variant;
        const th = creatureThumb(spriteName(name, v));
        return (
          <button key={v} onClick={() => onChange(spriteName(name, v))} title={v ? `Variant ${v}: ${label}` : 'Colors originals'}
            aria-label={v ? `Variant ${v}: ${label}` : 'Original'} aria-pressed={on}
            style={{ width: 34, height: 34, padding: 0, cursor: 'pointer', borderRadius: RADIUS.sm, background: on ? tint(C.accent, 0.12) : C.dark, border: `1px solid ${on ? C.accent : C.border}` }}>
            {th && <img src={th} alt="" style={{ width: 32, height: 32, imageRendering: 'pixelated', display: 'block' }} />}
          </button>
        );
      })}
    </div>
  );
}
