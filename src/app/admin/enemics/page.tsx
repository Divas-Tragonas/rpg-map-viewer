'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { C, FS, tint, FONT_SERIF } from '@/constants';
import { api, isApiConfigured } from '@/lib/api';
import type { ApiEnemy } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { EnemyGroupToolbar, GroupHeader } from '@/components/ui/EnemyGroups';
import { useEnemyGrouping } from '@/hooks/useEnemyGrouping';
import { apiSupportsGroups, distinctValues, groupEnemies, groupKey } from '@/lib/enemy-groups';
import type { EnemyGroupField } from '@/lib/enemy-groups';
import { DAMAGE_TYPES, foldExtraDamage, type DamageType, type SheetAttack, type AttackKind } from '@/lib/characters';
import { MONSTERS, ABILITY_ORDER, type Monster } from '@/lib/monsters';
import { XP_BY_CR, SIZE_TOKEN } from '@/lib/bestiary';
import { useCompactLayout } from '@/hooks/useCompact';
import { Fold } from '@/components/admin/Fold';

/** Mida de 5e a partir de l'escala (`sm`) que desa la API; `null` si no és cap de les de 5e. */
const SIZES = ['T', 'S', 'M', 'L', 'H', 'G'] as const;
const sizeOf = (sm: number) => SIZES.find(k => Math.abs(SIZE_TOKEN[k].sm - sm) < 0.03) ?? null;
const sizeLabel = (sm: number) => { const k = sizeOf(sm); return k ? SIZE_TOKEN[k].label.replace(/ \(.*\)/, '') : `${sm}×`; };
import { CONDITIONS } from '@/constants';

const EMPTY_FORM: Omit<ApiEnemy, 'id'> = {
  name: '',
  color: '#e05555',
  hpMax: 15,
  R: 30,
  sm: 1.0,
  imageData: '',
  project: '',
  category: '',
  xp: 0,
};

const FIELD_LABEL: Record<EnemyGroupField, string> = { project: 'Projecte', category: 'Categoria' };
const FIELD_HINT: Record<EnemyGroupField, string> = { project: 'p.ex. La cripta', category: 'p.ex. Morts vivents' };

// Columnes de la taula. La del camp pel qual s'agrupa s'amaga: ja és la capçalera del grup.
const COLUMNS: { key: string; label: string; field?: EnemyGroupField }[] = [
  { key: 'sel', label: '' }, { key: 'img', label: '' }, { key: 'color', label: 'Color' }, { key: 'name', label: 'Nom' },
  { key: 'project', label: 'Projecte', field: 'project' }, { key: 'category', label: 'Categoria', field: 'category' },
  { key: 'hp', label: 'HP màx' }, { key: 'xp', label: 'XP' }, { key: 'size', label: 'Mida' }, { key: 'actions', label: 'Accions' },
];

// Edició en bloc: quants PUT van alhora (la API no té cap endpoint de lots).
const BULK_CHUNK = 6;

export default function EnemicsPage() {
  const [enemies, setEnemies] = useState<ApiEnemy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<{ mode: 'create' | 'edit'; data: Omit<ApiEnemy, 'id'>; id?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const apiOk = isApiConfigured();
  const compact = useCompactLayout();
  const grouping = useEnemyGrouping('admin');
  const groupsOk = apiSupportsGroups(enemies);
  const groups = grouping.by === 'none' ? null : groupEnemies(enemies, grouping.by);
  const columns = COLUMNS.filter(c => !c.field || c.field !== grouping.by);

  // Selecció per a l'edició en bloc. Es deriva de la llista: un id que ja no hi és no compta.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [lastPick, setLastPick] = useState<string | null>(null);
  const [bulk, setBulk] = useState<Record<EnemyGroupField, string>>({ project: '', category: '' });
  const [bulkBusy, setBulkBusy] = useState<EnemyGroupField | null>(null);
  const [bulkMsg, setBulkMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const picked = enemies.filter(e => selected.has(e.id));
  // Files que es veuen, en ordre: Maj+clic marca el tram entre dues (els grups plegats no compten).
  const visibleRows = groups ? groups.filter(g => !grouping.isCollapsed(g.key)).flatMap(g => g.items) : enemies;

  const loadEnemies = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setEnemies(await api.enemies.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error desconegut');
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- càrrega de la API en obrir la pàgina
  useEffect(() => { if (apiOk) loadEnemies(); else setLoading(false); }, [apiOk, loadEnemies]);

  function setPicked(ids: string[], on: boolean) {
    setSelected(prev => {
      const next = new Set(prev);
      for (const id of ids) { if (on) next.add(id); else next.delete(id); }
      return next;
    });
    setBulkMsg(null);
  }

  function pickRow(id: string, shift: boolean) {
    const on = !selected.has(id);
    const from = shift && lastPick ? visibleRows.findIndex(e => e.id === lastPick) : -1;
    const to = visibleRows.findIndex(e => e.id === id);
    if (from >= 0 && to >= 0) {
      const [a, b] = from < to ? [from, to] : [to, from];
      setPicked(visibleRows.slice(a, b + 1).map(e => e.id), on);
    } else {
      setPicked([id], on);
    }
    setLastPick(id);
  }

  /** Posa el mateix projecte o categoria a tots els seleccionats (buit = els el treu). */
  async function applyBulk(field: EnemyGroupField) {
    if (bulkBusy || !picked.length) return;
    const value = bulk[field].trim();
    const label = FIELD_LABEL[field].toLowerCase();
    // Els que ja el tenen escrit igual no cal tornar-los a desar.
    const targets = picked.filter(e => (e[field] ?? '').trim() !== value);
    if (!targets.length) {
      setBulkMsg({ ok: true, text: value ? `Ja eren tots a «${value}»` : `Cap no tenia ${label}` });
      return;
    }
    setBulkBusy(field);
    setBulkMsg(null);
    const saved = new Map<string, ApiEnemy>();
    let lastError = '';
    for (let i = 0; i < targets.length; i += BULK_CHUNK) {
      const batch = targets.slice(i, i + BULK_CHUNK);
      const results = await Promise.allSettled(batch.map(e => api.enemies.update(e.id, field === 'project' ? { project: value } : { category: value })));
      results.forEach((r, j) => {
        if (r.status === 'fulfilled') saved.set(batch[j].id, r.value);
        else lastError = r.reason instanceof Error ? r.reason.message : String(r.reason);
      });
    }
    setEnemies(prev => prev.map(e => saved.get(e.id) ?? e));
    // Com en desar-ne un: si van a parar a un grup plegat, es desplega.
    if (saved.size && grouping.by === field && grouping.isCollapsed(groupKey(value))) grouping.toggle(groupKey(value));
    const failed = targets.length - saved.size;
    const n = saved.size === 1 ? '1 enemic' : `${saved.size} enemics`;
    setBulkMsg(failed
      ? { ok: false, text: `No se n'han pogut desar ${failed} de ${targets.length}: ${lastError}` }
      : { ok: true, text: value ? `${n} a «${value}»` : `${n} sense ${label}` });
    setBulkBusy(null);
  }

  async function handleSave() {
    if (!modal) return;
    setSaving(true);
    try {
      const data = cleanBlock(modal.data);
      const saved = modal.mode === 'create'
        ? await api.enemies.create(data)
        : await api.enemies.update(modal.id!, data);
      setEnemies(prev => modal.mode === 'create' ? [...prev, saved] : prev.map(e => e.id === modal.id ? saved : e));
      // Si va a parar a un grup plegat, es desplega: si no, semblaria que no s'ha desat.
      if (grouping.by !== 'none') {
        const key = groupKey(saved[grouping.by]);
        if (grouping.isCollapsed(key)) grouping.toggle(key);
      }
      setModal(null);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Error en desar');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.enemies.delete(id);
      setEnemies(prev => prev.filter(e => e.id !== id));
      setDeleteConfirm(null);
    } catch (e) {
      alert(e instanceof Error ? e.message : 'Error en eliminar');
    }
  }

  function openCreate() {
    setModal({ mode: 'create', data: { ...EMPTY_FORM } });
  }

  function openEdit(enemy: ApiEnemy) {
    const { id, ...data } = enemy;
    setModal({ mode: 'edit', data: { ...data }, id });
  }

  function updateField<K extends keyof Omit<ApiEnemy, 'id'>>(k: K, v: Omit<ApiEnemy, 'id'>[K]) {
    setModal(m => m ? { ...m, data: { ...m.data, [k]: v } } : m);
  }

  function renderRow(enemy: ApiEnemy, first: boolean) {
    return (
      <tr key={enemy.id} style={{ borderTop: first ? 'none' : `1px solid ${C.border}`, background: selected.has(enemy.id) ? tint(C.accent, 0.06) : undefined }}>
        <td style={{ padding: '10px 4px 10px 14px', width: 1 }}>
          <Checkbox checked={selected.has(enemy.id)} onPick={shift => pickRow(enemy.id, shift)}
            label={`Seleccionar ${enemy.name} (Maj+clic: tot el tram fins a l'últim marcat)`} />
        </td>
        <td style={{ padding: '10px 14px', width: 48 }}>
          {enemy.imageData
            ? <img src={enemy.imageData} alt="" style={{ width: 36, height: 36, objectFit: 'contain', borderRadius: 5, background: '#080c12', border: `1px solid ${C.border}` }} />
            : <div style={{ width: 36, height: 36, borderRadius: 5, background: C.dark, border: `1px dashed ${C.border}` }} />
          }
        </td>
        <td style={{ padding: '10px 14px' }}>
          <div style={{ width: 22, height: 22, borderRadius: '50%', background: enemy.color, border: `1px solid ${C.border}`, flexShrink: 0 }} />
        </td>
        <td style={{ padding: '10px 14px', color: C.bright, fontWeight: 600 }}>
          {enemy.name}
        </td>
        {grouping.by !== 'project' && <td style={{ padding: '10px 14px' }}><GroupTag value={enemy.project} /></td>}
        {grouping.by !== 'category' && <td style={{ padding: '10px 14px' }}><GroupTag value={enemy.category} /></td>}
        <td style={{ padding: '10px 14px', color: C.hpHigh }}>{enemy.hpMax}</td>
        <td style={{ padding: '10px 14px', color: C.text }}>{enemy.xp ?? 0}</td>
        <td style={{ padding: '10px 14px', color: C.text }}>{sizeLabel(enemy.sm)}</td>
        <td style={{ padding: '10px 14px' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={() => openEdit(enemy)}
              style={{ padding: '4px 10px', border: `1px solid ${C.border}`, borderRadius: 5, background: 'transparent', color: C.text, fontSize: 11, cursor: 'pointer' }}
            >
              Editar
            </button>
            {deleteConfirm === enemy.id ? (
              <>
                <button onClick={() => handleDelete(enemy.id)} style={{ padding: '4px 10px', border: '1px solid #f85149', borderRadius: 5, background: '#f8514922', color: '#f85149', fontSize: 11, cursor: 'pointer', fontWeight: 700 }}>
                  Confirmar
                </button>
                <button onClick={() => setDeleteConfirm(null)} style={{ padding: '4px 10px', border: `1px solid ${C.border}`, borderRadius: 5, background: 'transparent', color: C.dim, fontSize: 11, cursor: 'pointer' }}>
                  Cancel·lar
                </button>
              </>
            ) : (
              <button onClick={() => setDeleteConfirm(enemy.id)} style={{ padding: '4px 10px', border: '1px solid #f8514940', borderRadius: 5, background: 'transparent', color: '#f85149', fontSize: 11, cursor: 'pointer' }}>
                Eliminar
              </button>
            )}
          </div>
        </td>
      </tr>
    );
  }

  /** Mòbil (v5.95): una targeta per enemic en lloc de la fila de 10 columnes. Tocar-la l'edita. */
  function renderCard(enemy: ApiEnemy) {
    const on = selected.has(enemy.id);
    const tags = [grouping.by !== 'project' && enemy.project?.trim(), grouping.by !== 'category' && enemy.category?.trim()].filter(Boolean) as string[];
    return (
      <div key={enemy.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px', borderTop: `1px solid ${C.border}`, background: on ? tint(C.accent, 0.06) : undefined }}>
        <Checkbox size={22} checked={on} onPick={() => pickRow(enemy.id, false)} label={`Seleccionar ${enemy.name}`} />
        <button type="button" onClick={() => openEdit(enemy)} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', background: 'none', border: 'none', padding: 0, textAlign: 'left', color: 'inherit', cursor: 'pointer', fontFamily: 'inherit', minHeight: 40, gap: 10 }}>
          {enemy.imageData
            ? <img src={enemy.imageData} alt="" style={{ width: 34, height: 34, objectFit: 'contain', borderRadius: 7, background: '#080c12', border: `2px solid ${enemy.color}`, flexShrink: 0 }} />
            : <span style={{ width: 34, height: 34, borderRadius: 8, background: tint(enemy.color, 0.25), border: `2px solid ${enemy.color}`, flexShrink: 0 }} />}
          <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
            <span style={{ color: C.bright, fontWeight: 600, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{enemy.name}</span>
            <span style={{ fontSize: 12, color: C.dim, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ color: C.hpHigh }}>PV {enemy.hpMax}</span><span>XP {enemy.xp ?? 0}</span><span>{sizeLabel(enemy.sm)}</span>
              {tags.map(t => <GroupTag key={t} value={t} />)}
            </span>
          </span>
          <span aria-hidden style={{ color: C.dim, fontSize: 20 }}>›</span>
        </button>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: compact ? 12 : 24 }}>
        <div style={compact ? { display: 'flex', alignItems: 'baseline', gap: 8 } : undefined}>
          <h1 style={{ fontSize: compact ? 20 : 22, fontWeight: 600, color: C.bright, margin: 0, fontFamily: FONT_SERIF }}>Enemics</h1>
          {!loading && <p style={{ fontSize: FS.sm, color: C.dim, margin: compact ? 0 : '3px 0 0' }}>{compact ? enemies.length : `${enemies.length} a la base de dades`}</p>}
        </div>
        <Button variant="primary" onClick={openCreate} disabled={!apiOk} style={{ marginLeft: 'auto' }}>
          {compact ? '+ Nou' : '+ Nou enemic'}
        </Button>
      </div>

      {/* API not configured */}
      {!apiOk && (
        <div style={{ padding: '10px 14px', borderRadius: 8, fontSize: FS.sm, color: C.warn, background: tint(C.warn, 0.1), border: `1px solid ${tint(C.warn, 0.4)}`, marginBottom: 16 }}>
          Sense connexió amb el servidor de la base de dades.
        </div>
      )}

      {/* Error */}
      {error && (
        <div style={{
          background: '#f8514922',
          border: '1px solid #f85149',
          borderRadius: 8,
          padding: '12px 16px',
          fontSize: 12,
          color: '#f85149',
          marginBottom: 16,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}>
          <span>{error}</span>
          <button onClick={loadEnemies} style={{ marginLeft: 'auto', padding: '4px 10px', border: `1px solid #f85149`, borderRadius: 5, background: 'transparent', color: '#f85149', fontSize: 11, cursor: 'pointer' }}>Reintentar</button>
        </div>
      )}

      {/* Agrupació */}
      {!loading && enemies.length > 0 && (
        <div style={{ marginBottom: compact ? 8 : 12 }}>
          <EnemyGroupToolbar size="md" by={grouping.by} onBy={grouping.setBy}
            allFolded={!!groups && groups.every(g => grouping.isCollapsed(g.key))}
            onFoldAll={fold => grouping.foldAll(groups?.map(g => g.key) ?? [], fold)} />
        </div>
      )}
      {!groupsOk && (
        <div style={{ background: tint(C.warn, 0.12), border: `1px solid ${tint(C.warn, 0.5)}`, borderRadius: 8, padding: '10px 14px', fontSize: 12, color: C.warn, marginBottom: 12 }}>
          Aquest servidor encara no desa el projecte ni la categoria: els enemics surten sense grup.
        </div>
      )}

      {/* Valors ja fets servir: els suggereixen el formulari i l'edició en bloc */}
      {(['project', 'category'] as const).map(field => (
        <datalist key={field} id={`enemy-${field}-options`}>
          {distinctValues(enemies, field).map(v => <option key={v} value={v} />)}
        </datalist>
      ))}

      {/* Edició en bloc. Sempre hi és (apagada sense selecció): si aparegués en marcar el
          primer enemic, la taula baixaria i la casella següent ja no seria sota el cursor. */}
      {!loading && enemies.length > 0 && (!compact || picked.length > 0) && (
        <div style={{
          position: 'sticky', top: 0, zIndex: 5, marginBottom: 12,
          display: 'flex', alignItems: 'center', gap: '8px 16px', flexWrap: 'wrap',
          padding: '9px 14px', background: C.panel, borderRadius: 8,
          border: `1px solid ${picked.length ? tint(C.accent, 0.55) : C.border}`,
        }}>
          <span style={{ fontSize: FS.md, fontWeight: 700, color: picked.length ? C.bright : C.dim, minWidth: compact ? '100%' : 180 }}>
            {picked.length ? `${picked.length} de ${enemies.length} seleccionats` : 'Cap seleccionat'}
          </span>
          {(['category', 'project'] as const).map(field => {
            const off = !picked.length || !groupsOk || !!bulkBusy;
            const value = bulk[field].trim();
            return (
              <div key={field} style={{ display: 'flex', alignItems: 'center', gap: 6, ...(compact ? { width: '100%' } : {}) }}>
                <label htmlFor={`bulk-${field}`} style={{ fontSize: FS.sm, color: C.dim, minWidth: compact ? 70 : undefined }}>{FIELD_LABEL[field]}</label>
                <input id={`bulk-${field}`} type="text" list={`enemy-${field}-options`} maxLength={60}
                  value={bulk[field]} disabled={off} placeholder={FIELD_HINT[field]}
                  onChange={e => setBulk(b => ({ ...b, [field]: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') applyBulk(field); }}
                  style={{ ...inputStyle, width: compact ? undefined : 170, flex: compact ? 1 : undefined, minWidth: 0, padding: '6px 9px', fontSize: FS.md, opacity: off ? 0.5 : 1 }} />
                <Button variant={field === 'category' && value ? 'primary' : 'secondary'} disabled={off} onClick={() => applyBulk(field)}
                  title={value
                    ? `Posar «${value}» a tots els seleccionats`
                    : `Deixar els seleccionats sense ${FIELD_LABEL[field].toLowerCase()}`}>
                  {bulkBusy === field ? 'Desant…' : value ? 'Aplicar' : 'Treure'}
                </Button>
              </div>
            );
          })}
          {/* Una sola línia (el text llarg s'escurça): si la barra creixés, la taula es mouria */}
          <span title={bulkMsg?.text} className={bulkMsg ? undefined : 'adm-desk'} style={{
            flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            fontSize: FS.sm, color: bulkMsg ? (bulkMsg.ok ? C.hpHigh : C.enemy) : C.dim,
          }}>
            {bulkMsg?.text ?? (picked.length ? '' : 'Marca enemics (o un grup sencer) per canviar-los la categoria o el projecte de cop. Maj+clic marca un tram.')}
          </span>
          {picked.length > 0 && (
            <Button variant="ghost" onClick={() => setPicked(enemies.map(e => e.id), false)} disabled={!!bulkBusy}>
              Deseleccionar
            </Button>
          )}
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div style={{ color: C.dim, fontSize: 13, padding: 20 }}>Carregant...</div>
      ) : compact ? (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
          {enemies.length === 0 && <div style={{ padding: '32px 14px', textAlign: 'center', color: C.dim, fontSize: 13 }}>{apiOk ? 'Sense enemics. Crea el primer!' : '—'}</div>}
          {groups
            ? groups.map((g, gi) => {
              const open = !grouping.isCollapsed(g.key);
              const inGroup = g.items.filter(e => selected.has(e.id)).length;
              return (
                <React.Fragment key={`g:${g.key}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingLeft: 10, borderTop: gi === 0 ? 'none' : `1px solid ${C.border}`, background: 'rgba(255,255,255,0.025)' }}>
                    <Checkbox size={22} checked={inGroup === g.items.length} indeterminate={inGroup > 0 && inGroup < g.items.length}
                      onPick={() => setPicked(g.items.map(e => e.id), inGroup < g.items.length)}
                      label={inGroup < g.items.length ? `Seleccionar tot el grup «${g.label}»` : `Deseleccionar el grup «${g.label}»`} />
                    <div style={{ flex: 1 }}>
                      <GroupHeader label={g.label} count={g.items.length} open={open} unnamed={!g.key}
                        onToggle={() => grouping.toggle(g.key)} padding="10px 10px 10px 0" fontSize={13} />
                    </div>
                  </div>
                  {open && g.items.map(renderCard)}
                </React.Fragment>
              );
            })
            : enemies.map(renderCard)}
        </div>
      ) : (
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${C.border}` }}>
                {columns.map(({ key, label: h }) => key === 'sel' ? (
                  <th key={key} style={{ padding: '10px 4px 10px 14px', width: 1 }}>
                    {enemies.length > 0 && (
                      <Checkbox checked={picked.length === enemies.length} indeterminate={picked.length > 0 && picked.length < enemies.length}
                        onPick={() => setPicked(enemies.map(e => e.id), picked.length < enemies.length)}
                        label={picked.length < enemies.length ? 'Seleccionar tots els enemics' : 'Deseleccionar-los tots'} />
                    )}
                  </th>
                ) : (
                  <th key={key} style={{ textAlign: 'left', padding: '10px 14px', fontSize: 10, fontWeight: 700, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.1em', whiteSpace: 'nowrap' }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {enemies.length === 0 && (
                <tr>
                  <td colSpan={columns.length} style={{ padding: '32px 14px', textAlign: 'center', color: C.dim, fontSize: 13 }}>
                    {apiOk ? 'Sense enemics. Crea el primer!' : '—'}
                  </td>
                </tr>
              )}
              {groups
                ? groups.map((g, gi) => {
                  const open = !grouping.isCollapsed(g.key);
                  const inGroup = g.items.filter(e => selected.has(e.id)).length;
                  return (
                    <React.Fragment key={`g:${g.key}`}>
                      <tr style={{ borderTop: gi === 0 ? 'none' : `1px solid ${C.border}`, background: 'rgba(255,255,255,0.025)' }}>
                        <td style={{ padding: '0 4px 0 14px', width: 1 }}>
                          <Checkbox checked={inGroup === g.items.length} indeterminate={inGroup > 0 && inGroup < g.items.length}
                            onPick={() => setPicked(g.items.map(e => e.id), inGroup < g.items.length)}
                            label={inGroup < g.items.length ? `Seleccionar tot el grup «${g.label}»` : `Deseleccionar el grup «${g.label}»`} />
                        </td>
                        <td colSpan={columns.length - 1} style={{ padding: 0 }}>
                          <GroupHeader label={g.label} count={g.items.length} open={open} unnamed={!g.key}
                            onToggle={() => grouping.toggle(g.key)} padding="9px 14px" fontSize={13} />
                        </td>
                      </tr>
                      {open && g.items.map(en => renderRow(en, false))}
                    </React.Fragment>
                  );
                })
                : enemies.map((en, i) => renderRow(en, i === 0))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {modal && (
        <div className="adm-overlay" style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.7)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 100,
        }}
          onClick={e => { if (e.target === e.currentTarget) setModal(null); }}
        >
          <div className="adm-sheet" style={{
            background: C.panel,
            border: `1px solid ${C.border}`,
            borderRadius: 10,
            padding: '24px 28px',
            width: 420,
            maxHeight: '90vh',
            overflowY: 'auto',
          }}>
            <h2 style={{ margin: '0 0 20px', fontSize: 15, fontWeight: 700, color: C.bright }}>
              {modal.mode === 'create' ? '+ Nou enemic' : 'Editar enemic'}
            </h2>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <Field label="Nom">
                <input
                  type="text"
                  value={modal.data.name}
                  onChange={e => updateField('name', e.target.value)}
                  placeholder="p.ex. Goblin"
                  style={inputStyle}
                />
              </Field>

              <div style={{ display: 'flex', gap: 12 }}>
                {(['project', 'category'] as const).map(field => (
                  <Field key={field} label={FIELD_LABEL[field]} style={{ flex: 1 }}>
                    <input
                      type="text"
                      list={`enemy-${field}-options`}
                      value={modal.data[field] ?? ''}
                      maxLength={60}
                      disabled={!groupsOk}
                      title={groupsOk ? 'Escriu-ne un de nou o tria un dels que ja existeixen' : 'La API encara no desa aquest camp'}
                      onChange={e => updateField(field, e.target.value)}
                      placeholder={FIELD_HINT[field]}
                      style={{ ...inputStyle, opacity: groupsOk ? 1 : 0.5 }}
                    />
                  </Field>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 12 }}>
                <Field label="Color" style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="color"
                      value={modal.data.color}
                      onChange={e => updateField('color', e.target.value)}
                      style={{ width: 36, height: 30, border: `1px solid ${C.border}`, borderRadius: 5, background: 'none', cursor: 'pointer' }}
                    />
                    <input
                      type="text"
                      value={modal.data.color}
                      onChange={e => updateField('color', e.target.value)}
                      style={{ ...inputStyle, flex: 1, fontFamily: 'monospace' }}
                    />
                  </div>
                </Field>
                <Field label="HP màx" style={{ width: 100 }}>
                  <input
                    type="number"
                    value={modal.data.hpMax}
                    min={1}
                    onChange={e => updateField('hpMax', parseInt(e.target.value) || 1)}
                    style={inputStyle}
                  />
                </Field>
                <Field label="XP" style={{ width: 100 }}>
                  <input
                    type="number"
                    value={modal.data.xp ?? 0}
                    min={0}
                    title="Experiència que dona en ser derrotat (es reparteix en acabar el combat)"
                    onChange={e => updateField('xp', Math.max(0, parseInt(e.target.value) || 0))}
                    style={inputStyle}
                  />
                </Field>
              </div>

              {/* Mida de 5e (v5.89): es desa com sempre (R i sm), perquè la API no canvia. */}
              <Field label="Mida">
                <select value={sizeOf(modal.data.sm) ?? 'custom'} style={inputStyle}
                  onChange={e => { const z = SIZE_TOKEN[e.target.value as keyof typeof SIZE_TOKEN]; if (z) setModal(m => m ? { ...m, data: { ...m.data, R: z.R, sm: z.sm } } : m); }}>
                  {SIZES.map(k => <option key={k} value={k}>{SIZE_TOKEN[k].label}</option>)}
                  {!sizeOf(modal.data.sm) && <option value="custom">Personalitzada ({modal.data.sm}×)</option>}
                </select>
              </Field>

              <Fold title="Bloc de 5e" summary={[modal.data.cr && `VD ${modal.data.cr}`, modal.data.attacks?.length && `${modal.data.attacks.length} atacs`].filter(Boolean).join(' · ') || 'buit'}>
                <StatBlockEditor data={modal.data} onFill={patch => setModal(m => m ? { ...m, data: { ...m.data, ...patch } } : m)} onChange={(k, v) => updateField(k, v)} />
              </Fold>

              <Fold title="Defenses" summary={defenseSummary(modal.data)}>
                <DefensesEditor data={modal.data} onChange={(k, v) => updateField(k, v)} />
              </Fold>

              {!compact && <Field label="Previsualització al grid">
                <GridTokenPreview
                  color={modal.data.color}
                  sm={modal.data.sm}
                  imageData={modal.data.imageData ?? ''}
                  name={modal.data.name}
                />
              </Field>}

              <Field label="Imatge (opcional)">
                <ImageUpload
                  value={modal.data.imageData ?? ''}
                  onChange={v => updateField('imageData', v)}
                />
              </Field>
            </div>

            <div className="adm-sheet-foot" style={{ display: 'flex', gap: 8, marginTop: 22, justifyContent: 'flex-end' }}>
              {/* Al mòbil no hi ha columna d'accions: s'elimina des d'aquí */}
              {compact && modal.mode === 'edit' && modal.id && (deleteConfirm === modal.id
                ? <button onClick={() => { void handleDelete(modal.id!); setModal(null); }} style={{ padding: '8px 12px', border: '1px solid #f85149', borderRadius: 6, background: '#f8514922', color: '#f85149', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>Eliminar-lo</button>
                : <button onClick={() => setDeleteConfirm(modal.id!)} style={{ padding: '8px 12px', border: '1px solid #f8514940', borderRadius: 6, background: 'transparent', color: '#f85149', fontSize: 13, cursor: 'pointer' }}>Eliminar</button>)}
              <button onClick={() => setModal(null)} style={{ padding: '8px 16px', border: `1px solid ${C.border}`, borderRadius: 6, background: 'transparent', color: C.text, fontSize: 12, cursor: 'pointer' }}>
                Cancel·lar
              </button>
              <button
                onClick={handleSave}
                disabled={saving || !modal.data.name.trim()}
                style={{
                  padding: '8px 20px',
                  border: 'none',
                  borderRadius: 6,
                  background: saving || !modal.data.name.trim() ? C.border : C.accent,
                  color: saving || !modal.data.name.trim() ? C.dim : '#000',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: saving || !modal.data.name.trim() ? 'default' : 'pointer',
                }}
              >
                {saving ? 'Desant...' : 'Desar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  background: '#080c12',
  border: `1px solid #21262d`,
  borderRadius: 6,
  color: '#c9d1d9',
  fontSize: 13,
  outline: 'none',
  boxSizing: 'border-box',
};

function ImageUpload({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const inputRef = React.useRef<HTMLInputElement>(null);

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => onChange((ev.target?.result as string) ?? '');
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  return (
    <div>
      <input ref={inputRef} type="file" accept="image/*" onChange={handleFile} style={{ display: 'none' }} />
      {value ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src={value} alt="" style={{ width: 56, height: 56, objectFit: 'contain', borderRadius: 6, border: `1px solid #21262d`, background: '#080c12' }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              style={{ padding: '5px 12px', border: `1px solid #21262d`, borderRadius: 5, background: 'transparent', color: '#c9d1d9', fontSize: 11, cursor: 'pointer' }}
            >
              Canviar
            </button>
            <button
              type="button"
              onClick={() => onChange('')}
              style={{ padding: '5px 12px', border: '1px solid #f8514940', borderRadius: 5, background: 'transparent', color: '#f85149', fontSize: 11, cursor: 'pointer' }}
            >
              Treure
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          style={{
            width: '100%',
            padding: '10px',
            border: `1px dashed #21262d`,
            borderRadius: 6,
            background: 'transparent',
            color: '#8b949e',
            fontSize: 12,
            cursor: 'pointer',
            textAlign: 'center',
          }}
        >
          Seleccionar imatge…
        </button>
      )}
    </div>
  );
}

/**
 * Casella de selecció de la taula. `indeterminate` (grup o capçalera amb només una part
 * marcada) no és un atribut d'HTML: s'ha d'escriure a la propietat de l'element.
 */
function Checkbox({ checked, indeterminate = false, onPick, label, size = 15 }: {
  checked: boolean;
  size?: number;
  indeterminate?: boolean;
  /** `shift`: Maj premuda (al clic, React dispara el `change` des del `click`). */
  onPick: (shift: boolean) => void;
  label: string;
}) {
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return (
    <input ref={ref} type="checkbox" checked={checked} aria-label={label} title={label}
      onChange={e => onPick((e.nativeEvent as MouseEvent).shiftKey === true)}
      style={{ width: size, height: size, flexShrink: 0, margin: 0, display: 'block', cursor: 'pointer', accentColor: C.accent }} />
  );
}

/** Valor de projecte o categoria a la taula; un guió si no en té. */
function GroupTag({ value }: { value?: string }) {
  const v = value?.trim();
  return v
    ? <span style={{ padding: '2px 8px', borderRadius: 999, background: tint(C.room, 0.12), border: `1px solid ${tint(C.room, 0.35)}`, color: C.room, fontSize: 11, whiteSpace: 'nowrap' }}>{v}</span>
    : <span style={{ color: C.dim }}>—</span>;
}

function Field({ label, children, style }: { label: string; children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div style={style}>
      <label style={{ display: 'block', marginBottom: 5, fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
        {label}
      </label>
      {children}
    </div>
  );
}

// Color de referència del token de jugador (Jugador 1 de DEFAULT_PARTY).
const PLAYER_REF_COLOR = '#4f8fd6';

/**
 * Previsualitzador del token dins una graella groga de 5 peus. Mostra el token de
 * l'enemic (color + imatge + inicials) a la seva mida real relativa al grid — el camp
 * `sm` és el diàmetre del token en caselles (sm=1 → creatura mitjana de 5 peus) — al
 * costat d'un token de Jugador estàndard (1 casella = 5 peus) per comparar-ne la mida.
 */
function GridTokenPreview({ color, sm, imageData, name }: { color: string; sm: number; imageData: string; name: string }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const [imgTick, setImgTick] = React.useState(0);

  // Carrega la imatge del token (data URL) i força un redibuix quan estigui llesta.
  // El redibuix quan `imageData` es buida o canvia el cobreix l'efecte de dibuix (que
  // en depèn); aquí només bumpegem l'estat des dels callbacks async de la imatge.
  React.useEffect(() => {
    imgRef.current = null;
    if (!imageData) return;
    const img = new Image();
    let alive = true;
    img.onload = () => { if (alive) { imgRef.current = img; setImgTick(t => t + 1); } };
    img.onerror = () => { if (alive) { imgRef.current = null; setImgTick(t => t + 1); } };
    img.src = imageData;
    return () => { alive = false; };
  }, [imageData]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssW = canvas.clientWidth || 360;
    const cssH = canvas.clientHeight || 176;
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawGridPreview(ctx, cssW, cssH, { color, sm, name, img: imgRef.current });
  }, [color, sm, name, imageData, imgTick]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: 176, display: 'block', borderRadius: 8, border: `1px solid ${C.border}`, background: '#0a0e14' }}
    />
  );
}

function drawGridPreview(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  { color, sm, name, img }: { color: string; sm: number; name: string; img: HTMLImageElement | null },
) {
  const TAU = Math.PI * 2;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#0a0e14';
  ctx.fillRect(0, 0, W, H);

  const pad = 16;
  const labelH = 26;               // franja inferior per a les etiquetes
  const smC = Math.max(0.25, Math.min(5, sm || 1));
  const gapCells = 0.7;            // separació (en caselles) entre enemic i jugador
  const unitsW = smC + gapCells + 1;
  const availW = W - pad * 2;
  const availH = H - pad * 2 - labelH;
  // Mida de casella que fa cabre l'enemic (smC caselles) i el jugador (1 casella).
  let cell = Math.min(availW / unitsW, availH / Math.max(smC, 1));
  cell = Math.max(14, Math.min(56, cell));

  const enemyD = smC * cell;
  const playerD = cell;
  const contentW = enemyD + gapCells * cell + playerD;
  const startX = (W - contentW) / 2;
  const centerY = pad + availH / 2;
  const enemyCx = startX + enemyD / 2;
  const playerCx = startX + enemyD + gapCells * cell + playerD / 2;

  // Graella groga de 5 peus, alineada perquè el jugador ocupi una casella neta.
  const offX = (((playerCx - cell / 2) % cell) + cell) % cell;
  const offY = (((centerY - cell / 2) % cell) + cell) % cell;
  ctx.strokeStyle = 'rgba(255,214,64,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = offX; x <= W + 0.5; x += cell) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = offY; y <= H + 0.5; y += cell) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();

  // Casella de referència del jugador ressaltada suaument.
  ctx.fillStyle = 'rgba(255,214,64,0.07)';
  ctx.fillRect(playerCx - cell / 2, centerY - cell / 2, cell, cell);
  ctx.strokeStyle = 'rgba(255,214,64,0.5)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(playerCx - cell / 2, centerY - cell / 2, cell, cell);

  drawPreviewToken(ctx, TAU, enemyCx, centerY, enemyD / 2, color, img, (name || 'En').slice(0, 2).toUpperCase());
  drawPreviewToken(ctx, TAU, playerCx, centerY, playerD / 2, PLAYER_REF_COLOR, null, 'PJ');

  // Etiquetes sota cada token.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const labelY = H - 9;
  const enemyFt = Math.round(smC * 5);
  const enemyName = (name || 'Enemic').length > 12 ? (name || 'Enemic').slice(0, 11) + '…' : (name || 'Enemic');
  ctx.font = 'bold 11px system-ui';
  ctx.fillStyle = '#e6a0a0';
  ctx.fillText(enemyName, enemyCx, labelY - 12);
  ctx.font = '10px system-ui';
  ctx.fillStyle = '#8b949e';
  ctx.fillText(`~${enemyFt} peus`, enemyCx, labelY);
  ctx.font = 'bold 11px system-ui';
  ctx.fillStyle = '#8fbdf0';
  ctx.fillText('Jugador', playerCx, labelY - 12);
  ctx.font = '10px system-ui';
  ctx.fillStyle = '#8b949e';
  ctx.fillText('5 peus', playerCx, labelY);
}

function drawPreviewToken(
  ctx: CanvasRenderingContext2D,
  TAU: number,
  cx: number,
  cy: number,
  r: number,
  fill: string,
  img: HTMLImageElement | null,
  initials: string,
) {
  ctx.save();
  // ombra
  ctx.beginPath(); ctx.arc(cx + 1.5, cy + 2.5, r, 0, TAU);
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
  // base de color
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = fill; ctx.fill();
  // imatge (retallada al cercle) o inicials
  if (img && img.naturalWidth > 0) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
    ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  } else {
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${Math.max(9, r * 0.72)}px system-ui`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(initials, cx, cy);
    ctx.textBaseline = 'alphabetic';
  }
  // contorn blanc
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1.5, r * 0.07);
  ctx.stroke();
  ctx.restore();
}

/** Resum curt de les defenses per a la secció plegada del mòbil («5 ft · 2 resistències»). */
function defenseSummary(d: Omit<ApiEnemy, 'id'>): string {
  const n = DEFENSE_ROWS.reduce((k, r) => k + (d[r.key]?.length ?? 0), 0);
  return `${d.reachFt ?? 5} ft${n ? ` · ${n} tipus de dany` : ''}`;
}

type DefenseKey = 'resistances' | 'vulnerabilities' | 'immunities' | 'nonMagicResistances' | 'nonMagicImmunities';
const DEFENSE_ROWS: { key: DefenseKey; label: string; color: string; hint: string }[] = [
  { key: 'resistances', label: 'Resistències', color: '#58a6ff', hint: 'Meitat de dany' },
  { key: 'nonMagicResistances', label: 'Resistències a armes no màgiques', color: '#8b949e', hint: 'Meitat de dany si l\'atac no és màgic' },
  { key: 'vulnerabilities', label: 'Vulnerabilitats', color: '#f0883e', hint: 'Doble de dany' },
  { key: 'immunities', label: 'Immunitats', color: '#e05555', hint: 'Cap dany' },
  { key: 'nonMagicImmunities', label: 'Immunitats a armes no màgiques', color: '#b62324', hint: 'Cap dany si l\'atac no és màgic (gòlems, lich)' },
];

/**
 * Abast i defenses de dany de l'enemic (v5). El mapa en treu l'anell d'abast del seu atac i
 * la previsualització del dany final al pop-up de dany del DM.
 */
function DefensesEditor({ data, onChange }: {
  data: Omit<ApiEnemy, 'id'>;
  onChange: <K extends keyof Omit<ApiEnemy, 'id'>>(k: K, v: Omit<ApiEnemy, 'id'>[K]) => void;
}) {
  const toggle = (key: DefenseKey, t: DamageType) => {
    const cur = data[key] ?? [];
    onChange(key, cur.includes(t) ? cur.filter(x => x !== t) : [...cur, t]);
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <Field label="Abast cos a cos — peus" style={{ width: 180 }}>
        <input type="number" min={0} max={300} step={5} value={data.reachFt ?? 5}
          onChange={e => onChange('reachFt', Math.max(0, Math.min(300, parseInt(e.target.value) || 0)))}
          style={inputStyle} />
      </Field>
      {DEFENSE_ROWS.map(row => (
        <div key={row.key}>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 5 }}>
            {row.label} <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 400 }}>· {row.hint}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {DAMAGE_TYPES.map(d => {
              const on = !!data[row.key]?.includes(d.id);
              return (
                <button key={d.id} type="button" onClick={() => toggle(row.key, d.id)}
                  style={{
                    padding: '3px 9px', borderRadius: 12, fontSize: 12, cursor: 'pointer',
                    border: `1px solid ${on ? row.color : C.border}`,
                    background: on ? tint(row.color, 0.22) : 'transparent', color: on ? C.bright : C.dim,
                  }}>{d.label}</button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Bloc de 5e (v5 snapshot 7) ─────────────────────────────────────────────────────────────

type EnemyData = Omit<ApiEnemy, 'id'>;
const CR_LIST = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
const AB_LABEL: Record<string, string> = { str: 'FUE', dex: 'DES', con: 'CON', int: 'INT', wis: 'SAV', cha: 'CAR' };
const KIND_LABEL: Record<AttackKind, string> = { melee: 'Cos a cos', ranged: 'A distància', thrown: 'Llançadís' };
const STATE_IDS = CONDITIONS.filter(c => !c.buff && c.id !== 'dying').map(c => c.id);
const small: React.CSSProperties = { ...inputStyle, padding: '5px 7px' };
const sectionLabel: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em' };

/** El que la API accepta: característiques senceres o res, atacs amb nom, enters on toca. */
function cleanBlock(d: EnemyData): EnemyData {
  const out: EnemyData = { ...d };
  const ab = d.abilities;
  if (!ab || !ABILITY_ORDER.every(k => typeof ab[k] === 'number')) delete out.abilities;
  if (d.saves) {
    const sv = Object.fromEntries(Object.entries(d.saves).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)));
    out.saves = sv;
  }
  if (d.attacks) out.attacks = d.attacks.filter(a => a.name.trim()).map(a => foldExtraDamage({ ...a, name: a.name.trim() }));
  if (d.traits) out.traits = d.traits.map(t => t.trim()).filter(Boolean);
  for (const k of ['ac', 'speedFt'] as const) if (out[k] === undefined || Number.isNaN(out[k])) delete out[k];
  return out;
}

/** Bloc de l'app → camps de la BD (per omplir-lo d'un cop). */
function fromMonster(mo: Monster): Partial<EnemyData> {
  const reach = Math.max(5, ...mo.attacks.filter(a => a.kind !== 'ranged').map(a => a.reachFt ?? 5));
  return {
    cr: mo.cr, ac: mo.ac, speedFt: mo.speed, move: mo.move ?? '', hpMax: mo.hp, xp: XP_BY_CR[mo.cr] ?? 0,
    abilities: mo.abilities ? Object.fromEntries(ABILITY_ORDER.map((k, i) => [k, mo.abilities![i]])) : undefined,
    saves: { ...(mo.saves ?? {}) }, reachFt: reach,
    resistances: mo.res ?? [], vulnerabilities: mo.vul ?? [], immunities: mo.imm ?? [],
    nonMagicResistances: mo.nmRes ? ['bludgeoning', 'piercing', 'slashing'] : [],
    nonMagicImmunities: mo.nmImm ? ['bludgeoning', 'piercing', 'slashing'] : [],
    conditionImmunities: mo.cimm ?? [], attacks: mo.attacks.map(foldExtraDamage), traits: [...(mo.traits ?? [])],
  };
}

/**
 * Bloc de 5e d'un enemic de la BD: VD, CA, velocitat, característiques i salvacions, immunitats a
 * estats, atacs i trets. «Omplir des del bestiari» copia el bloc d'un monstre de l'app (vida, XP i
 * defenses incloses) per retocar-lo. El joc el fa servir als pop-ups i a la fitxa del menú del token.
 */
function StatBlockEditor({ data, onChange, onFill }: {
  data: EnemyData;
  onChange: <K extends keyof EnemyData>(k: K, v: EnemyData[K]) => void;
  onFill: (patch: Partial<EnemyData>) => void;
}) {
  const ab = data.abilities ?? {};
  const attacks = data.attacks ?? [];
  const num = (v: string) => { const n = parseInt(v); return Number.isFinite(n) ? n : undefined; };
  const setAttack = (i: number, patch: Partial<SheetAttack>) => onChange('attacks', attacks.map((a, j) => j === i ? { ...a, ...patch } : a));
  const cimm = data.conditionImmunities ?? [];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ ...sectionLabel, flex: 1 }}>Bloc de 5e</span>
        <select value="" onChange={e => { const mo = MONSTERS[e.target.value]; if (mo) onFill(fromMonster(mo)); }} style={{ ...small, width: 260, maxWidth: '100%' }}>
          <option value="">Omplir des del bestiari…</option>
          {Object.entries(MONSTERS).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, mo]) => <option key={id} value={id}>{mo.name} · VD {mo.cr}</option>)}
        </select>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 2fr', gap: 10 }}>
        <Field label="VD">
          <select value={data.cr ?? ''} onChange={e => onChange('cr', e.target.value)} style={small}>
            <option value="">—</option>{CR_LIST.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="CA"><input type="number" min={0} max={40} value={data.ac ?? ''} onChange={e => onChange('ac', num(e.target.value))} style={small} /></Field>
        <Field label="Velocitat ft"><input type="number" min={0} max={200} step={5} value={data.speedFt ?? ''} onChange={e => onChange('speedFt', num(e.target.value))} style={small} /></Field>
        <Field label="Altres moviments"><input value={data.move ?? ''} maxLength={80} placeholder="vol 60, nedar 30" onChange={e => onChange('move', e.target.value)} style={small} /></Field>
      </div>
      <div>
        <span style={sectionLabel}>Característiques · salvació (només si en té competència)</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 8, marginTop: 5 }}>
          {ABILITY_ORDER.map(k => (
            <div key={k} style={{ background: C.dark, border: `1px solid ${C.border}`, borderRadius: 8, padding: 6, textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: C.dim, fontWeight: 700 }}>{AB_LABEL[k]}</div>
              <input type="number" min={1} max={30} value={ab[k] ?? ''} placeholder="10"
                onChange={e => onChange('abilities', { ...ab, [k]: num(e.target.value) })} style={{ ...small, textAlign: 'center', marginTop: 3 }} />
              <input type="number" min={-5} max={20} value={data.saves?.[k] ?? ''} placeholder="salv."
                title="Bonificació total de la salvació (buit = el modificador)"
                onChange={e => onChange('saves', { ...(data.saves ?? {}), [k]: num(e.target.value) })} style={{ ...small, textAlign: 'center', marginTop: 3 }} />
            </div>
          ))}
        </div>
      </div>
      <div>
        <span style={sectionLabel}>Immune a estats</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 5 }}>
          {STATE_IDS.map(id => {
            const c = CONDITIONS.find(x => x.id === id)!;
            const on = cimm.includes(id);
            return (
              <button key={id} type="button" onClick={() => onChange('conditionImmunities', on ? cimm.filter(x => x !== id) : [...cimm, id])}
                style={{ padding: '3px 9px', borderRadius: 12, fontSize: 12, cursor: 'pointer', border: `1px solid ${on ? c.color : C.border}`,
                  background: on ? tint(c.color, 0.22) : 'transparent', color: on ? C.bright : C.dim }}>{c.label}</button>
            );
          })}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={sectionLabel}>Atacs (surten al menú del token, amb l&apos;abast)</span>
        {attacks.map((a, i) => (
          <div key={i} className="adm-attack" style={{ display: 'grid', gridTemplateColumns: '2fr 1.2fr 0.7fr 0.7fr 0.7fr 0.7fr 1fr 1.1fr auto', gap: 5, alignItems: 'center' }}>
            <input value={a.name} placeholder="Nom" maxLength={80} onChange={e => setAttack(i, { name: e.target.value })} style={small} />
            <select value={a.kind} onChange={e => setAttack(i, { kind: e.target.value as AttackKind })} style={small}>
              {(Object.keys(KIND_LABEL) as AttackKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
            <input type="number" title="Abast cos a cos (ft)" placeholder="abast" disabled={a.kind === 'ranged'} value={a.kind === 'ranged' ? '' : a.reachFt ?? 5} onChange={e => setAttack(i, { reachFt: num(e.target.value) })} style={small} />
            <input type="number" title="Distància normal (ft)" placeholder="dist." disabled={a.kind === 'melee'} value={a.kind === 'melee' ? '' : a.rangeFt ?? ''} onChange={e => setAttack(i, { rangeFt: num(e.target.value) })} style={small} />
            <input type="number" title="Distància llarga (ft)" placeholder="llarg" disabled={a.kind === 'melee'} value={a.kind === 'melee' ? '' : a.longFt ?? ''} onChange={e => setAttack(i, { longFt: num(e.target.value) })} style={small} />
            <input value={a.bonus ?? ''} placeholder="+5" maxLength={10} onChange={e => setAttack(i, { bonus: e.target.value || undefined })} style={small} />
            <input value={a.damage ?? ''} placeholder="2d6+3" maxLength={40} onChange={e => setAttack(i, { damage: e.target.value || undefined })} style={small} />
            <select value={a.damageType ?? ''} onChange={e => setAttack(i, { damageType: (e.target.value || undefined) as DamageType | undefined })} style={small}>
              <option value="">—</option>{DAMAGE_TYPES.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
            <button type="button" onClick={() => onChange('attacks', attacks.filter((_, j) => j !== i))} title="Treure l'atac"
              style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', fontSize: 16 }}>×</button>
          </div>
        ))}
        <div><button type="button" onClick={() => onChange('attacks', [...attacks, { name: '', kind: 'melee', reachFt: 5 }])}
          style={{ padding: '5px 12px', border: `1px solid ${C.border}`, borderRadius: 6, background: 'transparent', color: C.text, fontSize: 12, cursor: 'pointer' }}>Afegir un atac</button></div>
      </div>
      <Field label="Trets i poders (un per línia)">
        <textarea rows={3} value={(data.traits ?? []).join('\n')} onChange={e => onChange('traits', e.target.value.split('\n'))}
          placeholder="Regeneració: 10 PV per torn si no rep foc ni àcid" style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.45 }} />
      </Field>
    </div>
  );
}
