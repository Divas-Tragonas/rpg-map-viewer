'use client';
import React, { useEffect, useState } from 'react';
import { C, tint, FONT_SERIF } from '@/constants';
import { api, isApiConfigured, type ApiCharacter, type ApiCharacterInput } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { ABILITIES, DEFAULT_SECTIONS, DAMAGE_TYPES, abilityMod, attacksOf, parseRolls, rollsInput, rollsText, type DamageRoll, levelUpTo, parseAttacks, sameCharacter, sheetOf, signed, xpProgress, type AbilityId, type AmmoStack, type AttackKind, type CharacterSheet, type DamageType, type SheetAttack } from '@/lib/characters';
import { CHARACTER_SEED } from '@/lib/characters-seed';
import { useCompactLayout } from '@/hooks/useCompact';
import { Fold } from '@/components/admin/Fold';

type Form = ApiCharacterInput & { sheet: CharacterSheet };

const EMPTY: Form = {
  name: '', player: '', race: '', className: '', level: 1, hpMax: 10, ac: 10, speed: 30, passivePerception: 10,
  portrait: '', notionUrl: '',
  sheet: { abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, saves: [], sections: DEFAULT_SECTIONS.map(title => ({ title, text: '' })) },
};

const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '8px 10px', background: '#080c12', border: '1px solid #21262d',
  borderRadius: 6, color: '#c9d1d9', fontSize: 13, outline: 'none', fontFamily: 'inherit',
};

function Field({ label, children, style }: { label: string; children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <label style={{ display: 'block', ...style }}>
      <span style={{ display: 'block', marginBottom: 5, fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em' }}>{label}</span>
      {children}
    </label>
  );
}

/**
 * Back office · Personatges: les fitxes de la colla a la API (`/characters`). Crear, editar,
 * donar o treure experiència amb el motiu, veure'n l'historial i importar les fitxes de Notion
 * que encara no hi són. El visor del DM en llegeix el nivell i l'experiència, hi suma la del
 * combat i en pot ensenyar parts a les pantalles de jugador.
 */
const apiOk_ = () => isApiConfigured();

export default function PersonatgesPage() {
  const compact = useCompactLayout();
  const [list, setList] = useState<ApiCharacter[]>([]);
  const [loading, setLoading] = useState(apiOk_());
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [modal, setModal] = useState<{ id: string | null; data: Form } | null>(null);
  const [saving, setSaving] = useState(false);
  const [xpFor, setXpFor] = useState<string | null>(null);
  const [xpAmount, setXpAmount] = useState('');
  const [xpReason, setXpReason] = useState('');
  const [history, setHistory] = useState<ApiCharacter | null>(null);
  const [delConfirm, setDelConfirm] = useState<string | null>(null);
  const apiOk = isApiConfigured();

  useEffect(() => {
    if (!apiOk) return;
    let alive = true;
    api.characters.list()
      .then(l => { if (alive) setList(l); })
      .catch(e => { if (alive) setError(e instanceof Error ? e.message : 'Error desconegut'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [apiOk]);

  const replace = (c: ApiCharacter) => setList(prev => prev.some(x => x.id === c.id) ? prev.map(x => x.id === c.id ? c : x) : [...prev, c]);

  const missingSeeds = CHARACTER_SEED.filter(sd => !list.some(c => sameCharacter(c.name, sd.name)));
  async function importSeeds() {
    setSaving(true); setMsg('');
    let ok = 0, fail = 0;
    for (const sd of missingSeeds) {
      try { replace(await api.characters.create(sd)); ok++; } catch { fail++; }
    }
    setSaving(false);
    setMsg(fail ? `S'han importat ${ok} fitxes; ${fail} han fallat.` : `S'han importat ${ok} fitxes de Notion.`);
  }

  async function save() {
    if (!modal || !modal.data.name.trim()) return;
    setSaving(true);
    try {
      const body = { ...modal.data, name: modal.data.name.trim() };
      replace(modal.id ? await api.characters.update(modal.id, body) : await api.characters.create(body));
      setModal(null);
    } catch (e) { alert(e instanceof Error ? e.message : 'Error en desar'); }
    finally { setSaving(false); }
  }

  async function giveXp(id: string) {
    const n = Math.round(Number(xpAmount));
    if (!Number.isFinite(n) || n === 0) return;
    try {
      replace(await api.characters.awardXp(id, n, { reason: xpReason.trim(), source: 'backoffice', awardId: `bo-${Date.now().toString(36)}` }));
      setXpFor(null); setXpAmount(''); setXpReason('');
    } catch (e) { alert(e instanceof Error ? e.message : 'Error en desar'); }
  }

  async function levelUp(c: ApiCharacter, level: number) {
    try { replace(await api.characters.update(c.id, { level })); } catch (e) { alert(e instanceof Error ? e.message : 'Error en desar'); }
  }

  async function openHistory(id: string) {
    try { setHistory(await api.characters.get(id)); } catch (e) { alert(e instanceof Error ? e.message : 'Error'); }
  }

  async function remove(id: string) {
    try { await api.characters.delete(id); setList(prev => prev.filter(c => c.id !== id)); setDelConfirm(null); }
    catch (e) { alert(e instanceof Error ? e.message : 'Error en eliminar'); }
  }

  const edit = (c: ApiCharacter) => setModal({ id: c.id, data: {
    name: c.name, player: c.player, race: c.race, className: c.className, level: c.level, hpMax: c.hpMax, ac: c.ac,
    speed: c.speed, passivePerception: c.passivePerception, portrait: c.portrait, notionUrl: c.notionUrl,
    sheet: { ...EMPTY.sheet, ...sheetOf(c) },
  } });

  return (
    <div style={{ maxWidth: 1100 }}>
      <div className="adm-wrap" style={{ display: 'flex', alignItems: 'center', gap: compact ? 8 : 12, marginBottom: compact ? 12 : 18 }}>
        <div style={{ flex: 1, minWidth: 160 }}>
          <h1 style={{ margin: 0, fontSize: compact ? 20 : 22, fontWeight: 600, color: C.bright, fontFamily: FONT_SERIF }}>Personatges</h1>
          <div className="adm-desk" style={{ fontSize: 12, color: C.dim, marginTop: 4 }}>Fitxes de les DIVAS. L&apos;experiència del combat s&apos;hi suma sola des del visor del DM.</div>
        </div>
        {missingSeeds.length > 0 && !loading && !error && (
          <Button variant="secondary" disabled={saving} onClick={() => void importSeeds()}
            title={missingSeeds.map(s => s.name).join(', ')}>
            {compact ? 'Importar' : 'Importar les fitxes de Notion'} ({missingSeeds.length})
          </Button>
        )}
        <Button variant="primary" disabled={!apiOk} onClick={() => setModal({ id: null, data: structuredClone(EMPTY) })}>{compact ? '+ Nou' : 'Nou personatge'}</Button>
      </div>

      {!apiOk && <div style={{ color: C.warn, fontSize: 13 }}>Sense connexió amb el servidor de la base de dades.</div>}
      {error && <div style={{ color: C.enemy, fontSize: 13, marginBottom: 12 }}>{error}</div>}
      {msg && <div style={{ color: C.ok, fontSize: 13, marginBottom: 12 }}>{msg}</div>}
      {loading && <div style={{ color: C.dim, fontSize: 13 }}>Carregant…</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: compact ? 8 : 12 }}>
        {list.map(c => {
          const { next, frac } = xpProgress(c.xp, c.level);
          const up = levelUpTo(c);
          const sh = sheetOf(c);
          return (
            <div key={c.id} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: compact ? '10px 12px' : 14, display: 'flex', flexDirection: 'column', gap: compact ? 6 : 10 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ color: C.bright, fontWeight: 700, fontSize: 15, flex: 1 }}>{c.name}</span>
                <span style={{ color: C.text, fontSize: 13 }}>Nivell {c.level}</span>
              </div>
              <div style={{ fontSize: 12, color: C.dim }}>{[c.className, c.race, c.player && `jugador: ${c.player}`].filter(Boolean).join(' · ')}</div>
              <div>
                <div className="adm-desk" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: C.dim, marginBottom: 4 }}>
                  <span>Experiència</span><span style={{ color: C.text }}>{c.xp}{next !== null ? ` / ${next}` : ''} XP</span>
                </div>
                <div style={{ height: 6, borderRadius: 6, background: C.dark, overflow: 'hidden' }}>
                  <div style={{ width: `${frac * 100}%`, height: '100%', background: C.magicBright }} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, fontSize: 12, color: C.text, flexWrap: 'wrap' }}>
                {compact && <span style={{ color: C.magicBright }}>{c.xp}{next !== null ? `/${next}` : ''} XP</span>}
                <span>CA {c.ac}</span><span>PV {c.hpMax}</span><span>{c.speed} ft</span><span>PP {c.passivePerception}</span>
                {!compact && sh.abilities && ABILITIES.map(a => typeof sh.abilities?.[a.id] === 'number' && (
                  <span key={a.id} style={{ color: C.dim }}>{a.label} {signed(abilityMod(sh.abilities[a.id]!))}</span>
                ))}
              </div>
              {up && <Button variant="tint" color={C.magicBright} onClick={() => void levelUp(c, up)}>Pujar a nivell {up}</Button>}
              {xpFor === c.id ? (
                <div style={{ display: 'flex', gap: 6 }}>
                  <input autoFocus value={xpAmount} onChange={e => setXpAmount(e.target.value)} placeholder="+XP" inputMode="numeric"
                    onKeyDown={e => { if (e.key === 'Enter') void giveXp(c.id); if (e.key === 'Escape') setXpFor(null); }}
                    style={{ ...inputStyle, width: 80 }} />
                  <input value={xpReason} onChange={e => setXpReason(e.target.value)} placeholder="Motiu" maxLength={120}
                    onKeyDown={e => { if (e.key === 'Enter') void giveXp(c.id); }} style={inputStyle} />
                  <Button variant="primary" onClick={() => void giveXp(c.id)}>Desar</Button>
                </div>
              ) : delConfirm === c.id ? (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <span style={{ flex: 1, color: C.enemy, fontSize: 12, fontWeight: 700 }}>Eliminar {c.name}? Es perd l&apos;historial.</span>
                  <Button variant="danger" onClick={() => void remove(c.id)}>Sí</Button>
                  <Button onClick={() => setDelConfirm(null)}>No</Button>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Button variant="secondary" size={compact ? 'sm' : undefined} onClick={() => edit(c)}>{compact ? 'Editar' : 'Editar la fitxa'}</Button>
                  <Button variant="secondary" size={compact ? 'sm' : undefined} onClick={() => { setXpFor(c.id); setXpAmount(''); setXpReason(''); }}>{compact ? '+ XP' : 'Experiència'}</Button>
                  <Button variant="ghost" size={compact ? 'sm' : undefined} onClick={() => void openHistory(c.id)}>Historial</Button>
                  <span style={{ flex: 1 }} />
                  {c.notionUrl && <a href={c.notionUrl} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: C.dim, alignSelf: 'center' }}>Notion</a>}
                  <Button variant="danger" size={compact ? 'sm' : undefined} onClick={() => setDelConfirm(c.id)}>Eliminar</Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {history && (
        <div onMouseDown={e => { if (e.target === e.currentTarget) setHistory(null); }}
          className="adm-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 20 }}>
          <div className="adm-sheet" style={{ width: 520, maxWidth: '100%', maxHeight: '80vh', overflowY: 'auto', background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ flex: 1, color: C.bright, fontWeight: 700 }}>Experiència de {history.name} · {history.xp} XP</span>
              <Button variant="ghost" onClick={() => setHistory(null)}>Tancar</Button>
            </div>
            {(history.xpLog ?? []).length === 0 && <div style={{ color: C.dim, fontSize: 13 }}>Encara no ha guanyat experiència.</div>}
            {[...(history.xpLog ?? [])].reverse().map((e, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, padding: '6px 0', borderTop: i ? `1px solid ${C.border}` : 'none', fontSize: 13 }}>
                <span style={{ width: 70, color: e.amount >= 0 ? C.ok : C.enemy, fontWeight: 700, textAlign: 'right' }}>{e.amount > 0 ? '+' : ''}{e.amount}</span>
                <span style={{ flex: 1, color: C.text }}>{e.reason || <span style={{ color: C.dim }}>Sense motiu</span>}</span>
                <span style={{ color: C.dim, whiteSpace: 'nowrap' }}>{new Date(e.at).toLocaleDateString('ca')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {modal && <CharacterForm modal={modal} saving={saving} onChange={data => setModal(m => m && { ...m, data })} onSave={() => void save()} onClose={() => setModal(null)} />}
    </div>
  );
}

function CharacterForm({ modal, saving, onChange, onSave, onClose }: {
  modal: { id: string | null; data: Form }; saving: boolean;
  onChange: (d: Form) => void; onSave: () => void; onClose: () => void;
}) {
  const d = modal.data;
  const sh = d.sheet;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => onChange({ ...d, [k]: v });
  const setSheet = (patch: Partial<CharacterSheet>) => onChange({ ...d, sheet: { ...sh, ...patch } });
  const num = (v: string, min: number) => Math.max(min, parseInt(v) || min);
  const sections = sh.sections ?? [];
  const setSection = (i: number, patch: Partial<{ title: string; text: string }>) =>
    setSheet({ sections: sections.map((s, j) => j === i ? { ...s, ...patch } : s) });
  const toggleSave = (id: AbilityId) => {
    const cur = sh.saves ?? [];
    setSheet({ saves: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] });
  };
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      className="adm-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 50, padding: 20, overflowY: 'auto' }}>
      <div className="adm-sheet" style={{ width: 760, maxWidth: '100%', background: C.panel, border: `1px solid ${C.border}`, borderRadius: 10, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ color: C.bright, fontWeight: 700, fontSize: 16 }}>{modal.id ? `Editar ${d.name}` : 'Nou personatge'}</div>

        <div className="adm-g2" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
          <Field label="Nom"><input value={d.name} maxLength={80} onChange={e => set('name', e.target.value)} style={inputStyle} /></Field>
          <Field label="Jugador"><input value={d.player} maxLength={60} onChange={e => set('player', e.target.value)} style={inputStyle} /></Field>
        </div>
        <div className="adm-g4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
          <Field label="Classe"><input value={d.className} maxLength={60} onChange={e => set('className', e.target.value)} placeholder="Mag 1" style={inputStyle} /></Field>
          <Field label="Raça"><input value={d.race} maxLength={60} onChange={e => set('race', e.target.value)} style={inputStyle} /></Field>
          <Field label="Trasfons"><input value={sh.background ?? ''} onChange={e => setSheet({ background: e.target.value })} style={inputStyle} /></Field>
          <Field label="Alineament"><input value={sh.alignment ?? ''} onChange={e => setSheet({ alignment: e.target.value })} style={inputStyle} /></Field>
        </div>
        <div className="adm-g8" style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 10 }}>
          <Field label="Nivell"><input type="number" min={1} max={20} value={d.level} onChange={e => set('level', Math.min(20, num(e.target.value, 1)))} style={inputStyle} /></Field>
          <Field label="PV màx"><input type="number" min={1} value={d.hpMax} onChange={e => set('hpMax', num(e.target.value, 1))} style={inputStyle} /></Field>
          <Field label="CA"><input type="number" min={0} value={d.ac} onChange={e => set('ac', num(e.target.value, 0))} style={inputStyle} /></Field>
          <Field label="Vel. ft"><input type="number" min={0} step={5} value={d.speed} onChange={e => set('speed', num(e.target.value, 0))} style={inputStyle} /></Field>
          <Field label="Perc. pass."><input type="number" min={0} value={d.passivePerception} onChange={e => set('passivePerception', num(e.target.value, 0))} style={inputStyle} /></Field>
          <Field label="Iniciativa"><input value={sh.initiative ?? ''} onChange={e => setSheet({ initiative: e.target.value })} style={inputStyle} /></Field>
          <Field label="Competència"><input value={sh.profBonus ?? ''} onChange={e => setSheet({ profBonus: e.target.value })} style={inputStyle} /></Field>
          <Field label="Dau de vida"><input value={sh.hitDie ?? ''} onChange={e => setSheet({ hitDie: e.target.value })} style={inputStyle} /></Field>
        </div>

        <Fold title="Característiques" summary={ABILITIES.map(a => sh.abilities?.[a.id] ?? 10).join(' · ')}>
        <div>
          <span className="adm-desk" style={{ display: 'block', marginBottom: 5, fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Característiques (marca les salvacions amb competència)</span>
          <div className="adm-g6" style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 10 }}>
            {ABILITIES.map(a => {
              const v = sh.abilities?.[a.id] ?? 10;
              return (
                <div key={a.id} style={{ background: C.dark, border: `1px solid ${C.border}`, borderRadius: 8, padding: 8, textAlign: 'center' }}>
                  <div style={{ fontSize: 11, color: C.dim, fontWeight: 700 }}>{a.label} <span style={{ color: C.text }}>{signed(abilityMod(v))}</span></div>
                  <input type="number" min={1} max={30} value={v} onChange={e => setSheet({ abilities: { ...sh.abilities, [a.id]: Math.min(30, num(e.target.value, 1)) } })}
                    style={{ ...inputStyle, textAlign: 'center', marginTop: 4 }} />
                  <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, fontSize: 11, color: C.dim, marginTop: 4 }}>
                    <input type="checkbox" checked={!!sh.saves?.includes(a.id)} onChange={() => toggleSave(a.id)} /> salvació
                  </label>
                </div>
              );
            })}
          </div>
        </div>

        </Fold>

        <Fold title="Atacs" summary={sh.attacks ? `${sh.attacks.length}` : 'del text'}>
          <AttacksEditor sheet={sh} onChange={attacks => setSheet({ attacks })} />
        </Fold>
        <Fold title="Munició" summary={sh.ammo?.length ? sh.ammo.map(a => `${a.name} ${a.count}`).join(' · ') : '—'}>
          <AmmoEditor ammo={sh.ammo ?? []} onChange={ammo => setSheet({ ammo: ammo.length ? ammo : undefined })} />
        </Fold>

        <Fold title="Seccions" summary={`${sections.length}`}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
            Seccions · una línia amb «- » és una llista i **text** va en negreta
          </span>
          {sections.map((sec, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 4, background: tint(C.border, 0.25), borderRadius: 8, padding: 8 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <input value={sec.title} onChange={e => setSection(i, { title: e.target.value })} style={{ ...inputStyle, fontWeight: 700 }} />
                <Button variant="ghost" onClick={() => setSheet({ sections: sections.filter((_, j) => j !== i) })} title="Treure la secció">Treure</Button>
              </div>
              <textarea value={sec.text} rows={Math.min(8, Math.max(2, sec.text.split('\n').length))} onChange={e => setSection(i, { text: e.target.value })}
                style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.45 }} />
            </div>
          ))}
          <div><Button variant="secondary" onClick={() => setSheet({ sections: [...sections, { title: 'Secció nova', text: '' }] })}>Afegir una secció</Button> <span style={{ fontSize: 12, color: C.dim }}>Una secció que es digui «Només DM…» no surt mai a les pantalles de jugador.</span></div>
        </div>
        </Fold>

        <Field label="Enllaç a Notion"><input value={d.notionUrl} onChange={e => set('notionUrl', e.target.value)} style={inputStyle} /></Field>

        <div className="adm-sheet-foot" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <Button variant="secondary" onClick={onClose}>Cancel·la</Button>
          <Button variant="primary" disabled={saving || !d.name.trim()} onClick={onSave}>{saving ? 'Desant…' : 'Desar'}</Button>
        </div>
        <div className="adm-desk" style={{ fontSize: 11, color: C.dim }}>L&apos;experiència no es canvia aquí: es dona amb el botó «Experiència» (queda a l&apos;historial).</div>
      </div>
    </div>
  );
}

const KIND_LABEL: Record<AttackKind, string> = { melee: 'Cos a cos', ranged: 'A distància', thrown: 'Llançadissa' };
const small: React.CSSProperties = { ...inputStyle, padding: '6px 8px' };

/**
 * Atacs del menú del token al mapa (nom, tipus, abast i dany). Si la fitxa no en té de desats,
 * el mapa els llegeix del text de la secció «Atacs»: aquí es veuen i es poden passar a editables.
 * `undefined` = tornar a llegir-los del text.
 */
/** Munició que es gasta en disparar al mapa: una pila per nom; els atacs hi enllacen pel nom. */
function AmmoEditor({ ammo, onChange }: { ammo: AmmoStack[]; onChange: (a: AmmoStack[]) => void }) {
  const label: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em' };
  const setRow = (i: number, patch: Partial<AmmoStack>) => onChange(ammo.map((a, j) => j === i ? { ...a, ...patch } : a));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={label}>Munició · baixa sola en disparar un atac que la gasta (sense pila = il·limitada)</span>
      {ammo.map((a, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '3fr 1fr auto', gap: 6, alignItems: 'end', maxWidth: 420 }}>
          <Field label="Nom"><input value={a.name} onChange={e => setRow(i, { name: e.target.value })} style={small} /></Field>
          <Field label="Queden"><input type="number" min={0} value={a.count} onChange={e => setRow(i, { count: Math.max(0, parseInt(e.target.value) || 0) })} style={small} /></Field>
          <Button variant="ghost" onClick={() => onChange(ammo.filter((_, j) => j !== i))}>Treure</Button>
        </div>
      ))}
      <div><Button variant="secondary" onClick={() => onChange([...ammo, { name: 'Fletxes', count: 20 }])}>Afegir munició</Button></div>
    </div>
  );
}

/**
 * Camp de tirades («1d6 foc, 2d8 radiant Cop diví»): es llegeix en sortir del camp (escrivint,
 * una lletra a mitges no s'ha de convertir). Buit = cap.
 */
function RollsInput({ value, placeholder, onChange }: { value?: DamageRoll[]; placeholder: string; onChange: (v: DamageRoll[] | undefined) => void }) {
  const [txt, setTxt] = useState(rollsInput(value));
  const commit = () => { const r = parseRolls(txt); onChange(r.length ? r : undefined); setTxt(rollsInput(r)); };
  return <input value={txt} placeholder={placeholder} title="P. ex. «1d6 foc, 1d6 Atac furtiu»"
    onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} style={small} />;
}

function AttacksEditor({ sheet, onChange }: { sheet: CharacterSheet; onChange: (a: SheetAttack[] | undefined) => void }) {
  const own = sheet.attacks;
  const list = own ?? attacksOf(sheet);
  const fromText = () => parseAttacks(sheet.sections?.find(s => s.title.trim().toLowerCase() === 'atacs')?.text ?? '');
  const setRow = (i: number, patch: Partial<SheetAttack>) => onChange((own ?? []).map((a, j) => j === i ? { ...a, ...patch } : a));
  const numOrU = (v: string) => { const n = parseInt(v); return Number.isFinite(n) && n > 0 ? n : undefined; };
  const label: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: '#8b949e', textTransform: 'uppercase', letterSpacing: '0.1em' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={label}>Atacs · surten al menú del token al mapa, amb l&apos;abast (els daus es tiren a la taula)</span>
      {!own && (
        <div style={{ fontSize: 12, color: C.dim }}>
          {list.length > 0 ? 'Llegits del text de la secció «Atacs»:' : 'Cap atac: el menú del mapa oferirà un «Cos a cos» de 5 ft.'}
          {list.map((a, i) => <div key={i} style={{ color: C.text }}>· {a.name} — {KIND_LABEL[a.kind]}, {a.kind === 'ranged' ? `${a.rangeFt}/${a.longFt}` : a.kind === 'thrown' ? `${a.reachFt ?? 5} · ${a.rangeFt}/${a.longFt}` : a.reachFt ?? 5} ft{a.damage ? `, ${a.damage}` : ''} {DAMAGE_TYPES.find(d => d.id === a.damageType)?.label ?? ''}{a.extra?.length ? ` + ${rollsText(a.extra)}` : ''}{a.riders?.length ? ` · opcional: ${rollsText(a.riders)}` : ''}</div>)}
        </div>
      )}
      {own?.map((a, i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div className="adm-attack" style={{ display: 'grid', gridTemplateColumns: '2fr 1.3fr 0.8fr 0.8fr 0.8fr 0.8fr 1fr 1.2fr 1.1fr auto', gap: 6, alignItems: 'end' }}>
          <Field label="Nom"><input value={a.name} onChange={e => setRow(i, { name: e.target.value })} style={small} /></Field>
          <Field label="Tipus">
            <select value={a.kind} onChange={e => setRow(i, { kind: e.target.value as AttackKind })} style={small}>
              {(Object.keys(KIND_LABEL) as AttackKind[]).map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field label="Abast ft"><input type="number" min={0} step={5} disabled={a.kind === 'ranged'} value={a.kind === 'ranged' ? '' : a.reachFt ?? 5} onChange={e => setRow(i, { reachFt: numOrU(e.target.value) })} style={small} /></Field>
          <Field label="Dist. ft"><input type="number" min={0} step={5} disabled={a.kind === 'melee'} value={a.kind === 'melee' ? '' : a.rangeFt ?? ''} onChange={e => setRow(i, { rangeFt: numOrU(e.target.value) })} style={small} /></Field>
          <Field label="Llarg ft"><input type="number" min={0} step={5} disabled={a.kind === 'melee'} value={a.kind === 'melee' ? '' : a.longFt ?? ''} onChange={e => setRow(i, { longFt: numOrU(e.target.value) })} style={small} /></Field>
          <Field label="Bonus"><input value={a.bonus ?? ''} placeholder="+5" onChange={e => setRow(i, { bonus: e.target.value || undefined })} style={small} /></Field>
          <Field label="Dany"><input value={a.damage ?? ''} placeholder="1d8+3" onChange={e => setRow(i, { damage: e.target.value || undefined })} style={small} /></Field>
          <Field label="Tipus de dany">
            <select value={a.damageType ?? ''} onChange={e => setRow(i, { damageType: (e.target.value || undefined) as DamageType | undefined })} style={small}>
              <option value="">—</option>
              {DAMAGE_TYPES.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </Field>
          <Field label="Munició"><input value={a.ammo ?? ''} placeholder="Fletxes" title="Pila de munició que gasta (veure «Munició»)" onChange={e => setRow(i, { ammo: e.target.value.trim() ? e.target.value : undefined })} style={small} /></Field>
          <Button variant="ghost" onClick={() => onChange(own.filter((_, j) => j !== i))} title="Treure l'atac">Treure</Button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          <Field label="Dany extra (sempre)">
            <RollsInput value={a.extra} placeholder="1d6 foc, 2d6 verí" onChange={v => setRow(i, { extra: v })} />
          </Field>
          <Field label="Dany opcional (el DM el marca)">
            <RollsInput value={a.riders} placeholder="1d6 Atac furtiu" onChange={v => setRow(i, { riders: v })} />
          </Field>
        </div>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8 }}>
        {own
          ? <>
              <Button variant="secondary" onClick={() => onChange([...own, { name: 'Atac nou', kind: 'melee', reachFt: 5 }])}>Afegir un atac</Button>
              <Button variant="ghost" onClick={() => onChange(undefined)} title="Esborra els atacs editats i el mapa els torna a llegir del text «Atacs»">Tornar a llegir del text</Button>
            </>
          : <Button variant="secondary" onClick={() => onChange(list.length ? list : fromText())}>{list.length ? 'Editar aquests atacs' : 'Afegir atacs'}</Button>}
      </div>
    </div>
  );
}
