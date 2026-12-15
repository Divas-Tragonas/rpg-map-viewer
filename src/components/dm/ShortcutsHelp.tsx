'use client';
import React, { useEffect } from 'react';
import { X } from '@/components/icons';
import { C, FS, RADIUS, SHADOW, SPELL_MODES, FONT_SERIF } from '@/constants';

interface Props { onClose: () => void }

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    // Una tecla d'una eina de l'altre mode hi canvia sol (la 5 jugant passa a Preparar…).
    title: 'Eines (la tecla canvia de mode si cal)',
    rows: [
      ['V · Esc', 'Selecció (tornar-hi des de qualsevol eina)'],
      ['1 · 2', 'Dibuix: ploma · goma (Jugar)'], ['3', 'Màgies (Jugar)'], ['4', 'Senyal i regla (Jugar)'],
      ['5', 'Parets i portes (Preparar)'], ['6', 'Llums (Preparar)'], ['7', 'Caselles (Preparar, app Píxel)'], ['8', 'Terreny difícil (Preparar)'],
      ['A', 'Selecció múltiple (rectangle)'],
    ],
  },
  {
    title: 'Caselles (app Píxel)',
    rows: [
      ['Sala + arrossegar', 'Rectangle amb terra a dins i paret a la vora'],
      ['Arrossegar', 'Pintar amb el pinzell triat a la paleta'],
      ['Maj + arrossegar', 'Omplir un rectangle amb el pinzell'],
      ['Clic dret', 'Sobre un objecte o un decorat: ordre de les capes (porta al davant, envia al fons, darrere de la paret…), moure, girar i esborrar'],
      ['Clic dret + arrossegar', 'Esborrar (objecte → decorat → porta → paret → terra)'],
      ['Porta', 'Clic a una paret recta entre dues sales'],
      ['Girar + clic · R', 'Girar 90° l\'objecte o el decorat (la R, el de sota el cursor)'],
      ['Moure + arrossegar', 'Posar un objecte on vulguis, fora de la graella (Maj: a la casella)'],
    ],
  },
  {
    title: 'Mapa i vista',
    rows: [
      ['Espai + arrossegar', 'Moure el mapa amb qualsevol eina'],
      ['Arrossegar en buit', 'Moure el mapa (eina de selecció)'],
      ['Botó central', 'Moure el mapa'],
      ['Roda · pinça', 'Zoom'],
      ['Dos dits (trackpad)', 'Moure el mapa'],
      ['Maj (toc)', 'Vista privada (com el selector de càmera del mapa)'],
      ['Ctrl (toc)', 'Vista compartida temporal: en sortir-ne, tothom torna on era'],
    ],
  },
  {
    title: 'Combat i edició',
    rows: [
      ['Enter', 'Passar el torn'],
      ['Ctrl+Z', 'Desfer l\'última acció (el botó Desfer de dalt diu quina)'],
      ['Ctrl+Maj+Z / Ctrl+Y', 'Refer el que s\'ha desfet'],
      ['Supr', 'Eliminar el token seleccionat, sense confirmació (Ctrl+Z el torna); amb selecció múltiple, els enemics seleccionats'],
      ['Clic dret', 'Menú del token (vida, fitxa, estats, conjurs), la sala o la zona'],
      ['Doble clic', 'Seleccionar tot el grup d\'un token'],
      ['B', 'Treure el que es mostra (Escena, Diàleg, Fitxa): la TV torna al mapa'],
      ['N', 'Nota ràpida al diari de la sessió'],
      ['?', 'Aquesta finestra'],
    ],
  },
  {
    title: 'Diàleg (mentre en corre un)',
    rows: [
      ['Espai · →', 'Completar la línia que s\'escriu; si ja és sencera, la següent'],
      ['←', 'Tornar a la línia anterior'],
      ['1 … 9', 'Triar l\'opció de resposta que han dit els jugadors'],
      ['Esc', 'Acabar el diàleg a totes les pantalles'],
      ['Clic dret → Parlar', 'Frase al moment: Enter = globus, Maj+Enter = escena'],
    ],
  },
  {
    // Abans era a la finestreta del botó de Màgies; ara la finestreta és d'una línia.
    title: 'Màgies (eina 3): el gest tria la roda',
    rows: [
      [SPELL_MODES.path.gesture, `${SPELL_MODES.path.title}: bola de foc, raig elèctric, raig màgic`],
      [SPELL_MODES.zone.gesture, `${SPELL_MODES.zone.title}: foc, gel, aigua, verí, llamps, màgia`],
      [SPELL_MODES.line.gesture, `${SPELL_MODES.line.title}: projectil, riure, mans ardents, gebre`],
      [SPELL_MODES.area.gesture, `${SPELL_MODES.area.title}: dormir, greix, flama sagrada, beneir…`],
      ['Ctrl + clic', 'Afegir (o treure) un token de la selecció; un clic normal només selecciona l\'últim'],
      ['Ctrl + arrossegar', 'Moure tokens, zones i àrees sense canviar d\'eina'],
      ['Clic dret a un jugador', 'Conjurs del seu grimori, llançats des del token'],
    ],
  },
  {
    title: 'Parets i portes (eina 5)',
    rows: [
      ['Clic', 'Posar un vèrtex; prop d\'una paret s\'hi enganxa'],
      ['Tancar un recinte', 'Crea una sala fosca i demana la porta (dos clics)'],
      ['Arrossegar un vèrtex', 'Moure\'l (amb totes les parets que hi arriben)'],
      ['Backspace', 'Desfer l\'última paret de la cadena'],
      ['Esc', 'Acabar la cadena (les parets es queden)'],
      ['Clic dret', 'Eliminar la paret o la porta de sota'],
    ],
  },
];

const kbd: React.CSSProperties = {
  display: 'inline-block', padding: '1px 6px', borderRadius: RADIUS.sm, border: `1px solid ${C.border}`,
  background: 'rgba(255,255,255,0.05)', color: C.bright, fontSize: FS.xs, fontWeight: 700, whiteSpace: 'nowrap',
};

/**
 * Finestra de dreceres de teclat (tecla ? o menú ⋯ de la barra superior). Una drecera que només existeix
 * al teclat no la descobreix ningú: aquí es poden consultar totes.
 */
export function ShortcutsHelp({ onClose }: Props) {
  useEffect(() => {
    // Captura: que l'Esc tanqui aquesta finestra i no arribi a canviar l'eina activa.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') { e.stopImmediatePropagation(); e.preventDefault(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return (
    <div onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()}
        style={{ width: 'min(960px, 100%)', maxHeight: '86vh', overflowY: 'auto', background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.menu }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', borderBottom: `1px solid ${C.border}` }}>
          <span style={{ flex: 1, color: C.bright, fontFamily: FONT_SERIF, fontWeight: 600, fontSize: 20 }}>Dreceres de teclat</span>
          <button onClick={onClose} title="Tancar (Esc)" style={{ background: 'none', border: 'none', color: C.dim, cursor: 'pointer', display: 'flex', padding: 2 }}>
            <X size={15} />
          </button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 18, padding: 16 }}>
          {GROUPS.map(g => (
            <div key={g.title}>
              <div style={{ fontSize: FS.xs, fontWeight: 700, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>{g.title}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {g.rows.map(([k, d]) => (
                  <div key={k} style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ minWidth: 88, flexShrink: 0 }}><span style={kbd}>{k}</span></span>
                    <span style={{ fontSize: FS.sm, color: C.text, lineHeight: 1.35 }}>{d}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
