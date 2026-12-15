'use client';
import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { SceneImgPicker } from '@/components/ui/SceneImgPicker';
import { C, FS, RADIUS, tint } from '@/constants';
import { useStoredString } from '@/hooks/useStoredFlag';
import { useSpritePack } from '@/hooks/useSpritePack';
import { PIXEL_INTROS, MAX_FOES, isPixelIntro, type BossIntroStyle } from '@/lib/cinematic';
import type { Point, LibEnemy } from '@/types';

/**
 * Pestanya «Cinemàtica» del panell Mostrar (v6.11; abans una finestreta flotant que només s'obria
 * des del menú del token, `SceneConfigOverlay`). Es tria qui és el boss (els enemics del mapa),
 * l'estil, qui entra amb ell, el missatge i la imatge; «Veure-la» la reprodueix només al DM.
 * El menú del token hi porta amb el boss ja triat.
 */
export interface CinematicTarget { id: number | string; name: string; tokenPos: Point | null }

interface Props {
  target: CinematicTarget | null;
  /** Enemics del mapa: poden ser el boss o entrar amb ell. */
  sceneFoes: { id: number | string; name: string }[];
  onTarget: (id: number | string) => void;
  libEnemies: LibEnemy[];
  onLaunchBossIntro: (req: import('@/hooks/useCinematic').BossIntroRequest) => Promise<string | null>;
  setLibEnemyProps?: (id: number, props: Partial<LibEnemy>) => void;
  /** En llançar-la (el panell es tanca: el DM ha de veure el mapa). */
  onLaunched: () => void;
  onCancel: () => void;
}

export function CinematicPanel({ target, sceneFoes, onTarget, libEnemies, onLaunchBossIntro, setLibEnemyProps, onLaunched, onCancel }: Props) {
  const picker = (
    <div>
      <div style={{ fontSize: FS.xs, color: C.dim, marginBottom: 4 }}>Boss</div>
      {sceneFoes.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
          {sceneFoes.map(f => {
            const on = String(f.id) === String(target?.id);
            return <Button key={String(f.id)} size="sm" variant="secondary" active={on} aria-pressed={on} onClick={() => onTarget(f.id)}>{f.name}</Button>;
          })}
        </div>
      ) : <div style={{ fontSize: FS.sm, color: C.dim }}>Cap enemic al mapa.</div>}
    </div>
  );
  // Es tornen a buidar en obrir-lo per a un altre token (DMView el munta amb `key`).
  const [extras, setExtras] = useState<(number | string)[]>([]);
  const [message, setMessage] = useState('');
  const [stored, setStored] = useStoredString('rpg_boss_intro', 'classic');
  const packOk = useSpritePack().status === 'ready';
  // Les de pixel art es pinten amb els sprites: mentre es carreguen, la de sempre.
  const style: BossIntroStyle = isPixelIntro(stored) && packOk ? stored : 'classic';
  const hint = style === 'classic' ? 'Retrat, nom i espurnes'
    : PIXEL_INTROS.find(p => p.id === style)?.hint ?? '';
  const def = style === 'classic' ? undefined : PIXEL_INTROS.find(p => p.id === style);
  const others = sceneFoes.filter(f => String(f.id) !== String(target?.id));
  const picked = extras.filter(id => others.some(f => String(f.id) === String(id)));
  const toggleExtra = (id: number | string) => setExtras(cur =>
    cur.some(x => String(x) === String(id)) ? cur.filter(x => String(x) !== String(id))
      : cur.length < MAX_FOES - 1 ? [...cur, id] : cur);
  const launchOpts = { style, extras: picked, message: def?.msg ? message : '' };
  const options: { id: BossIntroStyle; label: string; hint: string }[] = [
    { id: 'classic', label: 'La de sempre', hint: 'Retrat, nom i espurnes' }, ...PIXEL_INTROS,
  ];

  if (!target) return <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>{picker}</div>;
  const _scIsLib = typeof target.id === 'string' && String(target.id).startsWith('lib_');
  const _scLibId = _scIsLib ? parseInt((target.id as string).replace('lib_', '')) : null;
  const _scLibEn = _scIsLib ? libEnemies.find(e => e.id === _scLibId) : null;
  const _scName = _scLibEn?.name || target.name;

  // Resolve default canvas/image
  let defaultImg: HTMLCanvasElement | HTMLImageElement | null = null;
  if (_scIsLib && _scLibEn?.imageData) {
    const img = new Image(); img.src = _scLibEn.imageData;
    defaultImg = img;
  }

  return (
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto', minHeight: 0 }}>
        {picker}
        <div role="radiogroup" aria-label="Cinemàtica" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
          {options.map(o => {
            const on = o.id === style, off = o.id !== 'classic' && !packOk;
            return (
              <button key={o.id} role="radio" aria-checked={on} disabled={off}
                title={off ? 'Els sprites encara s\'estan carregant' : o.hint}
                onMouseDown={e => { e.stopPropagation(); if (!off) setStored(o.id); }}
                style={{
                  padding: '5px 7px', textAlign: 'left', fontSize: FS.sm, fontWeight: on ? 700 : 500,
                  borderRadius: RADIUS.sm, cursor: off ? 'default' : 'pointer',
                  border: `1px solid ${on ? C.accent : C.border}`,
                  background: on ? tint(C.accent, 0.14) : 'rgba(255,255,255,0.03)',
                  color: off ? tint(C.dim, 0.5) : on ? C.accent : C.text,
                  whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                }}>
                {o.label}
              </button>
            );
          })}
        </div>
        <div style={{ fontSize: FS.xs, color: C.dim, lineHeight: 1.35, minHeight: 14 }}>
          {hint}{!packOk && ' · Carregant els sprites…'}
        </div>
        {style !== 'classic' && others.length > 0 && (
          <div>
            <div style={{ fontSize: FS.xs, color: C.dim, marginBottom: 4 }}>
              Amb ell entren{picked.length ? ` · ${picked.length} de ${MAX_FOES - 1}` : ` (fins a ${MAX_FOES - 1})`}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {others.map(f => {
                const on = picked.some(x => String(x) === String(f.id));
                return (
                  <Button key={String(f.id)} size="sm" variant="secondary" active={on} aria-pressed={on}
                    disabled={!on && picked.length >= MAX_FOES - 1}
                    onMouseDown={e => { e.stopPropagation(); toggleExtra(f.id); }}>
                    {f.name}
                  </Button>
                );
              })}
            </div>
          </div>
        )}
        {def?.msg && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: FS.xs, color: C.dim }}>
            {"Missatge · {nom} és el nom de l'enemic"}
            <input value={message} placeholder={def.msg} maxLength={60}
              onChange={e => setMessage(e.target.value)}
              onMouseDown={e => e.stopPropagation()}
              style={{
                height: 26, boxSizing: 'border-box', background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm,
                color: C.text, fontSize: FS.md, outline: 'none', padding: '0 8px',
              }} />
          </label>
        )}
        <SceneImgPicker
          defaultCanvas={defaultImg}
          onPreview={imgEl => {
            void onLaunchBossIntro({ tokenId: target.id, bossName: _scName, portrait: imgEl, tokenPos: target.tokenPos, ...launchOpts, preview: true });
          }}
          onTrigger={(imgEl, isCustom) => {
            onLaunched();
            void onLaunchBossIntro({ tokenId: target.id, bossName: _scName, portrait: imgEl, tokenPos: target.tokenPos, ...launchOpts }).then(url => {
              // Una imatge triada aquí es queda al token per a la propera vegada.
              if (!isCustom || !url) return;
              if (_scIsLib && _scLibId !== null && setLibEnemyProps) setLibEnemyProps(_scLibId, { imageData: url });
            });
          }}
          onCancel={onCancel}
        />
      </div>
  );
}
