'use client';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { CONDITIONS_BY_ID, SPELL_BY_TYPE, C, FS, RADIUS, BC_CHANNEL, WAND_CURSOR, AREA_SPELL_DATA, spellRangeFt, tint, SHADOW, DEFAULT_PARTY, PARTY_PALETTE } from '@/constants';
import { Button } from '@/components/ui/Button';
import { modeForTool, type DMMode } from '@/lib/dm-mode';
import { peekUndo } from '@/lib/undo';
import { tokenMenuFor } from '@/lib/token-menu';
import { DamagePopup, partsText } from '@/components/dm/DamagePopup';
import { SpellEffectPopup, type SpellGuide, type SpellTarget } from '@/components/dm/SpellEffectPopup';
import { spellTargets, SPELL_EFFECTS } from '@/lib/rules/spell-effects';
import { powerDef, powerName, REST_SPENT, spentKey, type MonsterPower } from '@/lib/monster-powers';
import { spellImpactS } from '@/lib/render/spells';
import { tickTurnStart, onDamaged, type TimedEffect } from '@/lib/rules/timed-effects';
import { weaponHint } from '@/lib/three/attackFx';
import { gridOf } from '@/lib/rules/cells';
import { mapToClient } from '@/lib/screen';
import { tokenSlots } from '@/lib/render/token-geom';
import type {
  PosMap, Player, Spell, PaintedZone,
  ConditionsMap, DefeatedMap, TokenSizeMap, DrawTool,
  ContextMenuState, SceneConfigMenuState, SpellMenuState, ShapeMenuState, Point,
  LibEnemy, Wall, Room, Door, LightSource, TurnState, Notice, Notify, CombatLogEntry,
} from '@/types';
import { clearExploredAt } from '@/lib/render/darkrooms';
import { useDMRefs } from '@/hooks/useDMRefs';
import { useCinematic } from '@/hooks/useCinematic';
import { useDMActions } from '@/hooks/useDMActions';
import { useTurnSystem } from '@/hooks/useTurnSystem';
import { useForcedMove } from '@/hooks/useForcedMove';
import { useRafLoop } from '@/hooks/useRafLoop';
import { useMouseHandlers } from '@/hooks/useMouseHandlers';
import { useWheelZoom } from '@/hooks/useWheelZoom';
import { useMayaNav3D } from '@/hooks/useMayaNav3D';
import { useKeyboardHandlers } from '@/hooks/useKeyboardHandlers';
import { createSyncSocket } from '@/lib/ws';
import { TILE, usedBounds } from '@/lib/tilemap/model';
import { camToView } from '@/lib/camera';
import { setForcedPreview } from '@/lib/render/forced';
import { naturalInvisible, sightAdv } from '@/lib/rules/invisibility';
import { IMPORT_ACCEPT, IMPORT_FORMATS, jsonKind, kindByName } from '@/lib/import/detect';
import { uvttToSession } from '@/lib/import/uvtt';
import { importModules } from '@/lib/modules';
import { RoomsPanel } from '@/components/dm/RoomsPanel';
import { PlayersPanel } from '@/components/dm/PlayersPanel';
import { FloatingToolbar } from '@/components/dm/FloatingToolbar';
import { EnemyLibraryPanel, CREATURE_MIME, creatureDrag } from '@/components/dm/EnemyLibraryPanel';
import { LibraryAddedChip, type LastAdded } from '@/components/dm/LibraryAddedChip';
import { CanvasHUD } from '@/components/dm/CanvasHUD';
import { NoticeStack } from '@/components/ui/NoticeStack';
import { SpellMenuOverlay } from '@/components/dm/SpellMenuOverlay';
import { ShapeMenuOverlay } from '@/components/dm/ShapeMenuOverlay';
import { ContextMenuOverlay, type MenuPos } from '@/components/dm/ContextMenuOverlay';
import { CinematicPanel } from '@/components/dm/CinematicPanel';
import { ServerSessionsPanel } from '@/components/dm/ServerSessionsPanel';
import { TopBar } from '@/components/dm/TopBar';
import { ShowPanelHeader, type ShowTab } from '@/components/dm/ShowPanelHeader';
import { ScenePanel } from '@/components/dm/ScenePanel';
import { useSceneShow } from '@/hooks/useSceneShow';
import { DialogPanel, EMPTY_DRAFT, type DialogDraft } from '@/components/dm/DialogPanel';
import { DialogControls } from '@/components/dm/DialogControls';
import { useDialog } from '@/hooks/useDialog';
import { SceneEnemiesPanel } from '@/components/dm/SceneEnemiesPanel';
import { ShortcutsHelp } from '@/components/dm/ShortcutsHelp';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { api, isApiConfigured } from '@/lib/api';
import { activeKeys } from '@/lib/turn';
import { useAutosave } from '@/hooks/useAutosave';
import { useStoredFlag, useStoredString } from '@/hooks/useStoredFlag';
import { useBoardFollow } from '@/hooks/useBoardFollow';
import type { BoardView, AppStyle } from '@/types';
import { check3D, landsIn3D, models3DFound, view3d } from '@/lib/three/bridge';
import { assetUrl, loadCatalog, mapById } from '@/lib/three/catalog';
import { wake } from '@/lib/render/wake';
import type { PhysPending } from '@/lib/board';
import { PhysPendingPanel } from '@/components/dm/PhysPendingPanel';
import { clearAutosave, readAutosave, readAutosaveMeta, type AutosaveMeta } from '@/lib/autosave';
import { useTileMap, type TileMenuState, type TileMenuAction } from '@/hooks/useTileMap';
import { TilePalette } from '@/components/dm/TilePalette';
import { TileLayerMenu } from '@/components/dm/TileLayerMenu';
import { PixelMapPanel } from '@/components/dm/PixelMapPanel';
import { useSpritePack } from '@/hooks/useSpritePack';
import { ensurePack } from '@/lib/sprites/pack';
import { useCompactLayout } from '@/hooks/useCompact';
import { useSwipe, useSwipeDismiss } from '@/hooks/useSwipe';
import { useCanvasPointer } from '@/hooks/useCanvasPointer';
import { relayBoards, openBoard } from '@/lib/relay';
import { addEnemyNumbered } from '@/lib/enemy-naming';
import type { TileBrush } from '@/lib/tilemap/editor';
import { WelcomeScreen } from '@/components/dm/WelcomeScreen';
import { FirstSteps } from '@/components/dm/FirstSteps';
import type { SpellKind } from '@/components/dm/FloatingToolbar';
import { CommandPalette, type Command } from '@/components/dm/CommandPalette';
import { ENEMY_TEMPLATES } from '@/lib/bestiary';
import { LiveIndicator, type LiveItem } from '@/components/dm/LiveIndicator';
import { useCharacters } from '@/hooks/useCharacters';
import { XpAwardDialog, type XpAward } from '@/components/dm/XpAwardDialog';
import { GroupNamePopup } from '@/components/dm/GroupNamePopup';
import { SheetPanel } from '@/components/dm/SheetPanel';
import { buildSheetShow, characterFor, lookOf, partyFromCharacters, adjustAmmo, STATS_PART, sheetOf, abilityMod, sheetSave, spellcastingOf, darkvisionForRace } from '@/lib/characters';
import { enemyDefenses, damageLabel } from '@/lib/rules/damage';
import { monsterForEnemy, rememberDbEnemies } from '@/lib/db-enemies';
import { monsterSave } from '@/lib/monsters';
import { creatureStats } from '@/lib/bestiary';
import { RightRail } from '@/components/dm/RightRail';
import { CombatDock } from '@/components/dm/CombatDock';
import { CombatColumn } from '@/components/dm/CombatColumn';
import { StoryPanel, type StoryTab } from '@/components/dm/StoryPanel';
import type { CapsuleScene } from '@/lib/capsules';
import { useStory } from '@/hooks/useStory';
import { useJournalWatchers } from '@/hooks/useJournalWatchers';
import { useMusic } from '@/hooks/useMusic';
import { isDown, type DeathSaveAction } from '@/lib/rules/death-saves';
import { logJournal, setJournalRemoveHook, takeEntries, restoreEntries } from '@/lib/journal';

/** Amplada del panell «Mostrar als jugadors» (la mateixa per a les dues pestanyes: canviar
 *  de pestanya no ha de fer saltar el panell). */
const SHOW_PANEL_W = 560;
// Amplada del lateral: el bloc del nom del mapa de la barra superior hi queda alineat.
const SIDEBAR_W = 270;
/** Columna de combat de la dreta (escriptori). */
const COMBAT_W = 310;



export function DMView() {
  // ── State ────────────────────────────────────────────────────────────────
  const [bgLoaded, setBgLoaded] = useState(false);
  const [bgName, setBgName] = useState('');
  const [pos, setPos] = useState<PosMap>({});
  const [zoom, setZoom] = useState(1);
  const [players, setPlayers] = useState<Player[]>([]);
  const [conditions, setConditions] = useState<ConditionsMap>({});
  const [defeated, setDefeated] = useState<DefeatedMap>({});
  const [paintedZones, setPaintedZones] = useState<PaintedZone[]>([]);
  const [walls, setWalls] = useState<Wall[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [, setDoors] = useState<Door[]>([]);
  const [lights, setLights] = useState<LightSource[]>([]);
  // Pop-up de dany d'un atac (v5): s'obre en clicar l'objectiu mentre s'apunta un atac del menú.
  const [damagePrompt, setDamagePrompt] = useState<import('@/types').DamagePrompt | null>(null);
  // Pop-up d'un conjur llançat en combat (v5): afectats, dany/cura i estats proposats.
  const [spellPrompt, setSpellPrompt] = useState<{ type: string; points: import('@/types').Point[]; keys: string[]; caster?: string; outOfRange?: boolean; power?: import('@/types').CastPower; anchor: { l: number; r: number; t: number; b: number } } | null>(null);
  const [lightSelectedId, setLightSelectedId] = useState<string | null>(null);
  const [newLightRadiusFt, setNewLightRadiusFt] = useState(15);
  const [turn, setTurn] = useState<TurnState>({ active: false, order: [], turnIndex: 0, round: 1, activeRemainingFt: 0 });
  // Desat automàtic (P5): interruptor i metadades del desat que hi ha guardat, si n'hi ha.
  const [autosaveEnabled, setAutosaveEnabled] = useState(true);
  const [autosaveMeta, setAutosaveMeta] = useState<AutosaveMeta | null>(null);
  const [recovering, setRecovering] = useState(false);
  // Què desfaria el proper «Desfer» (Ctrl+Z) i què refaria el «Refer» (Ctrl+Maj+Z); null = res.
  const [undoNext, setUndoNext] = useState<{ undo: string | null; redo: string | null }>({ undo: null, redo: null });
  // Pantalles de jugador connectades (id → mida), reportades pel missatge VIEWPORT.
  const [playerScreens, setPlayerScreens] = useState<Record<string, { w: number; h: number; ts: number; tauler?: boolean }>>({});
  // Mode tauler de les figuretes físiques (`lib/board.ts`): amplada física del monitor (es
  // recorda al navegador), si està encès i on és el centre del tauler al mapa.
  const [boardCmStr, setBoardCmStr] = useStoredString('rpg_board_cm', '');
  const boardCm = Number(boardCmStr) || 0;
  // Encès i «Seguir el grup» es recorden al navegador (v5.56): qui juga amb figuretes ho vol sempre.
  const [boardOn, setBoardOn] = useStoredFlag('rpg_board_on', false);
  const [boardFollow, setBoardFollow] = useStoredFlag('rpg_board_follow', true);
  const [boardCenter, setBoardCenter] = useState<{ x: number; y: number } | null>(null);
  // Moviments de figuretes que el DM ha rebutjat i esperen decisió (silueta + panell).
  const [physPending, setPhysPendingState] = useState<Record<string, PhysPending>>({});
  // Format de l'enquadrament compartit (rDmCam, que es recalcula a cada frame): es mostreja
  // a baixa freqüència perquè el HUD no re-renderitzi a 60fps mentre el DM fa pan/zoom.
  const [camAr, setCamAr] = useState<number | null>(null);
  const [, setActiveDrag] = useState<string | number | null>(null);
  const [activeSpells, setActiveSpells] = useState<Spell[]>([]);
  const [tokenSizeOverride, setTokenSizeOverride] = useState<TokenSizeMap>({});
  const [gridVisible, setGridVisible] = useState(false);
  const [gridSize, setGridSize] = useState(70);
  const [gridSnap, setGridSnap] = useState(false);
  const [gridAutoSize, setGridAutoSize] = useState(false);
  const [gridLineWidth, setGridLineWidth] = useState(1.5);
  const [gridOriginX, setGridOriginX] = useState(0);
  const [gridOriginY, setGridOriginY] = useState(0);
  const [gridCalibrating, setGridCalibrating] = useState(false);
  const [drawToolState, setDrawToolState] = useState<DrawTool>('none');
  const [drawColor, setDrawColor] = useState<string>(C.enemy);
  const [drawSize, setDrawSize] = useState(6);
  // Pestanyes per funció: Escena (tot el que hi ha al mapa: jugadors i enemics de qualsevol
  // origen), Mapa (fons, capes, sales, llums) i Biblioteca (plantilles per afegir enemics).
  const [sidebarTab, setSidebarTab] = useState<'escena' | 'mapa' | 'biblioteca'>('escena');
  // Lateral plegable (botó a la barra superior): més mapa quan no cal la llista. Es recorda.
  const [sidebarOpen, setSidebarOpen] = useStoredFlag('rpg_sidebar_open', true);
  /** Primers passos (`FirstSteps`): un cop fets o tancats, no tornen a sortir. */
  const [firstStepsDone, setFirstStepsDone] = useStoredFlag('rpg_first_steps_done', false);
  const hasPlayerScreen = Object.values(playerScreens).some(sc => !sc.tauler);
  // Tots tres fets: es veuen marcats un moment i la targeta se'n va per sempre.
  useEffect(() => {
    if (firstStepsDone || !bgLoaded || !players.length || !hasPlayerScreen) return;
    const t = setTimeout(() => setFirstStepsDone(true), 2500);
    return () => clearTimeout(t);
  }, [firstStepsDone, bgLoaded, players.length, hasPlayerScreen, setFirstStepsDone]);
  // Mòbil (veure `useCompact`): el lateral és un calaix que comença tancat i no es recorda.
  const compact = useCompactLayout();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sideOpen = compact ? drawerOpen : sidebarOpen;
  // Mòbil: lliscar el calaix cap a l'esquerra el tanca; lliscar des de la vora esquerra l'obre.
  const drawerSwipe = useSwipeDismiss('left', () => setDrawerOpen(false), { enabled: compact && drawerOpen });
  const edgeSwipe = useSwipe('x', { onEnd: (d, v) => { if (d > 40 || (d > 16 && v > 0.4)) setDrawerOpen(true); } });
  const toggleSide = useCallback(() => { if (compact) setDrawerOpen(v => !v); else setSidebarOpen(!sidebarOpen); }, [compact, sidebarOpen, setSidebarOpen]);
  // Preparar (construir el mapa) o Jugar (a la taula): decideix quines eines i pestanyes
  // surten. El ref (`R.rDmMode`, més avall) és perquè el wrapper de setDrawTool i el render el
  // puguin consultar sense dependències.
  const [mode, setMode] = useState<DMMode>('jugar');
  // Arrossegar el mapa: Espai premut (cursor de mà oberta) i pan en curs (mà tancada).
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  /** Paleta d'ordres (Ctrl+K). */
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Mòbil: l'interruptor Pintar · Esborrar del terreny difícil (el dit no té botó dret).
  const [terrainErase, setTerrainErase] = useState(false);
  const [spellKind, setSpellKind] = useState<SpellKind>('auto');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); setPaletteOpen(v => !v); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Quina «app»: Clàssica o Píxel (sprites del paquet Oryx i mapes de caselles). Es recorda.
  // App Píxel per defecte (v5). Clau nova: qui tenia desada la Clàssica com a «per defecte» de
  // l'antiga (`rpg_pixel`) també passa a la Píxel; a partir d'aquí es recorda el que triï.
  const [pixel, setPixel] = useStoredFlag('rpg_pixel_v5', true);
  // App 3D (v5.60, `lib/three`): models animats. Es recorda a part; amaga Clàssica/Píxel mentre és activa.
  const [three, setThree] = useStoredFlag('rpg_3d_v1', false);
  const appStyle: AppStyle = three ? '3d' : pixel ? 'pixel' : 'classic';
  // Mode Fòsfor: les pantalles de jugador es veuen com una TV de tub antiga (menú Pantalles).
  const [phosphor, setPhosphor] = useStoredFlag('rpg_phosphor', false);
  const pack = useSpritePack();
  // Mapa de caselles obert (n'hi ha prou amb la mida per a la UI; el mapa viu a R.rTileMap).
  const [tileMapSize, setTileMapSize] = useState<{ cols: number; rows: number } | null>(null);
  // Fitxer arrossegant-se damunt del canvas (tota la pantalla accepta el mapa o la partida).
  const [fileOver, setFileOver] = useState(false);
  const fileDragDepth = React.useRef(0);
  const [libEnemies, setLibEnemies] = useState<LibEnemy[]>([]);
  const [selectedToken, setSelectedToken] = useState<string | number | null>(null);
  const [areaSelectMode, setAreaSelectMode] = useState(false);
  const [, setDmPrivateActive] = useState(false);
  const [ctrlPanActive, setCtrlPanActive] = useState(false);
  const [shiftPanActive, setShiftPanActive] = useState(false);
  const [canvasCursor, setCanvasCursor] = useState('default');
  const [enemyHighlight, setEnemyHighlight] = useState(false);
  const [highlightLocked, setHighlightLocked] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  // Menú del clic dret flotant (l'ha arrossegat el DM): on és i, en ref, si n'hi ha (per al ratolí).
  const [menuFloat, setMenuFloatState] = useState<MenuPos | null>(null);
  const menuFloatRef = useRef<MenuPos | null>(null);
  const setMenuFloat = useCallback((p: MenuPos | null) => { menuFloatRef.current = p; setMenuFloatState(p); }, []);
  // Des del mapa, un clic dret en buit tanca el menú… menys si és flotant: s'ha mogut per tenir-lo obert.
  const setContextMenuFromMap = useCallback((m: ContextMenuState | null) => {
    if (m === null && menuFloatRef.current) return;
    setContextMenu(m);
  }, []);
  /** Boss triat a la pestanya «Cinemàtica» (clau del token). */
  const [cinemaId, setCinemaId] = useState<string | null>(null);
  const [spellMenu, setSpellMenu] = useState<SpellMenuState | null>(null);
  const [shapeMenu, setShapeMenu] = useState<ShapeMenuState | null>(null);
  const [newPName, setNewPName] = useState('');
  const [newPColor, setNewPColor] = useState('#60a5fa');
  const [newPHpMax, setNewPHpMax] = useState(20);

  // ── Partides al servidor ────────────────────────────────────────────────────
  const [showServerSessions, setShowServerSessions] = useState(false);
  const serverSessionsEnabled = useMemo(() => isApiConfigured(), []);

  // ── Opacitat del fons (només DM) ─────────────────────────────────────────────
  const [bgOpacity, setBgOpacity] = useState(1);

  // ── Panell «Mostrar als jugadors»: Escena, Diàleg i Fitxa ──────────────────
  const [dialogOpen, setDialogOpen] = useState(false);
  // Pestanya «Fitxa» del panell Mostrar als jugadors: personatge triat, parts i quin es veu ara.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [cinemaOpen, setCinemaOpen] = useState(false);
  const [sheetSel, setSheetSel] = useState<string | null>(null);
  const [sheetParts, setSheetParts] = useState<string[]>([STATS_PART]);
  const [sheetShowId, setSheetShowId] = useState<string | null>(null);
  // Repartiment d'experiència pendent en acabar un combat.
  const [xpAward, setXpAward] = useState<XpAward | null>(null);
  const [xpBusy, setXpBusy] = useState(false);
  // Acaba el diàleg en curs (l'Escena el crida en mostrar-se).
  const dialogEndRef = React.useRef<() => void>(() => {});
  // Pestanya recordada del panell (cada una té el seu estat d'obert: scene.open, dialogOpen…).
  const [showTab, setShowTab] = useState<ShowTab>('escena');
  // Tanca el panell en passar a Preparar (`applyMode` es crea abans que el panell).
  const closeShowRef = React.useRef<() => void>(() => {});
  // Escena (imatge + subtítols, `useSceneShow`): el mateix reenviament en (re)connectar-se
  // una pantalla, i amagar-la quan es mostra una altra cosa. Via ref: els handlers que
  // les criden es creen abans que el hook.
  const sceneResendRef = React.useRef<() => void>(() => {});
  const sceneHideRef = React.useRef<() => void>(() => {});
  /** Tecla B: treu Escena, Diàleg i Fitxa de les pantalles de jugador (definit més avall). */
  const backToMapRef = React.useRef<() => void>(() => {});
  // ── Història: mòduls i diari (panell a la dreta del mapa, veure `StoryPanel`) ──
  const [storyOpen, setStoryOpen] = useState(false);
  // ── Panell d'accions de la dreta (v5.42): atacs, poders i conjurs del token del torn ──
  const [actionsOpen, setActionsOpen] = useState(false);
  // Alçada del moll de combat del mòbil (`CombatDock`): els avisos i els panells s'hi posen a sobre.
  const [dockH, setDockH] = useState(0);
  // Mòbil: l'última criatura afegida des de la Biblioteca (píndola «＋1 · Biblioteca», veure `LibraryAddedChip`).
  const [lastAdded, setLastAdded] = useState<LastAdded | null>(null);
  const clearLastAdded = useCallback(() => setLastAdded(null), []);
  /** Columna de combat de la dreta (escriptori): oberta per defecte, es recorda. */
  const [colOpen, setColOpen] = useStoredFlag('rpg_combat_col', true);
  /** Token triat a mà al panell (o des del menú d'un token); si no, el del torn o el seleccionat. */
  const [actionsPick, setActionsPick] = useState<string | null>(null);
  const [storyTab, setStoryTab] = useState<StoryTab>('modul');
  const [noteFocus, setNoteFocus] = useState(0);

  // ── Refs ──────────────────────────────────────────────────────────────────
  const R = useDMRefs();
  const modeRef = R.rDmMode;
  // Pinzell de l'eina Caselles (la paleta en mostra el triat; el ratolí llegeix el ref).
  const [tileBrush, setTileBrushState] = useState<TileBrush>(() => R.rTileBrush.current);
  const setTileBrush = useCallback((b: TileBrush) => { R.rTileBrush.current = b; setTileBrushState(b); }, [R]);

  // ── Cinematic ─────────────────────────────────────────────────────────────
  const { launchBossIntro, skipBossIntro } = useCinematic(R);

  // Opacitat del fons (només DM): actualitza estat + ref mirall que llegeix el tick.
  const onBgOpacityChange = useCallback((v: number) => {
    setBgOpacity(v);
    R.rBgDmOpacity.current = v;
  }, [R]);

  // ── Mode Preparar / Jugar ──────────────────────────────────────────────────
  // La pestanya del lateral segueix el mode: Mapa només existeix a Preparar (i s'hi obre en
  // entrar-hi); en tornar a Jugar, si s'hi era, es passa a Escena. El panell «Mostrar als
  // jugadors» és cosa de la partida: es tanca en anar a Preparar (el que es mostri, es manté).
  const applyMode = useCallback((m: DMMode) => {
    if (modeRef.current === m) return;
    modeRef.current = m; setMode(m);
    if (m === 'preparar') {
      setSidebarTab('mapa');
      closeShowRef.current();
    } else {
      setSidebarTab(t => (t === 'mapa' ? 'escena' : t));
    }
  }, [modeRef]);

  // Es omple quan hi ha `useDMActions` (més avall): `setDrawTool` el necessita abans.
  const redetectRef = useRef<() => void>(() => {});

  // ── setDrawTool wrapper (updates ref + state synchronously) ───────────────
  const setDrawTool = useCallback((fn: DrawTool | ((t: DrawTool) => DrawTool)) => {
    setDrawToolState(prev => {
      const next = typeof fn === 'function' ? fn(prev) : fn;
      R.rDrawTool.current = next;
      // Triar una eina de l'altre mode (tecla 5 jugant, 1 preparant…) hi canvia sol: així
      // les dreceres funcionen sempre i el mode no queda mai amb una eina que no hi és.
      const need = modeForTool(next);
      if (need) applyMode(need);
      if (prev === 'pointer' && next !== 'pointer') {
        R.rPointerPos.current = null; R.rMeasure.current = { a: null, b: null };
        // El punter i la regla desapareixen també de les pantalles dels jugadors, sigui quin
        // sigui el camí per on es deixa l'eina (botó, tecla o canvi de mode).
        R.bcRef.current?.postMessage({ type: 'POINTER', pos: null }); R.wsRef.current?.send(JSON.stringify({ type: 'POINTER', pos: null }));
        R.bcRef.current?.postMessage({ type: 'MEASURE', a: null, b: null }); R.wsRef.current?.send(JSON.stringify({ type: 'MEASURE', a: null, b: null }));
      }
      if (prev === 'wall' && next !== 'wall') {
        // Deixar l'eina acaba la cadena igual que Esc (la punta ja pot tancar un forat).
        const had = !!R.rWallPenLast.current || R.rWallChain.current.length > 0;
        R.rWallPenLast.current = null; R.rWallChain.current = []; R.rWallCursor.current = null; R.rHoveredRoomId.current = null;
        if (had) queueMicrotask(() => redetectRef.current());
      }
      if (prev === 'light' && next !== 'light') { R.rLightSelected.current = null; setLightSelectedId(null); R.rLightDrag.current = null; }
      if (next === 'shape') setCanvasCursor(WAND_CURSOR);
      else if (next === 'wall' || next === 'light' || next === 'tiles' || next === 'terrain') setCanvasCursor('crosshair');
      else if (next === 'none') setCanvasCursor('default');
      return next;
    });
  }, [R]); // eslint-disable-line react-hooks/exhaustive-deps

  // Canvi de mode des de l'interruptor de la barra: si l'eina activa no existeix al mode
  // nou, es torna a la selecció.
  const switchMode = useCallback((m: DMMode) => {
    applyMode(m);
    setDrawTool(t => { const owner = modeForTool(t); return owner && owner !== m ? 'none' : t; });
  }, [applyMode, setDrawTool]);

  // ── Desfer / refer únic ──────────────────────────────────────────────────────
  // Torna a mirar què desfaria i què refaria la pila (`lib/undo.ts`). Es crida cada cop que
  // la pila canvia (useDMActions ho avisa amb `onUndoChange`). L'etiqueta es calcula aquí i
  // no al render: llegir refs al render és l'error de lint `react-hooks/refs`.
  const refreshUndo = useCallback(() => {
    const u = peekUndo(R.rUndo.current, 'undo'), r = peekUndo(R.rUndo.current, 'redo');
    setUndoNext(p => (p.undo === (u?.label ?? null) && p.redo === (r?.label ?? null)) ? p : { undo: u?.label ?? null, redo: r?.label ?? null });
  }, [R]);

  // Els diàlegs desats es refresquen a la UI quan es carrega una partida (`useDialog` es
  // crea més avall: hi arriba per ref).
  const dialogsChangedRef = React.useRef<() => void>(() => {});

  // ── Avisos a la pantalla ───────────────────────────────────────────────────
  // Abans, tot el que fallava en carregar (fons il·legible, partida corrupta, desat
  // automàtic sense espai) només anava a la consola: des de fora es veia com "no passa res".
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeIdRef = useRef(0);
  const dismissNotice = useCallback((id: number) => {
    setNotices(ns => ns.filter(n => n.id !== id));
  }, []);
  const notify = useCallback<Notify>((text, kind = 'error') => {
    setNotices(ns => {
      // El mateix avís repetit (p. ex. dos fitxers dolents seguits) no ha d'apilar-se.
      const dedup = ns.filter(n => n.text !== text);
      return [...dedup.slice(-2), { id: ++noticeIdRef.current, kind, text }];
    });
  }, []);

  // Fitxes de la colla a la API (experiència, fitxa a les pantalles). Sense back office, 'off'.
  const chars = useCharacters(notify);

  // ── Setters object for useDMActions ────────────────────────────────────────
  const S = useMemo(() => ({
    onDialogsChange: () => dialogsChangedRef.current(),
    setBgLoaded, setBgName,
    setPos, setZoom, setPlayers, setConditions, setDefeated,
    setPaintedZones, onUndoChange: refreshUndo, setActiveSpells, setGridSize, setGridSnap,
    setGridLineWidth, setGridOriginX, setGridOriginY, setGridCalibrating, setTokenSizeOverride,
    setGridVisible, setGridAutoSize,
    setLibEnemies, setWalls, setRooms, setDoors, setLights, setTurn,
    notify,
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Actions ───────────────────────────────────────────────────────────────
  const {
    _broadcastState, _sendFullState, loadBg, loadDemo, snapAllTokens, sizeAllTokens,
    addPlayer, removePlayer, adjustPlayerHp, recordDeathSave, setPlayerHpMax, setPlayerSpeed, setPlayerCharacter, syncPlayersHpMax, setPlayerVision, setPlayerDarkvision, fillPlayersDarkvision, setPlayerCanMove, setPlayerLook, replaceBgImage, shiftWorld, extendLastUndo, renamePlayer, loadParty, clearDrawing,
    saveSession, serverSaveSession, serverLoadSession, addSpell,
    buildAutosaveRecord, applySessionState, _pushMapEdit,
    undo, redo, commitStroke, beginTokenDrag, beginMapGesture, beginTerrainGesture, beginZoneDrag, endUndoGesture,
    tokensCmd, _record, _recordTokens, setRoomRevealed,
    addPaintedZone, deletePaintedZone, deleteAreaSpell, clearPaintedZones, toggleCondition, openPlayerWindow,
    addLibEnemy, addDbEnemy, adjustLibEnemyHp, setLibEnemyProps,
    removeLibEnemy, toggleLibEnemyVisibility, setTokenSize,
    redetectRooms, setRoomDark, toggleRoomReveal, renameRoom, setRoomMusic, deleteRoom, finishWallChain,
    addDoor, removeDoor, toggleDoor, startDoorPlacement,
  } = useDMActions(R, S);
  // Música amb Spotify (v6.30): combat, sala del grup, mapa i moments (veure `hooks/useMusic.ts`).
  const music = useMusic({
    mapName: bgLoaded ? bgName : null, rooms, pos, players, defeated, tokenSize: tokenSizeOverride, combat: turn.active,
  });
  /** Per a la demo (es defineix més avall, quan ja hi ha les fitxes). */
  const addPartyRef = useRef<() => void>(() => {});
  useEffect(() => { redetectRef.current = redetectRooms; }, [redetectRooms]);


  // ── App Píxel ──────────────────────────────────────────────────────────────
  // Els fulls del paquet de sprites són a `public/sprites/`: cada pantalla els carrega sola.
  useEffect(() => { void ensurePack(); }, []);
  // Enemics de la BD: el seu bloc de 5e i defenses actualitzats per als tokens que ja són al mapa
  // (si el DM n'edita un al back office, el pop-up de dany ja ho té en compte). Sense API, res.
  useEffect(() => {
    if (!isApiConfigured()) return;
    api.enemies.list().then(rememberDbEnemies).catch(() => {});
  }, []);
  // L'estil viatja dins de cada STATE: canviar d'app ho canvia també a les pantalles de jugador.
  useEffect(() => {
    R.rAppStyle.current = three ? '3d' : pixel ? 'pixel' : 'classic';
    _broadcastState({});
    wake();
    // L'eina Caselles no existeix a l'app Clàssica.
    if ((!pixel || three) && R.rDrawTool.current === 'tiles') setDrawTool('none');
  }, [pixel, three, _broadcastState]); // eslint-disable-line react-hooks/exhaustive-deps

  // App 3D (v7.13): s'hi pot entrar sempre que hi hagi WebGL, sigui quin sigui el dispositiu. Els models i
  // les animacions es busquen a la carpeta d'assets; si no hi són, els tokens surten com a miniatures de
  // taula (base i figureta de l'app Píxel) i se n'avisa un cop. Sense WebGL, avís i tornada a Clàssica.
  const setAppStyle = useCallback((s: AppStyle) => {
    if (s !== '3d') { setThree(false); setPixel(s === 'pixel'); return; }
    void check3D().then(err => {
      if (err) { notify(err); setThree(false); setPixel(false); }
      else { setPixel(false); setThree(true); } // el 3D no arrossega res de l'app Píxel
    });
  }, [setThree, setPixel, notify]);
  useEffect(() => {
    if (!three) return;
    let live = true;
    void check3D().then(async err => {
      if (err) { notify(err); setThree(false); setPixel(false); return; }
      if (!(await models3DFound()) && live) notify('No s\'han trobat els models 3D en aquest ordinador: els tokens surten com a miniatures.', 'info');
    });
    return () => { live = false; };
  }, [three]); // eslint-disable-line react-hooks/exhaustive-deps
  // El 3D no arrossega res de l'app Píxel (els dos indicadors es guarden per separat).
  useEffect(() => { if (three && pixel) setPixel(false); }, [three, pixel, setPixel]);
  // En Preparar es treballa en 2D sobre la imatge del mapa; el 3D és la vista de Jugar.
  useEffect(() => { view3d.dmPrep = mode === 'preparar'; wake(); }, [mode]);

  // Mode Fòsfor: com l'estil, viatja dins de cada STATE (i del STRUCT, per a qui es connecta tard).
  useEffect(() => {
    R.rPhosphor.current = phosphor;
    _broadcastState({});
  }, [phosphor, _broadcastState]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mode tauler: com el Fòsfor, viatja dins de cada STATE i del STRUCT.
  const board = useMemo<BoardView | null>(
    () => (boardOn && boardCenter ? { on: true, widthCm: boardCm, cx: boardCenter.x, cy: boardCenter.y } : null),
    [boardOn, boardCenter, boardCm],
  );
  useEffect(() => {
    R.rBoard.current = board;
    _broadcastState({});
  }, [board, _broadcastState]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Centra el tauler on mira ara el DM (acció explícita: les figuretes s'han de recol·locar). */
  const centerBoardHere = useCallback(() => {
    const c = R.rDmCam.current;
    const ms = R.rMapSize.current;
    if (c) setBoardCenter({ x: c.cx, y: c.cy });
    else if (ms) setBoardCenter({ x: ms.width / 2, y: ms.height / 2 });
  }, [R]);
  const toggleBoard = useCallback((on: boolean) => {
    if (on && !boardCenter) centerBoardHere();
    setBoardOn(on);
  }, [boardCenter, centerBoardHere, setBoardOn]);
  // (Recordat com a encès d'una altra sessió, el centre encara no existeix: el posa `useBoardFollow`.)
  const { centerOnParty } = useBoardFollow(R, { follow: boardOn && boardFollow, needCenter: boardOn && !boardCenter, setCenter: setBoardCenter, centerHere: centerBoardHere });
  const centerBoardOnParty = useCallback(() => { if (!centerOnParty()) centerBoardHere(); }, [centerOnParty, centerBoardHere]);
  const setPhysPending = useCallback((fn: (p: Record<string, PhysPending>) => Record<string, PhysPending>) => {
    const next = fn(R.rPhysPending.current);
    R.rPhysPending.current = next;
    setPhysPendingState(next);
  }, [R]);
  // La pantalla de figures pinta «Torna-la aquí» als tokens amb un moviment rebutjat (`figBack`).
  useEffect(() => { _broadcastState({}); }, [physPending, _broadcastState]);

  // ── Mapa de caselles ───────────────────────────────────────────────────────
  const setTileGrid = useCallback((gs: number) => {
    R.rGridSize.current = gs; setGridSize(gs);
    R.rGridOriginX.current = 0; setGridOriginX(0);
    R.rGridOriginY.current = 0; setGridOriginY(0);
    R.rGridSnap.current = true; setGridSnap(true);
    // Un mapa de caselles sempre es juga amb graella: s'encén sola (abans només rebia la mida i
    // l'imant, i no es veia enlloc).
    R.rGridVisible.current = true; setGridVisible(true);
  }, [R]);
  // Criatures d'un .tmx → enemics de la biblioteca amb la seva figureta.
  const addCreatureTokens = useCallback((list: { name: string; x: number; y: number }[]) => {
    let ens = R.rLibEnemies.current;
    const np = { ...R.rPos.current };
    list.forEach((cr, i) => {
      const id = Date.now() + i;
      const name = cr.name.replace(/_/g, ' ').replace(/^\w/, ch => ch.toUpperCase());
      // Vida i XP del monstre de D&D amb què es juga aquesta figureta (`lib/bestiary.ts`).
      const st = creatureStats(cr.name);
      const hp = st?.hp ?? 10;
      ens = addEnemyNumbered(ens, { id, templateId: `oryx_${cr.name}`, name, color: C.enemy, hpMax: hp, hp, xp: st?.xp ?? 0, R: 22, visible: true, imageData: null, sprite: cr.name });
      np[`lib_${id}`] = { x: cr.x, y: cr.y };
    });
    R.rLibEnemies.current = ens; setLibEnemies(ens);
    R.rPos.current = np; setPos(np);
    _broadcastState({});
  }, [R, _broadcastState]);
  const syncTileSize = useCallback((has: boolean) => {
    const m = R.rTileMap.current;
    setTileMapSize(has && m ? { cols: m.cols, rows: m.rows } : null);
  }, [R]);
  // Menú de capes (clic dret sobre un objecte o un decorat amb l'eina Caselles).
  const [tileMenu, setTileMenuState] = useState<TileMenuState | null>(null);
  const setTileMenu = useCallback((m: TileMenuState | null) => { R.rTileFocus.current = m?.item ?? null; setTileMenuState(m); }, [R]);
  const { createTileMap, importTmx, tileDown, tileMove, tileUp, tileLeave, rotateUnderCursor, tileMenuAt, tileMenuAction } = useTileMap(R, {
    setWalls, setRooms, setDoors, setLights, setGrid: setTileGrid,
    loadBg, replaceBgImage, shiftWorld, extendLastUndo, broadcast: _broadcastState, pushMapEdit: _pushMapEdit,
    addCreatures: addCreatureTokens, setHasTileMap: syncTileSize, openTileMenu: setTileMenu,
  });
  const onTileMenuAction = useCallback((a: TileMenuAction) => {
    if (tileMenu && !tileMenuAction(tileMenu.item, a)) notify('Aquest element ja no hi és (s\'ha desfet o esborrat).', 'info');
    else if (a === 'move') notify('Mou el cursor i clica on el vulguis deixar (Maj: a la casella · Esc: cancel·lar).', 'info');
    setTileMenu(null);
  }, [tileMenu, tileMenuAction, setTileMenu, notify]);
  const closeTileMenu = useCallback(() => setTileMenu(null), [setTileMenu]);
  /** Tecla R amb l'eina Caselles: gira 90° l'objecte o el decorat de sota el cursor. */
  const rotateTile = useCallback(() => {
    if (!rotateUnderCursor()) notify('Posa el cursor damunt de l\'objecte o el decorat que vols girar.', 'info');
  }, [rotateUnderCursor, notify]);

  // ── Desat automàtic ────────────────────────────────────────────────────────
  // Xarxa de seguretat contra un F5: tot l'estat viu (fons, parets, sales, portes, llums,
  // posicions, vides, dibuix i torns) només existia en memòria i un refresc el buidava.
  const { savedAt: autosaveAt, failing: autosaveFailing, saveNow: autosaveNow } = useAutosave(R, {
    enabled: autosaveEnabled, hasMap: bgLoaded, mapName: bgName, buildRecord: buildAutosaveRecord,
    onError: notify,
  });

  // En arrencar: hi ha partida recuperable? (i la preferència de l'interruptor). Els dos
  // setState van DESPRÉS d'un await, o sigui que no disparen renders en cascada.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const meta = await readAutosaveMeta();
      if (!alive) return;
      setAutosaveMeta(meta);
      setAutosaveEnabled(localStorage.getItem('rpg_autosave') !== 'off');
    })();
    return () => { alive = false; };
  }, []);

  const toggleAutosave = useCallback(() => {
    setAutosaveEnabled(prev => {
      const next = !prev;
      localStorage.setItem('rpg_autosave', next ? 'on' : 'off');
      // Apagar-lo esborra el que hi hagués desat: si l'usuari no vol autodesat, tampoc no
      // vol que la partida es quedi al disc del navegador.
      if (!next) { void clearAutosave(); setAutosaveMeta(null); }
      return next;
    });
  }, []);

  const recoverAutosave = useCallback(async () => {
    switchMode('jugar');
    setRecovering(true);
    try {
      const saved = await readAutosave();
      if (saved) await applySessionState(saved.state);
    } finally {
      setRecovering(false);
      setAutosaveMeta(null);   // ja recuperada: el botó desapareix
    }
  }, [applySessionState, switchMode]);

  const discardAutosave = useCallback(async () => {
    await clearAutosave();
    setAutosaveMeta(null);
  }, []);

  // ── Sistema per torns (veure `useTurnSystem`) ───────────────────────────────────
  const {
    startTurnCombat, endTurnCombat, advanceTurn, advanceRound, recoverTurn, reorderTurn, toggleInCombat,
    handlePlayerTokenMove, acceptPhys, ignorePhys,
  } = useTurnSystem(R, { setTurn, setPos, setPhysPending, _broadcastState, refreshUndo, tokensCmd, _record });


  // Embolcalls que refresquen el menú contextual de sala al moment (sense re-seleccionar).
  const handleSetRoomDark = useCallback((id: string, dark: boolean) => {
    setRoomDark(id, dark);
    setContextMenu(cm => cm && String(cm.id) === id ? { ...cm, roomDark: dark, roomRevealed: dark ? cm.roomRevealed : false } : cm);
  }, [setRoomDark]);
  const handleToggleRoomReveal = useCallback((id: string) => {
    toggleRoomReveal(id);
    setContextMenu(cm => cm && String(cm.id) === id ? { ...cm, roomRevealed: !cm.roomRevealed } : cm);
  }, [toggleRoomReveal]);
  // "🚪 Afegir porta" del menú de sala: activa l'eina Parets en mode col·locació de porta
  // (mateix mode que s'obre sol en tancar una sala nova).
  const handleAddDoorToRoom = useCallback((id: string) => {
    setContextMenu(null);
    // En un mapa de caselles la porta és la pintada de la paleta (la de segment, daurada, no
    // casava amb el dibuix i la regeneració de parets no la veia com a porta del mapa).
    if (R.rAppStyle.current === 'pixel' && R.rTileMap.current) {
      setTileBrush({ kind: 'door' });
      setDrawTool('tiles');
      return;
    }
    setDrawTool('wall');
    startDoorPlacement(id);
  }, [R, setDrawTool, startDoorPlacement, setTileBrush]);

  // ── Punts de llum (torxes/llànties) ──────────────────────────────────────────
  const addLight = useCallback((x: number, y: number) => {
    _pushMapEdit('afegir llum');
    const id = `light_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nl = [...R.rLights.current, { id, x, y, radiusFt: R.rNewLightRadiusFt.current }];
    R.rLights.current = nl; setLights(nl);
    R.rLightSelected.current = id; setLightSelectedId(id);
    _broadcastState({});
  }, [R, _broadcastState, _pushMapEdit]);

  const removeLight = useCallback((id: string) => {
    const nl = R.rLights.current.filter(l => l.id !== id);
    if (nl.length === R.rLights.current.length) return;
    _pushMapEdit('eliminar llum');
    R.rLights.current = nl; setLights(nl);
    if (R.rLightSelected.current === id) { R.rLightSelected.current = null; setLightSelectedId(null); }
    _broadcastState({});
  }, [R, _broadcastState, _pushMapEdit]);

  const selectLight = useCallback((id: string | null) => {
    R.rLightSelected.current = id; setLightSelectedId(id);
    // El slider del radi reflecteix la llum seleccionada.
    const ls = id ? R.rLights.current.find(l => l.id === id) : null;
    if (ls) { R.rNewLightRadiusFt.current = ls.radiusFt; setNewLightRadiusFt(ls.radiusFt); }
  }, [R]);

  // Slider del radi: edita la llum seleccionada si n'hi ha, i sempre el valor per defecte
  // de les llums noves.
  const setLightRadius = useCallback((ft: number) => {
    R.rNewLightRadiusFt.current = ft; setNewLightRadiusFt(ft);
    const sel = R.rLightSelected.current;
    if (sel) {
      // Arrossegar el control lliscant fa molts canvis seguits: s'agrupen en un sol desfer.
      _pushMapEdit('radi de llum', `light-radius:${sel}`);
      const nl = R.rLights.current.map(l => l.id === sel ? { ...l, radiusFt: ft } : l);
      R.rLights.current = nl; setLights(nl);
      _broadcastState({});
    }
  }, [R, _broadcastState, _pushMapEdit]);

  // ── Reset de l'explorat d'una sala ────────────────────────────────────────────
  // Torna a fer negra del tot una sala ja explorada (fog of war): esborra la memòria
  // localment (DM) i avisa els jugadors perquè esborrin la seva (RESET_EXPLORED).
  const onResetExplored = useCallback((id: string) => {
    const room = R.rRooms.current.find(r => r.id === id);
    if (!room) { setContextMenu(null); return; }
    clearExploredAt(room.points);
    R.bcRef.current?.postMessage({ type: 'RESET_EXPLORED', points: room.points });
    R.wsRef.current?.send(JSON.stringify({ type: 'RESET_EXPLORED', points: room.points }));
    setContextMenu(null);
  }, [R]);

  // ── Pantalles de jugador connectades ──────────────────────────────────────
  // Cada pantalla reporta la seva mida (VIEWPORT). Amb l'enquadrament en coords de mapa
  // ningú no veu MENYS que el DM, però una pantalla d'un altre format veu MÉS: el HUD ho
  // mostra perquè el DM sàpiga què hi ha realment a l'altra banda.
  const _registerScreen = useCallback((id: string, w: number, h: number, tauler = false) => {
    if (!w || !h) return;
    const prev = R.rPlayerScreens.current[id];
    R.rPlayerScreens.current = { ...R.rPlayerScreens.current, [id]: { w, h, ts: Date.now(), ...(tauler ? { tauler } : {}) } };
    // Re-render només quan canvia alguna cosa visible (el heartbeat cada 15s no en fa).
    if (!prev || prev.w !== w || prev.h !== h || !!prev.tauler !== tauler) setPlayerScreens(R.rPlayerScreens.current);
  }, [R]);

  // Oblidar les pantalles que fa massa que no reporten (pestanya tancada): el heartbeat
  // del jugador va cada 15s, així que 50s de marge cobreix reconnexions i suspensions.
  useEffect(() => {
    const iv = setInterval(() => {
      const now = Date.now();
      const cur = R.rPlayerScreens.current;
      const kept = Object.fromEntries(Object.entries(cur).filter(([, s]) => now - s.ts < 50000));
      if (Object.keys(kept).length !== Object.keys(cur).length) {
        R.rPlayerScreens.current = kept; setPlayerScreens(kept);
      }
    }, 10000);
    return () => clearInterval(iv);
  }, [R]);

  // Mostreig del format de l'enquadrament per al HUD (fora del render: `rDmCam` és una ref
  // que escriu el tick a 60fps i llegir-la en render no refrescaria res).
  useEffect(() => {
    const iv = setInterval(() => {
      const c = R.rDmCam.current;
      const ar = c ? Math.round((c.w / Math.max(c.h, 1e-6)) * 1000) / 1000 : null;
      setCamAr(prev => (prev === ar ? prev : ar));
    }, 700);
    return () => clearInterval(iv);
  }, [R]);

  // ── BC setup (DM only receives PLAYER_READY) ──────────────────────────────
  useEffect(() => {
    const bc = new BroadcastChannel(BC_CHANNEL);
    R.bcRef.current = bc;
    const onMsg = (e: { data: unknown }) => {
      const msg = e.data as { type?: string; id?: string | number; w?: number; h?: number; x?: number; y?: number; tauler?: boolean; src?: string } | null;
      if (msg?.type === 'PLAYER_READY') {
        _sendFullState();
        sceneResendRef.current();
      } else if (msg?.type === 'VIEWPORT' && msg.id) {
        _registerScreen(String(msg.id), msg.w ?? 0, msg.h ?? 0, msg.tauler === true);
      } else if (msg?.type === 'SCREEN_BYE' && msg.id) {
        // Pantalla de jugador tancada (mateix PC): fora de la llista de seguida.
        const id = String(msg.id);
        if (R.rPlayerScreens.current[id]) {
          const rest = { ...R.rPlayerScreens.current };
          delete rest[id];
          R.rPlayerScreens.current = rest; setPlayerScreens(rest);
        }
      } else if (msg?.type === 'TOKEN_MOVE' && msg.id !== undefined && msg.x !== undefined && msg.y !== undefined) {
        // Moviment fet des de la pantalla de jugador (mateix ordinador via BC). La validació
        // (bloqueig, torn actiu i saldo de peus) i la propagació viuen a handlePlayerTokenMove.
        handlePlayerTokenMove(msg.id, msg.x, msg.y, { src: msg.src });
      }
    };
    bc.onmessage = onMsg;
    // El tauler de missions de la wiki rep el canal per postMessage (veure `lib/relay.ts`).
    const unrelay = relayBoards(bc, onMsg);
    return () => { unrelay(); bc.close(); R.bcRef.current = null; };
  }, [_sendFullState]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── WebSocket setup (network sync for cross-device iPad/player) ───────────
  useEffect(() => {
    const ws = createSyncSocket('dm', (ev) => {
      let msg: { type: string; id?: number | string; x?: number; y?: number; w?: number; h?: number; tauler?: boolean };
      try { msg = JSON.parse(ev.data as string); } catch { return; }
      if (msg.type === 'PLAYER_READY') {
        _sendFullState();
        sceneResendRef.current();
      } else if (msg.type === 'VIEWPORT' && msg.id !== undefined && msg.w && msg.h) {
        _registerScreen(String(msg.id), msg.w, msg.h, msg.tauler === true);
      } else if (msg.type === 'TOKEN_MOVE' && msg.id !== undefined && msg.x !== undefined && msg.y !== undefined) {
        // Moviment des de la pantalla de jugador (per xarxa). Mateixa validació + propagació
        // que la via BC (bloqueig, torn actiu i saldo de peus) a handlePlayerTokenMove.
        handlePlayerTokenMove(msg.id, msg.x, msg.y);
      }
    }, () => {
      // onOpen (connexió i reconnexions): reenviar l'estat complet perquè el
      // servidor refresqui el STRUCT en caché per als clients que es connectin
      // més tard, i els ja connectats recuperin l'estat si el DM havia caigut.
      _sendFullState();
      sceneResendRef.current();
    });
    R.wsRef.current = ws;
    return () => { ws.close(); R.wsRef.current = null; };
  }, [_sendFullState]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Draw canvas init ───────────────────────────────────────────────
  useEffect(() => {
    const oc = document.createElement('canvas');
    oc.width = 1920; oc.height = 1080;
    R.drawCanvasRef.current = oc;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sync state → refs ─────────────────────────────────────────────────────
  useEffect(() => {
    R.rPos.current = pos; R.rZoom.current = zoom;
    R.rPlayers.current = players; R.rLibEnemies.current = libEnemies;
    R.rDrawColor.current = drawColor; R.rDrawSize.current = drawSize;
    R.rConditions.current = conditions; R.rPaintedZones.current = paintedZones;
    R.rWalls.current = walls; R.rRooms.current = rooms; R.rLights.current = lights;
    R.rDefeated.current = defeated;
    R.rGridVisible.current = gridVisible; R.rGridSize.current = gridSize;
    R.rGridSnap.current = gridSnap; R.rGridAutoSize.current = gridAutoSize;
    R.rTokenSizeOverride.current = tokenSizeOverride; R.rGridLineWidth.current = gridLineWidth;
    R.rGridOriginX.current = gridOriginX; R.rGridOriginY.current = gridOriginY;
    R.rGridCalibrating.current = gridCalibrating; R.rEnemyHighlight.current = enemyHighlight;
    R.rHighlightLocked.current = highlightLocked; R.rSelectedToken.current = selectedToken;
    R.rContextMenu.current = contextMenu;
    R.rActiveSpells.current = activeSpells;
  }, [
    pos, zoom, players, libEnemies, drawColor, drawSize, conditions, paintedZones,
    walls, rooms, lights,
    defeated, gridVisible, gridSize, gridSnap, gridAutoSize, tokenSizeOverride,
    gridLineWidth, gridOriginX, gridOriginY, gridCalibrating, enemyHighlight, highlightLocked,
    selectedToken, contextMenu, activeSpells,
  ]);

  // ── Enemy highlight timer ──────────────────────────────────────────────────
  useEffect(() => {
    if (!enemyHighlight || highlightLocked) return;
    const t = setTimeout(() => {
      setEnemyHighlight(false);
      R.rEnemyHighlight.current = false;
      R.rHighlightAlpha.current = 0;
      R.highlightStartRef.current = null;
    }, 3500);
    return () => clearTimeout(t);
  }, [enemyHighlight, highlightLocked]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Reset canvas cursor when leaving shape tool ───────────────────────────
  useEffect(() => {
    if (drawToolState !== 'shape') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- torna el cursor en deixar l'eina Forma
      setCanvasCursor('default');
      R.rHoveredPaintedZoneId.current = null;
    }
  }, [drawToolState]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── RAF loop ──────────────────────────────────────────────────────────────
  const broadcastDmPreview = useCallback(() => _broadcastState({}), [_broadcastState]);
  useRafLoop(R, { setActiveSpells, setDmPrivateActive, broadcastDmPreview });

  // ── Wheel zoom ────────────────────────────────────────────────────────────
  useWheelZoom(R, setZoom, setDmPrivateActive, _broadcastState);
  // App 3D: F per enquadrar la selecció (la càmera es mou amb el ratolí a useMouseHandlers, sense modificadors).
  useMayaNav3D(R, setZoom, setDmPrivateActive, () => _broadcastState({}));

  // ── Mouse handlers ────────────────────────────────────────────────────────
  // ── Durades en combat (Dormir, Riure horrible, Escut, Beneir…) ────────────────────────────
  // ── Historial del combat (botó a la dreta de la barra de torns) ────────────────────────────
  // Què hi va: inici i fi, atacs i conjurs aplicats (amb el dany final i el perquè), estats que
  // posen, beneficis i efectes que s'acaben, i qui cau a 0. Què NO: cada torn, els ± de vida a mà,
  // els moviments. Els avisos (pop-ups) són a part: només el que s'ha de veure en aquell moment.
  const [combatLog, setCombatLog] = useState<CombatLogEntry[]>([]);
  const logIdRef = useRef(0);
  // El diari s'endu l'historial sencer quan el combat acaba (`finishCombat`).
  const combatLogRef = useRef<CombatLogEntry[]>([]);
  useEffect(() => { combatLogRef.current = combatLog; }, [combatLog]);
  const logCombat = useCallback((text: string, tone: CombatLogEntry['tone']): CombatLogEntry | null => {
    const t = R.rTurn.current;
    if (!t.active) return null;
    const entry: CombatLogEntry = { id: ++logIdRef.current, round: t.round, text, tone };
    setCombatLog(l => [...l.slice(-299), entry]);
    return entry;
  }, [R]);
  // Ctrl+Z d'un atac o conjur: el missatge de l'historial (i, si el cop havia tirat un token a
  // terra, la seva anotació «cau» del diari) desapareixen amb ell; Ctrl+Y els torna.
  const undoLogSide = useCallback((entry: CombatLogEntry | null, fellName?: string, since = Date.now()) => {
    return {
      undo() {
        if (entry) setCombatLog(l => l.filter(x => x.id !== entry.id));
        if (fellName) takeEntries(e => e.kind === 'down' && e.text === `${fellName} cau` && e.t >= since - 50);
      },
      redo() {
        if (entry) setCombatLog(l => (l.some(x => x.id === entry.id) ? l : [...l, entry].sort((a, b) => a.id - b.id)));
        // L'anotació «cau» la torna a escriure sol el diari quan el token torna a caure.
      },
    };
  }, []);
  /** Lliga un efecte secundari a l'última ordre de desfer (la que acaba d'apilar el canvi de PV). */
  const attachUndoSide = useCallback((side: { undo(): void; redo(): void }) => {
    const past = R.rUndo.current.past;
    const last = past[past.length - 1];
    if (last) (last.side ??= []).push(side);
  }, [R]);
  // Esborrar una anotació del diari (la ✕) també es pot desfer amb Ctrl+Z.
  const recordRef = useRef(_record);
  useEffect(() => { recordRef.current = _record; });
  useEffect(() => {
    setJournalRemoveHook(removed => recordRef.current({
      label: removed.length > 1 ? 'esborrar anotacions del diari' : 'esborrar una anotació del diari', at: Date.now(),
      undo: () => restoreEntries(removed),
      redo: () => { const ids = new Set(removed.map(e => e.id)); takeEntries(e => ids.has(e.id)); },
    }));
    return () => setJournalRemoveHook(null);
  }, []);
  const tokNameOf = (k: string) => (k.startsWith('pl_')
    ? R.rPlayers.current.find(p => `pl_${p.id}` === k)?.name
    : R.rLibEnemies.current.find(e => `lib_${e.id}` === k)?.name) ?? '?';
  // Treu els estats d'uns efectes acabats (si cap altre efecte viu no els manté) i n'avisa.
  const endEffects = useCallback((ended: TimedEffect[], left: TimedEffect[]) => {
    R.rTimedEffects.current = left;
    for (const e of ended) {
      for (const c of e.conditions) {
        const still = left.some(o => o.target === e.target && o.conditions.includes(c));
        if (!still && (R.rConditions.current[e.target] ?? []).includes(c)) toggleCondition(e.target, c);
      }
      notify(`S'acaba: ${e.label}`, 'info');
      logCombat(`S'acaba ${e.label}`, 'effect');
    }
  }, [R, toggleCondition, notify, logCombat]);
  /** Un token ha rebut dany: s'acaben els efectes que ho diuen (Dormir). */
  const effectsOnDamage = useCallback((key: string) => {
    const { ended, left } = onDamaged(R.rTimedEffects.current, key);
    if (ended.length) endEffects(ended, left);
  }, [R, endEffects]);
  // Cada inici de torn compta per als efectes d'aquell llançador. En acabar el combat, els
  // beneficis de combat (Escut, Beneït) es treuen i els rellotges es buiden.
  const lastTurnSig = useRef('');
  useEffect(() => {
    if (!turn.active) {
      // Fora de combat els poders no es gasten: en acabar, tots tornen a estar a punt.
      // (les habilitats que tornen amb un descans es queden gastades fins al descans)
      const rest: Record<string, Record<string, number>> = {};
      for (const [k, m] of Object.entries(rPowerSpent.current)) {
        const keep = Object.fromEntries(Object.entries(m).filter(([, v]) => v > 6));
        if (Object.keys(keep).length) rest[k] = keep;
      }
      if (JSON.stringify(rest) !== JSON.stringify(rPowerSpent.current)) setSpent(rest);
      if (lastTurnSig.current) setCombatLog(l => [...l, { id: ++logIdRef.current, round: l.length ? l[l.length - 1].round : 1, text: 'Fi del combat', tone: 'info' }]);
      lastTurnSig.current = '';
      const all = R.rTimedEffects.current;
      if (!all.length) return;
      const buffs = all.filter(e => e.conditions.some(c => CONDITIONS_BY_ID.get(c)?.buff));
      R.rTimedEffects.current = [];
      for (const e of buffs) for (const c of e.conditions) {
        if (CONDITIONS_BY_ID.get(c)?.buff && (R.rConditions.current[e.target] ?? []).includes(c)) toggleCondition(e.target, c);
      }
      return;
    }
    const sig = `${turn.round}:${turn.turnIndex}:${turn.order.length}`;
    if (sig === lastTurnSig.current) return;
    const first = lastTurnSig.current === '';
    lastTurnSig.current = sig;
    if (first) {
      const names = turn.order.map(id => tokNameOf(String(id))).join(', ');
      setCombatLog([{ id: ++logIdRef.current, round: turn.round, text: `Comença el combat: ${names}`, tone: 'info' }]);
      return;
    }
    // Un grup juga junt: cada membre comença el torn alhora (efectes amb durada i recàrregues).
    for (const startKey of activeKeys(turn)) {
    const { ended, left } = tickTurnStart(R.rTimedEffects.current, startKey);
    if (ended.length) endEffects(ended, left); else R.rTimedEffects.current = left;
    // Recàrrega dels poders gastats d'aquesta criatura: el d6 es tira sol a l'inici del seu torn.
    const spent = rPowerSpent.current[startKey];
    if (spent && Object.keys(spent).length) {
      const en = R.rLibEnemies.current.find(e => `lib_${e.id}` === startKey);
      const powers = en ? monsterForEnemy(en)?.powers ?? [] : [];
      const still: Record<string, number> = {};
      for (const [pid, need] of Object.entries(spent)) {
        if (need > 6) { still[pid] = need; continue; }  // de descans: no es tira res
        const roll = 1 + Math.floor(Math.random() * 6);
        const p = powers.find(x => x.id === pid);
        const nm = p ? powerName(p) : pid;
        if (roll >= need) {
          logCombat(`${tokNameOf(startKey)}: ${nm} es recarrega (d6: ${roll})`, 'effect');
          notify(`${tokNameOf(startKey)} torna a tenir ${nm} (d6: ${roll})`, 'info');
        } else {
          still[pid] = need;
          logCombat(`${tokNameOf(startKey)}: ${nm} no es recarrega (d6: ${roll}, cal ${need}–6)`, 'effect');
        }
      }
      const next = { ...rPowerSpent.current };
      if (Object.keys(still).length) next[startKey] = still; else delete next[startKey];
      setSpent(next);
    }
    }
  }, [turn, R, endEffects, toggleCondition]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Conjurs: qui toca i pop-up per confirmar dany, salvacions i estats (abans de l'animació) ──
  // També fora de combat: el DM pot voler el dany sense començar els torns.
  // ── Poders de les criatures: recàrrega en combat (v5 snapshot 9) ───────────────────────────
  // Un poder amb recàrrega (alè de drac, 5–6) queda gastat en fer-lo servir **en combat**; a l'inici
  // del torn de la criatura es tira el d6 sol i, si arriba, es recarrega. Fora de combat no es gasta.
  const [powerSpent, setPowerSpent] = useState<Record<string, Record<string, number>>>({});
  const rPowerSpent = useRef(powerSpent);
  const setSpent = useCallback((next: Record<string, Record<string, number>>) => { rPowerSpent.current = next; setPowerSpent(next); }, []);
  const markPowerUsed = useCallback((p: import('@/types').CastPower | undefined) => {
    // Recàrrega (d6): només en combat. Descans (habilitats dels jugadors): sempre.
    const val = p?.rest ? REST_SPENT[p.rest] : p?.recharge && R.rTurn.current.active ? p.recharge : 0;
    if (!p || !val) return;
    const cur = rPowerSpent.current;
    setSpent({ ...cur, [p.key]: { ...(cur[p.key] ?? {}), [p.spentKey ?? p.powerId]: val } });
  }, [R, setSpent]);

  // També fora de combat: el DM pot voler el dany sense començar els torns.
  const onSpellCast = useCallback((type: string, points: import('@/types').Point[], power?: import('@/types').CastPower): boolean => {
    const slots = tokenSlots(R, false);
    // Poder d'una criatura: el seu efecte (o cap: només l'animació).
    const fx = power ? power.fx : undefined;
    if (power && !fx) { markPowerUsed(power); return false; }
    const keys = spellTargets(type, points, slots, gridOf(R.rGridSize.current, R.rGridOriginX.current, R.rGridOriginY.current), fx);
    if (keys.length === 0) { markPowerUsed(power); return false; }
    let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (const k of keys) {
      const s = slots.find(x => x.key === k); if (!s) continue;
      const a = mapToClient(R, { x: s.x - s.R, y: s.y - s.R }), z = mapToClient(R, { x: s.x + s.R, y: s.y + s.R });
      if (!a || !z) continue;
      l = Math.min(l, a.x); t = Math.min(t, a.y); r = Math.max(r, z.x); b = Math.max(b, z.y);
    }
    if (!Number.isFinite(l)) { markPowerUsed(power); return false; }
    setDamagePrompt(null);
    const p0 = points[0];
    const caster = power?.key ?? (p0 ? slots.find(x => Math.hypot(x.x - p0.x, x.y - p0.y) <= x.R)?.key : undefined);
    const pv = R.rSpellPreview.current;
    const outOfRange = !!pv && pv.mode !== 'attack' && !!pv.outOfRange;
    setSpellPrompt({ type, points, keys, caster, outOfRange, power, anchor: { l, r, t, b } });
    return true;
  }, [R, markPowerUsed]);

  // ── Invisibilitat (v5.45) ───────────────────────────────────────────────────
  /** Ona on és un token invisible (ataca, llança, rep un cop o «Fer soroll»): sabeu on és, no el veieu. */
  const invisRipple = useCallback((key: string) => {
    const sl = tokenSlots(R, false).find(x => x.key === key);
    if (sl) addSpell('ripple', [{ x: sl.x, y: sl.y }], () => {});
  }, [R, addSpell]);
  /** L'encanteri Invisibilitat s'acaba (ha atacat o llançat un conjur). */
  const endInvisibility = useCallback((key: string) => {
    if (!(R.rConditions.current[key] ?? []).includes('invisible')) return;
    toggleCondition(key, 'invisible');
    notify(`${tokNameOf(key)} torna a ser visible`, 'info');
  }, [R, toggleCondition, notify]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Invisible de natura o amb la superior: atacar no la trenca (per defecte, la casella desmarcada). */
  const naturalInvisKey = (key: string) => {
    if (!key.startsWith('lib_')) return false;
    const en = libEnemies.find(e => `lib_${e.id}` === key);
    return naturalInvisible(en ? monsterForEnemy(en) : null);
  };

  // ── Moviment forçat: empènyer i estirar (veure `useForcedMove`) ───────────────────
  const { closeDamage, applyForced, planForced, forcedArrows } =
    useForcedMove(R, { setDamagePrompt, setPos, _recordTokens, _broadcastState, notify, logCombat, tokNameOf });

  // Munició: cada tret d'un jugador (l'atac apuntat a un objectiu) en gasta una peça de la seva fitxa.
  const charsRef = useRef(chars); charsRef.current = chars;
  const spendAmmo = useCallback((attackerKey: string, ammo: string) => {
    const pl = R.rPlayers.current.find(p => `pl_${p.id}` === attackerKey);
    const cs = charsRef.current;
    const ch = pl ? characterFor(pl, cs.characters) : null;
    if (!pl || !ch) return;
    const sheet = sheetOf(ch);
    const next = adjustAmmo(sheet, ammo, -1);
    if (!next) return;
    const left = next.find(x => x.name.trim().toLowerCase() === ammo.trim().toLowerCase())?.count ?? 0;
    void cs.update(ch.id, { sheet: { ...ch.sheet, ammo: next } });
    if (left === 0) notify(`${pl.name} es queda sense ${ammo.toLowerCase()}.`, 'warn');
  }, [R, notify]);

  /**
   * Llança un poder del menú d'una criatura: personals ja (amb el pop-up si afecta algú); la resta
   * esperen el clic de destí, com el grimori dels jugadors.
   */
  const castPower = useCallback((key: string, mp: MonsterPower) => {
    const def = powerDef(mp);
    if (!def) return;
    const me = tokenSlots(R, false).find(s => s.key === key);
    if (!me) return;
    const origin = { x: me.x, y: me.y };
    const cast: import('@/types').CastPower = {
      key, powerId: mp.id, title: powerName(mp), fx: def.fx, rangeFt: def.rangeFt, aoeFt: def.aoeFt, lineFt: def.lineFt,
      dc: mp.dc, attack: mp.attack, dice: def.dice, recharge: mp.recharge, rest: mp.rest, spentKey: spentKey(mp),
    };
    R.rAttackPending.current = null;
    if (def.mode === 'self') {
      R.rAreaPlacementPending.current = null; R.rSpellPreview.current = null;
      if (!onSpellCast(def.anim, [origin, origin], cast)) addSpell(def.anim, [origin, origin], () => {}, def.aoeFt);
      return;
    }
    const mode = def.mode === 'area' ? 'area' as const : 'line' as const;
    R.rAreaPlacementPending.current = { type: def.anim, origin, mode, power: cast };
    R.rSpellPreview.current = mode === 'area'
      ? { mode: 'area_place', origin, center: origin, spellType: def.anim, aoeFt: def.aoeFt ?? 2.5, rangeFt: def.rangeFt }
      : { mode: 'line', start: origin, end: origin, spellType: def.anim, rangeFt: def.rangeFt };
  }, [R, onSpellCast, addSpell]);

  const mouseSetters = useMemo(() => ({
    setPos, setActiveDrag, setSelectedToken, setShapeMenu, setSpellMenu,
    setActiveSpells, setPaintedZones, setContextMenu: setContextMenuFromMap, onUndoChange: refreshUndo,
    setDmPrivateActive, setCanvasCursor,
    setWalls, setRooms, redetectRooms, addDoor, removeDoor, toggleDoor,
    addLight, removeLight, selectLight, setLights, pushMapEdit: _pushMapEdit, setPanning,
    setRoomRevealed, beginTokenDrag, beginMapGesture, beginTerrainGesture, beginZoneDrag, endUndoGesture,
    tileTool: { down: tileDown, move: tileMove, up: tileUp, leave: tileLeave, menu: tileMenuAt },
    notify, openDamage: setDamagePrompt, onSpellCast, spendAmmo,
  }), [notify, spendAmmo, onSpellCast, redetectRooms, addDoor, removeDoor, toggleDoor, addLight, removeLight, selectLight]); // eslint-disable-line react-hooks/exhaustive-deps

  const { onMouseDown, onMouseMove, onMouseUp, onMouseLeaveCanvas, onContextMenu, onDoubleClick } =
    useMouseHandlers(R, mouseSetters, _broadcastState, commitStroke);

  const handleMouseUp = useCallback(() => {
    onMouseUp(setPos, snapAllTokens, sizeAllTokens, setGridSize, setGridOriginX, setGridOriginY, setGridCalibrating);
  }, [onMouseUp, setPos, snapAllTokens, sizeAllTokens, setGridSize, setGridOriginX, setGridOriginY, setGridCalibrating]);
  // Ratolí i dit al canvas: el dit hi afegeix pinça, mantenir premut (menú) i doble toc.
  const canvasPointer = useCanvasPointer(R, {
    down: onMouseDown, move: onMouseMove, up: handleMouseUp, leave: onMouseLeaveCanvas,
    context: onContextMenu, dbl: onDoubleClick,
    setZoom, setDmPrivateActive, broadcast: () => _broadcastState({}),
  });

  // ── Multi-selection group delete (Delete/Backspace removes lib enemies in the selection) ──
  // Supr amb un token seleccionat: fora, sense confirmació (Ctrl+Z el torna: `removePlayer` i
  // `removeLibEnemy` ja passen pel desfer únic). Neteja la selecció (`_cleanupTokenKey`).
  const onDeleteToken = useCallback((key: string) => {
    if (key.startsWith('pl_')) removePlayer(parseInt(key.slice(3)));
    else if (key.startsWith('lib_')) removeLibEnemy(parseInt(key.slice(4)));
    else return;
    R.rSelectedToken.current = null; setSelectedToken(null);
    setContextMenu(c => (c && String(c.id) === key ? null : c));
  }, [removePlayer, removeLibEnemy]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDeleteSelection = useCallback(() => {
    for (const id of R.rMultiSelected.current) {
      if (typeof id === 'string' && id.startsWith('lib_')) removeLibEnemy(parseInt(id.replace('lib_', '')));
    }
    R.rMultiSelected.current = new Set();
  }, [removeLibEnemy]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Grimori: llançar una màgia des d'un token de jugador ───────────────────
  // Personals (abast 0) surten a l'instant del token. La resta queden pendents del clic
  // de destí (`rAreaPlacementPending`, el mateix camí que les àrees de la roda): el ratolí
  // mou la punta del raig o el centre de l'àrea, limitats a l'abast en peus.
  const castFromToken = useCallback((type: import('@/types').SpellType, origin: { x: number; y: number }) => {
    const area = AREA_SPELL_DATA[type];
    // Personals: les de protecció (Escut) obren el pop-up amb el benefici; la resta surten ja.
    if (area && area.rangeFt === 0) { if (!onSpellCast(type, [origin, origin])) addSpell(type, [origin, origin], () => {}); return; }
    const mode = area ? 'area' as const : 'line' as const;
    R.rAttackPending.current = null;
    R.rAreaPlacementPending.current = { type, origin, mode };
    R.rSpellPreview.current = mode === 'area'
      ? { mode: 'area_place', origin, center: origin, spellType: type }
      : { mode: 'line', start: origin, end: origin, spellType: type, rangeFt: spellRangeFt(type) };
  }, [addSpell, onSpellCast]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Atacs del menú d'un token: el ratolí apunta l'objectiu (abast vora a vora, només avís) ──
  const attackFromToken = useCallback((p: import('@/types').AttackPending) => {
    R.rAreaPlacementPending.current = null;
    R.rAttackPending.current = p;
    // L'anell d'abast surt de seguida, sense esperar que el ratolí es mogui: amb el dit no hi ha
    // «moure sense clicar» i el primer toc ja dispara l'atac, així que si no, l'abast no es veia mai.
    const me = tokenSlots(R, false).find(s => s.key === p.key);
    R.rSpellPreview.current = me
      ? { mode: 'attack', key: p.key, start: { x: me.x, y: me.y }, startR: me.R, end: { x: me.x, y: me.y }, label: p.label, normalFt: p.normalFt, longFt: p.longFt, zone: 'in', ft: null }
      : null;
    wake();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Panell d'accions (v5.42) ────────────────────────────────────────────────
  /** Conjur del grimori d'un jugador des del panell: l'origen és el centre del token ara mateix. */
  const castSpellFromKey = useCallback((key: string, type: import('@/types').SpellType) => {
    const me = tokenSlots(R, false).find(s => s.key === key);
    if (me) castFromToken(type, { x: me.x, y: me.y });
  }, [castFromToken]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Quina acció espera el clic de destí (per ressaltar-la al panell). */
  const getArmedAction = useCallback((): string | null => {
    const a = R.rAttackPending.current;
    if (a) return `atk:${a.label}`;
    const p = R.rAreaPlacementPending.current;
    if (p?.power) return `pow:${p.power.powerId}`;
    if (p) return `spell:${p.type}`;
    return null;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Què s'apunta i fins on arriba, per a la franja «Toca l'objectiu» del moll del mòbil. */
  const getArmedHint = useCallback((): string | null => {
    const a = R.rAttackPending.current;
    if (a) return `${a.label} · ${a.normalFt}${a.longFt ? `/${a.longFt}` : ''} ft`;
    const p = R.rAreaPlacementPending.current;
    if (!p) return null;
    const ft = p.power ? p.power.rangeFt : spellRangeFt(p.type);
    const name = p.power?.title ?? SPELL_BY_TYPE.get(p.type)?.title ?? p.type;
    return ft ? `${name} · ${ft === 5 ? 'toc' : `${ft} ft`}` : name;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** «Accions» del menú d'un token: obre el panell amb aquest token. */
  const openActionsFor = useCallback((key: string) => {
    setActionsPick(key); setStoryOpen(false);
    if (compact) setActionsOpen(true);
    else setColOpen(true);
  }, [compact, setColOpen]);
  // En començar un combat el panell s'obre sol; en acabar, es tanca. El triat a mà dura un torn.
  // (Ajust durant el render en canviar el torn, no un efecte: evita un render de més.)
  const turnSig = `${turn.active}:${turn.round}:${turn.turnIndex}`;
  const [prevTurnSig, setPrevTurnSig] = useState(turnSig);
  const [prevTurnActive, setPrevTurnActive] = useState(turn.active);
  if (turnSig !== prevTurnSig) {
    setPrevTurnSig(turnSig);
    setActionsPick(null);
    if (turn.active !== prevTurnActive) {
      setPrevTurnActive(turn.active); setActionsOpen(turn.active);
      if (turn.active) setColOpen(true);
    }
  }

  // ── Token groups (double-click a member to select the whole group) ─────────
  // Finestreta flotant per posar-li nom al grup recent, allà on s'ha clicat per crear-lo.
  const [groupNaming, setGroupNaming] = useState<{ groupId: string; x: number; y: number; name: string } | null>(null);
  const onCreateGroup = useCallback((ids: (number | string)[], at: { x: number; y: number }) => {
    const groupId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    // Els membres surten dels grups on eren; un grup que es queda sense membres perd el nom.
    for (const id of ids) R.rTokenGroups.current.set(id, groupId);
    const live = new Set(R.rTokenGroups.current.values());
    for (const gid of [...R.rGroupNames.current.keys()]) if (!live.has(gid)) R.rGroupNames.current.delete(gid);
    // «Grup N+1»: N és un comptador INTERN que només puja (grups creats fins ara, es dissolguin o
    // es reanomenin o no); mai depèn dels que hi ha ara.
    R.rGroupSeq.current = Math.max(R.rGroupSeq.current, live.size - 1) + 1;
    const name = `Grup ${R.rGroupSeq.current}`;
    R.rGroupNames.current.set(groupId, name);
    setGroupNaming({ groupId, x: at.x, y: at.y, name });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const renameGroup = useCallback((groupId: string, name: string) => {
    const clean = name.trim();
    if (clean) R.rGroupNames.current.set(groupId, clean);
    setGroupNaming(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onDissolveGroup = useCallback((groupId: string) => {
    for (const [id, gid] of R.rTokenGroups.current) {
      if (gid === groupId) R.rTokenGroups.current.delete(id);
    }
    R.rGroupNames.current.delete(groupId);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onLeaveGroup = useCallback((id: number | string) => {
    const gid = R.rTokenGroups.current.get(id);
    if (!gid) return;
    R.rTokenGroups.current.delete(id);
    const remaining = [...R.rTokenGroups.current.entries()].filter(([, g]) => g === gid);
    if (remaining.length === 1) { R.rTokenGroups.current.delete(remaining[0][0]); R.rGroupNames.current.delete(gid); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Desfer l'última paret (Backspace amb l'eina Parets activa) ─────────────
  const removeLastWall = useCallback(() => {
    if (R.rWalls.current.length === 0) return;
    _pushMapEdit('desfer paret');
    const last = R.rWalls.current[R.rWalls.current.length - 1];
    const nw = R.rWalls.current.slice(0, -1);
    R.rWalls.current = nw; setWalls(nw);
    // Treu-la també de la cadena en curs si n'era l'última.
    if (R.rWallChain.current[R.rWallChain.current.length - 1] === last) {
      R.rWallChain.current = R.rWallChain.current.slice(0, -1);
    }
    R.rWallPenLast.current = nw.length > 0 ? last.a : null;
    redetectRooms();
  }, [redetectRooms]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Modes de ratolí (CTRL / MAJ / selecció per àrea) ───────────────────────
  // Viuen aquí, no dins de useKeyboardHandlers, perquè ara també s'activen des dels
  // botons de la barra d'eines flotant: tecla i botó han de fer exactament el mateix.
  const toggleCtrlPan = useCallback(() => {
    if (!R.rCtrlPanToggle.current) {
      R.rCtrlPanToggle.current = true;
      R.rCtrlPanSnapshot.current = { ...R.rPanOffset.current, zoom: R.rZoom.current };
      setCtrlPanActive(true);
    } else {
      R.rCtrlPanToggle.current = false;
      if (R.rCtrlPanSnapshot.current) {
        const { x, y, zoom } = R.rCtrlPanSnapshot.current;
        R.rPanOffset.current = { x, y };
        R.rZoom.current = zoom; setZoom(zoom);
        _broadcastState({});
      }
      R.rCtrlPanSnapshot.current = null;
      setCtrlPanActive(false);
    }
  }, [R, _broadcastState]);

  // Vista privada: la teva càmera es mou sola i els jugadors es queden on eren. En sortir-ne,
  // la teva vista torna sola a la compartida. La fan servir el selector de càmera del mapa
  // (`CanvasHUD`) i el toc de Maj.
  const setPrivateView = useCallback((on: boolean) => {
    if (R.rShiftPanToggle.current === on) return;
    R.rShiftPanToggle.current = on;
    setShiftPanActive(on);
    if (on) return;
    R.rShiftHeld.current = false;
    if (R.dmLocalPan.current.x !== 0 || R.dmLocalPan.current.y !== 0 || R.dmLocalZoom.current !== 1) {
      R.dmPrivateReturnAnim.current = true;
    }
  }, [R]);

  const toggleShiftPan = useCallback(() => {
    // Amb l'eina de màgies, Maj serveix per traçar la línia del spell: no fa de toggle.
    if (R.rDrawTool.current === 'shape') return;
    setPrivateView(!R.rShiftPanToggle.current);
  }, [R, setPrivateView]);

  // «Enviar aquesta vista»: els jugadors passen a veure exactament el que veus en privat. La
  // vista compartida pren el teu enquadrament (zoom × zoom privat, pan + pan privat) i el
  // privat torna a zero: a la teva pantalla no es mou res i continues en vista privada.
  const sendPrivateView = useCallback(() => {
    const z = Math.max(0.2, Math.min(10, R.rZoom.current * R.dmLocalZoom.current));
    R.rPanOffset.current = {
      x: R.rPanOffset.current.x + R.dmLocalPan.current.x,
      y: R.rPanOffset.current.y + R.dmLocalPan.current.y,
    };
    R.rZoom.current = z; setZoom(z);
    R.dmLocalPan.current = { x: 0, y: 0 }; R.dmLocalZoom.current = 1;
    R.dmPrivateReturnAnim.current = false;
    _broadcastState({});
  }, [R, _broadcastState]);

  const toggleAreaSelect = useCallback(() => {
    const next = !R.rAreaSelectMode.current;
    R.rAreaSelectMode.current = next; setAreaSelectMode(next);
    if (!next) R.rAreaSelectRect.current = null;
  }, [R]);

  // ── Keyboard handlers ─────────────────────────────────────────────────────
  const toggleShortcuts = useCallback(() => setShowShortcuts(v => !v), []);
  // Clic a una fila de la llista d'Escena: selecciona el token al canvas (com fer-hi clic).
  const selectToken = useCallback((id: string | number) => {
    setSelectedToken(id); R.rSelectedToken.current = id;
  }, [R]);
  // Clic dret a una fila del lateral: el mateix menú que fer clic dret al token al mapa
  // (també per als tokens que no es veuen a la pantalla ara mateix).
  const openTokenMenu = useCallback((id: string | number, x: number, y: number) => {
    selectToken(id);
    setContextMenu(tokenMenuFor(R, id, x, y));
  }, [R, selectToken]);
  // Enter passa el torn només a Jugar: a Preparar la barra de torns no es veu i un Enter
  // perdut passaria el torn sense que el DM ho veiés.
  const advanceTurnIfPlaying = useCallback(() => { if (mode === 'jugar') advanceTurn(); }, [mode, advanceTurn]);
  // Tecla N: nota ràpida al diari (obre el panell Història pel diari i enfoca el camp).
  const openQuickNote = useCallback(() => { setStoryTab('diari'); setStoryOpen(true); setNoteFocus(n => n + 1); }, []);
  useKeyboardHandlers(R, {
    setDrawTool, undo, redo, skipBossIntro, onQuickNote: openQuickNote,
    toggleCtrlPan, toggleShiftPan, toggleAreaSelect,
    onDeleteSelection, onDeleteToken,
    removeLastWall,
    finishWallChain,
    advanceTurn: advanceTurnIfPlaying, toggleShortcuts, setSpaceHeld, onTileRotate: rotateTile, onScene3dChange: () => _broadcastState({}),
    onBackToMap: () => backToMapRef.current(),
  });

  // ── Fitxers deixats a qualsevol lloc del canvas ────────────────────────────
  // Abans només es podien deixar a la caixa petita «Img/Vídeo» del panell lateral, i el text
  // de benvinguda del centre ho demanava, però el centre no acceptava res.
  // Obrir un mapa nou és començar a preparar-lo: graella, parets, llums.
  // Obrir una partida desada (fitxer, servidor, desat automàtic o la demo) és per jugar-la.
  // Un mapa d'imatge nou deixa enrere el mapa de caselles que hi hagués.
  const dropTileMap = useCallback(() => {
    if (!R.rTileMap.current) return;
    R.rTileMap.current = null; R.rTileRestore.current({ rebake: false });
    if (R.rDrawTool.current === 'tiles') setDrawTool('none');
  }, [R, setDrawTool]);
  const openNewMap = useCallback((f: File) => { switchMode('preparar'); dropTileMap(); return loadBg(f); }, [switchMode, loadBg, dropTileMap]);
  const openServerSession = useCallback((id: string) => { switchMode('jugar'); return serverLoadSession(id); }, [switchMode, serverLoadSession]);
  // La demo porta el grup: així es pot provar tot el camí (mapa → jugadors → TV) sense preparar res.
  const openDemo = useCallback(async () => {
    switchMode('jugar'); dropTileMap();
    await loadDemo();
    // Un moment després: el fons acaba d'entrar i el grup s'ha de centrar al mapa nou.
    setTimeout(() => { if (!R.rPlayers.current.length) addPartyRef.current(); }, 400);
  }, [R, switchMode, loadDemo, dropTileMap]);
  const openTileMap = useCallback(async (cols: number, rows: number) => {
    switchMode('preparar');
    await createTileMap(cols, rows);
    setDrawTool('tiles');
  }, [switchMode, createTileMap, setDrawTool]);
  const openTmx = useCallback(async (f: File) => {
    switchMode('preparar');
    try { await importTmx(f); } catch (err) { console.error('Error important el .tmx:', err); }
  }, [switchMode, importTmx]);

  // ── Importar: un sol botó (i deixar anar a sobre del canvas) per a tots els fitxers ─────
  // Es mira què és el fitxer (`lib/import/detect.ts`) i es carrega on toca. Abans hi havia
  // un botó per a cada cosa: mapa, partida, Tiled i mòduls.
  const openUvtt = useCallback(async (raw: unknown, name: string) => {
    let state;
    try { state = uvttToSession(raw, name); } catch (err) {
      notify(`«${name}» no s'ha pogut importar: ${err instanceof Error ? err.message : 'fitxer no vàlid'}.`);
      return;
    }
    switchMode('preparar'); dropTileMap();
    await applySessionState(state);
    notify(`Mapa importat: ${state.walls.length} parets, ${state.doors.length} portes, ${state.lights.length} llums i ${state.rooms.length} sales.`, 'info');
  }, [switchMode, dropTileMap, applySessionState, notify]);

  // Escenaris 3D del catàleg (només al PC del DM: sense assets, la llista és buida i el menú no surt).
  const [scenes3d, setScenes3d] = useState<{ id: string; nom: string }[]>([]);
  useEffect(() => {
    void loadCatalog().then(c => setScenes3d((c?.maps ?? []).filter(m => m.uvtt && (m.hi || m.lo)).map(m => ({ id: m.id, nom: m.nom }))));
  }, []);
  // «Obrir escenari 3D»: la imatge cenital (amb la graella calibrada, les parets, les portes i les
  // llums) entra pel mateix camí que un Universal VTT; després es marca l'escenari, que el 3D pinta.
  const openScene3D = useCallback(async (id: string) => {
    const m = mapById(await loadCatalog(), id);
    if (!m?.uvtt) { notify('Aquest escenari no és al catàleg d\'aquest PC.'); return; }
    let raw: unknown;
    try {
      const r = await fetch(assetUrl(m.uvtt));
      if (!r.ok) throw new Error(String(r.status));
      raw = await r.json();
    } catch { notify(`No s'ha pogut llegir l'escenari «${m.nom}».`); return; }
    await openUvtt(raw, `${m.nom}.dd2vtt`);
    R.rScene3d.current = { mapId: m.id, ...(m.tallSostre ? { tallSostre: m.tallSostre } : {}) };
    _broadcastState({});
    if (!three) setAppStyle('3d');
    wake();
  }, [openUvtt, notify, _broadcastState, three, setAppStyle]); // eslint-disable-line react-hooks/exhaustive-deps

  const importFile = useCallback(async (f: File) => {
    const byName = kindByName(f.name, f.type);
    if (!byName) { notify(`«${f.name}» no és un fitxer que es pugui importar. S'accepta: ${IMPORT_FORMATS}.`); return; }
    let raw: unknown, text = '';
    if (byName === 'json' || byName === 'uvtt') {
      try { text = await f.text(); raw = JSON.parse(text); } catch {
        notify(`«${f.name}» no es pot llegir (no és un JSON vàlid).`);
        return;
      }
    }
    const kind = byName === 'json' ? jsonKind(raw) : byName;
    if (!kind) { notify(`«${f.name}» no és cap fitxer que l'app conegui.`); return; }
    switch (kind) {
      case 'map': await openNewMap(f); return;
      case 'tmx': setPixel(true); await openTmx(f); return;
      case 'uvtt': await openUvtt(raw, f.name); return;
      case 'session': switchMode('jugar'); await applySessionState(raw as Record<string, unknown>); return;
      case 'module': {
        const r = importModules(text);
        const n = r.added.length + r.updated.length;
        notify(n ? `Escenes importades: ${[...r.added, ...r.updated].join(', ')}.${r.errors.length ? ` ${r.errors.join(' ')}` : ''}` : r.errors.join(' '), n ? 'info' : 'error');
        return;
      }
    }
  }, [notify, openNewMap, setPixel, openTmx, openUvtt, switchMode, applySessionState]);
  const importInputRef = useRef<HTMLInputElement>(null);
  const openImportPicker = useCallback(() => importInputRef.current?.click(), []);
  const onImportPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []); e.target.value = '';
    for (const f of files) await importFile(f);
  };

  const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onStageDragEnter = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    fileDragDepth.current += 1; setFileOver(true);
  };
  const onStageDragLeave = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
    if (fileDragDepth.current === 0) setFileOver(false);
  };
  // Criatura arrossegada des de la Biblioteca (v5.84): cau on es deixa anar.
  const isCreatureDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(CREATURE_MIME);
  const onStageDrop = (e: React.DragEvent) => {
    if (isCreatureDrag(e)) { e.preventDefault(); creatureDrag.add?.({ x: e.clientX, y: e.clientY }); creatureDrag.add = null; return; }
    if (!isFileDrag(e)) return;
    e.preventDefault();
    fileDragDepth.current = 0; setFileOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void importFile(f);
  };

  // ── Canvas-level callbacks ────────────────────────────────────────────────
  const onResetView = useCallback(() => {
    let z = 1, pan = { x: 0, y: 0 };
    // Mapa de caselles: es centra (i s'ajusta) el que hi ha pintat de debò, no el llenç sencer,
    // que pot ser molt més gran que el dibuix.
    const tm = R.rTileMap.current, cv = R.canvasRef.current, ms = R.rMapSize.current;
    const used = tm && usedBounds(tm);
    if (used && cv && ms && cv.clientWidth > 0 && cv.clientHeight > 0) {
      const M = 1;  // una casella de marge
      const cam = { cx: ((used.c0 + used.c1 + 1) / 2) * TILE, cy: ((used.r0 + used.r1 + 1) / 2) * TILE,
        w: (used.c1 - used.c0 + 1 + 2 * M) * TILE, h: (used.r1 - used.r0 + 1 + 2 * M) * TILE };
      let v = camToView(cam, cv.clientWidth, cv.clientHeight, ms.width, ms.height);
      const clamped = Math.min(10, Math.max(0.2, v.zoom));
      if (clamped !== v.zoom) {
        const k = v.zoom / clamped;   // el mateix centre, amb l'amplada de vista que dona el zoom permès
        v = camToView({ ...cam, w: cam.w * k, h: cam.h * k }, cv.clientWidth, cv.clientHeight, ms.width, ms.height);
      }
      z = v.zoom; pan = v.pan;
    }
    R.rZoom.current = z; setZoom(z);
    R.rPanOffset.current = pan;
    _broadcastState({});
  }, [_broadcastState]); // eslint-disable-line react-hooks/exhaustive-deps

  const onToggleEnemyHighlight = useCallback(() => {
    const next = !R.rEnemyHighlight.current;
    R.rEnemyHighlight.current = next; setEnemyHighlight(next);
    if (next) R.highlightStartRef.current = performance.now();
    else { R.rHighlightAlpha.current = 0; R.highlightStartRef.current = null; }
    _broadcastState({});
  }, [_broadcastState]); // eslint-disable-line react-hooks/exhaustive-deps

  // Graella visible / amagada (menú Vista, als dos modes). La configuració és al panell de
  // Graella de Preparar; aquí només s'ensenya o s'amaga, sense obrir el calibratge.
  const toggleGridVisible = useCallback(() => {
    const nv = !R.rGridVisible.current;
    R.rGridVisible.current = nv; setGridVisible(nv);
    if (!nv && R.rGridCalibrating.current) { R.rGridCalibrating.current = false; setGridCalibrating(false); }
    _broadcastState({});
  }, [R, _broadcastState]);

  const onToggleHighlightLocked = useCallback(() => {
    const next = !R.rHighlightLocked.current;
    R.rHighlightLocked.current = next; setHighlightLocked(next);
  }, [R]);

  const onZoomChange = useCallback((z: number) => {
    R.rZoom.current = z; setZoom(z); _broadcastState({});
  }, [_broadcastState]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Escena: imatge o vídeo de fons + text en subtítols (pestanya «Escena») ───
  const scene = useSceneShow({
    bcRef: R.bcRef, wsRef: R.wsRef,
    hideOthers: () => dialogEndRef.current(),
  });
  const { setOpen: setSceneOpen, hide: hideScene, resend: resendScene, activeRef: sceneActiveRef } = scene;
  useEffect(() => {
    sceneResendRef.current = resendScene;
    sceneHideRef.current = () => { if (sceneActiveRef.current) hideScene(); };
  }, [resendScene, hideScene, sceneActiveRef]);

  // Mòbil: tocar una criatura de la Biblioteca tanca el calaix (es veu al mapa) i deixa la píndola «＋1».
  const afterLibraryAdd = (name: string, again: () => void) => {
    setDrawerOpen(false);
    setLastAdded(l => ({ key: Date.now(), name, count: l && l.name === name ? l.count + 1 : 1, again }));
  };

  // ── Panell «Mostrar als jugadors» (pestanyes Escena / Diàleg / Fitxa) ───────
  const [showPeek, setShowPeek] = useState(false);
  const openShowTab = useCallback((t: ShowTab) => {
    // Al mòbil només hi cap un panell: Mostrar (també des de «Llegir» d'un moment) tanca l'Aventura i les accions.
    if (compact) { setStoryOpen(false); setActionsOpen(false); }
    setShowPeek(false);
    setShowTab(t);
    setSceneOpen(t === 'escena');
    setDialogOpen(t === 'dialeg');
    setSheetOpen(t === 'fitxa');
    setCinemaOpen(t === 'cinema');
  }, [setSceneOpen, compact]);
  /** Menú del token › Cinemàtica: la pestanya del panell Mostrar, amb aquest token com a boss. */
  const openSceneConfig = useCallback(() => {
    if (!contextMenu || contextMenu.isPaintedZone) return;
    setCinemaId(String(contextMenu.id));
    setContextMenu(null);
    openShowTab('cinema');
  }, [contextMenu, openShowTab]);
  const closeShowPanel = useCallback(() => { setSceneOpen(false); setDialogOpen(false); setSheetOpen(false); setCinemaOpen(false); }, [setSceneOpen]);
  useEffect(() => { closeShowRef.current = closeShowPanel; }, [closeShowPanel]);
  const showPanelOpen = scene.open || dialogOpen || sheetOpen || cinemaOpen;
  // Mòbil: el panell Mostrar plegat (només la capçalera, `showPeek`). Tocar el mapa el plega; tancar-lo ho oblida.
  useEffect(() => { if (!showPanelOpen) setShowPeek(false); }, [showPanelOpen]); // eslint-disable-line react-hooks/set-state-in-effect
  useEffect(() => {
    if (!compact || !showPanelOpen || showPeek) return;
    const onDown = (e: PointerEvent) => { if ((e.target as Element | null)?.tagName === 'CANVAS') setShowPeek(true); };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [compact, showPanelOpen, showPeek]);
  // Al mòbil, «Mostrar» la Narració tanca el panell (com el Diàleg): el panell tapa mig mapa i
  // «A LA TV» ja té ▶ (frase següent) i Treure. Per tornar-hi, el botó Mostrar de la dreta.
  const sceneWasActive = useRef(scene.active);
  useEffect(() => {
    if (compact && scene.active && !sceneWasActive.current) closeShowPanel();
    sceneWasActive.current = scene.active;
  }, [compact, scene.active, closeShowPanel]);

  // ── Diàlegs de personatges (pestanya «Diàleg», veure `useDialog`) ─────────
  const dlg = useDialog(R, {
    broadcast: () => _broadcastState({}),
    hideOthers: () => sceneHideRef.current(),
    launchBossIntro,
  });
  useEffect(() => { dialogEndRef.current = () => { if (R.rDialog.current) dlg.end(); }; dialogsChangedRef.current = dlg.reloadDialogs; });

  const [dialogDraft, setDialogDraft] = useState<DialogDraft>(EMPTY_DRAFT);
  // Tokens de l'escena per relacionar-hi els noms del guió (de l'estat, no dels refs).
  const sceneTokenList = useMemo(() => [
    ...players.map(p => ({ key: `pl_${p.id}`, name: p.name })),
    ...libEnemies.map(e => ({ key: `lib_${e.id}`, name: e.name })),
  ], [players, libEnemies]);
  const saveDraft = useCallback((d: DialogDraft) => {
    if (!d.owner) return;
    const id = d.id ?? Math.random().toString(36).slice(2, 10);
    dlg.saveDialog(d.owner, { id, title: d.title.trim() || 'Diàleg', script: d.script, cast: d.cast, afterBoss: d.afterBoss });
    setDialogDraft({ ...d, id });
  }, [dlg]);
  const startDraft = useCallback((d: DialogDraft) => {
    setDialogDraft(d);
    // El panell es tanca: el DM ha de veure l'escena, i la barra de control ja ho té tot.
    closeShowPanel();
    dlg.start({ title: d.title.trim() || 'Diàleg', script: d.script, cast: d.cast, cps: d.cps, afterBossOf: d.afterBoss ? d.owner : null });
  }, [dlg, closeShowPanel]);

  const toggleShowPanel = useCallback(() => {
    if (showPanelOpen) { closeShowPanel(); return; }
    // Si ara mateix s'està mostrant alguna cosa, s'obre per aquella pestanya.
    openShowTab(dlg.ui ? 'dialeg' : scene.active ? 'escena' : sheetShowId ? 'fitxa' : showTab);
  }, [showPanelOpen, closeShowPanel, openShowTab, scene.active, showTab, dlg.ui, sheetShowId]);

  // ── Fitxa a les pantalles de jugador (camp pesat `sheet` del STATE) ────────
  /** Foto de la fitxa amb les parts triades; el retrat i el color, del jugador que la porta. */
  const sheetFor = useCallback((id: string, parts: string[]) => {
    const c = chars.characters.find(ch => ch.id === id);
    if (!c) return null;
    const pl = players.find(p => characterFor(p, chars.characters)?.id === id);
    return buildSheetShow(c, parts, { color: pl?.color, sprite: pixel ? pl?.sprite : undefined, portrait: pl?.portrait });
  }, [chars.characters, players, pixel]);
  const showSheet = useCallback(() => {
    if (!sheetSel) return;
    const sh = sheetFor(sheetSel, sheetParts);
    if (!sh) return;
    R.rSheetShow.current = sh; setSheetShowId(sh.id); _broadcastState({});
    // Al mòbil el panell es tanca: el DM vol veure el mapa i «A LA TV» ja té Treure.
    if (compact) closeShowPanel();
  }, [R, sheetSel, sheetParts, sheetFor, _broadcastState, compact, closeShowPanel]);
  const hideSheet = useCallback(() => {
    R.rSheetShow.current = null; setSheetShowId(null); _broadcastState({});
  }, [R, _broadcastState]);
  useEffect(() => {
    backToMapRef.current = () => {
      sceneHideRef.current();
      dialogEndRef.current();
      if (R.rSheetShow.current) hideSheet();
    };
  }, [R, hideSheet]);
  // Mentre es mostra: si canvien les parts, l'experiència o el retrat, les pantalles es refresquen.
  useEffect(() => {
    const cur = R.rSheetShow.current;
    if (!cur || sheetSel !== cur.id) return;
    const sh = sheetFor(cur.id, sheetParts);
    if (sh && JSON.stringify(sh) !== JSON.stringify(cur)) { R.rSheetShow.current = sh; _broadcastState({}); }
  }, [R, sheetSel, sheetParts, sheetFor, _broadcastState]);

  /** «Afegir el grup» (v5.93): un token per fitxa, amb l'aspecte desat a la fitxa; sense fitxes, el grup per defecte. */
  const addParty = useCallback(() => {
    loadParty(partyFromCharacters(chars.characters, R.rPlayers.current, DEFAULT_PARTY, PARTY_PALETTE));
  }, [loadParty, chars.characters, R]);
  useEffect(() => { addPartyRef.current = addParty; }, [addParty]);
  /** Figureta i retrat: es desen també a la fitxa (`sheet.look`), perquè la propera partida surtin iguals. */
  const setPlayerLookAndSheet = useCallback((id: number, look: { sprite?: string; portrait?: string | undefined }) => {
    setPlayerLook(id, look);
    const pl = R.rPlayers.current.find(p => p.id === id);
    const c = pl ? characterFor(pl, chars.characters) : null;
    if (!c) return;
    const next = { ...lookOf(c), color: pl!.color, ...look };
    if (JSON.stringify(next) !== JSON.stringify(lookOf(c))) void chars.update(c.id, { sheet: { ...(c.sheet ?? {}), look: next } });
  }, [setPlayerLook, chars, R]);

  // Vida màxima de cada jugador = la de la seva fitxa (font de veritat, també sense connexió).
  useEffect(() => {
    const pairs = players.flatMap(p => {
      const c = characterFor(p, chars.characters);
      return c && c.hpMax !== p.hpMax ? [{ id: p.id, hpMax: c.hpMax }] : [];
    });
    if (pairs.length) syncPlayersHpMax(pairs);
  }, [players, chars.characters, syncPlayersHpMax]);
  // Visió a les fosques (v5.46): els jugadors que encara no en tenen, la de la raça de la seva fitxa.
  useEffect(() => {
    const pairs = players.flatMap(p => {
      if (p.darkvisionFt !== undefined) return [];
      const c = characterFor(p, chars.characters);
      return c ? [{ id: p.id, ft: darkvisionForRace(c.race) }] : [];
    });
    if (pairs.length) fillPlayersDarkvision(pairs);
  }, [players, chars.characters, fillPlayersDarkvision]);
  /** Canviar la vida màxima d'un jugador amb fitxa la canvia també a la fitxa (si no, es desfaria). */
  const setPlayerHpMaxAndSheet = useCallback((id: number, hpMax: number) => {
    setPlayerHpMax(id, hpMax);
    const pl = players.find(p => p.id === id);
    const c = pl ? characterFor(pl, chars.characters) : null;
    if (c && c.hpMax !== hpMax) void chars.update(c.id, { hpMax: Math.max(1, Math.round(hpMax)) });
  }, [setPlayerHpMax, players, chars]);

  // ── Experiència ────────────────────────────────────────────────────────────
  /**
   * Acabar el combat: si hi ha enemics derrotats amb XP i jugadors amb fitxa, prepara el
   * repartiment (finestra «Experiència del combat») abans de tancar-lo.
   */
  const finishCombat = useCallback(() => {
    const t = R.rTurn.current;
    if (t.active && chars.status !== 'loading') {
      const enemies: XpAward['enemies'] = [];
      for (const id of t.order) {
        const key = String(id);
        if (key.startsWith('pl_') || !R.rDefeated.current[key]) continue;
        const en = R.rLibEnemies.current.find(e => `lib_${e.id}` === key);
        if (en?.xp) enemies.push({ name: en.name, xp: en.xp });
      }
      const players = t.order.filter(id => String(id).startsWith('pl_')).flatMap(id => {
        const pl = R.rPlayers.current.find(p => `pl_${p.id}` === String(id));
        if (!pl) return [];
        const c = characterFor(pl, chars.characters);
        return [{ key: String(id), name: pl.name, characterId: c?.id ?? null, characterName: c?.name ?? null, defeated: isDown(pl) || !!R.rDefeated.current[String(id)] }];
      });
      if (enemies.length && players.some(p => p.characterId)) {
        setXpAward({ awardId: `combat-${Date.now().toString(36)}`, enemies, players });
      }
    }
    if (t.active) {
      const nameOf = (key: string) => key.startsWith('pl_')
        ? R.rPlayers.current.find(p => `pl_${p.id}` === key)?.name
        : R.rLibEnemies.current.find(e => `lib_${e.id}` === key)?.name;
      const down = new Set(R.rPlayers.current.filter(isDown).map(p => `pl_${p.id}`));
      const keys = t.order.map(String).filter(k => R.rDefeated.current[k] || down.has(k));
      const foes = keys.filter(k => !k.startsWith('pl_')).flatMap(k => nameOf(k) ?? []);
      const fallen = keys.filter(k => k.startsWith('pl_')).flatMap(k => nameOf(k) ?? []);
      logJournal('combat',
        `Combat acabat · ${t.round} ${t.round === 1 ? 'ronda' : 'rondes'}${foes.length ? ` · derrotats: ${foes.join(', ')}` : ''}${fallen.length ? ` · a terra: ${fallen.join(', ')}` : ''}`,
        { data: { ended: true, rounds: t.round, defeated: foes, fallen, log: combatLogRef.current.map(({ round, text, tone }) => ({ round, text, tone })) } });
    }
    endTurnCombat();
  }, [R, chars.status, chars.characters, endTurnCombat]);
  const confirmXpAward = useCallback(async (awards: { id: string; amount: number }[], total: number) => {
    if (!xpAward) return;
    setXpBusy(true);
    const names = xpAward.enemies.map(e => e.name).join(', ');
    const res = await chars.awardBatch(awards, { reason: `Combat: ${names}`.slice(0, 120), source: 'combat', awardId: xpAward.awardId });
    setXpBusy(false);
    if (res) {
      const who = awards.flatMap(a => chars.characters.find(c => c.id === a.id)?.name ?? []);
      logJournal('xp', `XP repartida: ${total} entre ${who.length ? who.join(', ') : `${awards.length} personatges`}`, { data: { total, to: who } });
      notify(`Repartides ${total} XP entre ${awards.length} ${awards.length === 1 ? 'personatge' : 'personatges'}.`, 'info');
      setXpAward(null);
    }
  }, [xpAward, chars, notify]);
  const characterMenu = useMemo(() => ({
    characters: chars.characters, status: chars.status, pending: chars.pending,
    onLink: (playerId: number, characterId: string | undefined) => setPlayerCharacter(playerId, characterId),
    onAward: (id: string, amount: number, reason: string) => {
      void chars.award(id, amount, { reason, source: 'dm', awardId: `dm-${Date.now().toString(36)}` }).then(c => {
        if (c) notify(`${amount > 0 ? '+' : ''}${amount} XP a ${c.name} (${c.xp} XP).`, 'info');
      });
    },
    onLevelUp: (id: string, level: number) => {
      void chars.update(id, { level }).then(c => { if (c) notify(`${c.name} puja a nivell ${level}.`, 'info'); });
    },
    onShowSheet: (id: string) => { setSheetSel(id); openShowTab('fitxa'); },
    onRest: (playerId: number, kind: 'short' | 'long') => {
      const pl = R.rPlayers.current.find(p => p.id === playerId);
      if (!pl) return;
      const key = `pl_${playerId}`;
      // Curt: torna el que és de descans curt (7). Llarg: tot el que té gastat.
      const cur = rPowerSpent.current;
      const mine = Object.fromEntries(Object.entries(cur[key] ?? {}).filter(([, v]) => kind === 'long' ? false : v !== REST_SPENT.short));
      const next = { ...cur }; if (Object.keys(mine).length) next[key] = mine; else delete next[key];
      setSpent(next);
      if (kind === 'long' && pl.hp < pl.hpMax) adjustPlayerHp(playerId, pl.hpMax - pl.hp);
      notify(kind === 'long' ? `${pl.name}: descans llarg (vida i habilitats recuperades).` : `${pl.name}: descans curt (habilitats recuperades).`, 'info');
    },
    onAdjustAmmo: (id: string, name: string, delta: number) => {
      const ch = chars.characters.find(c => c.id === id);
      const next = ch ? adjustAmmo(sheetOf(ch), name, delta) : null;
      if (ch && next) void chars.update(id, { sheet: { ...ch.sheet, ammo: next } });
    },
  }), [chars, notify, setPlayerCharacter, openShowTab]);

  // ── Text que deixa un mòdul de la Història ─────────────────────────────────
  // Obre la pestanya Escena i hi escriu el text; el DM el mostra als jugadors quan vulgui.
  const { setText: setSceneText } = scene;
  const showTextInScene = useCallback((text: string) => {
    setSceneText(text);
    openShowTab('escena');
  }, [setSceneText, openShowTab]);

  // ── Història: el que un mòdul pot fer sobre l'escena, i el diari ───────────
  // Càpsules: l'Escena desada es carrega al panell i, si cal, es mostra i el text comença sol.
  const { snapshot: sceneSnapshot, loadPreset: loadScenePreset, show: showScene, primary: scenePrimary } = scene;
  const playCapsuleScene = useCallback((s: CapsuleScene, autoShow: boolean) => {
    loadScenePreset(s);
    openShowTab('escena');
    // Deixa que el panell es munti i el motor de text es construeixi abans de mostrar.
    if (autoShow) setTimeout(() => { showScene(); if (s.text.trim()) scenePrimary(); }, 250);
  }, [loadScenePreset, openShowTab, showScene, scenePrimary]);

  const story = useStory(R, {
    setLibEnemies, setPos, broadcast: () => _broadcastState({}), notify,
    showText: showTextInScene, startDialog: dlg.start, sceneTokens: sceneTokenList,
    removeLibEnemy, sceneSnapshot, playScene: playCapsuleScene, mapName: bgName,
  });
  useJournalWatchers(R, { rooms, defeated, players, bgLoaded, bgName });

  // ── Computed ───────────────────────────────────────────────────────────────
  // Enemics de l'escena que poden entrar en una cinemàtica de grup (biblioteca).
  const sceneFoes = useMemo(() => [
    ...libEnemies.map(en => ({ id: `lib_${en.id}`, name: en.name })),
  ], [libEnemies]);
  // El boss de la pestanya Cinemàtica: el triat (si encara és al mapa) o, si no, el primer enemic.
  const cinemaTarget = useMemo(() => {
    const pl = players.find(p => `pl_${p.id}` === cinemaId);
    const f = pl ? { id: cinemaId!, name: pl.name } : sceneFoes.find(x => x.id === cinemaId) ?? sceneFoes[0];
    if (!f) return null;
    return { id: f.id, name: f.name, tokenPos: (pos[f.id] ?? null) as Point | null };
  }, [sceneFoes, players, cinemaId, pos]);

  /** Tirada de salvació apuntada pel DM: canvia l'estat i deixa la línia a l'historial del combat. */
  const handleDeathSave = (id: number, a: DeathSaveAction) => {
    const name = tokNameOf(`pl_${id}`), at = Date.now();
    recordDeathSave(id, a);
    const pl = R.rPlayers.current.find(p => p.id === id);
    const d = pl?.deathSaves;
    const end = d && a !== 'die' && a !== 'spare' ? (d.f >= 3 ? ' · tres fallades' : d.s >= 3 ? ' · queda estable' : '') : '';
    const text: Record<DeathSaveAction, string> = {
      ok: 'èxit a la salvació contra la mort', ko: 'fallada a la salvació contra la mort', nat20: "20 natural, s'aixeca amb 1 PV",
      nat1: '1 natural, dues fallades', stable: 'queda estable', die: 'mor', spare: 'encara resisteix',
    };
    attachUndoSide(undoLogSide(logCombat(`${name}: ${text[a]}${end}`, a === 'nat20' || a === 'stable' ? 'heal' : 'effect'), undefined, at));
  };

  // Fitxa dels tokens (vida, camps): la fan servir el menú del clic dret i el panell d'accions.
  const tokenEdit = {
    players, libEnemies, tokenSizeOverride, gridSize,
    onRenamePlayer: renamePlayer, onAdjustPlayerHp: (id: number, d: number) => adjustPlayerHp(id, d), defeated, onDeathSave: handleDeathSave, onSetPlayerHpMax: setPlayerHpMaxAndSheet,
    onSetPlayerSpeed: setPlayerSpeed, onSetPlayerVision: setPlayerVision, onSetPlayerDarkvision: setPlayerDarkvision, onSetPlayerCanMove: setPlayerCanMove,
    onAdjustLibHp: adjustLibEnemyHp, onSetLibProps: setLibEnemyProps,
    onSetTokenSize: setTokenSize,
    pixel, onSetPlayerLook: setPlayerLookAndSheet,
  };
  // Accions (columna i moll): en combat, el token del torn (o el triat a mà); fora, el triat o el seleccionat.
  const selKey = selectedToken !== null && /^(pl|lib)_/.test(String(selectedToken)) ? String(selectedToken) : null;

  const colVisible = bgLoaded && mode === 'jugar' && colOpen;
  const combatColumn = bgLoaded && mode === 'jugar' ? (
    <CombatColumn
      turn={turn} players={players} libEnemies={libEnemies} defeated={defeated} conditions={conditions} onToggleCondition={toggleCondition}
      pixel={pixel} log={combatLog} characters={chars.characters}
      tokenGroupsRef={R.rTokenGroups} groupNamesRef={R.rGroupNames}
      onStart={startTurnCombat} onEnd={finishCombat} onAdvance={advanceTurn} onAdvanceRound={advanceRound}
      onRecoverTurn={recoverTurn} onReorder={reorderTurn}
      selectedKey={selKey} pickKey={actionsPick} onPick={setActionsPick}
      onSelectToken={selectToken}
      onTokenMenu={(k, e) => openTokenMenu(k, e.clientX, e.clientY)}
      edit={tokenEdit} getArmed={getArmedAction}
      actions={{
        characters: chars.characters, powerSpent,
        onAttack: attackFromToken, onCastPower: castPower, onCastSpell: castSpellFromKey,
        onAdjustAmmo: characterMenu.onAdjustAmmo,
      }} />
  ) : null;

  // ── JSX ───────────────────────────────────────────────────────────────────
  /** Ordres de la paleta (Ctrl+K): es construeixen en obrir-la, amb l'estat d'aquell moment. */
  const buildCommands = (): Command[] => {
    const tool = (id: DrawTool, label: string, keys: string, extra = ''): Command =>
      ({ id: `tool_${id}`, label, group: 'Eines', keys, extra, run: () => setDrawTool(id) });
    const list: Command[] = [];
    if (bgLoaded) {
      list.push(
        tool('none', 'Selecció', 'V', 'seleccionar moure'),
        tool('pen', 'Dibuix: ploma', '1', 'dibuixar llapis'),
        tool('eraser', 'Dibuix: goma', '2', 'esborrar'),
        tool('shape', 'Màgies i efectes', '3', 'conjur area zona'),
        tool('pointer', 'Senyal i regla', '4', 'mesurar distancia punter'),
        tool('wall', 'Parets i portes', '5', 'sales boira'),
        tool('light', 'Llums', '6', 'torxa'),
        ...(pixel && R.rTileMap.current ? [tool('tiles', 'Construir', '7', 'caselles paleta pintar')] : []),
        tool('terrain', 'Terreny difícil', '8'),
        { id: 'area', label: 'Selecció múltiple', group: 'Eines', keys: 'A', extra: 'rectangle', run: toggleAreaSelect },
      );
    }
    list.push(
      { id: 'mode_prep', label: 'Mode Preparar', group: 'Mode', extra: 'construir', run: () => switchMode('preparar') },
      { id: 'mode_play', label: 'Mode Jugar', group: 'Mode', run: () => switchMode('jugar') },
      { id: 'tv_open', label: 'Obrir la pantalla de la TV', group: 'TV', extra: 'jugadors pantalla finestra', run: () => openPlayerWindow() },
      { id: 'tv_narr', label: 'Mostrar: Narració', group: 'TV', extra: 'escena text imatge subtitols', run: () => openShowTab('escena') },
      { id: 'tv_dlg', label: 'Mostrar: Diàleg', group: 'TV', extra: 'parlar', run: () => openShowTab('dialeg') },
      { id: 'tv_sheet', label: 'Mostrar: Fitxa', group: 'TV', extra: 'personatge', run: () => openShowTab('fitxa') },
      { id: 'tv_cinema', label: 'Mostrar: Cinemàtica', group: 'TV', extra: 'boss presentacio entrada', run: () => openShowTab('cinema') },
      { id: 'tv_back', label: 'Treure el que es mostra (tornar al mapa)', group: 'TV', keys: 'B', extra: 'amagar ocultar', run: () => backToMapRef.current() },
      { id: 'tv_phos', label: phosphor ? 'Apagar el Mode Fòsfor' : 'Encendre el Mode Fòsfor', group: 'TV', extra: 'crt retro', run: () => setPhosphor(!phosphor) },
      { id: 'party', label: 'Afegir el grup', group: 'Jugadors', extra: 'divas jugadors', run: addParty },
      { id: 'story', label: 'Obrir l\'Aventura', group: 'Aventura', extra: 'historia modul escena', run: () => { setStoryTab('modul'); setStoryOpen(true); } },
      { id: 'note', label: 'Nota ràpida al diari', group: 'Aventura', keys: 'N', run: openQuickNote },
      { id: 'journal', label: 'Obrir el diari de la sessió', group: 'Aventura', run: () => { setStoryTab('diari'); setStoryOpen(true); } },
      { id: 'import', label: 'Importar un mapa, una partida o una aventura', group: 'Partida', extra: 'obrir fitxer', run: openImportPicker },
    );
    if (bgLoaded) {
      list.push(
        { id: 'export', label: 'Exportar la partida (.json)', group: 'Partida', extra: 'desar guardar fitxer', run: saveSession },
        { id: 'save', label: 'Desar ara', group: 'Partida', extra: 'guardar', run: () => void autosaveNow() },
        { id: 'grid', label: gridVisible ? 'Amagar la graella als jugadors' : 'Mostrar la graella als jugadors', group: 'Vista', extra: 'quadricula', run: toggleGridVisible },
        { id: 'resetview', label: 'Restablir la vista (zoom 100%)', group: 'Vista', extra: 'centrar', run: onResetView },
        { id: 'private', label: shiftPanActive ? 'Tornar a la vista compartida' : 'Vista privada (els jugadors no et segueixen)', group: 'Vista', keys: 'Maj', run: () => setPrivateView(!shiftPanActive) },
        { id: 'sidebar', label: sidebarOpen ? 'Amagar el panell lateral' : 'Mostrar el panell lateral', group: 'Vista', run: () => setSidebarOpen(!sidebarOpen) },
        { id: 'lib', label: 'Biblioteca de criatures', group: 'Criatures', extra: 'bestiari enemics', run: () => { setSidebarOpen(true); setSidebarTab('biblioteca'); } },
      );
      if (turn.active) list.push({ id: 'turn', label: 'Passar el torn', group: 'Combat', keys: 'Enter', run: advanceTurnIfPlaying });
      for (const t of ENEMY_TEMPLATES) list.push({ id: `add_${t.id}`, label: `Afegir ${t.name}`, group: 'Criatures', extra: `${t.group ?? ''} enemic`, run: () => addLibEnemy(t) });
    }
    list.push({ id: 'help', label: 'Totes les dreceres', group: 'Ajuda', keys: '?', run: toggleShortcuts });
    return list;
  };

  return (
    <div className="full-stage dm-root" style={{ display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, fontFamily: 'system-ui,sans-serif', overflow: 'hidden' }}>

      {/* ── Barra superior ───────────────────────────────────────────────── */}
      <TopBar
        music={music}
        mapName={bgLoaded ? bgName : null}
        sidebarOpen={sideOpen} onToggleSidebar={toggleSide}
        mode={mode} onModeChange={switchMode}
        undoLabel={undoNext.undo} onUndo={undo} redoLabel={undoNext.redo} onRedo={redo}
        playerScreens={playerScreens} camAr={camAr} onOpenPlayer={openPlayerWindow}
        phosphor={phosphor} onTogglePhosphor={() => setPhosphor(!phosphor)}
        board={{ on: boardOn, widthCm: boardCm, hasGrid: gridSize > 0, follow: boardFollow }} onToggleBoard={toggleBoard}
        onBoardWidth={cm => setBoardCmStr(cm > 0 ? String(cm) : '')} onCenterBoard={centerBoardHere}
        onToggleFollow={setBoardFollow} onCenterParty={centerBoardOnParty}
        onOpenTable={() => { openPlayerWindow(true); if (boardCm > 0 && gridSize > 0) toggleBoard(true); }}
        onOpenBoard={() => { if (!openBoard()) notify("El navegador no ha deixat obrir el tauler de missions: permet les finestres emergents d'aquesta pàgina."); }}
        autosaveEnabled={autosaveEnabled} autosaveAt={autosaveAt} autosaveFailing={autosaveFailing}
        onToggleAutosave={toggleAutosave} onSaveNow={() => void autosaveNow()}
        onExport={saveSession} onImport={openImportPicker}
        onOpenServer={serverSessionsEnabled ? () => setShowServerSessions(true) : undefined}
        scenes3d={scenes3d} onOpenScene3D={openScene3D}
        bgOpacity={bgOpacity} onBgOpacityChange={onBgOpacityChange}
        gridVisible={gridVisible} onToggleGrid={toggleGridVisible}
        enemyHighlight={enemyHighlight} highlightLocked={highlightLocked}
        onToggleEnemyHighlight={onToggleEnemyHighlight} onToggleHighlightLocked={onToggleHighlightLocked}
        onShowShortcuts={toggleShortcuts}
        onShowPalette={() => setPaletteOpen(true)}
        pixel={pixel} onSetPixel={setPixel} appStyle={appStyle} onSetAppStyle={setAppStyle}
      />

      {/* Desat automàtic que falla: un avís que es veu, amb l'única sortida (exportar). Abans només
          ho deia la icona del menú Partida i la seva finestreta. */}
      {bgLoaded && autosaveEnabled && autosaveFailing && (
        <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '6px 12px', background: tint(C.enemy, 0.16), borderBottom: `1px solid ${tint(C.enemy, 0.4)}`, color: C.bright, fontSize: FS.sm }}>
          <span>No es pot desar automàticament (navegador ple o finestra privada).</span>
          <Button size="sm" variant="primary" onClick={saveSession}>Exportar la partida</Button>
        </div>
      )}

      {/* Context d'apilament propi (zIndex 0): els menús de la barra queden sempre per sobre
          del que hi ha a l'escenari. */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative', zIndex: 0 }}>

      {/* ── Left sidebar ─────────────────────────────────────────────────── */}
      {/* Plegable: s'anima l'amplada del contenidor i el contingut manté els seus 270 px (no es
          reorganitza a mig plegar). `inert` perquè el Tab no entri al que no es veu. El canvas
          ja s'adapta sol a la mida nova (el tick la mira cada frame). */}
      {/* Mòbil: el lateral és un calaix per sobre del mapa (el mapa es queda tota l'amplada). */}
      {compact && sideOpen && (
        <div onClick={() => setDrawerOpen(false)} style={{ position: 'absolute', inset: 0, zIndex: 29, background: 'rgba(0,0,0,0.45)' }} />
      )}
      {compact && !sideOpen && (
        <div {...edgeSwipe.handlers} aria-hidden style={{ position: 'absolute', top: 56, left: 0, bottom: 90, width: 14, zIndex: 28, touchAction: 'none' }} />
      )}
      <div {...(compact ? drawerSwipe.handlers : {})} style={compact ? {
        touchAction: 'pan-y',
        position: 'absolute', top: 0, left: 0, bottom: 0, zIndex: 30, width: 'min(310px, 88vw)', background: C.bg,
        borderRight: `1px solid ${C.border}`, boxShadow: sideOpen ? SHADOW.menu : 'none', overflow: 'hidden',
        transform: sideOpen ? 'none' : 'translateX(-105%)', transition: 'transform .22s ease',
        ...drawerSwipe.style,
        paddingLeft: 'env(safe-area-inset-left)', paddingBottom: 'env(safe-area-inset-bottom)',
      } : { width: sidebarOpen ? SIDEBAR_W : 0, flexShrink: 0, overflow: 'hidden', borderRight: sidebarOpen ? `1px solid ${C.border}` : 'none', transition: 'width .2s ease' }}>
      <div inert={!sideOpen} style={{ width: compact ? '100%' : SIDEBAR_W, height: '100%', display: 'flex', flexDirection: 'column' }}>
        {/* Tab bar */}
        <div style={{ display: 'flex', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          {/* Mapa només a Preparar (i primera). Escena i Biblioteca, als dos modes: col·locar
              enemics és preparar, però afegir-ne un a mitja partida també passa. */}
          {(mode === 'preparar'
            ? [['mapa', 'Mapa'], ['escena', 'En joc'], ['biblioteca', 'Biblioteca']] as const
            : [['escena', 'En joc'], ['biblioteca', 'Biblioteca']] as const
          ).map(([tab, label]) => (
            <button key={tab} onClick={() => setSidebarTab(tab)}
              style={{ flex: 1, padding: '8px 4px', fontSize: FS.xs, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', border: 'none', cursor: 'pointer', background: sidebarTab === tab ? tint(C.accent, 0.09) : 'transparent', color: sidebarTab === tab ? C.accent : C.dim, borderBottom: sidebarTab === tab ? `2px solid ${C.accent}` : '2px solid transparent' }}>
              {label}
            </button>
          ))}
        </div>

        {/* Tab content (barra de desplaçament pròpia: discreta i amagada en repòs) */}
        <ScrollArea style={{ flex: 1 }}>
          {sidebarTab === 'escena' && (
            <>
              <PlayersPanel
                players={players} newPName={newPName} setNewPName={setNewPName}
                newPColor={newPColor} setNewPColor={setNewPColor}
                newPHpMax={newPHpMax} setNewPHpMax={setNewPHpMax}
                onAdd={() => { addPlayer(newPName, newPColor, newPHpMax); setNewPName(''); }}
                onAdjustHp={adjustPlayerHp} onLoadParty={addParty}
                selectedToken={selectedToken} onSelect={selectToken} onMenu={openTokenMenu} defeated={defeated}
                pixel={pixel} onSetPortrait={(id, url) => setPlayerLookAndSheet(id, { portrait: url })}
              />
              <SceneEnemiesPanel
                libEnemies={libEnemies} defeated={defeated} selectedToken={selectedToken}
                onSelect={selectToken} onMenu={openTokenMenu}
                onToggleLibVis={toggleLibEnemyVisibility} onAdjustLibHp={adjustLibEnemyHp}
                onRemoveLib={removeLibEnemy}
                onOpenLibrary={() => setSidebarTab('biblioteca')} pixel={pixel}
              />
            </>
          )}
          {sidebarTab === 'mapa' && mode === 'preparar' && (
            <>
              {pixel && (
                <PixelMapPanel tileMapSize={tileMapSize}
                  onCreate={(c, r) => void openTileMap(c, r)}
                  onEdit={() => setDrawTool('tiles')} />
              )}
              {bgLoaded && (
                <RoomsPanel
                  rooms={rooms} lights={lights} wallsCount={walls.length}
                  selectedLightId={lightSelectedId}
                  hoveredRoomRef={R.rHoveredRoomId}
                  onSetRoomDark={handleSetRoomDark} onToggleRoomReveal={handleToggleRoomReveal}
                  onRenameRoom={renameRoom} onDeleteRoom={deleteRoom}
                  onSetRoomMusic={setRoomMusic} musicReady={music.status === 'ready'}
                  onAddDoor={handleAddDoorToRoom} onResetExplored={onResetExplored}
                  onSelectLight={selectLight} onRemoveLight={removeLight}
                />
              )}
            </>
          )}
          {sidebarTab === 'biblioteca' && (
            <EnemyLibraryPanel
              libEnemies={libEnemies}
              onAddEnemy={compact ? (t, at) => { addLibEnemy(t, at); if (!at) afterLibraryAdd(t.name, () => addLibEnemy(t)); } : addLibEnemy}
              onAddDbEnemy={compact ? (en, at) => { addDbEnemy(en, at); if (!at) afterLibraryAdd(en.name, () => addDbEnemy(en)); } : addDbEnemy}
              pixel={pixel && pack.status === 'ready'}
            />
          )}
        </ScrollArea>
      </div>
      </div>

      {/* ── Main canvas area ──────────────────────────────────────────────── */}
      <div ref={R.stageRef} style={{ flex: 1, position: 'relative', overflow: 'hidden', background: '#000' }}
        onDragEnter={onStageDragEnter} onDragLeave={onStageDragLeave}
        onDragOver={e => { if (isFileDrag(e)) e.preventDefault(); else if (isCreatureDrag(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }} onDrop={onStageDrop}>
        {compact && lastAdded && (
          <LibraryAddedChip last={lastAdded} bottom={(bgLoaded && mode === 'jugar' ? dockH : 0) + 12} onDone={clearLastAdded}
            onAgain={() => { lastAdded.again(); setLastAdded(l => l && { ...l, key: Date.now(), count: l.count + 1 }); }}
            onLibrary={() => { setLastAdded(null); setDrawerOpen(true); }} />
        )}
        <NoticeStack notices={notices} onClose={dismissNotice} bottom={bgLoaded && mode === 'jugar' && compact ? dockH + 8 : 16} />
        <div ref={R.bgTransitionRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1 }} />
        <canvas
          ref={R.canvasRef}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 2, touchAction: 'none', cursor: panning ? 'grabbing' : spaceHeld ? 'grab' : (drawToolState === 'pen' || drawToolState === 'eraser' || drawToolState === 'pointer') ? 'none' : (areaSelectMode || drawToolState === 'wall' || drawToolState === 'light') ? 'crosshair' : canvasCursor }}
          {...canvasPointer}
          onContextMenu={onContextMenu}
          onDoubleClick={onDoubleClick}
        />
        <RightRail
          canShow={mode === 'jugar' || showPanelOpen || scene.active || !!dlg.ui || !!sheetShowId}
          showOpen={showPanelOpen} showActive={scene.active || !!dlg.ui || !!sheetShowId} onToggleShow={toggleShowPanel}
          storyOpen={storyOpen} onToggleStory={() => { if (!storyOpen) { setActionsOpen(false); if (compact) closeShowPanel(); } setStoryOpen(!storyOpen); }}
          canActions={bgLoaded && (compact || mode === 'jugar')}
          actionsOpen={compact ? actionsOpen && !storyOpen : colVisible}
          onToggleActions={compact
            ? () => { const open = !(actionsOpen && !storyOpen); setActionsOpen(open); if (open) { setStoryOpen(false); closeShowPanel(); } }
            : () => setColOpen(!colOpen)} />
        <PhysPendingPanel pending={physPending} players={players} onAccept={acceptPhys} onIgnore={ignorePhys} />
        <CanvasHUD
          gridCalibrating={gridCalibrating} hasMap={bgLoaded}
          zoom={zoom} onZoomChange={onZoomChange} onResetView={onResetView}
          privateView={shiftPanActive} tempShared={ctrlPanActive}
          onSetPrivate={setPrivateView} onSendView={sendPrivateView} onEndTemp={toggleCtrlPan}
        />
        {/* Sense mapa, les eines no hi són (abans es veien apagades i distreien de la benvinguda). */}
        {bgLoaded && <FloatingToolbar
          mode={mode}
          spellKind={spellKind} onSetSpellKind={k => { R.rSpellKind.current = k; setSpellKind(k); }}
          onWallFinish={() => {
            // Com l'Esc: primer la porta a mig posar, després el traç de paret.
            if (R.rDoorPlacement.current) { R.rDoorPlacement.current = null; R.rDoorPreview.current = null; return; }
            finishWallChain();
          }}
          onWallUndo={removeLastWall}
          terrainErase={terrainErase} onSetTerrainErase={v => { R.rTerrainErase.current = v; setTerrainErase(v); }}
          drawTool={drawToolState} drawColor={drawColor} setDrawColor={setDrawColor}
          drawSize={drawSize} setDrawSize={setDrawSize}
          paintedZones={paintedZones}
          onSetDrawTool={setDrawTool}
          onClearDraw={clearDrawing} onClearPaintedZones={clearPaintedZones}
          bcRef={R.bcRef} wsRef={R.wsRef}
          lightRadiusFt={newLightRadiusFt} lightSelected={lightSelectedId !== null} onSetLightRadius={setLightRadius}
          areaSelectMode={areaSelectMode} onToggleAreaSelect={toggleAreaSelect}
          disabled={!bgLoaded}
          pixel={pixel} tilesAvailable={!!tileMapSize}
          tilePanel={<TilePalette brush={tileBrush} onBrush={setTileBrush} onTool={t => setDrawTool(t)} />}
          grid={{
            gridVisible, gridSize, gridSnap, gridAutoSize, gridLineWidth, gridCalibrating,
            rGridVisible: R.rGridVisible, rGridSize: R.rGridSize, rGridSnap: R.rGridSnap,
            rGridAutoSize: R.rGridAutoSize, rGridLineWidth: R.rGridLineWidth,
            rGridCalibrating: R.rGridCalibrating, rTokenSizeOverride: R.rTokenSizeOverride,
            setGridVisible, setGridSize, setGridSnap, setGridAutoSize, setGridLineWidth,
            setGridCalibrating, setTokenSizeOverride,
            onSnapAll: snapAllTokens, onSizeAll: sizeAllTokens, onBroadcast: _broadcastState,
            gridCalibRef: R.gridCalibRef, gridCalibCurrRef: R.gridCalibCurrRef,
          }}
        />}
        {/* Els torns són de la partida: a Preparar no surten (el combat continua igual). */}
        {/* Mòbil: el combat (cua, torns i accions) en un moll a baix. Els torns són de la partida: a Preparar no surt. */}
        {bgLoaded && mode === 'jugar' && compact && <CombatDock
          turn={turn} players={players} libEnemies={libEnemies} defeated={defeated} conditions={conditions} onToggleCondition={toggleCondition}
          pixel={pixel} log={combatLog} characters={chars.characters}
          tokenGroupsRef={R.rTokenGroups} groupNamesRef={R.rGroupNames}
          onStart={startTurnCombat} onEnd={finishCombat} onAdvance={advanceTurn} onAdvanceRound={advanceRound}
          onRecoverTurn={recoverTurn} onReorder={reorderTurn}
          selectedKey={selKey} pickKey={actionsPick} onPick={setActionsPick}
          onSelectToken={selectToken}
          onTokenMenu={(k, x, y) => openTokenMenu(k, x, y)}
          open={actionsOpen && !storyOpen}
          onOpenChange={o => { setActionsOpen(o); if (o) setStoryOpen(false); }}
          onCancelArmed={() => {
            R.rAreaPlacementPending.current = null; R.rAttackPending.current = null; R.rSpellPreview.current = null;
            wake();
          }}
          onHeight={setDockH}
          edit={tokenEdit} getArmed={getArmedAction} getArmedHint={getArmedHint}
          actions={{
            characters: chars.characters, powerSpent,
            onAttack: attackFromToken, onCastPower: castPower, onCastSpell: castSpellFromKey,
            onAdjustAmmo: characterMenu.onAdjustAmmo,
          }} />}
        {/* Panell «Mostrar» (Narració, Diàleg, Fitxa). Al mòbil dret va a baix, per sobre del moll
            del combat (`--show-bottom`, veure `.show-panel` a globals.css). */}
        <div className="show-panels" data-peek={compact && showPeek ? '1' : '0'} style={{ display: 'contents', ['--show-bottom' as string]: `${compact && bgLoaded && mode === 'jugar' ? dockH : 0}px` }}>
        {/* Escena: imatge o vídeo + subtítols. Sempre muntada (el motor de text hi viu). */}
        <ScenePanel sc={scene} width={SHOW_PANEL_W}
          onFileDropped={() => { fileDragDepth.current = 0; setFileOver(false); }}
          header={<ShowPanelHeader tab="escena" onTab={openShowTab} sceneActive={scene.active} dialogActive={!!dlg.ui} sheetActive={!!sheetShowId}
            hint="Espai: text · ↓↑ imatge · ←→ frase · R reinicia" onClose={closeShowPanel} peek={showPeek} onPeek={setShowPeek} />} />

        {/* Diàleg: pestanya del panell «Mostrar als jugadors» */}
        {dialogOpen && (
          <div className="show-panel" style={{ position: 'absolute', top: 12, left: 12, zIndex: 20, width: SHOW_PANEL_W, maxWidth: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)', display: 'flex', flexDirection: 'column', background: 'rgba(13,17,23,0.97)', border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: '0 8px 32px rgba(0,0,0,0.7)', overflow: 'hidden' }}>
            <ShowPanelHeader tab="dialeg" onTab={openShowTab} sceneActive={scene.active} dialogActive={!!dlg.ui} sheetActive={!!sheetShowId}
              hint="Espai/→ avança · ← enrere · Esc acaba" onClose={closeShowPanel} peek={showPeek} onPeek={setShowPeek} />
            <DialogPanel draft={dialogDraft} onDraft={setDialogDraft} tokens={sceneTokenList} saved={dlg.dialogs}
              running={!!dlg.ui} onStart={startDraft} onEnd={dlg.end} onSave={saveDraft} onDelete={dlg.deleteDialog} />
          </div>
        )}
        {/* Fitxa: pestanya del panell «Mostrar als jugadors» */}
        {sheetOpen && (
          <div className="show-panel" style={{ position: 'absolute', top: 12, left: 12, zIndex: 20, width: SHOW_PANEL_W, maxWidth: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)', display: 'flex', flexDirection: 'column', background: 'rgba(13,17,23,0.97)', border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: '0 8px 32px rgba(0,0,0,0.7)', overflow: 'hidden' }}>
            <ShowPanelHeader tab="fitxa" onTab={openShowTab} sceneActive={scene.active} dialogActive={!!dlg.ui} sheetActive={!!sheetShowId}
              hint="Una targeta al costat del mapa" onClose={closeShowPanel} peek={showPeek} onPeek={setShowPeek} />
            <SheetPanel characters={chars.characters} status={chars.status} pending={chars.pending}
              selected={sheetSel} onSelect={setSheetSel} parts={sheetParts} onParts={setSheetParts}
              showingId={sheetShowId} onShow={showSheet} onHide={hideSheet} />
          </div>
        )}
        {/* Cinemàtica: pestanya del panell «Mostrar als jugadors» (v6.11) */}
        {cinemaOpen && (
          <div className="show-panel" style={{ position: 'absolute', top: 12, left: 12, zIndex: 20, width: SHOW_PANEL_W, maxWidth: 'calc(100% - 24px)', maxHeight: 'calc(100% - 24px)', display: 'flex', flexDirection: 'column', background: 'rgba(13,17,23,0.97)', border: `1px solid ${C.border}`, borderRadius: RADIUS.lg, boxShadow: '0 8px 32px rgba(0,0,0,0.7)', overflow: 'hidden' }}>
            <ShowPanelHeader tab="cinema" onTab={openShowTab} sceneActive={scene.active} dialogActive={!!dlg.ui} sheetActive={!!sheetShowId}
              hint="Esc talla la cinemàtica" onClose={closeShowPanel} peek={showPeek} onPeek={setShowPeek} />
            <CinematicPanel key={cinemaTarget?.id ?? ''} target={cinemaTarget} sceneFoes={sceneFoes} onTarget={id => setCinemaId(String(id))}
              libEnemies={libEnemies} onLaunchBossIntro={launchBossIntro} setLibEnemyProps={setLibEnemyProps}
              onLaunched={closeShowPanel} onCancel={closeShowPanel} />
          </div>
        )}
        </div>
        {groupNaming && (
          <GroupNamePopup key={groupNaming.groupId} x={groupNaming.x} y={groupNaming.y} initial={groupNaming.name}
            onDone={n => renameGroup(groupNaming.groupId, n)} />
        )}
        {xpAward && (
          <XpAwardDialog key={xpAward.awardId} award={xpAward} busy={xpBusy}
            onConfirm={(a, total) => void confirmXpAward(a, total)} onClose={() => setXpAward(null)} />
        )}
        {/* Història: mòdul actiu, biblioteca de mòduls i diari de la sessió (només DM) */}
        {storyOpen && (
          <StoryPanel tab={storyTab} onTab={setStoryTab} onClose={() => setStoryOpen(false)} story={story} notify={notify}
            noteFocus={noteFocus} onGoLibrary={() => setStoryTab('moduls')} avoidTurnBar={false}
            bottomGap={compact && bgLoaded && mode === 'jugar' ? dockH : 0} />
        )}
        {/* En directe: què veuen els jugadors davant del mapa (Narració, Fitxa), amb Treure. El
            Diàleg té la seva barra; amb el panell Mostrar obert, el panell ja ho diu. */}
        {(scene.active || sheetShowId || dlg.ui) && (
          <div aria-hidden style={{ position: 'absolute', inset: 0, zIndex: 5, pointerEvents: 'none', boxShadow: `inset 0 0 0 2px ${tint(C.enemy, 0.6)}` }} />
        )}
        {!dlg.ui && !showPanelOpen && (
          <LiveIndicator items={[
            ...(scene.active ? [{
              kind: 'Narració',
              detail: scene.text.trim() ? `«${scene.text.trim().replace(/\s+/g, ' ').slice(0, 60)}»` : `${scene.slides.length} ${scene.slides.length === 1 ? 'imatge' : 'imatges'}`,
              onRemove: scene.hide,
              ...(scene.text.trim() ? { onNext: scene.nextSentence, nextTitle: 'Frase següent' }
                : scene.slides.length > 1 ? { onNext: scene.nextSlide, nextTitle: 'Imatge següent' } : {}),
            } satisfies LiveItem] : []),
            ...(sheetShowId ? [{ kind: 'Fitxa', detail: R.rSheetShow.current?.name ?? '', onRemove: hideSheet } satisfies LiveItem] : []),
          ]} />
        )}
        {/* Barra de control del DM mentre corre un diàleg */}
        {dlg.ui && (
          <DialogControls ui={dlg.ui} onAdvance={dlg.advance} onBack={dlg.back} onChoose={dlg.choose} onEnd={dlg.end} />
        )}

        <input ref={importInputRef} type="file" accept={IMPORT_ACCEPT} multiple hidden aria-label="Importar fitxers" onChange={e => void onImportPicked(e)} />
        {!bgLoaded && (
          <WelcomeScreen
            pixel={pixel} compact={compact} spritesStatus={pack.status}
            autosaveMeta={autosaveMeta} recovering={recovering}
            onImport={openImportPicker}
            onOpenDemo={() => void openDemo()}
            onCreateTileMap={() => void openTileMap(32, 22)}
            onRecover={() => void recoverAutosave()} onDiscardAutosave={() => void discardAutosave()}
            onTogglePixel={() => setPixel(!pixel)}
          />
        )}

        {/* Primers passos (mapa → jugadors → TV): fins que es fan tots o el DM la tanca. */}
        {bgLoaded && !firstStepsDone && !turn.active && !compact && (
          <FirstSteps hasMap hasPlayers={players.length > 0} hasScreen={hasPlayerScreen}
            onAddParty={addParty} onOpenScreen={() => openPlayerWindow()} onClose={() => setFirstStepsDone(true)} />
        )}

        {/* Fitxer arrossegant-se per sobre: tot el canvas és zona de deixar-lo anar. */}
        {fileOver && (
          <div style={{ position: 'absolute', inset: 10, zIndex: 40, pointerEvents: 'none', borderRadius: RADIUS.lg, border: `2px dashed ${C.accent}`, background: tint(C.accent, 0.08), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ background: C.float, border: `1px solid ${C.accent}`, borderRadius: RADIUS.lg, padding: '12px 18px', color: C.bright, fontSize: FS.lg, fontWeight: 700, textAlign: 'center' }}>
              Deixa anar per carregar-lo
              <div style={{ fontSize: FS.sm, color: C.dim, fontWeight: 500, marginTop: 4 }}>
                Mapa (imatge, vídeo, Tiled o Universal VTT){bgLoaded ? ', substitueix l\'actual' : ''} · partida · aventura
              </div>
            </div>
          </div>
        )}
      </div>
      {/* Columna de combat a la dreta (escriptori): fixa com el lateral de l'esquerra. */}
      {!compact && (
        <div style={{ width: colVisible ? COMBAT_W : 0, flexShrink: 0, overflow: 'hidden', borderLeft: colVisible ? `1px solid ${C.border}` : 'none', transition: 'width .2s ease', background: C.bg }}>
          <div inert={!colVisible} style={{ width: COMBAT_W, height: '100%' }}>{combatColumn}</div>
        </div>
      )}
      </div>

      {/* ── Overlays ──────────────────────────────────────────────────────── */}
      <SpellMenuOverlay
        spellMenu={spellMenu} onClose={() => setSpellMenu(null)}
        onAddSpell={(type) => {
          if (AREA_SPELL_DATA[type] && spellMenu?.points?.[0]) {
            const origin = spellMenu.points[0];
            R.rAttackPending.current = null;
            R.rAreaPlacementPending.current = { type: type as import('@/types').SpellType, origin };
            R.rSpellPreview.current = { mode: 'area_place', origin, center: origin, spellType: type };
            setSpellMenu(null);
          } else {
            // Direccionals: el traç es llança tal com s'ha dibuixat (l'abast és només un avís)
            const clamped = spellMenu?.points ?? [];
            // En combat, primer el pop-up del dany; l'animació surt en confirmar-lo.
            if (onSpellCast(type, clamped)) setSpellMenu(null);
            else addSpell(type, clamped, setSpellMenu);
          }
        }}
      />
      {drawToolState === 'tiles' && <TileLayerMenu menu={tileMenu} onAction={onTileMenuAction} onClose={closeTileMenu} />}
      <ShapeMenuOverlay
        shapeMenu={shapeMenu} onClose={() => setShapeMenu(null)}
        onAddZone={(element) => addPaintedZone(element, shapeMenu, setShapeMenu)}
      />
      {spellPrompt && (() => {
        const targets: SpellTarget[] = [];
        for (const k of spellPrompt.keys) {
          const pl = k.startsWith('pl_') ? players.find(p => `pl_${p.id}` === k) : undefined;
          const en = k.startsWith('lib_') ? libEnemies.find(e => `lib_${e.id}` === k) : undefined;
          const saveAb = (spellPrompt.power ? spellPrompt.power.fx : SPELL_EFFECTS[spellPrompt.type])?.save;
          if (pl) {
            const ch = characterFor(pl, chars.characters);
            const dex = ch ? sheetOf(ch).abilities?.dex : undefined;
            targets.push({ key: k, name: pl.name, hp: pl.hp, hpMax: pl.hpMax, conditions: conditions[k] ?? [],
              ac: ch?.ac, dexMod: dex !== undefined ? abilityMod(dex) : undefined,
              saveBonus: saveAb && ch ? sheetSave(sheetOf(ch), saveAb, ch.level) : null });
          }
          else if (en) {
            const mo = monsterForEnemy(en);
            targets.push({ key: k, name: en.name, hp: en.hp ?? en.hpMax, hpMax: en.hpMax, defenses: enemyDefenses(en), conditions: conditions[k] ?? [],
              ac: mo?.ac, saveBonus: saveAb && mo ? monsterSave(mo, saveAb) : null });
          }
        }
        if (targets.length === 0) return null;
        // Mida en caselles (empentes que només mouen criatures Grans o més petites).
        const gsSp = R.rGridSize.current;
        for (const t of targets) { const sl = tokenSlots(R, false).find(x => x.key === t.key); if (sl && gsSp > 0) t.span = Math.max(1, Math.round((2 * sl.R) / gsSp)); }
        // Origen de l'empenta: el llançador (o el primer punt del conjur).
        const spFx = spellPrompt.power ? spellPrompt.power.fx : SPELL_EFFECTS[spellPrompt.type];
        const pushOrigin = (() => {
          const ck = spellPrompt.power?.key ?? spellPrompt.caster;
          const sl = ck ? tokenSlots(R, false).find(x => x.key === ck) : undefined;
          return sl ? { x: sl.x, y: sl.y } : spellPrompt.points[0];
        })();
        const pushCaster = spellPrompt.power?.key ?? spellPrompt.caster;
        // Guia de tirada: bonus i CD del poder, o del jugador que el llança (de la seva fitxa).
        const spPow = spellPrompt.power;
        const casterPl = !spPow && spellPrompt.caster?.startsWith('pl_') ? players.find(p => `pl_${p.id}` === spellPrompt.caster) : undefined;
        const casterCh = casterPl ? characterFor(casterPl, chars.characters) : null;
        const casting = casterCh ? spellcastingOf(sheetOf(casterCh)) : null;
        const spCaster = spPow?.key ?? spellPrompt.caster;
        const spSight = sightAdv(conditions, spCaster, spellPrompt.keys.length === 1 ? spellPrompt.keys[0] : undefined);
        const spCasterInvis = !!spCaster && (conditions[spCaster] ?? []).includes('invisible');
        const spGuide: SpellGuide = spPow
          ? { attack: spPow.attack ?? null, dc: spPow.dc ?? null, dice: spPow.dice, adv: spSight.adv, dis: spSight.dis }
          : { attack: casting?.attack ?? null, dc: casting?.dc ?? null, level: casterCh?.level, adv: spSight.adv, dis: spSight.dis };
        return (
          <SpellEffectPopup key={`${spellPrompt.type}:${spellPrompt.keys.join(',')}`} spellType={spellPrompt.type}
            fxOverride={spellPrompt.power ? spellPrompt.power.fx : undefined}
            title={spellPrompt.power ? `${spellPrompt.power.title} · ${tokNameOf(spellPrompt.power.key)}` : undefined}
            info={spellPrompt.power ? [spellPrompt.power.dc ? `CD ${spellPrompt.power.dc}` : '', spellPrompt.power.attack !== undefined ? `atac +${spellPrompt.power.attack}` : '', spellPrompt.power.dice ?? ''].filter(Boolean).join(' · ') : undefined}
            anchor={spellPrompt.anchor} targets={targets} guide={spGuide} onClose={() => setSpellPrompt(null)}
            endInvis={spCasterInvis && spCaster && !(spFx?.shape === 'self' && spFx.conditions?.includes('invisible')) ? { name: tokNameOf(spCaster), defaultOn: !naturalInvisKey(spCaster) } : undefined}
            onPushPreview={spFx?.push && pushOrigin ? keys => {
              const rs = keys && keys.length ? planForced(keys, pushOrigin, spFx.push!.ft, pushCaster) : null;
              setForcedPreview(rs ? forcedArrows(rs) : null);
            } : undefined}
            onCastOnly={() => { addSpell(spellPrompt.type, spellPrompt.points, () => {}, spellPrompt.power?.aoeFt); markPowerUsed(spellPrompt.power); setSpellPrompt(null); }}
            onApply={(outs, opts) => {
              // Ara sí: l'animació, i el dany i els estats quan l'efecte arriba als afectats.
              const { type: st, points: pts } = spellPrompt;
              if (spCasterInvis && spCaster) { invisRipple(spCaster); if (opts?.endInvis) endInvisibility(spCaster); }
              const spellId = addSpell(st, pts, () => {}, spellPrompt.power?.aoeFt);
              markPowerUsed(spellPrompt.power);
              setSpellPrompt(null);
              const fx = spellPrompt.power ? spellPrompt.power.fx : SPELL_EFFECTS[st];
              const caster = spellPrompt.caster;
              const title = spellPrompt.power?.title ?? SPELL_BY_TYPE.get(st)?.title ?? st;
              // Historial: una línia per conjur amb cada afectat.
              const parts = outs.map(o => {
                const nm = tokNameOf(o.key);
                const bits: string[] = [];
                if (o.delta > 0) bits.push(`${o.delta}${o.type ? ` ${damageLabel(o.type)}` : ''}`);
                else if (o.delta < 0) bits.push(`+${-o.delta} PV`);
                else if (fx?.damageType) bits.push('0');
                if (o.saved) bits.push('supera');
                const rs = (o.reasons ?? []).filter(x => !x.startsWith('Supera'));
                if (rs.length) bits.push(rs.join(', ').toLowerCase());
                if (o.addConditions.length) bits.push(o.addConditions.map(c => CONDITIONS_BY_ID.get(c)?.label ?? c).join(' i '));
                return `${nm}${bits.length ? ` (${bits.join(' · ')})` : ''}`;
              });
              const spellAt = Date.now();
              const spellLog = logCombat(`${caster ? tokNameOf(caster) : 'Algú'} llança ${title}${spellPrompt.outOfRange ? " (fora d'abast)" : ''}: ${parts.join('; ') || 'ningú'}`, fx?.heal ? 'heal' : 'spell');
              const land = () => {
                for (const o of outs) {
                  if (o.delta !== 0) {
                    if (o.key.startsWith('pl_')) adjustPlayerHp(parseInt(o.key.slice(3)), -o.delta, 'spell', caster, st);
                    else adjustLibEnemyHp(parseInt(o.key.slice(4)), -o.delta, 'spell', caster, st);
                    if (o.delta > 0) {
                      effectsOnDamage(o.key);
                      if ((R.rConditions.current[o.key] ?? []).includes('invisible')) invisRipple(o.key);
                      attachUndoSide(undoLogSide(spellLog, o.key.startsWith('pl_') ? tokNameOf(o.key) : undefined, spellAt));
                    }
                  }
                  for (const c of o.addConditions) toggleCondition(o.key, c);
                  if (o.note) notify(o.note, 'info');
                  // En combat, els estats d'aquesta màgia duren el que diu la regla (torns del llançador).
                  if (R.rTurn.current.active && fx?.rounds && caster && o.addConditions.length) {
                    const name = tokNameOf(o.key);
                    R.rTimedEffects.current = [...R.rTimedEffects.current, {
                      id: `${Date.now()}_${o.key}`, target: o.key, conditions: o.addConditions,
                      label: `${title} (${name})`, clock: caster, turnsLeft: fx.rounds, endsOnDamage: fx.endsOnDamage,
                    }];
                  }
                }
                // Empentes (v5.44): després del dany, totes alhora (es recalculen ara: algú s'hi pot haver mogut).
                const pushed = outs.filter(o => o.push).map(o => o.key);
                if (fx?.push && pushed.length && pushOrigin) {
                  const rs = planForced(pushed, pushOrigin, fx.push.ft, pushCaster);
                  if (rs) applyForced(rs, `${title}: ${fx.push.ft > 0 ? 'empènyer' : 'estirar'}`);
                  else notify("Per empènyer cal la graella (les distàncies es mesuren en caselles).", 'warn');
                }
              };
              // El dany arriba amb la màgia: la del 2D té el seu temps; la del mode 3D surt al fotograma següent i ho diu l'escena.
              const flat = spellImpactS(st, pts, R.rGridSize.current, R.rAppStyle.current === 'pixel', fx?.impactS ?? 0.4);
              window.setTimeout(() => window.setTimeout(land, (landsIn3D(spellId) ?? Math.max(0, flat - 0.1)) * 1000), Math.min(0.1, flat) * 1000);
            }} />
        );
      })()}
      {damagePrompt && (() => {
        const k = damagePrompt.targetKey;
        const pl = k.startsWith('pl_') ? players.find(p => `pl_${p.id}` === k) : undefined;
        const en = k.startsWith('lib_') ? libEnemies.find(e => `lib_${e.id}` === k) : undefined;
        const tgt = pl ? { name: pl.name, hp: pl.hp, hpMax: pl.hpMax, ac: characterFor(pl, chars.characters)?.ac, conditions: conditions[k] ?? [] }
          : en ? { name: en.name, hp: en.hp ?? en.hpMax, hpMax: en.hpMax, defenses: enemyDefenses(en), ac: monsterForEnemy(en)?.ac, conditions: conditions[k] ?? [] } : null;
        if (!tgt) return null;
        const atkKey = damagePrompt.attackerKey;
        const sight = sightAdv(conditions, atkKey, k);
        const atkInvis = !!atkKey && (conditions[atkKey] ?? []).includes('invisible');
        return (
          <DamagePopup key={`${k}:${damagePrompt.label}`} prompt={damagePrompt} target={tgt} onClose={closeDamage}
            adv={sight.adv} dis={sight.dis}
            endInvis={atkInvis && atkKey ? { name: tokNameOf(atkKey), defaultOn: !naturalInvisKey(atkKey) } : undefined}
            onApply={(amount, info) => {
              const hitAt = Date.now();
              // Invisibles: l'atacant es delata amb una ona (i potser torna a ser visible); l'objectiu, si rep.
              if (atkInvis && atkKey) { invisRipple(atkKey); if (info.endInvis) endInvisibility(atkKey); }
              if (amount > 0 && (conditions[k] ?? []).includes('invisible') && !info.endInvis) invisRipple(k);
              if (amount > 0) {
                // Amb quina arma (l'app 3D la posa a la mà): pel nom de l'atac.
                const wpn = damagePrompt.hitKind === 'spell' ? null : weaponHint(damagePrompt.label, damagePrompt.hitKind, damagePrompt.damageType);
                if (pl) adjustPlayerHp(pl.id, -amount, damagePrompt.hitKind, damagePrompt.attackerKey, wpn, info.crit);
                else if (en) adjustLibEnemyHp(en.id, -amount, damagePrompt.hitKind, damagePrompt.attackerKey, wpn);
                effectsOnDamage(k);
              }
              const who = damagePrompt.attackerKey ? tokNameOf(damagePrompt.attackerKey) : 'Algú';
              const detail = info.parts.length > 1 ? `${amount} (${partsText(info.parts)})` : partsText(info.parts) || String(amount);
              const out = damagePrompt.outOfRange ? " · fora d'abast" : '';
              const falls = tgt.hp > 0 && tgt.hp - amount <= 0 ? ` · ${tgt.name} cau` : '';
              // Estats triats a la targeta (si toca, queda tombat…): com els d'un conjur.
              for (const c of info.addConditions) toggleCondition(k, c);
              const condTxt = info.addConditions.length ? ` · queda ${info.addConditions.map(c => (CONDITIONS_BY_ID.get(c)?.label ?? c).toLowerCase()).join(' i ')}` : '';
              const hitLog = logCombat(`${who} ataca ${tgt.name} amb ${damagePrompt.label}: ${amount > 0 || !info.addConditions.length ? detail : 'sense dany'}${condTxt}${out}${falls}`, 'hit');
              if (amount > 0) attachUndoSide(undoLogSide(hitLog, falls && pl ? tgt.name : undefined, hitAt));
              closeDamage();
            }} />
        );
      })()}
      <ContextMenuOverlay
        contextMenu={contextMenu} conditions={conditions} defeated={defeated}
        rDefeated={R.rDefeated} defeatedAnimRef={R.defeatedAnimRef}
        rConditions={R.rConditions}
        edit={tokenEdit}
        onRemovePlayer={removePlayer}
        onClose={() => setContextMenu(null)}
        floatPos={menuFloat} onFloat={setMenuFloat}
        onToggleCondition={toggleCondition} onDeletePaintedZone={deletePaintedZone} onDeleteAreaSpell={deleteAreaSpell}
        onOpenSceneConfig={openSceneConfig} onBroadcast={_broadcastState} onBeforeTokens={_recordTokens}
        setDefeated={setDefeated} setConditions={setConditions}
        removeLibEnemy={removeLibEnemy}
        onCreateGroup={onCreateGroup} onDissolveGroup={onDissolveGroup} onLeaveGroup={onLeaveGroup}
        onSetRoomDark={handleSetRoomDark} onToggleRoomReveal={handleToggleRoomReveal}
        onRenameRoom={renameRoom} onDeleteRoom={deleteRoom}
        roomMusic={contextMenu?.isRoom ? rooms.find(r => r.id === String(contextMenu.id))?.music ?? null : null}
        onSetRoomMusic={setRoomMusic} musicReady={music.status === 'ready'}
        onAddDoor={handleAddDoorToRoom}
        onResetExplored={onResetExplored}
        onOpenActions={openActionsFor}
        combatHas={k => (turn.active ? turn.order.some(o => String(o) === k) : null)} onToggleInCombat={toggleInCombat}
        onRipple={invisRipple}
        dialogs={dlg.dialogs}
        onSpeak={dlg.speak}
        onPlayDialog={dlg.playSaved}
        onEditDialogs={(key: string) => { setDialogDraft(d => ({ ...EMPTY_DRAFT, cps: d.cps, owner: key })); openShowTab('dialeg'); }}
        characters={characterMenu}
      />
      {showShortcuts && <ShortcutsHelp onClose={() => setShowShortcuts(false)} />}
      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)} commands={buildCommands()} />}

      {showServerSessions && (
        <ServerSessionsPanel
          onClose={() => setShowServerSessions(false)}
          onSaveNew={name => serverSaveSession(name)}
          onOverwrite={(id, name) => serverSaveSession(name, id)}
          onLoad={openServerSession}
        />
      )}

      <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:.55}}`}</style>
    </div>
  );
}
