'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { Cloud, X, Trash2 } from '@/components/icons';
import Link from 'next/link';
import { C, FS, RADIUS, FONT_SERIF } from '@/constants';
import { api, isAdminLoggedIn, type ApiSessionMeta } from '@/lib/api';

interface Props {
  onClose: () => void;
  // Desa la partida actual com a NOVA entrada al servidor.
  onSaveNew: (name: string) => Promise<unknown>;
  // Sobreescriu una entrada existent amb la partida actual.
  onOverwrite: (id: string, name: string) => Promise<unknown>;
  // Carrega una partida del servidor a l'estat viu del DM.
  onLoad: (id: string) => Promise<void>;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('ca-ES', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function fmtSize(bytes: number): string {
  if (!bytes || bytes < 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ServerSessionsPanel({ onClose, onSaveNew, onOverwrite, onLoad }: Props) {
  const loggedIn = isAdminLoggedIn();
  const [list, setList] = useState<ApiSessionMeta[]>([]);
  const [loading, setLoading] = useState(loggedIn);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');

  // Cap setState abans del primer await: així es pot cridar des de l'effect
  // sense disparar renders en cascada (react-hooks/set-state-in-effect).
  const refresh = useCallback(async () => {
    if (!loggedIn) return;
    try {
      const items = await api.sessions.list();
      items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      setList(items);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconegut');
    } finally {
      setLoading(false);
    }
  }, [loggedIn]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- càrrega de la API en obrir el panell
  useEffect(() => { void refresh(); }, [refresh]);

  const withBusy = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Error desconegut'); throw err; }
    finally { setBusy(false); }
  }, []);

  const handleSaveNew = useCallback(async () => {
    const name = newName.trim();
    if (!name) return;
    try {
      await withBusy(() => onSaveNew(name));
      setNewName('');
      await refresh();
    } catch { /* error ja mostrat */ }
  }, [newName, onSaveNew, refresh, withBusy]);

  const handleOverwrite = useCallback(async (s: ApiSessionMeta) => {
    if (!confirm(`Sobreescriure «${s.name}» amb la partida actual?`)) return;
    try { await withBusy(() => onOverwrite(s.id, s.name)); await refresh(); }
    catch { /* error ja mostrat */ }
  }, [onOverwrite, refresh, withBusy]);

  const handleLoad = useCallback(async (s: ApiSessionMeta) => {
    if (!confirm(`Carregar «${s.name}»? Es substituirà la partida actual.`)) return;
    try { await withBusy(() => onLoad(s.id)); onClose(); }
    catch { /* error ja mostrat */ }
  }, [onLoad, onClose, withBusy]);

  const handleDelete = useCallback(async (s: ApiSessionMeta) => {
    if (!confirm(`Eliminar «${s.name}» del servidor? No es pot desfer.`)) return;
    try { await withBusy(() => api.sessions.delete(s.id)); await refresh(); }
    catch { /* error ja mostrat */ }
  }, [refresh, withBusy]);

  return (
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()}
        style={{ width: 'min(560px, 92vw)', maxHeight: '82vh', display: 'flex', flexDirection: 'column', background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: '0 12px 40px rgba(0,0,0,0.5)', overflow: 'hidden' }}>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', borderBottom: `1px solid ${C.border}` }}>
          <span style={{ color: C.bright, fontFamily: FONT_SERIF, fontWeight: 600, fontSize: 20, display: 'flex', alignItems: 'center', gap: 8 }}><Cloud size={16} /> Partides al servidor</span>
          <button onClick={onClose} title="Tancar" aria-label="Tancar" style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', display: 'flex', padding: 2 }}><X size={16} /></button>
        </div>

        {!loggedIn ? (
          <div style={{ padding: 24, color: C.dim, fontSize: FS.lg, lineHeight: 1.6 }}>
            Per desar i carregar partides al servidor has d&apos;iniciar sessió al Back Office.
            <div style={{ marginTop: 14 }}>
              <Link href="/admin/login" target="_blank"
                style={{ display: 'inline-block', padding: '8px 14px', borderRadius: RADIUS.md, background: C.accent, color: C.onAccent, fontWeight: 700, fontSize: FS.md, textDecoration: 'none' }}>
                Iniciar sessió al Back Office
              </Link>
            </div>
            <div style={{ marginTop: 14, fontSize: FS.sm, color: C.dim }}>
              Mentrestant pots exportar i obrir la partida en un fitxer .json des del menú Partida.
            </div>
          </div>
        ) : (
          <>
            <div style={{ padding: '12px 16px', borderBottom: `1px solid ${C.border}`, display: 'flex', gap: 8 }}>
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') void handleSaveNew(); }}
                placeholder="Nom de la partida nova…"
                disabled={busy}
                style={{ flex: 1, padding: '8px 10px', borderRadius: RADIUS.md, border: `1px solid ${C.border}`, background: C.bg, color: C.text, fontSize: FS.lg }}
              />
              <button onClick={() => void handleSaveNew()} disabled={busy || !newName.trim()}
                style={{ padding: '8px 14px', borderRadius: RADIUS.md, border: 'none', cursor: busy || !newName.trim() ? 'default' : 'pointer', background: busy || !newName.trim() ? C.border : C.accent, color: C.onAccent, fontWeight: 700, fontSize: FS.md, whiteSpace: 'nowrap' }}>
                Desar nova
              </button>
            </div>

            {error && (
              <div style={{ padding: '10px 16px', background: 'rgba(220,60,60,0.12)', color: '#ff8a8a', fontSize: FS.md }}>
                {error}
              </div>
            )}

            <div style={{ overflowY: 'auto', flex: 1 }}>
              {loading ? (
                <div style={{ padding: 24, color: C.dim, fontSize: FS.lg, textAlign: 'center' }}>Carregant…</div>
              ) : list.length === 0 ? (
                <div style={{ padding: 24, color: C.dim, fontSize: FS.lg, textAlign: 'center' }}>
                  Encara no hi ha cap partida desada al servidor.
                </div>
              ) : (
                list.map(s => (
                  <div key={s.id}
                    style={{ padding: '12px 16px', borderBottom: `1px solid ${C.border}`, display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ color: C.text, fontSize: FS.lg, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</div>
                      <div style={{ color: C.dim, fontSize: FS.xs, marginTop: 2 }}>
                        {fmtDate(s.updatedAt)}{s.sizeBytes ? ` · ${fmtSize(s.sizeBytes)}` : ''}
                      </div>
                    </div>
                    <button onClick={() => void handleLoad(s)} disabled={busy} title="Carregar aquesta partida"
                      style={{ padding: '6px 10px', borderRadius: RADIUS.md, border: `1px solid ${C.border}`, cursor: busy ? 'default' : 'pointer', background: 'rgba(255,255,255,0.03)', color: C.text, fontWeight: 700, fontSize: FS.sm }}>
                      Carregar
                    </button>
                    <button onClick={() => void handleOverwrite(s)} disabled={busy} title="Sobreescriure amb la partida actual"
                      style={{ padding: '6px 10px', borderRadius: RADIUS.md, border: `1px solid ${C.border}`, background: 'transparent', cursor: busy ? 'default' : 'pointer', color: C.dim, fontSize: FS.sm }}>
                      Sobreescriure
                    </button>
                    <button onClick={() => void handleDelete(s)} disabled={busy} title="Eliminar del servidor"
                      style={{ padding: '6px 8px', borderRadius: RADIUS.md, border: `1px solid ${C.border}`, background: 'transparent', cursor: busy ? 'default' : 'pointer', color: C.enemy, display: 'flex', alignItems: 'center' }} aria-label="Eliminar del servidor">
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
