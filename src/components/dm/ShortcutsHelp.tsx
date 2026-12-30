'use client';
import React from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { C, FS, RADIUS, SPELL_MODES } from '@/constants';

interface Props { onClose: () => void }

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    // Una tecla d'una eina de l'altre mode hi canvia sol (la 5 jugant passa a Preparar…).
    title: 'Eines (la tecla canvia de mode si cal)',
    rows: [
      ['V · Esc', 'Selecció (tornar-hi des de qualsevol eina)'],
      ['1 · 2', 'Dibuix: ploma · goma (Jugar)'], ['3', 'Màgies (Jugar)'], ['4', 'Senyal i regla (Jugar)'],
      ['5', 'Parets i portes (Preparar)'], ['6', 'Llums (Preparar)'], ['7', 'Construir (Preparar, mapa de caselles)'], ['8', 'Terreny difícil (Preparar; amb caselles, dins de Construir)'],
      ['A', 'Selecció múltiple (rectangle)'],
    ],
  },
  {
    title: 'Construir (mapa de caselles)',
    rows: [
      ['Sala + arrossegar', 'Rectangle amb terra a dins i paret a la vora'],
      ['Arrossegar', 'Pintar amb el pinzell triat a la paleta'],
      ['Maj + arrossegar', 'Omplir un rectangle amb el pinzell'],
      ['Clic dret', 'Sobre un objecte: capes, moure, girar i esborrar'],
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
      ['Arrossegar en buit', 'Moure el mapa (eina de selecció; a l\'app 3D, girar la càmera)'],
      ['Botó central', 'Moure el mapa'],
      ['Roda · pinça', 'Zoom'],
      ['Dos dits (trackpad)', 'Moure el mapa'],
      ['Maj (toc)', 'Vista privada (com el selector de càmera del mapa; no a l\'app 3D)'],
      ['Ctrl (toc)', 'Vista compartida temporal: en sortir-ne, tothom torna on era (no a l\'app 3D)'],
    ],
  },
  {
    title: 'App 3D (en Jugar; en Preparar es treballa en 2D)',
    rows: [
      ['Q · E', 'Girar la càmera 15° (els jugadors la segueixen)'],
      ['Botó esquerre + arrossegar en buit', 'Girar la càmera (al voltant del token seleccionat, si n\'hi ha)'],
      ['Botó central + arrossegar', 'Desplaçar la càmera (arran de terra, amunt i avall la pugen i la baixen)'],
      ['Roda', 'Apropar-se cap al ratolí'],
      ['F', 'Enquadrar la selecció (sense selecció, tots els tokens)'],
      ['T', 'Vista cenital (i tornar a la inclinada)'],
      ['H', 'Escenari 3D: tallar el sostre (i tornar-lo a posar)'],
      ['Espai + arrossegar', 'Moure el mapa (segons cap on mira la càmera)'],
      ['Ctrl · Alt · Maj', 'No fan res amb la càmera'],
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
      ['Ctrl + clic', 'Afegir o treure un token de la selecció'],
      ['Ctrl + arrossegar', 'Moure tokens, zones i àrees sense canviar d\'eina'],
      ['B', 'Treure el que es mostra (Escena, Diàleg, Fitxa): la TV torna al mapa'],
      ['N', 'Nota ràpida al diari de la sessió'],
      ['Ctrl+K', 'Cercar qualsevol ordre, eina o criatura'],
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
    ],
  },
  {
    title: 'Parets i portes (eina 5)',
    rows: [
      ['Clic', 'Posar un vèrtex; prop d\'una paret s\'hi enganxa'],
      ['Tancar un recinte', 'Crea una sala amb boira i demana la porta (dos clics)'],
      ['Arrossegar un vèrtex', 'Moure\'l (amb totes les parets que hi arriben)'],
      ['Backspace · Ctrl+Z', 'Desfer l\'última paret'],
      ['Esc', 'Acabar la cadena (les parets es queden)'],
      ['Clic dret', 'Menú de la paret o la porta (obrir, eliminar)'],
      ['Alt + clic dret', 'Eliminar directament la paret, la porta o la llum'],
    ],
  },
];

const kbd: React.CSSProperties = {
  display: 'inline-block', padding: '1px 6px', borderRadius: RADIUS.sm, border: `1px solid ${C.border}`,
  background: 'rgba(255,255,255,0.05)', color: C.bright, fontSize: FS.xs, fontWeight: 700, whiteSpace: 'nowrap',
};

/**
 * Finestra de dreceres de teclat (tecla ? o menú ☰ de la barra superior). Una drecera que només existeix
 * al teclat no la descobreix ningú: aquí es poden consultar totes.
 */
export function ShortcutsHelp({ onClose }: Props) {
  return (
    <Dialog title="Dreceres de teclat" width="min(960px, 100%)" onClose={onClose} closeKeys={['?']}>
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
    </Dialog>
  );
}
