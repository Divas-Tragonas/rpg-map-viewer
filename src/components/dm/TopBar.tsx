'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Monitor, Maximize2, Copy, SaveIcon, ChevronDown, MenuIcon, Keyboard, SearchIcon,
  ExternalLink, AlertTriangle, Download, Upload, Cloud, CheckIcon, TargetIcon, LockIcon, UnlockIcon, DieIcon,
  HammerIcon, SwordsIcon, GridIcon, RotateCcw, RedoIcon, PanelLeftIcon, MapIcon, DashboardIcon,
} from '@/components/icons';
import { Button, IconButton } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { MenuItem, MenuDivider } from '@/components/ui/MenuItem';
import { C, FS, RADIUS, SHADOW, APP_VERSION, FONT_SERIF, tint } from '@/constants';
import { extraSeen } from '@/lib/camera';
import { boardCells } from '@/lib/board';
import { agoLabel } from '@/lib/autosave';
import type { DMMode } from '@/lib/dm-mode';
import { CompactContext, useCompact, useCompactLayout } from '@/hooks/useCompact';
import { useSwipeDismiss } from '@/hooks/useSwipe';

/** Alçada de la barra superior (el lateral i l'escenari comencen just a sota). */
export const TOP_BAR_H = 48;
/** Amplada del bloc del nom del mapa: la mateixa que el lateral, perquè la resta s'alineï amb l'escenari. */
const IDENTITY_W = 250;

type MenuId = 'screens' | 'game' | 'more';

interface BoardProps { on: boolean; widthCm: number; hasGrid: boolean; follow: boolean }

interface Props {
  /** Nom del fitxer del mapa; null = encara no n'hi ha cap de carregat. */
  mapName: string | null;
  /** Lateral desplegat o plegat (el botó viu al bloc del nom, alineat amb el lateral). */
  sidebarOpen: boolean; onToggleSidebar: () => void;
  /** Preparar (construir el mapa) o Jugar (a la taula). */
  mode: DMMode; onModeChange: (m: DMMode) => void;
  /** Què desfaria el «Desfer» (null = res) i l'acció; la mateixa que Ctrl+Z. */
  undoLabel: string | null; onUndo: () => void;
  /** Què refaria el «Refer» (Ctrl+Maj+Z / Ctrl+Y); null = res. */
  redoLabel: string | null; onRedo: () => void;
  /** Pantalles de jugador connectades (id → mida en píxels CSS del seu canvas; `tauler` = oberta amb `?tauler=1`). */
  playerScreens: Record<string, { w: number; h: number; ts: number; tauler?: boolean }>;
  /** Mode tauler de les figuretes físiques (`lib/board.ts`). */
  board: BoardProps;
  onToggleBoard: (on: boolean) => void;
  onBoardWidth: (cm: number) => void;
  /** Centra el tauler on mira ara el DM. */
  onCenterBoard: () => void;
  /** «Seguir el grup»: el tauler llisca sol quan el grup n'arriba a la vora (`useBoardFollow`). */
  onToggleFollow: (on: boolean) => void;
  /** Centra el tauler al grup. */
  onCenterParty: () => void;
  /** Obre la pantalla de jugador del tauler (`/player?tauler=1`). */
  onOpenTable: () => void;
  /** Format (amplada/alçada) de l'enquadrament actual del DM; null si encara no n'hi ha. */
  camAr: number | null;
  onOpenPlayer: () => void;
  /** Mode Fòsfor: les pantalles de jugador es veuen com una TV de tub antiga (`lib/phosphor`). */
  phosphor: boolean; onTogglePhosphor: () => void;
  /** Obre el tauler de missions de la wiki, que hi rep la pantalla de jugador (veure `lib/relay.ts`). */
  onOpenBoard: () => void;
  autosaveEnabled: boolean; autosaveAt: number | null;
  /** El desat automàtic porta fallades seguides (quota plena, finestra privada). */
  autosaveFailing: boolean;
  onToggleAutosave: () => void; onSaveNow: () => void;
  onExport: () => void;
  /** Obre el selector d'«Importar»: tots els fitxers que l'app accepta (veure `lib/import/detect.ts`). */
  onImport: () => void;
  /** Partides al servidor (només si hi ha API configurada). */
  onOpenServer?: () => void;
  bgOpacity: number; onBgOpacityChange: (v: number) => void;
  /** Ensenyar o amagar la graella (també als jugadors). La configuració és a Preparar. */
  gridVisible: boolean; onToggleGrid: () => void;
  enemyHighlight: boolean; highlightLocked: boolean;
  onToggleEnemyHighlight: () => void; onToggleHighlightLocked: () => void;
  onShowShortcuts: () => void;
  onShowPalette: () => void;
  /** Quina «app»: la clàssica o la Píxel (sprites i mapes de caselles). */
  pixel: boolean; onSetPixel: (v: boolean) => void;
}

/** Nom del fons quan és un mapa de caselles cuinat (veure `useTileMap`). */
const TILEMAP_NAME = 'mapa de caselles.png';

/** «demo_bg.png» → «demo bg»: el nom del fitxer sense extensió ni guions baixos. */
function prettyName(file: string) {
  return file.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim() || file;
}
const isVideoName = (file: string) => /\.(mp4|webm|mov|m4v|ogv)$/i.test(file);

/**
 * Adreces on s'obre la pantalla de jugador. Si el DM ha obert l'app per `localhost`, aquesta
 * adreça no serveix a la tablet: es proposen les IPs LAN del PC (les llegeix next.config en
 * arrencar el servidor). Només es crida al client (depèn de `window.location`).
 */
function playerUrls(): string[] {
  const { protocol, hostname, port } = window.location;
  const p = port ? `:${port}` : '';
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  if (!local) return [`${protocol}//${hostname}${p}/player`];
  const hosts = (process.env.LAN_HOSTS || '').split(',').filter(Boolean);
  return hosts.map(h => `${protocol}//${h}${p}/player`);
}

// ── Peces comunes dels menús ─────────────────────────────────────────────────

/**
 * Menú desplegable sota un botó de la barra. Un clic fora o Esc el tanquen; l'Esc es
 * captura abans que `useKeyboardHandlers`, si no també tornaria a l'eina de selecció.
 */
function Popover({ onClose, width, padding = 6, children }: {
  onClose: () => void; width: number; padding?: number; children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  const compact = useCompact();
  const scroll = useRef<HTMLDivElement>(null);
  // Lliscar cap amunt el tanca (`useSwipeDismiss`). Des de la nansa sempre; des de tot el menú
  // només si no fa scroll (si no, el dit ha de poder fer scroll: `pan-y` i el gest es cancel·la).
  const sd = useSwipeDismiss('up', onClose, { enabled: compact });
  useEffect(() => {
    const el = scroll.current; if (!el || !compact) return;
    el.style.touchAction = el.scrollHeight > el.clientHeight + 1 ? 'pan-y' : 'none';
  });
  // Mòbil: full que baixa de la barra (a la dreta, fins a 380 px: ajagut no s'estira de punta a
  // punta), amb nansa a baix; es tanca lliscant-lo cap amunt o tocant el mapa.
  const place: React.CSSProperties = compact
    ? { position: 'fixed', top: TOP_BAR_H + 4, right: 'max(6px, env(safe-area-inset-right))', width: 'min(380px, calc(100vw - 12px))', maxHeight: `calc(100dvh - ${TOP_BAR_H + 60}px)` }
    : { position: 'absolute', top: 'calc(100% + 8px)', right: 0, width, maxHeight: `calc(100dvh - ${TOP_BAR_H + 20}px)` };
  return (
    <>
      <div style={{ position: 'fixed', inset: 0, zIndex: 1 }} onClick={onClose} />
      {compact && <style>{'@keyframes topbar-sheet-in{from{transform:translateY(-14px);opacity:.4}}'}</style>}
      <div {...sd.handlers} style={{
        ...place, zIndex: 2, display: 'flex', flexDirection: 'column',
        background: C.panel, border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: SHADOW.menu,
        ...(compact ? { animation: 'topbar-sheet-in .18s cubic-bezier(.2,.8,.2,1)', opacity: sd.dragging ? 0.85 : 1 } : {}),
        ...sd.style,
      }}>
        <div ref={scroll} style={{ overflowY: 'auto', overscrollBehavior: 'contain', padding, display: 'flex', flexDirection: 'column', gap: 2, minHeight: 0 }}>
          {children}
        </div>
        {compact && (
          <div aria-hidden style={{ flexShrink: 0, height: 18, display: 'grid', placeItems: 'center', touchAction: 'none', cursor: 'grab' }}>
            <span style={{ width: 36, height: 4, borderRadius: RADIUS.pill, background: tint(C.text, 0.25) }} />
          </div>
        )}
      </div>
    </>
  );
}

/** Text d'un botó de la barra: al mòbil (barra compacta) només hi queda la icona. */
const Label = ({ children }: { children: React.ReactNode }) => (useCompact() ? null : <>{children}</>);

const Dot = ({ color }: { color: string }) => (
  <span style={{ width: 7, height: 7, borderRadius: '50%', background: color, boxShadow: `0 0 6px ${color}`, flexShrink: 0 }} />
);

/** Punt d'estat que **sempre ocupa el seu lloc** (7 px): sense color queda buit. Així el botó no
 *  canvia d'amplada quan l'estat s'encén o s'apaga (veure «Botons de mida estable» a docs/ui-dm.md). */
const StateDot = ({ color }: { color?: string | null }) => (
  <span aria-hidden style={{ width: 7, height: 7, flexShrink: 0, display: 'inline-block' }}>{color ? <Dot color={color} /> : null}</span>
);

/**
 * Quantes pantalles de JUGADORS hi ha obertes (la de figures no hi compta): verd amb el número si
 * n'hi ha una, vermell si n'hi ha més d'una (normalment és un error: una finestra oblidada), punt
 * d'avís buit si no n'hi ha cap. Amplada fixa, com `StateDot`, perquè el botó no balli.
 */
const CountDot = ({ n }: { n: number }) => {
  const color = n === 0 ? C.warn : n === 1 ? C.ok : C.enemy;
  return (
    <span aria-hidden style={{ width: 16, height: 16, flexShrink: 0, display: 'inline-grid', placeItems: 'center' }}>
      {n === 0 ? <Dot color={color} /> : (
        <span style={{
          width: 16, height: 16, borderRadius: RADIUS.pill, background: color, boxShadow: `0 0 6px ${color}`,
          color: C.onAccent, fontSize: FS.xs, fontWeight: 800, lineHeight: '16px', textAlign: 'center', fontVariantNumeric: 'tabular-nums',
        }}>{n > 9 ? '9+' : n}</span>
      )}
    </span>
  );
};

/** Botó de la barra. `color` pinta el text i el contorn (estat de pantalles, de desat…). */
/** Botó de la barra. Sempre neutre: els estats (avís, desat) els diu un punt o la icona,
 *  no el color de tot el botó (el daurat queda per a l'acció principal i el que és actiu). */
function BarButton({ active, onClick, title, ariaLabel, children }: {
  active?: boolean; onClick: () => void; title?: string; ariaLabel?: string; children: React.ReactNode;
}) {
  const compact = useCompact();
  return (
    <Button size="md" active={active} onClick={onClick} title={title} aria-label={ariaLabel ?? (compact ? title : undefined)} aria-expanded={active}
      style={{ height: compact ? 36 : 32, gap: compact ? 4 : 7, ...(compact ? { padding: '0 9px' } : {}) }}>
      {children}
    </Button>
  );
}

function CopyRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true); setTimeout(() => setCopied(false), 1400);
    }).catch(() => {});
  };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <code style={{ flex: 1, minWidth: 0, fontSize: FS.sm, color: C.bright, background: C.bg, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '4px 6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', userSelect: 'all' }}>{url}</code>
      <Button size="sm" onClick={copy} title="Copiar l'adreça" style={{ gap: 4, minWidth: 74 }}>
        <Copy size={11} /> {copied ? 'Copiat' : 'Copiar'}
      </Button>
    </div>
  );
}

// ── Els quatre menús ─────────────────────────────────────────────────────────

/**
 * Tauler de figuretes físiques (`lib/board.ts`): la pantalla de figures (`/player?tauler=1`) va a escala
 * fixa (1 casella = 1 polzada física) i no segueix el pan/zoom del DM, perquè les figuretes no
 * es desquadrin. El DM en diu l'amplada física i on es centra.
 */
function BoardSection({ board, table, onToggleBoard, onBoardWidth, onCenterBoard, onToggleFollow, onCenterParty, onOpenTable }: {
  board: BoardProps; table: { w: number; h: number } | null;
  onToggleBoard: (on: boolean) => void; onBoardWidth: (cm: number) => void; onCenterBoard: () => void;
  onToggleFollow: (on: boolean) => void; onCenterParty: () => void; onOpenTable: () => void;
}) {
  const cells = table && board.widthCm > 0 ? boardCells({ on: true, widthCm: board.widthCm, cx: 0, cy: 0 }, table.w, table.h) : null;
  const problem = !board.hasGrid ? 'Cal una graella al mapa (la mida de la casella és la polzada).'
    : !(board.widthCm > 0) ? 'Escriu l\'amplada de la imatge del monitor del tauler.'
    : !table ? 'Obre la pantalla de figures (botó de sota) al monitor del tauler, a pantalla completa.'
    : null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, padding: '8px 0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}
        title="Figuretes damunt d'un monitor: 1 casella = 1 polzada">
        <span style={{ flex: 1, fontSize: FS.md, fontWeight: 600, color: C.text }}>Tauler de figuretes</span>
        <Switch on={board.on} onChange={() => onToggleBoard(!board.on)} label="Tauler de figuretes" />
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: FS.sm, color: C.text }}
        title="Un monitor de 24 polzades fa uns 53 cm">
        <span style={{ flex: 1 }}>Amplada de la imatge</span>
        <input type="number" min={10} max={300} step={0.1} value={board.widthCm || ''} placeholder="53"
          onChange={e => onBoardWidth(Number(e.target.value))}
          style={{ width: 70, background: C.dark, color: C.text, border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '3px 6px', fontSize: FS.sm }} />
        <span style={{ color: C.dim }}>cm</span>
      </label>
      {board.on && problem && <div style={{ fontSize: FS.xs, color: C.warn }}>{problem}</div>}
      {board.on && !problem && cells && (
        <div style={{ fontSize: FS.xs, color: C.dim }}>Hi caben {cells.cols}×{cells.rows} caselles. El rectangle discontinu del mapa és el que s&apos;hi veu.</div>
      )}
      {board.on && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}
          title="Fora de combat, el tauler llisca quan el grup arriba a la vora">
          <span style={{ flex: 1, fontSize: FS.sm, color: C.text }}>Seguir el grup</span>
          <Switch on={board.follow} onChange={() => onToggleFollow(!board.follow)} label="Seguir el grup" />
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <Button size="sm" disabled={!board.on} onClick={onCenterParty}
          title="Cal recol·locar les figuretes">Centrar al grup</Button>
        <Button size="sm" disabled={!board.on} onClick={onCenterBoard}
          title="Cal recol·locar les figuretes">Centrar on mires</Button>
        <Button size="sm" onClick={onOpenTable} title="Arrossega-la al monitor del tauler, a pantalla completa">Obrir la pantalla de figures</Button>
      </div>
    </div>
  );
}

/**
 * Pantalles de jugador. Substitueix el botó «Modo Jugador» del lateral i el xip 🖥 del HUD,
 * que feien el mateix. Amb l'enquadrament sincronitzat en coordenades de MAPA cap pantalla
 * no veu menys que el DM, però una de format diferent en veu MÉS als costats: el menú diu
 * quantes n'hi ha i quant en veuen de més. Sense cap, el botó surt en color d'avís.
 */
function ScreensMenu({ open, onToggle, onClose, playerScreens, camAr, onOpenPlayer, onOpenBoard, phosphor, onTogglePhosphor, board, onToggleBoard, onBoardWidth, onCenterBoard, onToggleFollow, onCenterParty, onOpenTable }: {
  open: boolean; onToggle: () => void; onClose: () => void;
  playerScreens: Props['playerScreens']; camAr: Props['camAr']; onOpenPlayer: () => void; onOpenBoard: () => void;
  phosphor: boolean; onTogglePhosphor: () => void;
} & Pick<Props, 'board' | 'onToggleBoard' | 'onBoardWidth' | 'onCenterBoard' | 'onToggleFollow' | 'onCenterParty' | 'onOpenTable'>) {
  const [urls, setUrls] = useState<string[]>([]);
  const ids = Object.keys(playerScreens);
  const rows = ids.map(id => {
    const s = playerScreens[id];
    const ar = s.w / Math.max(s.h, 1);
    const ex = camAr ? extraSeen({ cx: 0, cy: 0, w: camAr, h: 1 }, ar) : null;
    return { id, s, ex };
  });
  // La pantalla de figures (`?tauler=1`) no és una pantalla de jugadors: ni compta ni avisa.
  const playerRows = rows.filter(r => !r.s.tauler);
  const nPlayers = playerRows.length;
  const nFigures = rows.length - nPlayers;
  const none = ids.length === 0;
  // Botó neutre: l'estat el diu el punt (avís si no n'hi ha cap). Abans tot el botó anava
  // del color d'avís, que és gairebé el mateix daurat que l'acció principal i hi competia.
  return (
    <div style={{ position: 'relative' }}>
      <BarButton active={open} onClick={() => { setUrls(playerUrls()); onToggle(); }}
        title={(nPlayers === 0 ? 'Cap pantalla de jugadors oberta'
          : `${nPlayers} pantalla${nPlayers === 1 ? '' : 'es'} de jugadors${nPlayers > 1 ? ' (potser n\'hi ha una d\'oblidada)' : ''}`)
          + (nFigures > 0 ? ' · figuretes' : '')}>
        <Monitor size={14} />
        <Label>Pantalles</Label>
        <CountDot n={nPlayers} />
      </BarButton>
      {open && (
        <Popover onClose={onClose} width={330} padding={12}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {/* L'acció principal primer: el que busca qui arriba és posar el mapa a la TV. */}
            <Button variant="primary" block onClick={() => { onOpenPlayer(); onClose(); }} style={{ gap: 6 }}
              title="Arrossega la finestra a la TV i fes-hi clic per posar-la a pantalla completa">
              <Maximize2 size={12} /> Obrir la pantalla de la TV
            </Button>
            {none ? null : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {rows.map(r => (
                  <div key={r.id} style={{ fontSize: FS.sm, color: C.text, display: 'flex', gap: 6 }}>
                    <span style={{ color: C.bright, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{r.s.w}×{r.s.h}</span>
                    <span style={{ color: C.dim }}>
                      {r.s.tauler ? 'figuretes' : r.ex && r.ex.pct > 0 ? `veu un ${r.ex.pct}% més d'${r.ex.axis === 'w' ? 'amplada' : 'alçada'}` : 'veu el mateix que tu'}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {urls.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div style={{ fontSize: FS.xs, color: C.dim, textTransform: 'uppercase', letterSpacing: '0.08em' }}>En una tauleta o un mòbil</div>
                {urls.map(u => <CopyRow key={u} url={u} />)}
              </div>
            )}
            {/* La resta (aspecte, figuretes, missions) és d'ús ocasional: plegat. */}
            <details style={{ borderTop: `1px solid ${C.border}`, paddingTop: 8 }} open={phosphor || board.on || undefined}>
              <summary style={{ cursor: 'pointer', fontSize: FS.sm, fontWeight: 600, color: C.dim, listStyle: 'revert' }}>Més opcions</summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
                {/* Mode Fòsfor: no tanca el menú, perquè es vegi l'interruptor canviar. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }} title="Com una TV de tub antiga (només als jugadors)">
                  <Monitor size={14} color={C.dim} />
                  <span style={{ flex: 1, fontSize: FS.md, fontWeight: 600, color: C.text }}>Mode Fòsfor</span>
                  <Switch on={phosphor} onChange={onTogglePhosphor} label="Mode Fòsfor" />
                </div>
                <BoardSection board={board} table={rows.find(r => r.s.tauler)?.s ?? null}
                  onToggleBoard={onToggleBoard} onBoardWidth={onBoardWidth} onCenterBoard={onCenterBoard}
                  onToggleFollow={onToggleFollow} onCenterParty={onCenterParty}
                  onOpenTable={() => { onOpenTable(); onClose(); }} />
                <Button variant="secondary" block onClick={() => { onOpenBoard(); onClose(); }} style={{ gap: 6 }}
                  title="Tauler de missions de la wiki, en una finestra nova">
                  <MapIcon size={12} /> Obrir el tauler de missions
                </Button>
              </div>
            </details>
          </div>
        </Popover>
      )}
    </div>
  );
}

/**
 * Partida: desat automàtic, fitxer .json i servidor en un sol lloc. Abans eren quatre
 * controls repartits (Guardar i Cargar al peu del lateral, ☁ a sota i el xip ⟳ a dalt).
 * L'etiqueta del botó és l'estat del desat, que es refresca sola perquè «fa 2 min» no es
 * quedi congelat entre desats.
 */
function GameMenu({ open, onToggle, onClose, hasMap, autosaveEnabled, autosaveAt, autosaveFailing, onToggleAutosave, onSaveNow, onExport, onImport, onOpenServer }: {
  open: boolean; onToggle: () => void; onClose: () => void; hasMap: boolean;
} & Pick<Props, 'autosaveEnabled' | 'autosaveAt' | 'autosaveFailing' | 'onToggleAutosave' | 'onSaveNow' | 'onExport' | 'onImport' | 'onOpenServer'>) {
  const compact = useCompact();
  const [, tick] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => tick(n => n + 1), 15_000);
    return () => clearInterval(iv);
  }, []);

  // Quan el desat falla, el botó ho ha de dir: l'única pista que hi havia era que l'etiqueta
  // deixava d'avançar, i te n'assabentaves en perdre la partida.
  const failing = hasMap && autosaveEnabled && autosaveFailing;
  // Mida estable: el botó sempre diu «Partida»; l'estat el diu la icona (✓ desat, ⚠ error, disquet
  // si encara no s'ha desat o és apagat + punt d'avís) i el temps («fa 2 min») va al tooltip.
  const title = !hasMap ? 'Obrir o importar una partida'
    : failing ? 'El desat automàtic NO pot escriure (espai del navegador ple o finestra privada). Exporta la partida a un fitxer per no perdre-la.'
      : !autosaveEnabled ? 'Desat automàtic apagat: si tanques o refresques, perdràs la partida'
        : autosaveAt ? `Desat ${agoLabel(autosaveAt)} · desat automàtic actiu (cada 30 s i en amagar la pestanya)`
          : 'Desant… · desat automàtic actiu (cada 30 s i en amagar la pestanya)';
  return (
    <div style={{ position: 'relative' }}>
      <BarButton active={open} onClick={onToggle} title={title}>
        {failing ? <AlertTriangle size={14} color={C.enemy} />
          : hasMap && autosaveEnabled && autosaveAt ? <CheckIcon size={14} color={C.hpHigh} /> : <SaveIcon size={14} />}
        <Label>Partida</Label>
        <StateDot color={hasMap && !autosaveEnabled ? C.warn : null} />
        <Label><ChevronDown size={12} color={C.dim} /></Label>
      </BarButton>
      {open && (
        <Popover onClose={onClose} width={300}>
          {hasMap && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: compact ? '4px 6px 6px 10px' : '8px 10px 10px' }}>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: compact ? 1 : 3 }}>
                  <span style={{ fontSize: FS.md, fontWeight: 700, color: C.bright }}>Desat automàtic</span>
                  <span title={title} style={{ fontSize: FS.xs, color: failing ? C.enemy : C.dim, lineHeight: 1.45 }}>
                    {failing ? 'No pot escriure' : !autosaveEnabled ? 'Apagat' : autosaveAt ? `Últim: ${agoLabel(autosaveAt)}` : 'Encara no s\'ha desat'}
                  </span>
                </div>
                {/* Al mòbil «Desar ara» és un botó a la mateixa fila (una fila menys). */}
                {compact && autosaveEnabled && (
                  <IconButton size={36} onClick={() => { onSaveNow(); onClose(); }} aria-label="Desar ara" title="Desar ara">
                    <SaveIcon size={15} />
                  </IconButton>
                )}
                <Switch on={autosaveEnabled} onChange={onToggleAutosave} label="Desat automàtic" />
              </div>
              {!compact && autosaveEnabled && (
                <MenuItem icon={<SaveIcon size={14} />} label="Desar ara" onClick={() => { onSaveNow(); onClose(); }} />
              )}
              <MenuDivider />
            </>
          )}
          {/* Al mòbil «Importar» no cap a la barra (a 360–375 px el ☰ quedava fora de la pantalla): és aquí. */}
          {compact && (
            <MenuItem icon={<Upload size={14} />} label="Importar…" title="Obrir un mapa, una partida o una aventura"
              onClick={() => { onClose(); onImport(); }} />
          )}
          <MenuItem icon={<Download size={14} />} label="Exportar a un fitxer" hint=".json" disabled={!hasMap}
            title={hasMap ? 'Descarrega la partida per guardar-la fora del navegador' : 'Carrega un mapa per poder exportar la partida'}
            onClick={() => { onExport(); onClose(); }} />
          {onOpenServer && (
            <>
              <MenuDivider />
              <MenuItem icon={<Cloud size={14} />} label="Partides al servidor…" onClick={() => { onOpenServer(); onClose(); }} />
            </>
          )}
        </Popover>
      )}
    </div>
  );
}

/**
 * Secció «Vista» del menú principal (només a la pantalla del DM): graella, figuretes, opacitat
 * del mapa i ressaltar enemics. Abans era un menú propi a la barra. Les explicacions van als
 * `title` (tooltip), no com a paràgrafs.
 */
function ViewSection({ bgOpacity, onBgOpacityChange, gridVisible, onToggleGrid, enemyHighlight, highlightLocked, onToggleEnemyHighlight, onToggleHighlightLocked }:
  Pick<Props, 'bgOpacity' | 'onBgOpacityChange' | 'gridVisible' | 'onToggleGrid' | 'enemyHighlight' | 'highlightLocked' | 'onToggleEnemyHighlight' | 'onToggleHighlightLocked'>) {
  const compact = useCompact();
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, padding: compact ? '3px 10px' : '6px 10px' };
  const name: React.CSSProperties = { flex: 1, fontSize: FS.md, fontWeight: 600, color: C.text };
  return (
    <>
      {!compact && <SectionLabel>Vista</SectionLabel>}
      <div style={row} title="Graella a les pantalles dels jugadors. Tu la veus quan mous tokens o mesures.">
        <GridIcon size={14} color={C.dim} /><span style={name}>Graella</span>
        <Switch on={gridVisible} onChange={onToggleGrid} label="Graella visible" />
      </div>
      {compact ? (
        // Al mòbil, en una sola fila: el mapa de sota es continua veient mentre es llisca.
        <div style={row} title="Només a la teva pantalla">
          <label htmlFor="dm-bg-opacity" style={{ fontSize: FS.md, fontWeight: 600, color: C.text }}>Opacitat</label>
          <input id="dm-bg-opacity" type="range" min={0.1} max={1} step={0.05} value={bgOpacity}
            onChange={e => onBgOpacityChange(parseFloat(e.target.value))} style={{ flex: 1, minWidth: 0, height: 32 }} />
          <span style={{ width: 36, textAlign: 'right', fontSize: FS.sm, color: C.dim, fontVariantNumeric: 'tabular-nums' }}>{Math.round(bgOpacity * 100)}%</span>
        </div>
      ) : (
      <div style={{ ...row, flexDirection: 'column', alignItems: 'stretch', gap: 4 }} title="Només a la teva pantalla: els jugadors veuen el mapa sempre opac.">
        <label htmlFor="dm-bg-opacity" style={{ display: 'flex', justifyContent: 'space-between', fontSize: FS.md, fontWeight: 600, color: C.text }}>
          Opacitat del mapa
          <span style={{ color: C.dim, fontVariantNumeric: 'tabular-nums' }}>{Math.round(bgOpacity * 100)}%</span>
        </label>
        <input id="dm-bg-opacity" type="range" min={0.1} max={1} step={0.05} value={bgOpacity}
          onChange={e => onBgOpacityChange(parseFloat(e.target.value))} style={{ width: '100%' }} />
      </div>
      )}
      <div style={row} title={highlightLocked ? 'Fixat: es queda encès fins que el tornis a prémer.' : 'Dura 3,5 s. Amb el cadenat es queda fix.'}>
        <span style={name}>Ressaltar enemics</span>
        <Button active={enemyHighlight} color={C.enemyHL} onClick={onToggleEnemyHighlight} style={{ gap: 6, height: 28, width: 40, padding: 0 }}
          aria-label="Ressaltar enemics" aria-pressed={enemyHighlight}>
          <TargetIcon size={12} />
        </Button>
        <Button active={highlightLocked} color={C.enemyHL} onClick={onToggleHighlightLocked}
          aria-label="Fixar el ressaltat" style={{ width: 40, height: 28, padding: 0 }}>
          {highlightLocked ? <LockIcon size={12} /> : <UnlockIcon size={12} />}
        </Button>
      </div>
    </>
  );
}

/** Pista de tecla d'una fila de menú; `kbd-hint` l'amaga al dit (sense teclat no serveix). */
const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="kbd-hint" style={{ fontFamily: 'inherit', border: `1px solid ${C.border}`, borderRadius: RADIUS.sm, padding: '1px 5px' }}>{children}</kbd>
);

const SectionLabel = ({ children }: { children: React.ReactNode }) => (
  <div style={{ padding: '8px 10px 2px', fontSize: FS.xs, fontWeight: 700, color: C.dim, textTransform: 'uppercase', letterSpacing: 0.4 }}>{children}</div>
);

/**
 * Menú principal (☰): Vista, App i Ajuda en un sol nivell. Substitueix els menús «Vista» i ⋯.
 * El canvi d'app (Clàssica · Píxel) és una preferència, no una decisió de cada moment.
 */
function MainMenu({ open, onToggle, onClose, hasMap, onShowShortcuts, onShowPalette, onHideBar, pixel, onSetPixel, view }: {
  open: boolean; onToggle: () => void; onClose: () => void; hasMap: boolean; onShowShortcuts: () => void; onShowPalette: () => void;
  /** Mòbil: amaga la barra de dalt (més mapa); torna amb la pestanya de dalt. */
  onHideBar: () => void;
  pixel: boolean; onSetPixel: (v: boolean) => void; view: Parameters<typeof ViewSection>[0];
}) {
  const compact = useCompact();
  // Al mòbil no hi ha Ctrl+K: «Cercar» és la primera fila del menú (és la porta a totes les ordres).
  const search = (
    <MenuItem icon={<SearchIcon size={14} />} label={compact ? 'Cercar una ordre o criatura' : 'Cercar ordres'}
      hint={<Kbd>Ctrl+K</Kbd>} onClick={() => { onShowPalette(); onClose(); }} />
  );
  return (
    <div style={{ position: 'relative' }}>
      <BarButton active={open} onClick={onToggle} ariaLabel="Menú principal" title="Menú principal: vista, app, dreceres">
        <MenuIcon size={16} />
      </BarButton>
      {open && (
        <Popover onClose={onClose} width={300}>
          {compact && <>
            {search}
            {hasMap && <MenuItem icon={<Maximize2 size={14} />} label="Més mapa (amagar la barra)" title="També lliscant la barra cap amunt"
              onClick={() => { onClose(); onHideBar(); }} />}
            <MenuDivider />
          </>}
          {hasMap && <><ViewSection {...view} /><MenuDivider /></>}
          <div style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ flex: 1, fontSize: FS.md, fontWeight: 600, color: C.text }}>App{compact && <span style={{ marginLeft: 6, fontSize: FS.xs, fontWeight: 500, color: C.dim }}>{APP_VERSION}</span>}</span>
            <AppSwitch pixel={pixel} onChange={onSetPixel} />
          </div>
          <MenuDivider />
          {!compact && search}
          {/* Les dreceres són de teclat: al mòbil no hi són. */}
          {!compact && (
            <MenuItem icon={<Keyboard size={14} />} label="Dreceres de teclat" hint={<Kbd>?</Kbd>}
              onClick={() => { onShowShortcuts(); onClose(); }} />
          )}
          <Link href="/admin" target="_blank" className="dm-menu-item" onClick={onClose}
            style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '8px 10px', borderRadius: RADIUS.md, fontSize: FS.md, fontWeight: 600, color: C.text, textDecoration: 'none' }}>
            <span style={{ display: 'flex', color: C.dim }}><DashboardIcon size={14} /></span>
            <span style={{ flex: 1 }}>Back office</span>
            <ExternalLink size={12} color={C.dim} />
          </Link>
          {!compact && <>
            <MenuDivider />
            <span style={{ padding: '4px 10px 6px', fontSize: FS.xs, color: C.dim }}>RPG Map Viewer · {APP_VERSION}</span>
          </>}
        </Popover>
      )}
    </div>
  );
}

/**
 * Preparar · Jugar. Cada mode només ensenya les seves eines i pestanyes (veure `lib/dm-mode`).
 * No canvia res del que veuen els jugadors.
 */
function ModeSwitch({ mode, onChange }: { mode: DMMode; onChange: (m: DMMode) => void }) {
  const compact = useCompact();
  const opts: [DMMode, string, React.ReactNode, string][] = [
    ['preparar', 'Preparar', <HammerIcon key="p" size={13} />, 'Construir el mapa: parets, portes, llums, graella i capes'],
    ['jugar', 'Jugar', <SwordsIcon key="j" size={13} />, 'A la taula: regla, dibuix, màgies i torns'],
  ];
  return (
    <div role="radiogroup" aria-label="Mode" className="ui-seg" style={{ display: 'flex', gap: 2, padding: 2, borderRadius: RADIUS.md + 2, background: C.bg, border: `1px solid ${C.border}`, flexShrink: 0 }}>
      {opts.map(([m, label, icon, title]) => {
        const on = mode === m;
        return (
          <button key={m} role="radio" aria-checked={on} onClick={() => onChange(m)} title={title} aria-label={label}
            style={{
              height: compact ? 34 : 26, minWidth: compact ? 38 : undefined, justifyContent: 'center', display: 'flex', alignItems: 'center', gap: 6, padding: compact ? '0 9px' : '0 12px', border: 'none', borderRadius: RADIUS.md,
              background: on ? tint(C.accent, 0.16) : 'transparent', color: on ? C.accent : C.dim,
              fontSize: FS.sm, fontWeight: 700, cursor: 'pointer', transition: 'background .15s, color .15s',
            }}>
            {icon} <Label>{label}</Label>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Canvi d'«app»: Clàssica (mapes d'imatge, tokens rodons) o Píxel (sprites del paquet Oryx,
 * mapes de caselles). Les dues comparteixen la partida: és com es pinta i quines eines hi ha.
 */
function AppSwitch({ pixel, onChange }: { pixel: boolean; onChange: (v: boolean) => void }) {
  const opts: [boolean, string, string][] = [
    [false, 'Clàssica', 'Mapes d\'imatge i tokens rodons'],
    [true, 'Píxel', 'Sprites de pixel art i mapes de caselles (també a les pantalles de jugador)'],
  ];
  return (
    <div role="radiogroup" aria-label="App" className="ui-seg" style={{ display: 'flex', gap: 2, padding: 2, borderRadius: RADIUS.md + 2, background: C.bg, border: `1px solid ${C.border}`, flexShrink: 0 }}>
      {opts.map(([v, label, title]) => {
        const on = pixel === v;
        return (
          <button key={label} role="radio" aria-checked={on} onClick={() => onChange(v)} title={title}
            style={{
              height: 26, display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', border: 'none', borderRadius: RADIUS.md,
              background: on ? tint(C.accent, 0.16) : 'transparent', color: on ? C.accent : C.dim,
              fontSize: FS.sm, fontWeight: 700, cursor: 'pointer', transition: 'background .15s, color .15s',
            }}>
            {label}
          </button>
        );
      })}
    </div>
  );
}

// ── La barra ─────────────────────────────────────────────────────────────────

/**
 * Barra superior del DM: l'únic lloc amb controls fora del mapa i del lateral. Porta
 * l'interruptor Preparar · Jugar (veure `lib/dm-mode`). Hi han anat a
 * parar la barreta de l'Expositor i el Revelador (ara «Mostrar als jugadors»), els xips de
 * dalt al centre (pantalles, desat, ressaltar, dreceres) i tot el peu del lateral (Modo
 * Jugador, Guardar/Cargar, servidor, Back Office, zoom i opacitat). El zoom ara és a la
 * cantonada del mapa (`CanvasHUD`).
 */
export function TopBar(p: Props) {
  const [menu, setMenu] = useState<MenuId | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const toggle = (id: MenuId) => () => setMenu(m => (m === id ? null : id));
  const hasMap = p.mapName !== null;
  // Només icones al mòbil (sense el bloc del nom: el lateral és un calaix). El canvi d'app és sempre al menú ⋯.
  const compact = useCompactLayout();
  // Mòbil: la barra es pot amagar (lliscant-la cap amunt o des del ☰) per tenir tot el mapa;
  // torna amb la pestanya de dalt (tocant-la o lliscant cap avall). No es recorda.
  const [barHidden, setBarHidden] = useState(false);
  const hidden = compact && barHidden && hasMap;
  const hideBar = useCallback(() => { setMenu(null); setBarHidden(true); }, []);
  const barSwipe = useRef<{ y: number; x: number } | null>(null);

  if (hidden) {
    return (
      <button type="button" aria-label="Mostrar la barra de dalt" title="Mostrar la barra"
        onClick={() => setBarHidden(false)}
        onTouchStart={e => { barSwipe.current = { y: e.touches[0].clientY, x: e.touches[0].clientX }; }}
        onTouchMove={e => { const s = barSwipe.current; if (s && e.touches[0].clientY - s.y > 20) { barSwipe.current = null; setBarHidden(false); } }}
        style={{
          position: 'fixed', top: 0, left: '50%', transform: 'translateX(-50%)', zIndex: 30,
          width: 72, height: 'calc(22px + env(safe-area-inset-top))', paddingTop: 'env(safe-area-inset-top)',
          display: 'grid', placeItems: 'center', border: `1px solid ${C.border}`, borderTop: 'none',
          borderRadius: `0 0 ${RADIUS.lg}px ${RADIUS.lg}px`, background: tint(C.panel, 0.92), color: C.dim, cursor: 'pointer', touchAction: 'none',
        }}>
        <ChevronDown size={14} />
      </button>
    );
  }

  return (
    <CompactContext.Provider value={compact}>
    <header
      // Lliscar la barra cap amunt l'amaga (només al mòbil i amb mapa: sense mapa no hi ha res a guanyar).
      onTouchStart={compact && hasMap ? e => { barSwipe.current = { y: e.touches[0].clientY, x: e.touches[0].clientX }; } : undefined}
      onTouchMove={compact && hasMap ? e => {
        const s = barSwipe.current; if (!s || menu) return;
        const dy = e.touches[0].clientY - s.y, dx = e.touches[0].clientX - s.x;
        if (dy < -18 && Math.abs(dy) > Math.abs(dx) * 1.5) { barSwipe.current = null; hideBar(); }
      } : undefined}
      style={{
      position: 'relative', zIndex: 1, height: TOP_BAR_H, flexShrink: 0, display: 'flex', alignItems: 'center', gap: compact ? 3 : 8,
      padding: compact ? '0 max(6px, env(safe-area-inset-right)) 0 max(6px, env(safe-area-inset-left))' : '0 12px',
      background: C.panel, borderBottom: `1px solid ${C.border}`,
    }}>
      {compact ? (
        <IconButton variant="ghost" size={36} onClick={p.onToggleSidebar} aria-pressed={p.sidebarOpen}
          aria-label={p.sidebarOpen ? 'Amagar el panell lateral' : 'Mostrar el panell lateral'}
          title={p.sidebarOpen ? 'Amagar el panell lateral' : 'Jugadors, enemics i biblioteca'}
          style={{ color: p.sidebarOpen ? C.accent : C.text, flexShrink: 0 }}>
          <PanelLeftIcon size={17} />
        </IconButton>
      ) : (
      <div style={{ width: IDENTITY_W, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
        <DieIcon size={20} color={C.accent} />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', lineHeight: 1.2 }}>
          {/* El nom del mapa és un títol: tipografia de títols (EB Garamond, `FONT_SERIF`). */}
          <span title={p.mapName ?? undefined}
            style={{ fontFamily: FONT_SERIF, fontSize: 17, fontWeight: 600, color: C.bright, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {p.mapName ? prettyName(p.mapName) : p.pixel ? 'RPG Map Viewer · Píxel' : 'RPG Map Viewer'}
          </span>
          <span style={{ fontSize: FS.xs, color: C.dim }}>
            {!p.mapName ? 'Cap mapa obert' : p.mapName === TILEMAP_NAME ? 'Mapa de caselles' : isVideoName(p.mapName) ? 'Mapa de vídeo' : 'Mapa d\'imatge'}
          </span>
        </div>
        <IconButton variant="ghost" size={28} onClick={p.onToggleSidebar} aria-pressed={p.sidebarOpen}
          aria-label={p.sidebarOpen ? 'Amagar el panell lateral' : 'Mostrar el panell lateral'}
          title={p.sidebarOpen ? 'Amagar el panell lateral (més espai per al mapa)' : 'Mostrar el panell lateral'}
          style={{ color: p.sidebarOpen ? C.dim : C.text }}>
          <PanelLeftIcon size={15} />
        </IconButton>
      </div>
      )}

      {/* Al mòbil sense mapa, el mode i el desfer no fan res: la benvinguda té tot l'espai. */}
      {(hasMap || !compact) && <ModeSwitch mode={p.mode} onChange={p.onModeChange} />}

      <div style={{ flex: 1, minWidth: 0 }} />

      <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 3 : 6, flexShrink: 0 }}>
        {/* Un sol desfer per a tot (veure `lib/undo.ts`), i diu què desfarà. El refer és només
            una icona al costat: s'hi recorre menys i no ha de fer créixer la barra. */}
        {(hasMap || !compact) && <>
        <Button size="md" onClick={p.onUndo} disabled={!p.undoLabel}
          title={p.undoLabel ? `Desfer: ${p.undoLabel} (Ctrl+Z)` : 'No hi ha res a desfer'}
          aria-label="Desfer"
          style={{ height: compact ? 36 : 32, gap: 7, ...(compact ? { padding: '0 9px' } : {}) }}>
          <RotateCcw size={14} />
          <Label>Desfer</Label>
        </Button>
        <Button size="md" onClick={p.onRedo} disabled={!p.redoLabel}
          title={p.redoLabel ? `Refer: ${p.redoLabel} (Ctrl+Maj+Z)` : 'No hi ha res a refer'}
          aria-label="Refer"
          style={{ height: compact ? 36 : 32, width: compact ? 36 : 32, padding: 0, justifyContent: 'center' }}>
          <RedoIcon size={14} />
        </Button>
        </>}
        {/* Importar: un sol botó per a tot (mapa, partida, Tiled, Universal VTT, mòdul). Al mòbil
            és dins de Partida: amb ell la barra no hi cabia en un telèfon de 360–375 px. */}
        {!compact && (
          <BarButton onClick={p.onImport} ariaLabel="Importar"
            title="Obrir un mapa, una partida o una aventura">
            <Upload size={14} />
            <Label>Importar</Label>
          </BarButton>
        )}
        <ScreensMenu open={menu === 'screens'} onToggle={toggle('screens')} onClose={close}
          playerScreens={p.playerScreens} camAr={p.camAr} onOpenPlayer={p.onOpenPlayer} onOpenBoard={p.onOpenBoard}
          phosphor={p.phosphor} onTogglePhosphor={p.onTogglePhosphor}
          board={p.board} onToggleBoard={p.onToggleBoard} onBoardWidth={p.onBoardWidth}
          onCenterBoard={p.onCenterBoard} onToggleFollow={p.onToggleFollow} onCenterParty={p.onCenterParty}
          onOpenTable={p.onOpenTable} />
        <GameMenu open={menu === 'game'} onToggle={toggle('game')} onClose={close} hasMap={hasMap}
          autosaveEnabled={p.autosaveEnabled} autosaveAt={p.autosaveAt} autosaveFailing={p.autosaveFailing}
          onToggleAutosave={p.onToggleAutosave} onSaveNow={p.onSaveNow}
          onExport={p.onExport} onImport={p.onImport} onOpenServer={p.onOpenServer} />
        <MainMenu open={menu === 'more'} onToggle={toggle('more')} onClose={close} hasMap={hasMap}
          onShowShortcuts={p.onShowShortcuts} onShowPalette={p.onShowPalette} onHideBar={hideBar} pixel={p.pixel} onSetPixel={p.onSetPixel}
          view={{ bgOpacity: p.bgOpacity, onBgOpacityChange: p.onBgOpacityChange, gridVisible: p.gridVisible, onToggleGrid: p.onToggleGrid,
            enemyHighlight: p.enemyHighlight, highlightLocked: p.highlightLocked, onToggleEnemyHighlight: p.onToggleEnemyHighlight,
            onToggleHighlightLocked: p.onToggleHighlightLocked }} />
      </div>
    </header>
    </CompactContext.Provider>
  );
}
