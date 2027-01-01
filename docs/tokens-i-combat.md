# Tokens, combat i moviment

> Tokens, estats, torns, moviment des del jugador, rètol de torn i enemics de la BD.
> Part de la documentació tècnica: vegeu [docs/README.md](README.md) per a l'índex.

## Grid i tokens
- Grid configurable: `gridSize`, `gridOriginX/Y`, `gridLineWidth`
- **Snap**: `rGridSnap` — snapa tokens al centre de cel·la
- **AutoSize** (`gridAutoSize`): `rTokenSizeOverride` — map `{tokenId: R}` escala tokens al 90% cel·la

## Selecció per àrea (marquee)
- Drecera `A` (toggle) → `rAreaSelectMode`. Cursor en creu i el botó ▣ de la barra d'eines encès.
- En aquest mode, left-drag dibuixa un rectangle (`rAreaSelectRect` en coords de mapa) que selecciona **només tokens** (enemics de la biblioteca i jugadors) amb el centre dins. Resultat → `rMultiSelected`.
- `A` o `ESC` per sortir (gestionat a `useKeyboardHandlers`). El rectangle es renderitza en espai pantalla a `useRafLoop` (després del grid).
- **Zoom**: el cap del zoom compartit és ×10 (1000%) a `useWheelZoom` i al zoom de la cantonada (`CanvasHUD`).

## Tokens enemics
- **Lib enemies**: `LibEnemy[]` afegits manualment des del panell, amb imatge custom opcional
- **Catàleg únic** (`lib/bestiary.ts`): `ENEMY_TEMPLATES` (genèriques, **Castell de la Fumarola**, **Aliats** amb XP 0) + `creatureTemplate(nom)` per a les criatures Oryx (`oryx_<nom>`) són `EnemyTemplate` i entren per `addLibEnemy`; `findTemplate(id)` resol qualsevol `templateId`. **Aliats**: `ally: true` (a `EnemyTemplate` i `LibEnemy`) → secció «Aliats» a la Biblioteca i a l'Escena, XP 0 i fora del «ressaltar enemics» (`render/tokens.ts`). Les criatures Oryx que repeteixen la figureta d'una plantilla genèrica no es mostren (`extraCreatures`). Un enemic de campanya nou = una línia a `CASTLE`/`ALLIES` (figureta, vida, XP, text); res d'API.
- **Numeració automàtica** (`addEnemyNumbered` a `src/lib/enemy-naming.ts`, usada per `addLibEnemy` i `addDbEnemy`): el primer Goblin es diu "Goblin"; en afegir-ne un segon, el primer passa a "Goblin 1" i el nou a "Goblin 2", i la sèrie va ascendint. El **nom base** és el nom sense el número final (`/\s+\d+$/`), així que un nom propi escrit pel DM ("Goblin Cap") té un base diferent i queda fora de la sèrie. Retorna sempre un **array nou** (els `libEnemies` són camp pesat del `STATE`: mutar-los in place no els sincronitzaria).

## Grups de tokens
- `rTokenGroups` (`useDMRefs.ts`) — `Map<tokenId, groupId>`. Un token només pot pertànyer a un grup alhora. Estat 100% local del DM (ephemeral, ref-only, com `rMultiSelected`); no persisteix a reload ni es sincronitza al jugador.
- **Crear grup**: seleccionar ≥2 tokens (click additiu o marquee `A`, admet tipus mixtos: biblioteca/jugadors) → right-click → "🔗 Crear grup" (`onCreateGroup` a `DMView.tsx`). Reassigna els tokens seleccionats a un grup nou, traient-los de qualsevol grup anterior.
- **Doble click** sobre un token d'un grup (`onDoubleClick` a `useMouseHandlers.ts`) selecciona automàticament tots els membres del grup a `rMultiSelected`. Si el token no pertany a cap grup, funciona com un click normal (selecció solo).
- **Dissoldre / sortir**: right-click sobre un grup completament seleccionat mostra "🔓 Dissoldre grup" (`onDissolveGroup`); right-click sobre un sol token pertanyent a un grup mostra "🔓 Sortir del grup" (`onLeaveGroup`) — si només queda 1 membre, es dissol automàticament.
- `ContextMenuState.existingGroupId` distingeix "Crear grup" vs "Dissoldre grup" (multi-select: només si la selecció coincideix exactament amb tots els membres del grup) i mostra/amaga "Sortir del grup" (single-token: el grup del token, si en té).
- **Nom del grup** (v5.09): `rGroupNames` (`groupId → nom`, es desa amb la partida com `groupNames`). En crear-lo (`onCreateGroup`) surt la finestreta `GroupNamePopup` **on s'ha clicat «Crear grup»**, amb el nom per defecte **«Grup N+1»**, on N és un **comptador intern** (`rGroupSeq`, desat com `groupSeq`) que només puja: no depèn dels grups que hi hagi ara. **Enter** (o el botó, Esc o clicar fora) l'accepta; mai queda un grup sense nom.
- **Selecció** (v5.09): un clic a un token **substitueix** la selecció (només queda l'últim); per afegir-ne cal **Ctrl/⌘ + clic**, que també treu un token ja seleccionat. Clicar un membre d'una selecció múltiple sense arrossegar-lo deixa només aquell (arrossegant, mou tota la selecció). El rectangle `A` també substitueix, i només suma amb Ctrl. Abans la selecció s'acumulava i es movien tokens sense voler (`pendingDeselectRef.only`).
- Eliminar un lib enemy (`removeLibEnemy`) neteja també la seva entrada a `rTokenGroups` i `rMultiSelected`.

## Estats dels tokens (condicions)

- **Model** (`Condition` a `types/index.ts`, llista a `constants/index.ts`): els **16 estats oficials** de la làmina de D&D. Cada un porta `label` **en català** (l'únic nom que es pinta), `es` i `en` (traduccions que van al `title` del menú) i un `color` propi. Les `id` són les angleses (`blinded`, `charmed`…), o sigui que **les partides desades continuen sent vàlides**; les noves respecte de la versió anterior són `exhaustion` i `dying`.
- **Els estats NO tenyeixen el token.** Hi havia un camp `tint` que pintava el token sencer del color de l'estat; amb dos o tres estats alhora els tints se sumaven i el color resultant no volia dir res. Tota la informació d'estat viu ara al distintiu (anell + badges). ⚠️ **L'única excepció és `invisible`**, que mai va fer servir `tint`: té el tractament propi de `render/tokens.ts` (alpha del fantasma via `invisAlphaRef` i contorn blau de guions, amagat del tot al jugador). Si algun dia es vol tornar a tenyir un token, que sigui per **un sol** estat i de manera excloent.
- **Isotips vectorials** (`src/lib/conditions/icons.ts`): cada estat és una llista de parts amb el `d` d'un path SVG dins d'una caixa de `ICON_BOX` (512). **Mai bitmaps**: al canvas es dibuixen amb `Path2D` (`conditionPaths`, cachejats per id) i al menú amb `<svg>` (`ConditionIcon`), o sigui que es re-rasteritzen a la resolució de cada zoom.
  - Part **sense `w`** → s'omple amb regla **evenodd** (els subpaths interiors fan de forat: ulls, boca, esquerdes…).
  - Part amb **`w`** → es traça (`dash` per a guions; és com es fa el contorn de l'estat *Invisible*). Els traços del mateix color se **superposen sense fer forats**, o sigui que són la manera de compondre postures (veure *Cansament*: cap, esquena, braços i cames com a traços separats) sense barallar-se amb l'evenodd.
  - Part amb **`bg`** → es pinta amb el **color del badge**. ⚠️ És l'única manera neta de fer la barra del "prohibit" (*Eixordat*): amb evenodd, allà on la barra creuava un forat de la silueta la doble inversió el tornava a omplir i quedava un escaquer.
- **Tinta llegible** (`conditionInk`): blanc sobre colors foscos i gairebé negre sobre els clars (groc, cian, gris). Sense això, els estats de color clar pintaven un isotip blanc sobre blanc.
- **Distintiu al mapa** (`drawConditionRingFor`, cridada des de les famílies de tokens a `render/tokens.ts`): **només l'anell segmentat** a la vora del token (a l'app Píxel, als peus): un tram per estat amb el seu color. Va per **dins** del radi del token: a fora hi viuen l'aro del color, el daurat del torn, el de ressaltar enemics i el blau discontinu de selecció, cadascun al seu carril (veure «Halos dels tokens»).
  - **Fora les bombolles** (v5 snapshot 12, decisió del propietari): els badges amb l'isotip sobre el cap tapaven les animacions dels estats de l'app Píxel (estrelles d'Atordit, núvol d'Enverinat…) i amb l'anell n'hi ha prou. Els isotips continuen al menú (`ConditionPicker`). ⚠️ No tornar a pintar res damunt del cap per als estats: és el lloc de les animacions (`lib/sprites/statusfx.ts`).
- **Fila del torn** (`ConditionChips`, v5.81): a la columna de combat els estats són **xips amb isotip i nom** (✕ per treure'n un) i un botó «+ Estat» que obre una llista amb cerca (Tombat, Agafat, Enverinat, Espantat, Inconscient i Encisat a dalt; la llista va en un portal perquè la columna no la talli). Fa servir `toggleCondition` (desfeible).
- **Menú** (`ConditionPicker`, usat pel menú d'un token i pel de multi-selecció a `ContextMenuOverlay`): **dues files de 8 isotips**, sense nom a sota (abans era una graella de 4 columnes amb el nom, que ocupava mig menú). El nom no es perd: la línia de capçalera «Estats» diu quins té el token i, en passar per sobre d'una icona, el nom en català amb el castellà i l'anglès (que també van al **`title` natiu** del botó). Els actius s'omplen del color de l'estat; els apagats són un isotip clar (`C.text`) sobre un cercle **opac** tenyit del seu color (`mix`): amb l'isotip del color de l'estat, els foscos (Encegat, Inconscient, Moribund) no es veien, i amb un cercle transparent les parts `bg` (la barra d'Ensordit) no tapaven la silueta.

## Halos dels tokens (`render/tokens.ts`, v4.79–v4.80)
- **Problema**: selecció, color i estats eren anells que s'encavalcaven. A l'app Píxel, a més, cada un era l'el·lipse de l'ombra **escalada** (rx·k, ry·k): als costats se separaven i a dalt i a baix s'hi trepitjaven, i l'ombra no guardava proporció amb cap d'ells.
- **Tots són anells concèntrics a la base, cadascun al seu carril** (`haloSlots`): una distància fixa (px de pantalla) des de la **base** — la vora del disc o, a l'app Píxel, l'el·lipse de l'ombra dels peus. A l'app Píxel l'anell és l'ombra **eixamplada `d` pels dos eixos** (`footEllipse(R, d)` = `R·0,82 + d`, `R·0,28 + d`), o sigui que és a la mateixa distància de l'ombra per tot arreu. `ringPath(ctx, cx, cy, d, R, foot)` rep aquesta distància, no un radi.
- **Carrils**, de dins a fora:

| Halo | Forma | Carril | Gruix | Animació |
|---|---|---|---|---|
| Estats | anell **segmentat** de colors (`drawConditionRingFor`, amb `rx/ry` de `footRing`) | disc: per **dins** de la vora; Píxel: tocant l'ombra per fora | ≈0,11·R | cap |
| Color del token — també **torn** i **ressaltar enemics** (v4.83) | línia **contínua** amb un fil fosc de contrast (`drawColorHalo`), sempre amb **+0,15 de saturació** sobre el color del token (`HALO_SAT`, v4.90); amb el torn o el ressaltat, més gruixuda, una mica més viva i amb un vel que **pulsa** (v5.09) | vora de fora dels estats + 2,5 px | 2,2 px | quiet; amb resplendor, respira |
| Selecció (DM) | **blau discontinu** que parpelleja (`drawSelectionRing`, el de sempre) | color + 5 px | 2,5 px | parpelleja |

- El carril és fix encara que el token no tingui estats: els halos no salten quan se n'hi afegeix un.
- **Torn i ressaltar enemics aprofiten el halo de color** (v4.83): abans eren dos anells més (un daurat i un groc) per fora de la selecció, i com que anaven en px de pantalla canviaven de proporció amb el zoom respecte dels altres. Ara el halo de color és sempre el mateix i, quan el token té el torn (`glow` = 1) o el ressaltat és encès (`glow` = el seu alfa, desfasat per enemic), `drawColorHalo` **es queda al seu carril** i fa de distintiu (v4.85, triat pel DM entre tres opcions): el color del token **una mica més viu** (`vivid`: HSL +0,12 de saturació i +0,06 de lluminositat més, cachejat per color), la línia a 3,5 px en lloc de 2,2 i un vel de 9 px del mateix color per sota (alfa 0,3–0,5) que respira. ⚠️ Sense difuminats (`shadowBlur`) ni efectes nous: la v4.83 en va provar un i es va descartar; la v4.84 posava el vel per fora, on el tapava la selecció.
- **Ordre de pintura = de dins a fora** (v4.90): estats → color → selecció, cadascun per sobre de l'anterior (la selecció queda a sobre de tot; abans l'anell dels estats es pintava després del de color i el tapava). Els isotips dels estats van al final, damunt de tot. Per això l'aro de color ja no el pinta `drawPixelFigure` (només l'ombra): el pinten les famílies després de l'anell dels estats.
- **Pols del torn** (v5.09): el halo del torn/ressaltat ara es nota més: línia més gruixuda (2,2 → 4,4 px amb `glow`=1) i dos vels (un de mitjà i un d'exterior de 16–26 px) que varien alhora **d'intensitat i de mida** a ~0,35 cops/s, lent (`drawColorHalo`). Sense `shadowBlur`; `prefers-reduced-motion` el deixa quiet.
- Tots es pinten **sota** la figureta (la figura els trepitja); al disc, la vora blanca és més fina (1,5 px): és la vora del disc, no un halo.
- `prefers-reduced-motion` atura el parpelleig i la respiració.
- **App 3D** (v6.69): els halos són **els mateixos** (`drawTokenHalos`, que crida aquestes funcions amb el disc), pintats en un llenç sota el model (`lib/three/halo.ts`). Vegeu `docs/3d.md`, «Halos i estats».

## Centre del token i figureta (`render/token-geom.ts`, v4.79)
- **Centre**: jugadors per la cantonada (`pos + R`), enemics de la biblioteca pel centre. ⚠️ A la pantalla de jugador el LERP suavitza la **cantonada**: en canviar el radi, la cantonada de destí es mou −ΔR i el token feia un salt d'un radi i tornava durant un segon. `renderPlayerTokens` recorda l'últim radi (`_lastR`) i mou també la cantonada visual perquè el centre es quedi quiet (v4.80). ⚠️ En canviar el radi d'un jugador s'ha de moure la cantonada (−ΔR) perquè el centre no surti de la casella: ho fan `setTokenSize` i `sizeAllTokens` (que ara també fa el reset en apagar «Mida» a `GridPanel`; abans el reset deixava els jugadors descentrats).
- **Ombra dels discos**: concèntrica (dos discs foscos una mica més grans), no desplaçada avall a la dreta.
- **Figureta (Píxel)**: l'**ombra i els halos van als peus**, una mica per sota del centre de la casella (`FOOT_DROP` = 0,3·R, `footOf`), i la figura els **trepitja**: amb els peus just al centre (v4.79), el cos quedava a la meitat de dalt de la casella. Abans l'ombra era a `cy + 0,62·R` (gairebé a la vora de baix de la casella) i la figura es pintava amb uns offsets fixos pensats per a un sprite «mitjà». Ara la posició surt del **contingut real de cada sprite** (`creatureBounds`: capsa alfa i centroide horitzontal del fotograma 0, calculats una vegada per sprite i cachejats): el centroide horitzontal de l'art queda a `cx` (amb el signe girat si la figura mira a l'esquerra) i la fila de baix dels peus a `cy + 0,06·R` (`placeFigure`). Res de valors per token.
- **Efectes «sobre el token» amb figureta** (v5 snapshot 13): com que la figura puja per sobre dels peus, el centre de la casella cau a les cames. La **creu de derrotat** es centra al cos (`figureMid`); el **globus de diàleg** s'ancora al cap de la figura (`figureBox(...).t`, `lib/dialog/host.ts`); i els **conjurs de l'app Píxel** (`render/pixelspells.ts`), que només coneixen el punt del token i la casella, fan servir `FIG_FOOT_DY` / `FIG_BODY_DY` / `FIG_HEAD_DY` (`token-geom.ts`, en caselles, per a un token de R = 0,45 casella i un sprite d'alçada mitjana): els efectes al cos van al centre del cos i els segells que suren (exclamació, estrelles, zzz…) queden **damunt del cap**. Abans eren constants fixes (−0,3 i −0,75 casella) d'abans de baixar els peus.
- `drawFigureState` no ha canviat: rep el peu ja corregit. Estirada, la figura es posa de través sobre l'ombra sense la correcció dels peus. Els badges dels estats pugen 0,62·R (`badgeY`) per continuar sobre el cap; el fantasma del drag del jugador (`renderDragGhost`) fa servir el mateix `placeFigure`.

## Nom i vida al canvas (`render/tokens.ts`, v4.96)
- **Nom**: jugadors i enemics amb la mateixa etiqueta (negreta 10 px, fons fosc); només canvia el color (el del jugador, `#ffaaaa` als enemics).
- **Vida (només el DM)**: `drawHpBar`, la mateixa per a tots: barra gruixuda sota el nom amb els punts a dins (abans les DIVAS tenien una barra prima amb el text a sota). A l'app 3D també; a més, hi ha els números del cop damunt del model (v7.50, `docs/3d.md`, «Vida»).

## Hit-test i tokens apilats (`render/token-geom.ts`, v4.79)
- **Un sol hit-test**: `tokenAt(R, mx, my, sc)` per al clic (seleccionar/arrossegar), el Ctrl+arrossegar de l'eina de formes, el clic dret i el doble clic. Abans eren quatre bucles copiats (enemics primer, després jugadors) que no seguien l'ordre de pintura: amb un jugador damunt d'un enemic, el clic agafava l'enemic de sota.
- **Ordre z = ordre de pintura** (`tokenSlots`): biblioteca, jugadors i **el seleccionat a sobre de tot**. El render ho fa amb dues passades (`pass: 'base' | 'top'` a `renderLibEnemyTokens`/`renderPlayerTokens`, des de `useRafLoop`); la pantalla de jugador fa una sola passada (`'all'`).
- **Forma del hit**: primer la **base** (cercle de radi R + 4 px de pantalla) de tots els tokens, de dalt a baix; només si no n'hi ha cap, el **cos de la figureta** (capsa del contingut, `figureBox`). Així el cap d'una figura que puja dins la casella de dalt no li pren el clic al token que hi ha a la casella.
- **Apilats → ventall**: amb el cursor (DM, eina de selecció, sense arrossegar ni marquee) **quiet uns 0,4 s** (`SPREAD_DELAY`) sobre un token que en té d'altres a menys de **`TOKEN_STACK_TOL` = 0,5 caselles** (en cadena; sense graella, del diàmetre del token), s'obren en ventall al voltant del seu centre: veïns separats 1,6·R, el primer cap a l'esquerra (les figuretes són altes; de costat no es tapen). Dos tokens a caselles veïnes (1 casella) no s'obren. Sense l'espera, qualsevol pas del cursor per sobre del munt l'obria.
  - **Token assenyalat**: dins del ventall obert, el token sota el cursor **creix un 18 %** (animat, des del centre) i passa a sobre de tot (render i hit-test): es veu quin s'està a punt d'agafar.
  - L'offset és **només visual** (`spreadOffset`): `rPos` no es toca, ni es desa ni viatja als jugadors. Viu al mòdul (com `_facing`), no a `DMRefs`: no el llegeix cap component.
  - El càlcul del munt es fa al `pointermove` (`updateTokenSpread`), no a cada frame: deixa el ventall **preparat** (`_pending`, amb l'hora d'obrir) i el rAF l'obre quan toca, encara que el cursor ja no es mogui. Mentre el cursor és dins del ventall obert no es recalcula (només es mira quin token assenyala). L'animació (exponencial, τ = 55 ms, també de l'augment) avança al rAF (`advanceTokenSpread`, a `useRafLoop` abans dels tokens). En sortir, en clicar un token (comença el drag) o en sortir del canvas, tornen al seu lloc.
  - El hit-test fa servir les posicions **del ventall** (on es veu cada token).
  - **Pantalla de jugador (tacte, v4.95)**: no hi ha hover, així que el ventall s'obre amb una **pulsació llarga** (`LONG_PRESS_MS` 450 ms, `usePlayerTokenDrag`) sobre un munt. Si el dit es mou més de 10 px abans d'hora, és un drag normal del token tocat; un segon dit (pessic) la cancel·la. `openTokenSpreadNow` l'obre sense l'espera del DM.
    - Al ventall del jugador **només hi entren tokens de jugador visibles** (ni enemics ni invisibles): obrir-lo no pot delatar on és un enemic amagat o en una sala fosca.
    - El toc agafa el token **més proper al dit** dins del marge del tacte (abans, el primer de la llista: amb el ventall obert podia agafar el veí). Moure'l tanca el ventall; un toc fora també.
    - El render (`render/tokens.ts`) suma `spreadOffset` també a la pantalla de jugador, damunt del LERP.

## Efecte mecànic dels estats (`src/lib/rules/conditions.ts`)
- **Problema que resolia**: després de la feinada de la v4.07/v4.08 hi havia 16 estats amb isotip, color i traduccions i **només un feia alguna cosa** (`blinded`, que encongeix el radi de llum a `darkrooms.ts`). Un token Agafat o Paralitzat es movia els seus 30 peus com si res.
- **Regles** (`movementLimit(baseFt, conds)`): `grappled`, `restrained`, `paralyzed`, `petrified`, `stunned`, `incapacitated` i `unconscious` → **0 peus**; `prone` → **la meitat**, arrodonida a passos de 5 ft. Retorna `{ ft, reason, immobile }`, on `reason` és l'etiqueta en català per poder dir-ho a la pantalla.
- ⚠️ **Font única dels tres llocs que han de coincidir**: el clamp del drag (`usePlayerTokenDrag`), la pintura del rang groc (`renderMoveRange`, que es deriva del mateix `speedFt` ja limitat) i la validació autoritzada del DM (`handlePlayerTokenMove`). Si divergeixen, el jugador veu un rang que el DM després li rebutja. Mateix criteri que `buildMovePath` per al càlcul del camí.
- **No consumeix saldo**: s'aplica **sobre** `activeRemainingFt`, no el modifica. Si el DM treu l'estat a mig torn, els peus que quedaven tornen a estar disponibles a l'instant.
- Els estats ja viatgen al jugador dins de `conditions` (camp pesat del `STATE`): cap camp de sync nou.

## Terreny difícil (`src/lib/rules/terrain.ts`, v4.99)
- **Dades**: `rDifficult` (`useDMRefs`) = llista immutable de caselles `"col,fila"` comptades des de l'origen normalitzat de la graella (`gox/goy`). Funciona igual amb un mapa d'imatge que amb un mapa de caselles. Viatja com a camp pesat del `STATE`/`STRUCT` (`difficult`) i es desa a la partida. ⚠️ Si es canvia la mida o l'origen de la graella, el terreny es queda als mateixos índexs (ja no lliga amb el dibuix).
- **Eina**: «Terreny difícil» al mode Preparar (drecera `8`): clic esquerre i arrossegar marca caselles, el dret les esborra (`paintTerrainAt` a `useMouseHandlers`). Sense graella avisa i no fa res. Es pinta amb ratlles ocre a les dues pantalles (`renderDifficult` a `render/grid.ts`). Cada arrossegament és **un sol Desfer** (v5.74: `beginTerrainGesture` a `useDMActions`, s'apila en deixar anar o sortir del canvas si s'ha pintat res).
- **Cost**: entrar a una casella difícil costa ×2 (`DIFFICULT_COST`). `terrainCost` crea el `CellCost` que reben `computeReachableCells`/`computePath` (Dijkstra: cada pas es multiplica pel cost de la casella de destí). ⚠️ **Font única** per als tres llocs que han de coincidir: el clamp i el rang groc del drag (`usePlayerTokenDrag`) i la validació del DM (`handlePlayerTokenMove`). Amb terreny al mapa, el rang deixa de ser el disc euclidià i passa a ser el del camí (com amb parets). L'animació del camí (`buildMovePath`) no el té en compte: només és visual.

## Atacs del menú del token i abast (`lib/rules/reach.ts` + `aimAttack` a `lib/spellcast.ts`, v4.99)
- **Només avís**: l'app mesura i pinta; si encerta, els daus i el dany es decideixen a la taula. Mai bloqueja.
- **Distància vora a vora**: `edgeDistanceFt` = centre a centre menys el radi de cada token, en passos de 5 ft. La mida d'un token és el seu radi `R` (valor lliure del DM, sense categories de 5e). Sense graella: no es mesura (mai «fora»).
- **Atacs**: `SheetAttack` (`lib/characters.ts`) a `sheet.attacks` de la fitxa (sense canvis a la API). Si la fitxa no en té, `attacksOf` els llegeix del text de la secció «Atacs» (`parseAttacks`: «- **Arc llarg** +7 · 1d8+3 perforant (abast 150/600 peus)»; «llançament a/b» = llançadissa; sense daus = no és un atac). Back office: `AttacksEditor` per editar-los (nom, tipus, abast, distància normal/llarga, bonus, dany, tipus de dany). Sense atacs: un «Cos a cos» genèric; als enemics, amb el seu abast de la BD (`defenses.reachFt`, 5 ft si no en té).
- **Habilitats de jugador** (v5.03): `sheet.powers` (`MonsterPower` amb `def`, vegeu `lib/monster-powers.ts`) → secció «Habilitats» del panell d'accions (`PowerList` a `TokenActions.tsx`) i `castPower` de `DMView`, com els poders d'enemics. **Una sola mecànica d'«ús gastat»**: `powerSpent[token][spentKey(p)]`, la dels poders amb recàrrega; el botó s'apaga però es pot prémer igualment. Valors 2–6 = recàrrega d6 (només enemics); `REST_SPENT` (7 curt, 8 llarg) = torna amb un descans (`MonsterPower.rest`). `uses` = nom compartit (Canalizar Divinidad: Expulsar i Preservar es gasten junts). Es marca en confirmar l'efecte (`markPowerUsed`), no en triar-lo; en acabar el combat només es buiden els de recàrrega. **Descans** (`RestButtons`, tots els jugadors): curt torna els de `rest: 'short'`; llarg els buida tots i posa la vida al màxim (`characterMenu.onRest`). No es desa amb la partida (com la recàrrega dels enemics).
- **Munició** (v5.01): `SheetAttack.ammo` = nom d'una pila de `sheet.ammo` (`AmmoStack { name, count }`). En clicar un token objectiu (`useMouseHandlers` → `spendAmmo` a `DMView`) baixa una peça i es desa amb `chars.update` (`spendAmmo`/`ammoLeft` a `lib/characters.ts`); el menú «Atacs» mostra `N×` i desactiva l'atac a 0. **Ajust a mà** (v5.02): `AmmoControls` al menú del token (− / + per pila, Maj = ±5; `adjustAmmo` + `onAdjustAmmo` de `CharacterMenuProps`) per quan recuperen o perden fletxes. Només compta quan hi ha objectiu (un clic al buit no gasta). Pila inexistent = il·limitada; també enemics (sense fitxa) = il·limitada. Cal que la fitxa de la API tingui `sheet.ammo`: la còpia de Notion (`characters-seed.ts`) només crea fitxes noves.
- **Panell d'accions** (v5.42; abans secció del menú del clic dret): secció «Atacs» (`AttackList` a `TokenActions.tsx`, dins de `CombatActionsPanel`), abans dels conjurs; `contextMenu.canAttack`. Triar-ne un deixa `rAttackPending` (`{ key, label, normalFt, longFt }`): el ratolí pinta l'anell de l'abast (i el llarg, més tènue) des de la vora del token, la línia i els peus. Només el token sota el cursor es ressalta. Verd = dins, ambre = abast llarg (desavantatge), vermell = fora. La posició de l'atacant es llegeix a cada moviment (`tokenSlots`): el menú flotant pot ser d'abans que el token es mogués. Clic sobre un altre token = obre el pop-up de dany al seu costat; clic al buit només tanca. Esc o clic dret cancel·len.
- **Als jugadors, només l'anell** (v6.25): `previewForPlayers` envia l'atac d'un token de jugador (`key` `pl_*`) amb `ringOnly: true`: l'anell de l'abast i el de l'abast llarg, sempre blancs, i damunt del token «⚔ Javalina · 30/120 ft». Sense la línia, el punt, els peus ni el token assenyalat: els jugadors no han de saber cap on apunta el DM (podria delatar un enemic amagat). Els atacs dels enemics no s'envien (l'anell delataria on és). Surt en armar l'atac i se'n va en aplicar-lo o cancel·lar-lo. (La v6.24 ho feia d'una altra manera —tocar el token, arrossegar-lo, el torn— i l'usuari ho va descartar.)

## Abasts i àrees per caselles (`lib/rules/cells.ts`, v5 snapshot 3)
- **Amb graella, tot es mesura i es pinta a casella**; sense, es manté el cercle d'abans.
- **Mètrica**: la del moviment, `ceil(hypot(dc, dr) − 0.5)` caselles × 5 ft (`cellSteps`). Un token ocupa les caselles amb el centre dins del 90% de la seva base (`tokenCells`; un token més gran que la casella n'ocupa diverses), com a mínim la del seu centre. La distància entre tokens és la més curta entre les seves caselles (`cellsDistFt`).
- **Atacs** (`aimAttack`): de les caselles de l'atacant a les de l'objectiu (o la del cursor). **Conjurs** (`aimSpell`): de la casella del punt d'origen. L'etiqueta de la línia i la del token assenyalat fan servir la mateixa mesura.
- **Pintura** (`render/spells.ts`): l'abast és la regió de caselles a l'abast (farciment suau i perímetre esglaonat, com el rang de moviment; `rangePaths` la cacheja per origen i abast); l'abast llarg, només la vora de guions. Més de 80 caselles (400 ft) no es pinta (seria massa per frame). L'àrea d'un conjur (`area_place`) són les caselles amb el centre dins del radi (`circleCells`), amb el color de la màgia.
- **Qui toca un conjur** (`spellCells` + `spellTargets`): àrea = caselles amb el centre dins del radi; línia = caselles amb el centre a menys de mitja casella del traç; con = caselles amb el centre dins del con; un sol objectiu = el token que ocupa la casella del punt final. Un token és afectat si alguna de les seves caselles hi és.

## Bestiari de 5e de l'app (`lib/monsters.ts` + `lib/bestiary.ts`, v5 snapshot 6)
- **Font** (v5 snapshot 8): **5e.tools** (`bestiary-mm.json`, `bestiary-lmop.json`, `bestiary-vgm.json`, descarregats pel DM: la web té protecció de Cloudflare i no es pot llegir des del servidor). Un convertidor fora del repositori en genera els blocs (números, atacs amb abast i dany extra, accions especials —alè, teranyina— resumides en català, trets traduïts, encanteris per nivell, reaccions, accions llegendàries). Els textos llargs (atac múltiple) i els noms dels encanteris es queden en anglès, com a la font. **No** es desen els fitxers de 5e.tools al repositori. Per refer-ho, tornar a demanar els fitxers.
- **`MONSTERS`**: un bloc per monstre oficial (Manual de monstres, LMoP, VGtM): VD, PV, CA, velocitat, característiques, salvacions amb competència, vulnerabilitats, resistències, immunitats, `nmRes`/`nmImm` (B/P/S d'armes no màgiques), immunitats a estats (`cimm`), atacs (`SheetAttack`, amb abast i tipus de dany; el dany extra va al nom: «+2d8 verí») i trets curts.
- **Enllaç**: cada figureta d'Oryx té el seu monstre (`S` a `bestiary.ts`: `creatureMonster`) i cada plantilla pròpia el seu `monster` (`ENEMY_TEMPLATES`). `monsterForTemplate(templateId)` el troba per a qualsevol token (també els que ja eren al mapa: no es copia res al token ni viatja als jugadors).
- **On es fa servir**: `enemyDefenses(en)` (`rules/damage.ts`) = les de la BD si en té, si no les del bloc (`monsterDefenses`, amb `nonMagicImmunities` i `conditionImmunities`); els pop-ups de dany i de conjurs (immunitats, resistències, salvació de l'objectiu amb `monsterSave`); el menú d'atacs dels enemics (els del bloc); i la **«Fitxa 5e»** plegable del menú del token (`MonsterBlock`). Els **jugadors** de DIVAS en tenen una de la seva fitxa de personatge (`monsterFromCharacter`, `lib/characters.ts`; surt el nivell en lloc del VD, només si la fitxa de la API existeix).
- **Immunitats a estats**: al pop-up dels conjurs, l'estat surt ratllat amb «immune» i no s'aplica.
- **Aproximacions** (figuretes sense monstre exacte): Gòlem de gel = Gòlem de carn; Escarabat = cranc; arnes = estirges. Es poden canviar a `S`. L'espectre (`wraith_a`) és en **Mormesk** de LMoP (VD 3, 45 PV), no l'espectre del Manual. Plantilles de LMoP: Sildar Flocdeneu (bloc propi de LMoP, VD 1), Rufià dels Mantells Vermells i Zombi de cendra.
- **Enemics de la BD** (v5 snapshot 7): el bloc ve de la API (`monsterFromApi` a `lib/db-enemies.ts`). Ordre per a un token: la llista de la BD carregada ara (`rememberDbEnemies`, a l'arrencada del DM i a la Biblioteca: si el DM l'edita, el token ho veu) → la còpia feta en afegir-lo (`LibEnemy.block`/`defenses`, sense connexió i a les partides) → el bestiari de l'app per plantilla. `monsterForEnemy` i `enemyDefenses` són els únics punts d'entrada. `block`, com `defenses`, no viatja als jugadors (`libEnemiesForPlayers`).
- **Back office amb el llenguatge del DM** (v5.89): la mida es tria com a 5e («Mida»: Diminuta … Gegantina, `SIZE_TOKEN`) i es desa com sempre a `R`/`sm` (la API no canvia; si `sm` no és cap de les de 5e, surt «Personalitzada»); la taula ensenya «Mida». Fora l'adreça de l'API, els avisos tècnics (una sola línia «Sense connexió…»), els emojis (icones vectorials) i les entrades «aviat»; lletra del DM en lloc de monoespaiada; `Button` del DM.
- **Back office** (`/admin/enemics`): «Bloc de 5e» (`StatBlockEditor`): VD, CA, velocitat, característiques i salvacions, immunitats a estats, atacs, trets, i «Omplir des del bestiari» (copia un bloc de `MONSTERS`, amb vida, XP i defenses). A més, a les defenses, «Immunitats a armes no màgiques». `cleanBlock` deixa el que la API accepta (característiques senceres o res, atacs amb nom).

## Poders de les criatures (`lib/monster-powers.ts`, v5 snapshot 9)
- **Què**: els encanteris i les accions especials de cada monstre del bestiari (alès, mirades, xiscles, raigs oculars, lament…) surten al panell d'accions dels enemics i aliats (v5.42; abans al menú del token) («Poders i conjurs»), agrupats: Accions, A voluntat, Trucs, Nivell N, N/dia. Es llancen com el grimori dels jugadors.
- **Dades**: `MONSTERS[id].powers` (generat de 5e.tools): un encanteri del catàleg (`spell`, amb la CD i el bonus d'atac del monstre i el nivell o usos) o una acció pròpia (`def`: forma, salvació, CD, dany, estats, durada, recàrrega). `SPELL_CATALOG`: els 80 encanteris que fan servir els monstres, cadascun amb l'animació (`anim`), el gest (`line`/`area`/`self`), l'abast, l'àrea i l'efecte de 5e (`fx`, el mateix `SpellEffect` dels jugadors; `null` = només l'animació, sense pop-up: Druidisme, Escrutar, Passa boirosa…).
- **Animacions**: les ja existents quan escau (Projectil màgic, Raig de gebre, Bola de foc…) i 15 de noves (`breath_fire/cold/poison/acid`, `fire_bolt`, `necrotic_ray`, `eye_ray`, `hold`, `dread`, `cloud`, `vanish`, `thunder`, `entangle`, `radiant_bolt`, `acid_arrow`): a l'app Píxel amb els efectes del paquet (`DEFS` de `pixelspells.ts`) i a la Clàssica amb un pintor paramètric (`render/monsterfx.ts`). `SPELL_TYPES[].monster` les amaga de la roda. `Spell.aoeFt` porta el radi de l'àrea (núvols, xiscles). Excepció (v5.07): a la Clàssica, `breath_fire` i `necrotic_ray` tenen efecte propi (`dragonbreath.ts`, `necrotic.ts`; veure `efectes-i-cinematiques.md`).
- **Flux**: `castPower` (`DMView`) → personals ja (amb el pop-up si afecten algú) o `rAreaPlacementPending.power` (`CastPower`: abast, àrea, llargada de l'alè, efecte, CD, daus) → clic de destí (un alè surt del llançador amb la seva llargada cap on es clica) → `onSpellCast(type, points, power)` → `SpellEffectPopup` amb `fxOverride`, el nom i «CD 14 · 12d6». Forma nova `aura` (al voltant del llançador, sense ell: ona atronadora, rostre horrorós, xiscle). Apuntant un alè es pinten les caselles del con o la línia (`preview.breath`).
- **Recàrrega en combat**: un poder amb `recharge` usat amb torns actius queda gastat (`powerSpent` a `DMView`, el menú el mostra apagat amb «5–6»; es pot fer servir igualment). A l'inici del torn de la criatura es tira el d6 sol: a l'historial («Alè verinós no es recarrega (d6: 2, cal 5–6)») i, si es recarrega, un avís. Fora de combat no es gasta mai; en acabar el combat tot torna a estar a punt. Els usos per dia i els espais de conjur no es controlen.
- ⚠️ Els enemics de la BD no tenen poders (la API no en desa).

## Mides de 5e (`SIZE_TOKEN` a `lib/bestiary.ts`, v5 snapshot 9)
- **En col·locar** una criatura del bestiari, la mida del token surt de la mida de 5e del seu monstre (`Monster.size`): diminuta, petita i mitjana, 1 casella; gran 2×2; enorme 3×3; gegantina 4×4. Les plantilles pròpies (`ENEMY_TEMPLATES`) d'una criatura gran o més també (el Drac, el Trol, l'Ós…); les mitjanes conserven la seva. El DM la pot canviar al menú del token. Els tokens que ja eren al mapa no canvien.
- **Caselles i encaix**: `tokenSpan(R, gs)` = el diàmetre arrodonit a caselles; `tokenCells` en fa un bloc de n×n; `snapTokenCenter` encaixa el centre al centre d'una casella (n senar) o a un vèrtex (n parell), al drag del DM i a «Encaixar tots».

## Targeta de resolució (`ResolveCard`, v6.12)
- **Problema que resolia** (estudi UI, 06 P-3 i P1-B): el pop-up de dany i el de conjur feien el mateix —resoldre una acció sobre uns objectius— amb dues gramàtiques (camps de 28 i 30 px, botons diferents) i l'atac no podia posar estats: una arma que tomba obligava a anar al menú del token.
- **Una closca per a tot** (`components/dm/ResolveCard.tsx`), que fan servir `DamagePopup` (atacs) i `SpellEffectPopup` (conjurs i poders): capçalera (icona, «Javalina → Goblin» o «Mans ardents · 3 afectats», ✕) → **xips amb les xifres clau** (el primer, en daurat: «toca amb 10+» `hitShort`, «CD 13 DES · meitat», «1d6+3 perforant», «avantatge (…)» `advShort`) → guia (`RollGuide`, plegada) → files de dany o cura (`AmountRow`, amb `CritToggle` a la primera) → una fila per objectiu (`TargetRow`: inclòs, «supera amb 11+», resultat «−7 · 7→0», motius, xips `RowChip` d'estats i empenta) → peu Aplicar ↵ · Només l'efecte (conjurs) · Cancel·lar. Les caselles són `Check` (20 px al dit). La closca porta la col·locació (`anchoredBox`: al costat del token o full de baix al mòbil dret), lliscar avall per tancar, Enter i Esc.
- **Atac amb estat**: la fila de l'objectiu té «Si toca, queda: + Estat» (`ConditionChips`). En aplicar, `onApply` rep `addConditions` (sense els que ja té ni aquells als quals és immune) i `DMView` els posa amb `toggleCondition` i els afegeix a la línia de l'historial («… · queda tombat»). Sense dany però amb estat també s'aplica.
- Una peça nova de resolució (p. ex. una reacció) ha d'anar dins de `ResolveCard`, no fer-se un pop-up propi.

## Dany amb resistències (`lib/rules/damage.ts` + `DamagePopup`, v5)
- **Defenses dels enemics** (API `/enemies`, v5): `reachFt`, `resistances`, `vulnerabilities`, `immunities`, `nonMagicResistances`. Es copien al token en afegir-lo de la BD (`defensesOf` → `LibEnemy.defenses`, com la XP): funcionen sense connexió i es desen amb la partida. Un enemic afegit abans de la v5 (o del bestiari del codi) no en té: cal tornar-lo a afegir. S'editen al back office d'enemics (`DefensesEditor`: abast i botons per tipus de dany).
- ⚠️ **No viatgen als jugadors**: `libEnemiesForPlayers` les treu al `STATE` (després de l'`extra`) i al `STRUCT`. Des de la consola es veurien les debilitats.
- **Flux**: atac del menú → clic al token objectiu → `DamagePopup` al costat del token (mateixa col·locació que el menú del token, `anchoredBox`). El DM escriu el dany que han tret els daus; el tipus surt proposat per l'arma. Es veu el dany final, el perquè de cada canvi i els PV que quedaran. **Enter** aplica (via `adjustLibEnemyHp`/`adjustPlayerHp`: desfeible), **Esc** cancel·la (també amb el focus fora, escoltador en captura). El camp del dany té el focus.
- **Regles** (`applyDefenses`): immunitat → 0; resistència → la meitat arrodonida avall; vulnerabilitat → el doble; resistència i vulnerabilitat al mateix tipus es compensen. Els atacs del menú compten com a **armes no màgiques** (s'apliquen les `nonMagicResistances`): encara no hi ha interruptor d'arma màgica.
- **Encara no**: interruptor d'arma màgica, PV temporals.

## Enemics nous sense apilar (v5.75)
- `addLibEnemy` i `addDbEnemy` posen l'enemic al lloc lliure més proper del centre de la vista (`_freeSpot` a `useDMActions`): amb graella, per caselles en anells (i al centre de la casella si s'imanta); sense, en anells de 2R. Compta jugadors (cantonada + R) i enemics (centre). Abans tots queien al mateix punt, damunt dels jugadors.

- **Arrossegar al mapa** (v5.84): cada plantilla de la Biblioteca és `draggable`. En començar a arrossegar deixa a `creatureDrag.add` (a `EnemyLibraryPanel`) com afegir-la, amb el tipus `CREATURE_MIME`; l'escenari de `DMView` l'accepta a `onDragOver`/`onStageDrop` i la crida amb el punt de pantalla. `addLibEnemy`/`addDbEnemy` reben `at` opcional i `_dropPoint` el passa a coordenades del mapa; després `_freeSpot` l'enganxa a la casella lliure més propera.

## Danys de diversos tipus i guia de tirada (`lib/characters.ts` + `lib/rules/roll-guide.ts` + `RollGuide`, v5.43)
- **Model**: `SheetAttack.extra` (danys que s'hi sumen sempre: el verí de la mossegada del drac verd) i `SheetAttack.riders` (opcionals que el DM marca: Atac furtiu, Cop diví). Cada un és un `DamageRoll { dice, type?, label? }`; un opcional sense tipus = el de l'arma. `damageRollsOf(a)` = principal + extres; `rollsText`, `critDice` (dobla els daus, no el modificador).
- **D'on surten**: bestiari de l'app (`monsters.ts`, els 14 atacs que portaven «(+2d6 verí)» al nom ja tenen `extra`); fitxes (`parseAttacks` llegeix «1d6+2 contundent + 1d6 foc» i converteix una línia «**Atac furtiu:** +1d6…» en un opcional de tots els atacs; l'editor del back office té els camps «Dany extra» i «Dany opcional», que es llegeixen amb `parseRolls` en sortir del camp).
- ⚠️ **Enemics de la BD**: la API no té camp per a l'extra dels atacs del bloc. L'extra viatja **dins del nom** («Mossegada (+2d6 verí)») i `splitExtraDamage` el separa en llegir-lo (`monsterFromApi`, `attacksOf`, `TokenActions`, `MonsterBlock`); `foldExtraDamage` el torna a posar al nom en desar (`cleanBlock`, «Omplir des del bestiari»). Els opcionals no es desen a la BD.
- **Pop-up de dany** (`DamagePopup`): una fila per tirada (placeholder = els daus), opcionals desmarcats (es marquen en escriure-hi), «Crític» dobla els daus que es mostren. Cada fila passa per `applyDefenses` amb el seu tipus; el total s'aplica com **un sol** canvi de vida (un pas de desfer). L'historial ho detalla: «… amb Mossegada: 18 (14 perforant + 4 verí (9 tirat · resistent a verí: la meitat))» (`partsText`).
- **Conjurs**: `SpellEffect.dice`, `cantrip` (creix amb el nivell del llançador, `cantripDice`), `extra` (una fila més per a conjurs de dos tipus; cap dels actuals en té), `attackRoll`/`autoHit` (si no hi són, `needsAttackRoll`: un sol objectiu amb dany i sense salvació) i `tip` (recordatori). El pop-up de conjurs té les mateixes files per tipus i el crític per als atacs de conjur.
- **Guia de tirada** (`RollGuide`, a dalt dels dos pop-ups). **Plegada per defecte (v5.75)**: una línia amb els passos seguits (`·`); un clic la desplega i el navegador ho recorda (`useStoredFlag('rpg_roll_guide_open')`). Passos numerats en llenguatge de taula. Per tocar: «Tira 1d20: toca amb 10 o més (+5 contra CA 15)» (`hitLine`; la CA surt de la fitxa del jugador o del bloc de l'enemic). Avantatge/desavantatge (`advLine`; ara: abast llarg). Salvació: el número mínim per fila («supera amb 12+», `saveNeedShort`) i, amb un sol objectiu, la frase sencera. Dany, crític (20 natural) i «un 1 falla sempre». Bonus i CD: del poder de la criatura (`CastPower.attack/dc/dice`) o del jugador (`spellcastingOf`: llegeix «Conjurs d'atac: bonus +5 · CD de salvació 13» de la fitxa). L'app no tira res.

## Invisibilitat (`lib/rules/invisibility.ts` + `render/ripple.ts`, v5.45)
- **Pantalla de jugador**: un enemic invisible no es veu (com abans); **contornejat** (estat `outlined`, el posa el *Foc feèric*: salvació de DES, 10 torns) es veu sencer; si algú de la party té l'estat `see_invisible` (benefici «Veu l'invisible»: *Veure la invisibilitat*, vista cega), surt com un rastre tènue (`partySeesInvisible`). Un **jugador** invisible ja no desapareix: rastre al 55% sense nom, i es pot arrossegar des de la seva pantalla. Al DM, com sempre (figura al 45% i halo blau de guions).
- **Rètol de torn**: un enemic amagat (ull tancat) o invisible sense contornejar surt com «???», sense retrat ni figureta (`buildTurnBanner`).
- **Ona** (`SpellType 'ripple'`, viatja com un `SPELL`; 1,6 s): quan un invisible ataca, llança un conjur o rep dany pels pop-ups, i amb «Fer soroll» al menú del token (només si és invisible). Saben on és en aquell moment, però no el veuen.
- **S'acaba en atacar o conjurar**: els pop-ups de dany i de conjurs tenen «S'acaba la invisibilitat de X» si l'atacant/llançador és invisible. Marcat per defecte, **desmarcat** si és invisible de natura o té la superior (`naturalInvisible`: trets que comencen per «Invisib…» o el poder `superior_invisibility`). Llançar-se la mateixa Invisibilitat no ho pregunta.
- **Avantatge i desavantatge** (`sightAdv`, a la guia de tirada): atacant invisible = avantatge; objectiu invisible sense contornejar = desavantatge (llevat que l'atacant vegi l'invisible); objectiu contornejat = avantatge. Es compensen (`advLine`).
- **No fa**: endevinar la casella (el DM ho decideix), vista individual per mòbil.

## Moviment forçat: empènyer i estirar (`lib/rules/forced-move.ts` + `render/forced.ts`, v5.44)
- **Què**: un token surt empès (o estirat) en línia recta, casella a casella, sense gastar peus del seu torn. **Només amb graella** (sense, avís i res).
- **Càlcul** (`forcedMove`): direcció = del centre de qui empeny al de l'objectiu (estirant, al revés). Casella final = la direcció × peus/5 arrodonida; es recorre pas a pas (mètrica del moviment: `movedFt` = `cellSteps × 5`). Cada pas s'atura **abans** de: una paret o porta tancada (`segmentBlocked` sobre `effectiveWalls`), un objecte sòlid del mapa de caselles (`tileBlocker`), una altra criatura (caselles de `tokenCells`) o, estirant, quan queda al costat de qui estira. El terreny difícil no frena. Les zones màgiques on entra es tornen a `zones` (només avís: les zones no tenen efecte mecànic). `forcedMoveAll`: diversos afectats, primer el més llunyà (no es bloquegen entre ells).
- **Efectes que ho porten** (`SpellEffect.push: PushSpec { ft, maxSpan?, on? }`): *Ona atronadora* (10 ft, qui falla la salvació) i *Fuet d'espines* (estira 10 ft si toca, només Gran o més petit: `maxSpan` 2, comparat amb `tokenSpan`). Al pop-up dels conjurs cada afectat té el xip «↗ Empès 10 ft» (es desmarca sol si supera la salvació o és massa gran) i, mentre és obert, el mapa del DM pinta on acabarà cadascú (`setForcedPreview`: fletxa i silueta, en vermell si s'atura abans). Es mou **després** del dany, recalculat en aquell moment.
- **Sense acció manual** (treta a la v6.28): el menú del token tenia «Moure a la força» 5/10/15/20 ft, però l'usuari no li trobava ús: el DM ja pot arrossegar qualsevol token on vulgui. Només hi ha l'empenta dels conjurs.
- **Aplicar** (`applyForced` a `useForcedMove`): un sol pas de desfer per a tots els moguts (`_recordTokens`), animació ràpida (`rMovePath` amb `speed: FORCED_PATH_SPEED`; al DM també per als enemics) i, per als jugadors, `TOKEN_RELAY` amb `fast: true` (la pantalla de jugador el mou en línia recta i ràpid, sense calcular el camí). Historial i avís si xoca o entra a una zona.
- **Regla de la casa** (desactivada; casella al pop-up, `forcedImpactStore` al navegador): estampar-se fa 1d6 contundent per cada 10 ft que no ha pogut fer (`impactDice`), a l'empès i, si xoca amb una criatura, també a l'altra. S'obren pop-ups de dany en cua (`queueDamage` / `closeDamage`).
- **No fa**: forats ni caigudes (descartat), atacs d'oportunitat.

## Conjurs en combat (`lib/rules/spell-effects.ts` + `SpellEffectPopup`, v5 snapshot 2)
- **Només les màgies de la taula** obren el pop-up (`effectFor`, v5 snapshot 5): les que no fan dany ni posen estats (Mà de mag, Llum, Prestidigitació, Taumatúrgia, Detectar màgia) es llancen i prou. Amb el dany buit, Enter només llança l'efecte (i els estats marcats).
- **Fora d'abast el con s'allarga** fins al punt clicat, amb mitja casella de marge (Mans ardents a 25 ft toca el que hi ha fins allà): l'avís vermell no impedeix actuar. Una màgia direccional clicada sobre un token (o la seva figureta, que a l'app Píxel és per sobre de la seva casella) **apunta al seu centre** (clic de destí a `useMouseHandlers`): abans, clicar la figura deixava el punt fora de la casella del token i el con no el tocava.
- **Protecció** (`buff`): Escut (`self`, el llançador), Armadura de mag i Beneir mostren el benefici al pop-up (Escut: «CA 12 → 17 fins al principi del seu proper torn», amb la CA de la fitxa; Armadura: 13 + DES) i un avís en aplicar, i **es marquen al token** amb un estat de benefici (`shielded`, `blessed`, `mage_armored` a `CONDITIONS`, amb `buff: true` i isotip propi): surten a l'anell i al selector d'estats com la resta.

## Durades en combat (`lib/rules/timed-effects.ts`, v5 snapshot 5)
- **Què**: els estats i beneficis que posa una màgia en combat s'acaben sols segons 5e. `SPELL_EFFECTS[t].rounds` = inicis del torn **del llançador** que dura: Escut 1 («fins al principi del seu proper torn»), Dormir, Riure horrible i Beneir 10 (1 minut). Sense `rounds` no caduca en combat: Encisar persona (1 hora), Greix (Tombat fins que s'aixequi, a mà), Armadura de mag (8 hores).
- **Dades**: `R.rTimedEffects` (`{ target, conditions, label, clock, turnsLeft, endsOnDamage }`), només al DM, es desa amb la partida (`timedEffects`). Es crea en aplicar el pop-up del conjur si hi ha torns actius i el llançador és un token (el que conté el primer punt).
- **Rellotge**: un efecte a `DMView` mira `turn`; cada canvi de `round:turnIndex` és l'inici del torn del token actiu (`tickTurnStart`). Els que arriben a 0 treuen els seus estats (si cap altre efecte viu no els manté; via `toggleCondition`, desfeible) i avisen «S'acaba: Escut (Liriandor)».
- **Dany**: `endsOnDamage` (Dormir) s'acaba quan l'afectat rep dany pels pop-ups (atac o conjur): `effectsOnDamage`. ⚠️ El ± del lateral no ho mira.
- **Fi del combat**: es buiden els rellotges i es treuen els beneficis de combat (estats amb `buff`); la resta d'estats es queden (els treu el DM).
- **Limitacions**: si el llançador és derrotat, el seu torn se salta i els seus efectes no avancen; desfer un pas de torn el torna a comptar. Riure horrible: la salvació al final de cada torn la decideix el DM.
- **Taula d'efectes** (`SPELL_EFFECTS`): per a cada màgia de l'app, la forma (`circle` àrea al punt final, `line` franja al llarg del traç, `cone` con des de l'origen amb amplada final = llargada, `single` el token del punt final), el tipus de dany, la salvació (`half` = meitat si la supera; si no, res) i els estats proposats a qui no la supera. Cura (`heal`) per a Curar ferides. Les que no hi són (Beneir, Mà de mag, Llum…) no obren res.
- **Qui toca** (`spellTargets`): la base del token (radi `R` inclòs) ha de tocar la forma. El llançador (el token que conté el primer punt) no compta a línies, cons i objectiu únic; a les àrees sí, si hi és (regla de 5e: el DM el pot desmarcar).
- **Quan** (v5 snapshot 4): **també fora de combat** (el DM pot voler el dany sense començar els torns). Àrees, línies i cons necessiten graella; un sol objectiu i les personals, no. Entrades: el clic de destí d'una màgia pendent (grimori o roda d'àrees, `S.onSpellCast` a `useMouseHandlers`) i les de la roda (`onSpellCast` a `DMView`). `onSpellCast` retorna si ha obert el pop-up.
- ⚠️ **Primer es decideix, després l'animació** (v5 snapshot 3): amb afectats, el conjur NO es llança en clicar; s'obre el pop-up. **Aplicar** llança l'animació (`addSpell`) i aplica el dany i els estats quan l'efecte arriba (`spellImpactS`: a l'app Píxel, el mateix temps de viatge del projectil que `drawPixelSpell` via `pixelTravelS`; en 3D, quan hi arriba la del joc, `landsIn3D`; si no, `impactS` de la taula). **Només l'efecte** la llança sense tocar res. **Cancel·lar**/Esc no llancen res.
- **Qui fa l'envestida** (v5 snapshot 10): el cop porta qui l'ha fet (`HpHit.a`, l'atacant del pop-up d'atac o el llançador del conjur) i `noteFigure` el fa servir per sobre del token del torn. Així l'animació surt també fora de combat, i si el guerrer ataca al torn de Liriandor l'envestida la fa el guerrer. Un canvi de vida sense origen (± del lateral) continua fent servir el token del torn.
- **Sense envestida**: el dany d'un conjur porta `HpHit.k = 'spell'` (i el d'un atac a distància `'ranged'`): `noteFigure` (`sprites/hitfx.ts`) només fa l'envestida del token del torn per al cos a cos (o un canvi de vida sense origen). Abans, el dany d'un raig feia que el llançador «pegués» cos a cos. Una llançadissa compta com a cos a cos si l'objectiu és a 5 ft.
- **Pop-up**: al costat dels afectats (capsa de tots, `mapToClient` a `lib/screen.ts` + `anchoredBox`). Un sol número de dany (o cura) per a tothom; per afectat: inclòs, «supera» (meitat o res i treu els estats proposats), estats proposats commutables (els que ja té surten marcats i no es dupliquen) i el resultat amb les seves defenses. Ordre: primer la salvació, després les defenses (`spellDamageFor`; és màgia: les resistències a armes no màgiques no compten). Enter aplica (PV via `adjustLibEnemyHp`/`adjustPlayerHp`, estats via `toggleCondition`: tot desfeible), Esc cancel·la.

## Historial del combat i avisos (v5 snapshot 7)
- **Historial** (`combatLog` a `DMView`, botó d'historial de la columna de combat o del moll del mòbil): una línia per cosa que ha passat, agrupada per rondes, cada missatge en un **requadre** amb una vora del color del tipus (`LOG_TONE`). **Hi va**: inici (amb qui hi participa) i fi del combat; cada atac aplicat («Espardeny ataca Bat giant amb Espadón: 4 tallant (8 tirat · resistent…) · fora d'abast · Bat giant cau»); cada conjur aplicat, amb cada afectat (dany, «supera», resistències, estats posats); els efectes que s'acaben. **No hi va**: cada torn, els ± de vida a mà, els moviments (soroll). Només amb torns actius; es buida en començar un combat nou; no es desa amb la partida, però en acabar el combat se'n desa una còpia al diari (`data.log` de l'entrada «Combat acabat»; veure `historia-i-moduls.md`).
- **Avisos** (`NoticeStack`): ara **a baix**, just a sobre de la barra de combat (o de «Iniciar torns»; sense mapa, arran de baix), el més nou el de més avall. Duren més: informació 10 s, avís 14 s (els errors no marxen sols). **Surten com a avís** només els que s'han de veure en aquell moment: el benefici d'Escut/Armadura/Beneir en aplicar-lo i «S'acaba: …». El dany i els estats van només a l'historial. Amb l'historial obert, la barra puja per sobre dels avisos (z 61).

## Rètol de torn a les pantalles de jugador (`src/components/player/TurnBanner.tsx`)
- **Problema que resol**: `/player` no tenia cap element d'interfície. En combat, qui juga des de la TV o la tablet no sabia de qui era el torn ni quants peus li quedaven (el disc groc només surt mentre s'arrossega, i amb el saldo a zero ni això).
- **Contingut**: ronda, avatar i nom de qui té el torn, i **peus restants sobre el total** amb número gran i barra. Dimensionat per llegir-se des del sofà, no des del teclat. Si un estat el bloqueja, en lloc dels peus surt **«No es pot moure · Agafat»**.
- ⚠️ **Projecció a `lib/turn-banner.ts`, no l'estat sencer.** `turn` arriba dins de CADA `STATE`, també els de pan/zoom a ~20 Hz: passar-lo a estat de React re-renderitzaria `PlayerView` vint cops per segon. `buildTurnBanner` en treu un objecte pla amb només el que es veu i `sameBanner` el compara; l'`useState` retorna `prev` quan no ha canviat res i React no re-renderitza. Qualsevol camp nou al rètol s'ha d'afegir a **totes dues** funcions.
- **Mides proporcionals a la finestra**: totes les mides del rètol passen per l'ajudant `s(px)` (`clamp` amb terra i sostre, amb `px` = la mida a `DESIGN_W` = 1550 px d'ample). Amb píxels fixos, el que es llegia bé a la TV ocupava gairebé tota l'amplada d'una pantalla petita. Qualsevol element nou del rètol ha de passar per `s()` també.
- Els enemics no tenen límit de moviment (sentinella `NO_MOVE_LIMIT_FT`): el seu rètol no mostra peus.
- **Mòbil i tauleta: només una píndola** (`CompactTurnBanner`, v6.22). Qui juga des del telèfon o la tauleta té la TV al davant amb el rètol gran, i el rètol sencer es menjava el mapa. Al seu lloc, a dalt a l'esquerra (dins de `--safe-top`/`--safe-left`, lluny del centre del mapa), una píndola de 32 px d'alt: cara de qui té el torn (retrat o figureta, amb l'anell del seu color), nom i, si és un jugador, **els peus que li queden** (groc amb ≤ 5; «No es mou» en vermell si un estat el bloqueja). Fora la ronda, el total, la barra i les etiquetes. Mides fixes en px (no `s()`), amb l'estètica de cada app (Clàssica: píndola fosca arrodonida; Píxel: caixa esglaonada i lletra monoespaiada). Entra amb un lliscament curt cada cop que canvia el torn (`.turn-pill`, només opacitat i transform; quiet amb `prefers-reduced-motion`).
  - **Quan** (`HANDHELD_QUERY` a `hooks/useCompact.ts`): `(pointer: coarse) and (hover: none) and (max-width: 1440px)`. Amb el dit com a punter principal i sense hover (telèfon, iPad en qualsevol orientació); el PC i la TV tenen ratolí i es queden el rètol sencer **per petita que sigui la finestra** (no es mira l'amplada sola). El sostre d'amplada és per si una TV amb navegador propi es declara `coarse`: amb més de 1440 px és una pantalla gran. Un portàtil tàctil amb ratolí o trackpad té `hover` i també es queda el sencer.
  - La pantalla de jugador **no sap de quin jugador és** (totes són iguals): no pot ressaltar «és el teu torn». Si mai es vol, caldria que cada pantalla triés el seu personatge.
- La columna i el moll del DM fan servir el mateix `movementLimit` i ensenya el saldo igual de gran, perquè les dues pantalles diguin el mateix.

## Col·lisions de moviment amb parets (pantalla de jugador)
- **Regla**: un token de jugador no pot travessar cap paret des de `/player`; per canviar de sala cal passar per una porta o obertura. Tota la col·lisió es calcula sobre les **parets efectives** (`effectiveWalls`: parets amb els trams de porta retallats). **El DM mou sense restriccions** (el seu drag no passa per aquesta via).
- **Amb grid** (`src/lib/rooms/pathing.ts` → `computeReachableCells`): en començar el drag, la regió de moviment (velocitat, o `activeRemainingFt` en combat) passa a ser les caselles amb **camí transitable** des de l'origen: **Dijkstra 8-dir amb cost de camí real** (1 ortogonal, √2 diagonal; abastable si cost ≤ maxCells + 0.5) on un pas es bloqueja si el tram centre→centre creua una paret (`segmentsIntersect`; índex espacial de parets per casella per fer-ho barat), i una diagonal exigeix a més un camí en L net (no colar-se per una cantonada). **El desvium es cobra**: anar per darrere d'una paret via la porta costa el camí sencer. Retorna `null` si no hi ha parets → disc euclidià pur, zero cost extra (comportament de sempre). El resultat (`MoveRange.reach`, mapa "dc,dr" → cost) l'usen **la mateixa condició** el clamp del drag (`usePlayerTokenDrag`) i la pintura groga (`renderMoveRange`), perquè límit i pintura coincideixin.
- **Sense grid**: col·lisió incremental durant el drag — si el tram des de l'últim centre vàlid creua una paret, es prova la projecció per eixos (`slideAgainstWalls`: el token **llisca** per la paret) i si tot xoca es queda quiet.
- **Validació al DM** (`handlePlayerTokenMove` a `DMView.tsx`): a més del bloqueig manual, torn actiu i saldo de peus, comprova que la casella de destí sigui al conjunt abastable (mateix `computeReachableCells`, budget = saldo en combat o velocitat fora de combat); **en combat amb parets, el cost descomptat és el del camí** (`ceil(cost − 0.5) × 5 ft`), no la línia recta. Sense grid, que el tram directe entre centres no creui cap paret (`segmentBlocked`). Si falla → rebot amb `TOKEN_RELAY` (posició autoritzada).

## Moviment de tokens des de la pantalla de jugador (`usePlayerTokenDrag`)
- `src/hooks/usePlayerTokenDrag.ts` — drag de tokens al canvas de `/player` amb **pointer events** (ratolí, dit i stylus unificats; `touch-action: none` al canvas + `setPointerCapture`).
- **Només tokens de jugador** (`pl_*`): el hit-test ignora els enemics de la biblioteca, i el DM també descarta qualsevol `TOKEN_MOVE` que no comenci per `pl_` (BC i WS).
- Tolerància tàctil més gran amb el dit (`pointerType === 'touch'` → slop 16px vs 4px de ratolí). Un sol drag actiu (es guarda el `pointerId`; la resta de tocs s'ignoren).
- **Previsualització amb ghost (el token real no es mou fins deixar anar)**: durant el drag **no es toca `rPos`** — el token real es queda quiet (i **no il·lumina cap sala**) i la destinació s'escriu a `rDragPreview` (`{ id, x, y }`), que es pinta com un **ghost semitransparent** (`renderDragGhost` a `render/tokens.ts`, cridat **després de `renderRooms`** perquè el ghost es vegi fins i tot sobre la foscor). En deixar anar (`onPointerUp`), es confirma la destinació a `rPos` (el token fa l'**animació de desplaçament** i és llavors quan la llum es mou) i s'envia `TOKEN_MOVE` per BC **i** WS. Un tap sense arrossegar (sense preview) no mou res.
- **Moviment vorejant les parets (forma d'L)** (`rMovePath`, `buildMovePath` → `computePath` a `src/lib/rooms/pathing.ts`): amb grid+parets, en deixar anar es calcula el **camí real** (Dijkstra amb predecessors, mateixes regles que `computeReachableCells`) de l'origen del drag al destí i es desa a `rMovePath[id]` com a llista de punts. `buildMovePath(from, to, {walls, grid, R, maxCells?, straightFallback?})` és el **constructor únic del camí** (drag local, `TOKEN_RELAY` a `PlayerView` i animació del DM) i ja retorna la polilínia suavitzada amb l'origen inclòs i el destí exacte; amb `straightFallback` retorna `[from, to]` quan no hi ha camí per caselles (el fa servir només el DM, veure sota). el camí es **suavitza amb Chaikin** (`smoothPath`, corba natural en lloc d'escala esglaonada) i `renderPlayerTokens` el recorre —via l'ajudant compartit `advanceMovePath` a `render/tokens.ts`— a **velocitat de creuer constant** (`PATH_CRUISE` × mida de casella per frame; v6.18: 0.076, un 5% més lent, i `TOKEN_LERP` 0.0665) amb **frenada suau** al final (`PATH_BRAKE`, ease-out); `pts` inclou l'origen i acaba exacte al destí. La **llum no talla per sales fosques que el token no travessa**. Els moviments d'1 casella no desen camí → LERP recte de sempre. Sense grid/parets, o si origen i destí són adjacents, no es desa camí → LERP recte de sempre. També s'aplica a la resta de pantalles via `TOKEN_RELAY` (veure sota): cada pantalla recalcula el camí des de la posició antiga (`_setMovePath` a `PlayerView`; un eco del relay del propi token, origen==destí, és no-op i no esborra el camí ja fixat). El handler de `STATE` del jugador conserva la posició local del token arrossegat perquè un broadcast del DM no el faci saltar enrere.
- **Relay a la resta de pantalles de jugador** (`TOKEN_RELAY`): quan el DM rep un `TOKEN_MOVE` vàlid (BC o WS, handlers a `DMView.tsx`), després d'actualitzar `rPos`/`setPos` reenvia un missatge **`TOKEN_RELAY { id, x, y }`** (per BC i WS) amb només el token mogut. **S'envia sempre** (també en combat) i **abans** del `STATE`, perquè cada pantalla pugui calcular el camí en L des de la posició antiga abans que el `STATE` (en combat) reajusti `rPos`. La pantalla de jugador el **fusiona** dins `rPos` (`rPos.current = { ...rPos.current, [id]: {x,y} }`) sense reemplaçar la resta de posicions ni tocar cap altre camp. Això és clau: **no s'ha de reenviar un `STATE` complet** aquí — reemplaçar tot `rPos` feia desaparèixer els enemics (les posicions que el client tenia quedaven sobreescrites) i incloure la càmera resetejava el zoom del client a cada moviment. Amb el merge d'un sol token no es toca ni la càmera ni la resta de tokens/sales. Si la pantalla que rep està arrossegant el mateix token, conserva la seva posició local (no salta a mig drag). El mateix `TOKEN_RELAY` (amb la posició autoritzada) s'usa per fer tornar enrere un token bloquejat (`canMove === false`) sense resetejar-li el zoom.
- **Eco del mateix `TOKEN_MOVE` (BC + WS)**: la pantalla de jugador envia cada moviment pel **BroadcastChannel i pel WebSocket**, o sigui que una pantalla del mateix ordinador (amb la API engegada) el fa arribar al DM **dues vegades**. `handlePlayerTokenMove` descarta l'eco d'entrada (`rPos[id]` ja és exactament a `x,y` → `return`). Sense aquesta guarda la segona còpia esborrava el camí d'animació que acabava de fixar la primera (el token semblava **teletransportar-se** al DM, i només amb la API engegada) i duplicava el `TOKEN_RELAY` i l'entrada de `rMoveHistory`. La pantalla de jugador té la guarda equivalent a `_setMovePath` (origen==destí per caselles → no-op).
- **Animació del moviment també a la pantalla del DM** (`rMovePath` a `useDMRefs`): quan `handlePlayerTokenMove` accepta un `TOKEN_MOVE`, **abans** d'escriure la nova posició a `rPos` calcula el camí des de la posició antiga amb `buildMovePath(..., { straightFallback: true })` i el desa a `rMovePath[sid]`; així el DM veu el token **desplaçar-se i per on ha passat** (vorejant les parets, o en línia recta si no n'hi ha) en lloc d'un salt sec. També hi ancora `visualPosRef[sid] = from` perquè `renderRooms` (que hi centra la llum i corre **abans** de `renderPlayerTokens`) no il·lumini el destí durant el primer frame. La branca DM de `renderPlayerTokens` només fa servir `visualPosRef` mentre hi ha camí; en acabar **esborra l'entrada** perquè la llum torni a seguir `rPos` directament. Cancel·len l'animació el drag del propi DM (`onMouseMove` de `useMouseHandlers`, també per als membres d'un grup) i `undoTokenMove` (Ctrl+Z), que són instantanis. Res d'això es sincronitza: és estat visual local del DM.
- **Límit de moviment per velocitat** (`Player.speed`, peus; per defecte `DEFAULT_SPEED_FT = 30`): el drag des de `/player` clampa el centre del token a un rang de `maxCells = floor(speed/5)` caselles al voltant de la casella d'origen del drag. **La regió abastable és un cercle** (distància euclidiana: `dc² + dr² ≤ (maxCells + 0.5)²`), és a dir un **disc rasteritzat** com les taules de cercles pixel-art — la diagonal costa el seu valor real (~7 ft = √2·5). El clamp (`onPointerMove` a `usePlayerTokenDrag.ts`) camina la casella cap endins fins entrar al disc reduint primer l'eix dominant (així la casella final és sempre una de les pintades i segueix la direcció del punter). Les caselles abastables es pinten en groc suau durant el drag amb perímetre esglaonat (`renderMoveRange` a `render/grid.ts`, cridada al tick del jugador **després de `renderRooms`** perquè el groc es vegi sobre la foscor de les sales; mateixa condició `inRange` que el clamp perquè pintura i límit coincideixin). Amb parets dibuixades, el disc queda a més restringit a les caselles amb camí transitable (`MoveRange.reach`, veure "Col·lisions de moviment amb parets"). El DM edita la velocitat al menú del clic dret del token (`setPlayerSpeed`) i **no** té cap límit en moure tokens. `speed` viatja dins l'array `players` (STRUCT/STATE/sessió), sense camps de sync nous.
- **Bloqueig a 0 de vida** (`Player.hp`): amb `hpMax > 0 && hp <= 0` el jugador **no pot moure el token** (ni començar el drag ni validar el `TOKEN_MOVE` al DM) fins que recuperi vida. **El DM sempre pot** (el seu drag no passa per aquesta via).
- **Bloqueig de moviment per jugador** (`Player.canMove`, absent → `true`): amb `canMove === false` el hit-test de `usePlayerTokenDrag` ignora el token (no es pot ni començar el drag des de `/player`). A més, si arriba un `TOKEN_MOVE` d'un token bloquejat (BC o WS, handlers a `DMView.tsx`), el DM no només el descarta sinó que **reenvia l'estat** (`_broadcastState({})`) perquè la posició autoritzada torni al jugador a l'instant — així un client que encara no hagués rebut el bloqueig no deixa el token mogut fins al següent broadcast. El DM el commuta amb l'interruptor del menú del clic dret del token (`setPlayerCanMove`); la fila del jugador mostra un cadenat. Com `speed`, viatja dins `players` sense camps de sync nous.

## Tokens de jugador que mou el DM: salten (v6.23)

- **Problema**: el DM arrossegava un token de la sala 1 a la 3 per recol·locar el grup i, a la pantalla de jugador, el token hi lliscava en línia recta (LERP); la visió seguia `visualPosRef` i destapava (i deixava explorada) la sala 2, fins i tot a l'altra banda d'una paret. Estudi: [Moure tokens sense revelar les sales de pas](https://claude.ai/artifact/QLhuixNmcdph4Cp98KaZZ6).
- **Regla fixa, sense modes ni càlculs**: a la pantalla de jugador, un token de jugador que canvia de lloc **per un `STATE`** l'ha recol·locat el DM (arrossegar un o un grup, desfer, ajustar a la graella…) i **salta**: es treu el camí pendent, `visualPosRef` va directe al destí (la llum mai passa pel mig) i `rTokenJump[id] = { from, at }`. `tokenJumpPhase` (`render/tokens.ts`) el pinta esvaint-se a l'origen (`JUMP_HALF_MS` = 180 ms; a la foscor no es veu) i apareixent al destí. La sala de destí es destapa com sempre; l'origen queda a la memòria.
- **Els moviments dels jugadors i les empentes no canvien**: arriben abans per `TOKEN_RELAY` (que ja posa `rPos` a la posició nova), així que el `STATE` de després no hi veu cap canvi i caminen pel camí de portes com fins ara. ⚠️ Per això qualsevol moviment nou que hagi de **caminar** a la pantalla de jugador s'ha d'enviar amb `TOKEN_RELAY` abans del `STATE`. El token que el jugador arrossega en aquell moment no salta. `STRUCT` buida `rTokenJump`.
- El DM no envia res mentre arrossega (només en deixar anar), així que no hi ha salts intermedis. Al DM no canvia res.

## Enemics de la BD agrupats per projecte o categoria (`src/lib/enemy-groups.ts`)
- **Model**: `ApiEnemy.project` i `ApiEnemy.category`, **text lliure** a la API (trim, màx. 60; `''` = sense). No hi ha cap col·lecció de grups: `groupEnemies(enemies, camp)` els treu de la mateixa llista. La clau del grup (`groupKey`) és el valor sense majúscules ni espais de més, així «Cripta» i «cripta » van junts; l'etiqueta és la primera grafia trobada. Ordre alfabètic i el grup «Sense projecte/categoria» sempre l'últim.
- **On surt**: al back office (`/admin/enemics`, taula amb una fila-capçalera per grup; la columna del camp agrupat s'amaga), amb els components de `ui/EnemyGroups.tsx` (`EnemyGroupToolbar`, `GroupHeader`).
- **Biblioteca del DM: un sol bestiari** (v4.81, `EnemyLibraryPanel`): ja no hi ha secció «Base de dades». Els enemics de la BD entren a la secció **Enemics** barrejats amb les plantilles del codi (`dbEntry`), agrupats pel seu **projecte** (mateixa clau `groupKey`: un projecte «Castell de la Fumarola» cau al grup del codi; sense projecte → «Bestiari»), amb la icona de la **base de dades** (`DatabaseIcon`) i la seva imatge com a miniatura. Ordre: Castell, projectes alfabètics, Bestiari. **Sense connexió** (API no configurada o caiguda) simplement no hi surten. La cerca també busca pel projecte. Sempre a **dues columnes**: un nom llarg s'escurça amb «…» i surt sencer en passar-hi per sobre (v4.86; abans els de més de 13 lletres ocupaven la fila sencera i deixaven forats).
- **Formulari** del back office: camps Projecte i Categoria amb `<datalist>` dels valors existents (`distinctValues`). En desar un enemic que cau en un grup plegat, el grup es desplega (si no, semblaria que no s'ha desat).
- **Edició en bloc** (back office, `applyBulk` a `admin/enemics/page.tsx`): caselles per fila, per grup i a la capçalera (amb estat indeterminat), i **Maj+clic** per a un tram de les files que es veuen (`visibleRows`: els grups plegats no compten). La barra de sobre la taula posa la mateixa categoria o projecte a tots els seleccionats (camp buit → «Treure»). **No hi ha endpoint de lots**: un `PUT /enemies/:id` per enemic, `BULK_CHUNK` alhora amb `Promise.allSettled`; només s'envien els que canvien i, si n'hi ha que fallen, es diu quants (la resta queden desats i seleccionats). La selecció es deriva de la llista (`picked`), així un id eliminat no compta. ⚠️ La barra **sempre hi és** (apagada sense selecció) i el missatge va en una sola línia: si aparegués o creixés en marcar, la taula baixaria i la casella següent ja no seria sota el cursor.
- **Estat recordat** (`useEnemyGrouping(scope)`): `by` (projecte/categoria/cap) i les claus plegades per camp, a `localStorage['rpg_enemy_groups_<scope>']` (només el fa servir el back office, `admin`; la Biblioteca del DM ja no agrupa des de la v4.81). Es llegeix amb `useSyncExternalStore` (`null` al servidor) per no tenir error d'hidratació, i hi ha una còpia en memòria perquè funcioni sense localStorage. Cal desar-ho: la Biblioteca es desmunta a cada canvi de pestanya.
- **API antiga**: una API sense aquests camps no els retorna i descarta en silenci els que rep. `apiSupportsGroups` ho detecta (cap enemic de la llista porta les claus) i el back office mostra un avís i desactiva els dos camps.

## Columna de combat de la dreta (`CombatColumn`, v5.47) — escriptori
- **Problema que resolia**: a la v5.42 el combat estava repartit entre la barra de torns de baix i un panell d'accions **flotant** a la dreta. El DM volia una finestra **fixa com el lateral de l'esquerra** i les dues eines **fusionades**. Es van ensenyar tres propostes amb captures (A columna a la dreta amb la fila del torn desplegada, B columna partida en cua + accions, C pestanya «Combat» al lateral esquerre) i va triar la **A**.
- **On**: columna fixa a la dreta de l'escenari (`COMBAT_W` = 310 a `DMView`), dins del flux com el lateral esquerre: el mapa s'encongeix, no queda tapat. Només a **Jugar** amb mapa. Es plega i es desplega amb el botó ⚔ de la `RightRail` (`colOpen`, `useStoredFlag('rpg_combat_col')`, es recorda) i s'obre sola en començar un combat. **Al mòbil (`compact`) no hi és**: hi ha el moll de combat (`CombatDock`, veure més avall).
- **Fora de combat**: botó gran «Iniciar combat» (obre `CombatStartDialog`, veure «Iniciar un combat») i, a sota, les accions del token seleccionat al mapa (o del triat amb «Accions» del menú del clic dret).
- **En combat**:
  - **Capçalera**: «Ronda N»; botons petits ⚙ (ordenar: cada fila mostra ▲▼, un grup es mou sencer; el «Següent» passa a ser «✓ Fet»), historial (la llista del `combatLog` ocupa el cos de la columna, amb el recompte al botó), ⏭ saltar ronda i ✕ acabar (totes dues amb confirmació dins de la columna). A sota, **«Següent»** gran (Enter continua funcionant).
  - **Cua**: una fila per participant en ordre de torn (número, avatar, nom, barra de vida, un punt per estat); un grup que juga junt és una sola fila amb «vius/total». La fila del torn va ressaltada i **desplegada**: vida (`HpControl`), CA, peus que li queden, estats i `TokenActions` (atacs, munició, habilitats/poders, conjurs). En passar el torn, la fila activa es desplaça sola a la vista.
  - **Clic a una altra fila**: la desplega (veure les seves accions, p. ex. per a una reacció) amb el botó «Tornar-li el torn» (`recoverTurn`); un altre clic la plega i torna al del torn. També selecciona el token al mapa. **Clic dret** = el menú del token. Un grup desplegat mostra xips dels membres per triar de qui són les accions.
- **Quin token es desplega** (`actionsPick` a `DMView`, prop `pickKey`): el triat a mà (fila o «Accions» del menú) → si no, el del torn → fora de combat, el seleccionat. Dura fins que canvia el torn.
- **Acció armada**: com al panell flotant, es llegeix dels refs cada 150 ms (`getArmedAction`) per ressaltar-la; es desarma en aplicar.

## Tirades de salvació contra la mort (v7.10)

- **L'app no tira daus**: el jugador tira a taula i el DM ho apunta a `DeathSavesPanel` (columna, moll i menú del token). Regles pures a `src/lib/rules/death-saves.ts` (tests a `death-saves.test.ts`); estat a `Player.deathSaves {s,f}`, que viatja dins de `players`.
- **Fases** (`deathPhase`): `dying` (estat «Morint»), `stable` (3 èxits, «Inconscient», se li salta el torn), `confirm` (3 fallades: espera el DM) i `dead`. **La X (`defeated`) d'un jugador vol dir mort confirmada**, no 0 de vida; als enemics no canvia res.
- **Vida**: `adjustPlayerHp(id, delta, kind, by, w, crit)`. Només un atac o màgia (`kind`) compta com a cop: 1 fallada, 2 si és crític, 3 si el dany que sobra arriba a `hpMax`. Els botons ± no n'apunten mai. Curar esborra punts i estats.
- **Torns**: `turnSkips` diu qui se salta (morts i estables; els que moren conserven el torn). `migrateDown` converteix, en carregar, els jugadors desats a 0 amb la X.
- **Al mapa**: `NameTag.saves` / `drawSaves` a `render/tokens.ts`, tres punts verds i tres de vermells sota la vida.

## Sistema per torns (iniciativa) — a la columna de combat (escriptori) o al moll (mòbil)

- **Afegir o treure amb el combat començat** (v5.82): menú del token → «+ Afegir al combat» / «Treure del combat» (`toggleInCombat` a `useTurnSystem`, primitives `addToTurn`/`removeFromTurn` de `lib/turn.ts`, amb tests a `lib/__tests__/turn.test.ts`). Els reforços van al final de la cua; el torn actual no canvia.
- **Estat**: `TurnState` (`types/index.ts`) `{ active, order, turnIndex, round, activeRemainingFt }`. Mirall `rTurn` (`useDMRefs.ts`), estat React `turn` (`DMView.tsx`). El DM és la font de veritat; viatja al jugador dins `STATE`/`STRUCT` (camp lleuger `turn`, sempre enviat) i persisteix a la sessió (save/load).
- **Ordre** (`startTurnCombat` a `DMView.tsx`): `order` = els ids que envia el diàleg d'iniciar, **ja en l'ordre de torn** que ha triat el DM (v5.42; abans `[...tots els jugadors, ...selecció]`). Dedup; els grups s'expandeixen als seus tokens i els membres queden contigus al lloc del primer.
- **Grups que juguen junts** (v5.09): els grups triats al diàleg d'iniciar queden a `TurnState.together` (`clau del token → id del grup`) i `groupNames`; els membres van **contigus** a la cua i comparteixen **un sol torn**: tots són actius alhora (halo, moviment des del jugador, estats amb durada i recàrregues a l'inici). `nextActive` només s'atura al primer membre viu de cada grup (`isLeader`); `activeKeys`/`isTurnToken` (`lib/turn.ts`) diuen qui té el torn. **A la barra un grup és UN sol xip** (`Slot` a `TurnTracker`): l'avatar d'un membre viu amb el recompte a la cantonada i, si és l'actiu, el nom del grup i «N / total drets»; arrossegar-lo en mode edició mou el grup sencer (`onReorder` rep l'ordre aplanat). Clicar-lo passa el torn; el clic dret recupera el torn del grup. El rètol del jugador mostra el nom del grup. ⚠️ Per saber qui té el torn, **mai** comparar amb `order[turnIndex]`: `isTurnToken`.
- **Primitives compartides** (`src/lib/turn.ts`): `budgetFor` (peus amb què arrenca un token: `Player.speed` per `pl_*`, sentinella `NO_MOVE_LIMIT_FT` per enemics), `nextActive` / `firstActive` (recorregut de la cua saltant-se els derrotats) i `removeFromTurn`. Viuen fora de `DMView` perquè **`useDMActions` també les necessita**: veure "Eliminar un token" més avall.
- **Passar torn** (`advanceTurn`): botó principal **«Següent ▶»** de la barra, tecla **Enter** (`useKeyboardHandlers`; no si el focus és en un botó, que ja el prem Enter) de la columna o del moll. Abans només existia el clic al xip, i el botó destacat era «⏭ Ronda». Avança amb `nextActive`, que **se salta els tokens derrotats** (`rDefeated`): un enemic amb la X o un jugador a 0 de vida ja no juga, i abans calia passar-li el torn a mà, un clic buit per baixa i per ronda. Cada volta completa fa `round++` i neteja els saldos; si tothom és derrotat, la funció torna al mateix token després d'una volta (mai un bucle infinit). Cada token, en agafar el torn, reinicia `activeRemainingFt` amb `budgetFor`. Botó "⏭ Ronda" (`advanceRound`) i `startTurnCombat` arrenquen amb `firstActive` pel mateix motiu. Al `TurnTracker`, el chip d'un derrotat surt **atenuat, en gris i amb la ✕**.
- **Eliminar un token** (`_cleanupTokenKey` a `useDMActions.ts`): a més de condicions, derrotat, mida, selecció i grups, **el treu de la cua d'iniciativa** (`removeFromTurn`) i de `rMoveHistory`. Sense això, esborrar un token durant el combat deixava el seu chip a la barra amb el nom «?» i, en arribar-li el torn, l'aro daurat no es pintava enlloc. Si s'esborra el token que **té** el torn, passa al següent amb el saldo sencer; si la cua queda buida, el combat s'acaba. La ronda **no** s'incrementa per una eliminació (qui la fa avançar és el DM). Com que `turn` és camp lleuger del `STATE`, el `_broadcastState` que ja fan `removePlayer`/`removeLibEnemy` el propaga.
- **Distintiu**: el **halo de color del token** es fa més gruixut i una mica més viu, amb un vel que respira (`drawColorHalo` amb `glow` a `render/tokens.ts`; v4.85, abans un aro daurat a part), a **les dues** famílies de tokens — `renderPlayerTokens` i `renderLibEnemyTokens` (`_activeId === \`lib_${en.id}\``) — perquè al mapa es vegi a qui li toca moure i no calgui mirar la barra d'iniciativa. No es pinta si el token està derrotat o pràcticament invisible (`enAlpha > 0.3`). El ressaltar enemics fa servir el mateix resplendor (amb el seu alfa); el blau de selecció és a part.
- **Límit de moviment per torn** (extensió de `usePlayerTokenDrag`): amb combat actiu, des de `/player` només es pot **agafar** el token del torn actiu, i el disc de moviment usa `activeRemainingFt` en lloc de la velocitat sencera (es va encongint drag a drag: p. ex. 15 ft → mou 5 → queden 10). El DM valida cada `TOKEN_MOVE` (`handlePlayerTokenMove`): comprova bloqueig manual (`canMove`), que sigui el token actiu i que el cost no superi el saldo (mateixa mètrica de disc: `cost = ceil(hypot(dc,dr) − 0.5)` caselles × 5 ft); si el supera, rebot amb `TOKEN_RELAY`. En aplicar, descompta el saldo i propaga amb `_broadcastState` (perquè el disc del jugador s'encongeixi). **El DM mou sense límits** (el seu drag no passa per aquesta via). Sense grid no hi ha límit (com el clamp existent).
- **Recuperar un torn anterior**: clic dret sobre un token **no actiu** de la barra → "↩ Recuperar el seu torn" (`recoverTurn`). Torna `turnIndex` a aquell token amb el saldo de peus que li quedava (`TurnState.remaining`, mapa de saldos desat en deixar cada torn; es neteja a cada ronda nova).
- **Desfer moviment (Ctrl+Z)**: `rMoveHistory` (DM-only, es reinicia a cada canvi de torn via `_applyTurn`) apila `{ id, from, spentFt }` a cada moviment de combat (`handlePlayerTokenMove`). `undoTokenMove` restaura la posició i retorna els peus. Es desfà amb el «Desfer» únic (botó de la barra o Ctrl+Z), en l'ordre en què han passat les coses respecte dels traços i dels canvis del mapa.
- **Acabar combat**: el botó ✕ demana **confirmació** («Finalitzar el combat?») per evitar clics accidentals. **«⏭ Ronda»** (salta tots els que queden) és secundari i també demana confirmació («Saltar a la ronda N?»). Les confirmacions i el «Recuperar el torn» van en un **globus a sobre de la barra** (`Bubble`, un sol `pop` obert alhora) que es tanca clicant fora o amb Esc — mai substituint el botó dins de la barra (la feia créixer).
- **Iniciar**: veure «Iniciar un combat». Sense mapa carregat, o en mode Preparar, la barra no apareix.

## Iniciar un combat (`CombatStartDialog`, v5.42)
- **Problema que resolia**: el popover d'iniciar era petit, hi afegia sempre tots els jugadors al davant i l'ordre s'havia de refer després arrossegant els xips (mode ⚙).
- **Un sol pas** (v5.83; abans eren dos: «Qui hi entra» i «Ordre»). Diàleg al centre (portal al `body`: la barra de torns té `transform` i el retallaria) amb ✕, «Tots els enemics / Cap enemic» a la capçalera i una **fila per participant**: casella, número d'ordre, avatar, nom, camp d'iniciativa i ▲▼.
  - Surten **marcats** els jugadors i els enemics visibles; els amagats (ull tancat) i els derrotats van desmarcats a «Fora del combat» (sense camp). Els **grups** d'enemics (≥ 2 membres, `rTokenGroups`) són una sola fila («N · un torn»); els jugadors d'un grup juguen sempre el seu torn.
  - ⚠️ **Les tirades les fa la taula: l'app NO tira daus** (decisió de l'usuari). El placeholder és el modificador de referència (`sheet.initiative` del jugador; DES del bloc de 5e per als enemics).
  - El focus comença al primer camp. **Enter** en un camp amb número col·loca la fila davant del primer que en tingui menys o cap i va a la primera buida; Enter en un camp buit salta a la buida següent. Quan no en queda cap, Enter **comença**. Els marcats sense número juguen al final.
- Teclat en fase de captura (`stopImmediatePropagation`): Enter i Esc són del diàleg (si no, Enter passaria el torn i Esc tornaria a l'eina de selecció). Esc tanca.
- `onStart(ids, groups)` → `startTurnCombat` amb els ids **en ordre**. La foto dels grups (`rTokenGroups`, `rGroupNames`) es fa en obrir el diàleg (no es llegeixen refs durant el render).

## Moll de combat del mòbil (`CombatDock`, v6.00)
- **Problema que resolia**: al mòbil hi havia la barra de torns de baix (`TurnTracker`, on en un iPhone dret només hi cabia el xip del torn: no es veia qui venia després) i un panell d'accions flotant a dalt (`CombatActionsPanel`) que tapava mig mapa, no tenia «+ Estat» ni «Fitxa i dades» i, amb una acció armada, deixava l'objectiu a sota. Tots dos s'han tret: el mòbil fa servir les mateixes peces que la columna de l'escriptori.
- **On**: en compacte (`useCompactLayout`), a **Jugar** amb mapa. Dret: full enganxat a baix a tota l'amplada (a l'abast del polze). Ajagut (més de `BP.phone` d'ample): a la dreta, 320 px, sota la `RightRail`. Mesura la seva alçada i la passa a `DMView` (`dockH`): avisos (`NoticeStack`) i el panell d'Aventura (`bottomGap`) s'hi posen a sobre (ajagut, 0).
- **De baix a dalt**: controls (ronda, ⚙ ordenar, historial amb el recompte, ⏩ ronda, ✕ acabar —tots dos amb confirmació a sobre— i **Següent** gran a la dreta); la **cua** com a fila d'avatars que llisca (el del torn més gran i amb anell daurat, el vist amb anell suau, barra de vida a sota, grups amb «vius/total»; es desplaça sol al del torn); la capçalera del token vist («Torn de» / «Mirant», tocar-la plega o desplega; «Tornar-li el torn» si no el té) i el **detall** (`TokenDetail` de `CombatColumn`: vida, CA, peus, estats amb «+ Estat», accions i «Fitxa i dades"), amb scroll i com a molt el 36 % de la pantalla.
- **Controls fixos** (v6.14): el full té dues parts (`dockSheet`). La de baix (ronda, botonets i «Següent») **no es mou mai**, a cap alçada ni mentre es llisca: lliscant avall, la part de dalt baixa per sota dels controls (`upperShift`); lliscant amunt, s'estira amb un espai buit al final (`stretch`) en lloc de despegar tot el full. A l'alçada 0, ⚙ i l'historial pugen a l'1 (necessiten el cos).
- **Tres alçades** (v6.06): 0 = mínim (qui té el torn, o la franja «Toca l'objectiu» amb una acció armada, i a sota els mateixos controls), 1 = cua + controls, 2 = també el detall (com a molt el 32 % de la pantalla). Es canvia **lliscant** amunt o avall a qualsevol lloc del full que no sigui el cos amb scroll (`useSwipe` local sobre el `useSwipe` de `hooks/useSwipe.ts`; el full segueix el dit) o tocant la nansa. L'alçada 2 és `open` (`actionsOpen` de `DMView`, el botó ⚔ de la rail); l'1/0 és estat local (`mini`). **Tocar el mapa amb el dit** (pointerdown a un `canvas`) baixa de 2 a 1. Ajagut no hi ha alçades (sempre el detall).
- **Lliscar per tancar** (v6.06): el menú del token i els pop-ups de dany i de conjur, en full de baix, es tanquen lliscant la capçalera avall (`useSwipeDismiss('down', …)` de `hooks/useSwipe.ts`; al menú, la capçalera ja no el mou). El full del menú fa com a molt el 62 % de l'alçada.
- **Tocar un avatar**: el mostra (i el selecciona al mapa); tornar-lo a tocar torna al del torn. **Mantenir-lo premut** (450 ms) = menú del token (al dit no hi ha clic dret).
- **Acció armada**: el detall es plega sol i queda la franja «Toca l'objectiu al mapa · Cancel·lar» (el mateix que l'Esc: `onCancelArmed`), perquè el mapa quedi lliure per apuntar. La franja diu també què s'apunta i fins on arriba («Javalina · 30/120 ft», `getArmedHint` de `DMView`). L'anell d'abast de l'atac surt **en armar-lo** (`attackFromToken` posa la previsualització al token), no al primer moviment del ratolí: amb el dit no hi ha moviment sense tocar i el primer toc ja dispara l'atac (v6.13).
- **Ordenar** (⚙): el cos passa a ser la llista amb ▲▼ de 40 px (com la columna; el «Següent» passa a «✓ Fet»). **Historial**: el cos passa a ser la llista (`LogList`).
- **Fora de combat**: la píndola «Iniciar combat» a baix; amb ⚔ de la rail (o «Accions» del menú d'un token) s'obre un full amb les accions del token seleccionat i el botó a sota.
- Peces compartides amb la columna (exportades de `CombatColumn.tsx`): `TokenDetail`, `Avatar`, `LogList`, `MemberChips`, `buildSlots`, `tokenInfo`, `LOG_TONE`.
- **Al dit** (`useCoarsePointer`): botons d'acció de 36 px (`TokenActions`), `HpControl` amb ± de 36 px (`md`) o 30 (`sm`), xips d'estat de 32 px i la llista de «+ Estat» sense obrir el teclat (s'obre cap amunt si és a baix de la pantalla).
- **Menús i pop-ups en full inferior** (mòbil dret, `phoneSheet` a `ContextMenuOverlay`): el menú del token (i els de sala o zona), el pop-up de dany i el de conjur surten a baix a tota l'amplada en lloc d'al costat del token. `CombatStartDialog` també (full a baix, caselles de 28 px i ▲▼ grans).

## Noms dels tokens a la pantalla de jugador (`renderNameTags` a `render/tokens.ts`, v4.63)
- **Problema que resolia**: el nom sota cada token anava a 10–11 px de pantalla fixos. A la TV (la pantalla de jugador incrustada al tauler de missions de la wiki, o `/player`), amb el mapa sencer a la pantalla, no es llegia des del sofà.
- **Mida** (`nameScaleFor`, camp `labelScale` del `FrameContext`): a la pantalla de jugador el nom creix amb l'amplada de la finestra, `amplada / NAME_REF_W` (1100) entre 1 i `NAME_SCALE_MAX` (2,2): igual que abans en una tablet o un mòbil, ×1,75 en una TV de 1920 px. Com que va per px CSS, a la TV ocupa la mateixa part de la pantalla sigui quina sigui l'escala del sistema. **Al DM no canvia res** (`labelScale` absent = 1): les seves barres de vida van just a sota del nom.
- **Col·locació** (camp `nameTags` del `FrameContext`, una llista nova a cada frame): a la pantalla de jugador els tres tipus de token no pinten el nom, l'apunten (`nameTag`), i `renderNameTags` els pinta tots després de les figuretes i **abans de `renderRooms`** (la foscor amaga els de dins de les sales). Amb noms grossos, la colla junta feia noms encavalcats i la fila de sota els tapava (ja passava a 10 px: «Yunquer», «Esparde»). Cada nom va al lloc que el mogui menys sense tocar cap altre nom: a sota, una o dues línies més avall, sobre el cap si no hi té una animació d'estat (`NameTag.head`: estrelles, cors…), i desplaçat de costat fins a `NAME_SHIFT` de la seva amplada. Tapar una altra figureta costa com moure'l `NAME_COVER` línies, i el tros entre el nom i el seu token també compta: un nom no salta mai per sobre d'una altra figureta (ja no se sabria de qui és). El lloc de l'últim frame té avantatge (`NAME_STICK`) perquè el nom no salti mentre els tokens llisquen.
- **Ordre**: primer els jugadors (un enemic no els mou mai), després els enemics i, al final, els enemics de dins d'una sala fosca no revelada: no poden empènyer cap nom visible, que delataria on són.
- **Negreta** (v4.64, `nameFont`): tots els noms, al DM i al jugador. Abans només ho eren els dels enemics de la biblioteca, i a la TV la lletra prima es perdia damunt del mapa.
- Al DM, `nameTag` pinta el nom on sempre (mateixes mides). Un tipus de token nou ha de passar per `nameTag`, no pintar el nom pel seu compte.

## Ordre dels tokens i token actiu (v5.10–v5.11)
- **Ordre de pintat** (`renderTokens`, `render/tokens.ts`; el mateix a `tokenSlots` per al clic): de dalt a baix del mapa, o sigui que el de **més avall tapa** el de darrere; després els tokens de l'última acció, el seleccionat i el que el cursor assenyala dins d'un ventall (aquests dos només al DM).
- **Token actiu**: el que rep o fa una acció (canvi de `hpHit` —víctima o agressor `a`— o d'estats) es queda a sobre **fins que un altre token faci o rebi una acció** (`token-geom.ts`: `noteTokenState`, `activeTokenKeys`; accions a < 400 ms compten com a una: conjur amb diversos afectats). `trackTokenActivity` ho detecta un cop per frame, a cada pantalla pel seu compte. Només visual: no es desa ni viatja; la primera vegada que es veu un token no compta.
- **Noms** (`renderNameTags`, després de tots els tokens): DM i jugador fan servir la mateixa col·locació. Pengen de l'aro de color dels peus (`nameBase`), no de la vora de la casella. Llocs: a sota (fins a 3 línies), a sobre del cap (si no té animació d'estat) i al costat dret/esquerre dels peus (`nameSide`, el bo per a una filera vertical). La **barra de vida del DM** forma part del nom (`NameTag.hp`, `drawNameTag`): es mou amb ell.
- **Escena dels tokens** (`renderTokenScene`, DM i jugador): tokens → (`between`) → noms. Els noms es pinten en una capa i s'esvaeixen (`NAME_FADE`, `destination-out`) allà on hi ha la silueta d'una figureta (`fc.figMask`, que omple `maskFigure` amb la mateixa funció que pinta la figura). Des de la v7.68 la màscara i la capa de noms només es fonen al rectangle que ocupen els noms (`renderNameTags` el retorna, amb marge per a la barra de vida i les salvacions): abans eren dues còpies a pantalla sencera a cada fotograma. Si un nom nou dibuixa fora de la seva caixa, cal eixamplar aquest marge.
- **Dibuix a ploma** (v7.68): el llenç del dibuix es fa amb `inkCanvas` (`lib/render/drawing.ts`) i només es fon damunt del mapa (`hasInk`) si algú n'ha demanat el context alguna vegada (tota escriptura passa per `getContext`).
- **Portes de caselles**: el token que hi passa va per sobre de la porta i per sota de la PARET (`DoorPiece.edge`: la vora de dalt del tram de baix d'una porta lateral). `drawTileDoorEdgesOver` torna a pintar la vora, menys els píxels de la porta que hi van a sobre (`edgeMinus`), després dels tokens: al DM com a `between`; a la pantalla de jugador, els tokens i els noms es queden en capes (`keepTokens`) que es tornen a posar retallades a les caselles de les portes (`clipTileDoors`) després de `drawTileDoorsOver`, amb la vora entre totes dues. ⚠️ Un token dins d'una sala fosca no revelada que sigui sobre la casella d'una porta s'hi veuria.

## Figuretes físiques amb càmera (`/tracker`, `lib/tracker/`, `lib/board.ts`, v5.35–v5.57)

Objectiu: les figuretes reals que els jugadors mouen damunt d'un monitor fet servir de tauler mouen els tokens de
jugador de l'app. Fet: detecció (v5.35), moviment dels tokens (v5.36), mode tauler i moviments pendents al DM (v5.37).

- **Textos de l'assistent (v5.94)**: cada pas porta com a molt una línia curta (`trk-help`); les instruccions per al DM només surten quan falta la cosa (pantalla de figures, Tauler de figuretes). L'explicació de «Gravar» és al `title` del botó. No hi tornar a posar paràgrafs.

- **Muntatge**: monitor LCD horitzontal (el tauler; ara un BenQ de 24" estirat a la taula, que la càmera veu girat
  180°), amb `/player?tauler=1` a pantalla completa; càmera zenital (ara una webcam USB Trust a 1080p). ⚠️ **No hi ha
  cap filtre davant de la càmera i no n'hi haurà mai** (la idea original era un polaritzador que fes negre l'LCD): la
  càmera veu el mapa sencer, i el tracker el treu amb el tauler buit + la foto de la pantalla de figures (veure «Sense
  filtre», més avall). Cada figureta porta la base pintada d'un color viu i mat, **sense vermells ni taronges** (la pell
  de les mans). Les de la prova: rosa, groc i blau clar (la càmera les veu pàl·lides: saturació ~0,25).
- ⚠️ **Amagar la barra de tasques de Windows** al monitor del tauler: tapa la part de baix de la pantalla de figures i,
  com que no surt a la foto de la pantalla, el tracker no la sap predir (taques falses quan canvia el rellotge o una
  icona).
- **On corre el tracker** (v5.57): al PC (`http://localhost:3001/tracker`, pel BroadcastChannel) o en un **mòbil que fa
  de càmera** (un iPhone 11 a la partida). El DM i la pantalla de figures sempre són al PC. La càmera només s'obre en
  una pàgina segura: al mòbil, `npm run dev:iphone` (veure «iPhone de càmera», més avall).

### Pantalla per passos (v5.57)
Abans era una columna de seccions amb tots els controls alhora (calibrar clicant 4 cantonades i girant l'orientació,
capturar el tauler buit, detectar colors, assignar cada color a un jugador…). Ara `TrackerView` és per **passos**, i el
que és de detall va a «Avançat» (`<details>` plegat):
1. **Connexió**: DM connectat, pantalla de figures oberta i, des del mòbil, el pont amb el PC. Diu com obrir-ho tot.
2. **Càmera**: per defecte la del darrere (`facingMode: environment`); demana la pantalla sempre encesa (`wakeLock`).
3. **Tauler**: «Preparar el tauler» (sense figuretes) fa d'un cop el **calibratge automàtic** (`lib/tracker/autoCalib.ts`),
   l'exposició fixa (si la càmera ho deixa) i el tauler buit. Després pregunta si la graella blanca del vídeo cau sobre
   la del monitor: «Sí», «Ajustar les cantonades» (arrossegar-les amb el dit a mitja velocitat, amb una **lupa**) o «Girar».
4. **Figuretes**: «De colors» o «Fitxes» (mixta). Cada figureta a sobre de la rodona del seu personatge i «Ja hi són»:
   per colors, es busquen tants colors com jugadors (`autoDetect(want)`) i, 1,6 s després, cada color va al jugador
   del token on és (aparellament voraç per distància); per fitxes, el slot *i* és el jugador *i* i de qui és cada fitxa
   ja ho diu la rodona on és (`assignBlobs`). Al cap de 2,5 s avisa de les que no es veuen.
5. **Jugar**: moure tokens sí/no, l'estat de cada jugador, «Recol·locar» i «Posar els tokens on són les figuretes».
El pas que es mostra és el primer que falta (o el triat). La recol·locació automàtica (el tauler canvia de lloc) només
salta si hi ha alguna figureta assignada, perquè no surti a mitja preparació.

**Calibratge automàtic** (`prepareBoard`, `FIG_CALIB`): el tracker atura el bucle (`busyRef`), demana a la pantalla de
figures negre, blanc, negre amb un quadrat blanc a dalt a l'esquerra i a dalt a la dreta (cada ordre es renova cada
segon; la pantalla les fa caducar als 4 s) i de cada una pren la mitjana de 4 fotogrames a 960 px (`grabLum`).
`findScreenQuad`: diferència blanc − negre → llindar (meitat del percentil 98) → component més gran (≥ 3 % de la imatge)
→ envolupant convexa → quadrilàter. `markerAt` + `orderCorners` diuen quina cantonada és la de dalt a l'esquerra (també
amb la càmera girada o en mirall; si les marques no es veuen, ordre de la imatge i «Girar»). Provat amb un monitor
sintètic en perspectiva i girat 180°: error < 1 px.

### iPhone de càmera (v5.57)
- **HTTPS**: Safari només obre la càmera en `https`. `npm run dev:iphone` (`scripts/https-proxy.mjs`) arrenca `next dev`
  (port 3001, igual que sempre) i un servidor HTTPS al **3443** que hi passa tot (també WebSockets i SSE). El certificat
  és autosignat (`openssl` de Git per a Windows, a `.certs/`, fora de git, amb les IP del PC): el primer cop Safari avisa
  i cal acceptar-lo. A l'iPhone: `https://[IP-del-PC]:3443/tracker` (l'script i el pas «Connexió» diuen l'adreça). Si hi
  ha `SITE_PASSWORD`, cal entrar un cop amb la contrasenya. Pla B: `tailscale serve` (certificat de debò).
- **Pont** (`lib/tracker/link.ts`, `bridge.ts`, `relayHub.ts`, `/api/tracker/relay`): fora del PC no hi ha
  BroadcastChannel, i la API només reenvia una llista fixa de missatges (cap `FIG_*`). El tracker remot parla amb el
  servidor de Next: rep per **Server-Sent Events** (`GET ?side=tracker`, amb 2 KB de farciment inicial per a Safari i un
  batec cada 15 s) i envia per `POST ?from=tracker` (agrupat cada 30 ms). A l'altra banda hi ha la **pantalla de
  figures** (`?side=pc`), que és al PC i fa de pont amb el BroadcastChannel: `TOKEN_MOVE`/`PLAYER_READY` cap al DM;
  `FIG_HIDE`/`FIG_PLACE`/`FIG_SNAP_WANT`/`FIG_CALIB` per a ella mateixa; cap al tracker, del `STATE`/`STRUCT` només els
  camps que li calen (sense retrats ni parets, cada 100 ms), `TOKEN_RELAY`, el seu `VIEWPORT` i les fotos (`FIG_SNAP`
  en JPEG). Mentre no hi ha cap tracker connectat no envia res. **Un sol pont per navegador** (v5.59): fa de pont
  només la pantalla de figures que té el bloqueig `rpg-tracker-bridge` (Web Locks); si es tanca, el pren una altra. A
  la gravació del 8-12-2026 n'hi havia dues obertes i el DM rebia cada moviment dos cops. El pont també reenvia
  `FIG_HIDE`/`FIG_PLACE` pel BroadcastChannel perquè les altres pantalles els vegin. El pont és a la memòria del procés de Next
  (`globalThis`). Al PC (`npm run dev` / `dev:iphone`) és un sol procés i sempre va bé. **A Vercel** (https sense
  certificat a acceptar: la primera prova de debò amb l'iPhone, v5.57, s'hi va fer i connectava) només funciona mentre
  el tracker i la pantalla de figures caiguin a la mateixa instància de la funció: no està garantit.
- **Mòbil**: disseny en columna amb el vídeo fix a dalt (`@media (max-width: 860px)`), botons i textos més grans amb
  pantalla tàctil (`pointer: coarse`), camps a 16 px (Safari no fa zoom), `touch-action: none` en ajustar cantonades.
  ⚠️ `globals.css` posa `overflow: hidden` a `html, body` (el DM és a pantalla completa): la pàgina del tracker **ha de
  fer de contenidor de desplaçament ella mateixa** (`.trk { height: 100dvh; overflow-y: auto }`). Sense, a l'iPhone no
  es podia baixar (v5.58). Al mòbil la capçalera se'n va en baixar i el vídeo queda fix a dalt, amb el temps de gravació
  i «⚑» a sobre.
- ⚠️ **No provat encara en un iPhone de debò** (el navegador de proves no obre la càmera ni accepta el certificat):
  provat el pont pel 3443 amb `curl`, el tracker remot per la IP del PC i tot el flux amb una càmera simulada.

### Gravació per analitzar partides (`lib/tracker/recorder.ts`, `/api/tracker/rec`, v5.57–v5.58)
**On es desa**: en començar es prova de desar `meta.json` al servidor (4 s). Si el servidor del PC respon → al PC. Si no
(Vercel no té disc: la ruta hi respon 501 `no-disk`), **al mateix aparell** (IndexedDB `rpg_tracker_rec`, vídeo a
1,5 Mbps). En aturar, «Enviar o desar» obre el menú de compartir del mòbil amb dos fitxers: `video-<id>.mp4` (els
trossos del vídeo enganxats) i `dades-<id>.jsonl` (el registre tal qual i, una per línia, `meta.json` i les captures:
`{"file":"img-123.jpg","b64":"…"}`). El pas «Jugar» llista les gravacions que queden a l'aparell («Preparar» →
«Enviar», «Esborrar»): el menú de compartir s'ha d'obrir amb un toc, per això cal preparar-les abans. Si el servidor del
PC deixa de respondre a mitja gravació, la resta es desa a l'aparell.

Al PC, «● Gravar» desa a `recordings/<data_hora>/` (fora de git): `video.mp4`/`.webm` (la càmera,
`MediaRecorder` a trossos de 2 s, 3 Mbps), `meta.json` (versió, ajustos, càmera, jugadors, pantalles, graella),
`log.jsonl` i imatges. Al registre, `t` = ms des de l'inici del vídeo i `k` = tipus:
- `f` (cada fotograma processat): `ms` de procés, `fg` (fracció de primer pla dins del tauler), `ch` (canvi de pantalla
  aplicat), `me` (error del model), `ba` (mida de base en px), `sl` (per slot: estat `q|m|p`, àncora x/y, posició x/y,
  àrea, es veu, mà a sobre), `bl` (taques de la detecció mixta amb el propietari), `ex`, `st`, `rc` (recol·locació).
- Esdeveniments: `move` (moviment enviat), `relay` (resposta del DM), `result`, `hide`, `recol`, `calib`, `prep`,
  `assign`, `assign-check`, `bg`, `world` (posicions dels jugadors, enquadrament, torn, quan canvien), `settings`,
  `mark` («⚑ Ha fallat ara») i `stop`.
- `img-<t>.jpg` cada 2 s: el que veu el programa (càmera + dibuix | màscara); `snap-<t>.jpg`: la foto de la pantalla
  de figures (cada ≥ 3 s, si ha canviat); `bg-<t>.jpg`: el tauler buit capturat.
Per analitzar-ho: buscar els `mark` i mirar el vídeo i les `img` d'aquells segons al costat de les línies `f`.

### Sense filtre: el tauler buit segueix la pantalla (`lib/tracker/screenModel.ts`, `snapshot.ts`, v5.48)
- **Problema** (prova real v5.47): amb el tauler buit capturat i el mapa quiet, la màscara era negra; però amb un pan, un
  zoom o un altre mapa, el tauler buit ja no s'assemblava a la pantalla i trossos del mapa (la banyera blava, sorra
  groga) passaven per figuretes, per sempre (el fons no aprèn on hi ha una «figureta»).
- **Foto de la pantalla** (`FIG_SNAP`): el tracker la demana cada segon (`FIG_SNAP_WANT`) i la pantalla de figures, mentre
  en demanen, redibuixa les seves capes (`<img>`, `<video>`, `<canvas>` en ordre de document + la cortina negra) a 320 px
  cada 300 ms i l'envia si ha canviat (o cada 4 s). Els efectes de CSS (Fòsfor) no hi surten.
- **Zona del tauler** (`boardRegion`): de cada píxel processat, el punt de pantalla (homografia) i si és dins del monitor.
  **Fora del tauler no es busca res** (`fgEff = fg & inside`; abans, la taula de fusta feia de base groga).
- **Model pantalla → càmera** (`ScreenModel.fit`, en capturar el tauler buit amb una foto de menys de 10 s): afí de color
  3×3 + desplaçament per mínims quadrats (sense les vores) i un guany per píxel suavitzat (vinyetatge). Error típic
  ~14 nivells per canal («Error del model» a la UI).
  **Correcció per brillantor** (v5.54, `ScreenModel.lut`): la resposta pantalla → càmera no és lineal i l'afí, ajustat
  amb un mapa fosc, predeia la rodona blanca d'un token com un gris fosc (càmera 169,211,236; predit 90,131,151). Per
  forma, cada rodona buida (també on un token acabava d'arribar) passava per una fitxa, i les fitxes més petites que la
  rodona sortien com «paper + anella blanca» (aspecte i color diluïts). Ara, després de l'afí, 16 franges de brillantor de
  la pantalla amb el que l'afí s'equivoca de mitjana en cada una (mateixos píxels plans de l'ajust; franges amb < 15
  mostres, la veïna). Prova real: la rodona passa a predir-se 153,195,220 (càmera 176,218,243) i l'error del model baixa
  de 14 a 6,9; la taca d'una fitxa sobre la rodona ja és només la fitxa.
- **Quan arriba una foto nova** (`apply`): on la pantalla ha canviat molt (> 30 sumant canals), el fons passa a ser el
  predit, amb `uncert` (+18 al llindar, s'esvaeix ~1 s); on ha canviat poc, se li suma la diferència predita (conserva el
  que el fons ja havia après). `Background.mask` té a més **1 píxel de marge** (un veí que s'assembla al fons no és nou).
- **Primer pla que és la pantalla** (`screenLike`): si la càmera hi veu el que el model prediu de la foto d'ara (±34 per
  canal), és mapa (fons endarrerit: exposició automàtica, animacions): no compta per a la detecció, s'aprèn de pressa i
  no es protegeix. Sense això, l'aigua turquesa del mapa es quedava presa per la base blava.
- **Taques que semblen una base** (`protectBaseLike`): compactes, de mida de base i amb color: el fons no les aprèn mai.
  Abans, una figureta sense el seu color configurat quedava absorbida en 20–60 s i ja no es podia detectar.
- **Filtre de forma** (`detect`): es descarten les taques allargades (> 3:1) o gairebé buides (< 12 % de la caixa): les
  vores del mapa una mica desplaçades. Un anell (base amb només la vora pintada) hi passa.
- **Gràcia de «mà a sobre»** d'1,5 s quan canvia més d'un 0,3 % del tauler (el mapa canvia sota la figureta).
- Prova real (webcam 1080p, mapa de caselles, 3 figuretes): amb el tauler buit, 4 zooms del DM deixen un 1–2,5 % del
  tauler com a primer pla i cap figureta falsa (una taca de 31 px uns segons a la barra de tasques); amb les figuretes,
  les 3 continuen «quieta» durant tots els zooms. En desenvolupament, `window.__tracker` dona `fgFrac` per a les proves.
- Prova real de moviment (v5.49): la figureta groga desplaçada 2 caselles → `TOKEN_MOVE` de Yunquerin i el DM l'accepta
  (1 s després de deixar-la anar); la blava 1 casella → Liriandor també es mou. Mentre es mou, la rodona del token
  s'amaga (`FIG_HIDE`) i torna a sortir en deixar-la.
- **Si la càmera o el monitor es mouen** (encara que sigui una mica), el calibrat deixa de valer: el quadrilàter taronja ja
  no cau sobre la pantalla i el tracker veu un 20–80 % del tauler com a «nou». Cal **Tornar a calibrar** i tornar a
  capturar el tauler buit. Un bon calibrat es veu perquè els cercles discontinus cauen sobre les rodones dels tokens.
- En posar les figuretes, una base que passa un instant per una altra casella pot enviar un `TOKEN_MOVE`; el DM el valida
  com un arrossegament (a la prova en va rebutjar un, i la figureta, ja quieta, va tornar a enviar la casella bona).

### Trossos de mapa presos per figuretes (v5.50)
Prova real: amb el tauler buit capturat, el groc s'enganxava a un tros de cofre de 20 px (la base groga de 153 px era al
costat) i el blau a un bassal turquesa. Tres causes que s'ajuntaven:
- **L'exposició automàtica crema la pantalla.** La càmera mesura tota la imatge (la taula fosca) i el monitor surt gairebé
  blanc: la fusta marró del mapa (pantalla 122/97/48) arribava a 224/213/155, dins dels llindars del «Groc», i les bases
  sortien a brillantor 1,0 i saturació ~0,3. El model pantalla → càmera, ajustat sobre una imatge saturada, predeia
  molt malament els colors vius (els trossos mal predits són primer pla).
  **«Exposició: Fixa»** ara busca el temps d'exposició (`exposureTime`, manual) amb què el percentil 95 del canal més alt
  dins del tauler queda a ~205 (`EXPO_TARGET`; fins a la v5.53, percentil 99 a ~225: les rodones blanques manaven, la
  Trust baixava a 78 i el terra del mapa quedava a ~50, on un paper fosc només en difereix ~15 nivells, sota el llindar
  de 22; ara torna a 312,5 i les rodones poden cremar; si crema, meitat; si no, proporcional; fins a 7 intents de 700 ms),
  fixa el balanç de blancs (`colorTemperature` d'aquell moment) i l'enfocament, i ho desa (`expoFix`): en tornar a
  engegar la càmera es torna a posar igual. La càmera arrodoneix el temps (la Trust: 156,25 → 312,5): es desa el real.
  Com que la imatge canvia, el tauler buit s'esborra i cal tornar-lo a capturar (el missatge ho diu). Sense temps
  manual, com abans: `single-shot`. Amb la Trust: el mapa surt amb colors de debò i les bases a saturació 0,3–0,5.
- **Un tros de mapa seguit quedava protegit per sempre.** Al voltant de cada figureta seguida el fons no s'aprèn
  (`exclude`), i `protectBaseLike` protegia qualsevol taca compacta i amb color de més de `minArea × 0,4`. Si un color
  s'enganxava a un tros de mapa mal predit, no se n'anava mai.
- **El seguiment no deixava una taca petita per una de grossa** (la base de debò fa més de 3× l'àrea mitjana apresa).

**Mida d'una base** (`baseFrac` = àrea / amplada del tauler², independent de `procW`): es pren en clicar una base
(`blobAt`), amb «Detectar els colors» (la mitjana de les trobades) i s'aprèn sola de les figuretes quietes, rodones i
sense mà (si no se sap: la més grossa d'almenys `2 × minArea` que duri 1,5 s; si se sap, s'afina amb les de ±40 %).
Només amb el tauler buit capturat (sense, el terra del mapa era una taca de 8.664 px) i mai més de `MAX_BASE_FRAC`
(una base del 12 % de l'amplada). A la UI, «Mida d'una base» amb «Oblidar». Amb la mida:
- `FigureTracker.update(…, minAnchor)` amb `minAnchor` = 0,45 × base: una taca més petita no comença cap seguiment ni
  es queda quieta en un lloc nou (només en continua un, p. ex. una base mig tapada); un seguiment enganxat a una taca
  petita salta a la de mida de base més propera.
- **Mínim per figureta** (v5.59): `minAnchor` pot ser una llista. Cada figureta aprèn la seva mida (`ownAreaRef`:
  quieta, a la vista, sense mà) i el seu mínim és el 60 % d'aquesta mida (`OWN_ANCHOR_FRAC`), entre la meitat i el
  total del mínim general. Abans la mida venia de la figureta més grossa: la de l'Espardeny feia 121 px, el mínim
  (tret del Jaume) era 122, i va estar 4,5 s veient-se quieta sense quedar-se «quieta».
- No s'exclou de l'aprenentatge el voltant d'un seguiment de menys de mitja base, i `protectBaseLike` només protegeix
  taques d'entre 0,45× i 2,5× una base. El primer pla no protegit s'aprèn en ~10 s (`alphaFg` 0,003; abans 0,0015).

**Detectar els colors** (`autoColors`) amb el tauler buit capturat només mira el primer pla (`fgEff`) i baixa la
saturació mínima a 0,2 (la base blava fa 0,32); una taca creix comparant amb el to mitjà de la taca (dues bases que es
toquen, rosa i groga, s'ajuntaven en una de taronja a 26°); busca tants colors com slots encesos **o amb jugador**
(un intent fallit que n'havia desactivat dos després només en buscava un), i en un empat de to guanya el slot que mou
un jugador (+25° als que no: el «Verd» sense jugador i el del jugador estaven tots dos a 339°).

Prova real (Trust 1080p, exposició fixada a 312,5): tauler buit, 4 zooms del DM → 0,9–1,8 % de primer pla; «Detectar
els colors» amb les 3 figuretes (rosa i groga tocant-se) → blava 199°, groga 54°, rosa 352°, cadascuna al seu jugador;
6 zooms més amb les figuretes → les 3 «quieta» al mateix lloc tota l'estona, 1,7–3 % de primer pla i cap tros de mapa.

### Detecció per forma / mixta: fitxes de paper i colors apagats (`lib/tracker/shape.ts`, v5.51–v5.52)
Amb fitxes de paper (o bases de colors poc saturats) el color no les distingeix del mapa. Opció «Detecció: Per color /
Mixta» (`detectMode` `'color'` / `'shape'`; a la v5.51 es deia «Per forma»; secció «Fitxes» / «Colors de les bases»). Per forma, el color deixa de fer les dues feines:
- **On hi ha una fitxa** (`shapeBlobs`): del primer pla efectiu (tauler buit que segueix la pantalla, dins del tauler i
  sense el que és pantalla), tancat 3×3 (una fitxa blanca sobre la rodona blanca es partia), taques d'entre 0,45× i
  2,5× una base, ≤ 1,8:1 i que omplin ≥ 40 % de la caixa. Una mà o un braç són massa grossos o allargats; un dau, massa
  petit. Cal el tauler buit capturat. Mida de base: l'apresa (`baseFrac`) o, si encara no se sap, una de provisional:
  0,6 × la rodona d'un token a la pantalla (`tokenSize` × zoom de la pantalla de figures; els papers de la prova en fan
  la meitat); després s'aprèn de les fitxes quietes. ⚠️ La provisional **no** compta com a apresa (v5.54): abans
  l'aprenentatge la desava, els papers (la meitat) quedaven fora del ±40 % i del 0,6–1,6× on s'aprèn l'aspecte, i cap
  fitxa no arribava a ◆.
- **Aspecte de cada fitxa** (v5.52, `Look`, `describe`, `blendLook`, `lookDist`): tot independent de la rotació —
  histograma de brillantor (8 franges), tint en 3×3 (vermellós/verdós × groguenc/blavós, amb marge per al blanc),
  brillantor de 4 anells concèntrics respecte la mitjana (el dibuix), textura (proporció de píxels amb vora marcada) i
  àrea. `lookDist` (0 = igual, 1 = res a veure) = 0,25 brillantor + 0,25 tint + 0,2 anells + 0,15 textura + 0,15 mida.
  `TrackerView` (`looksRef`) l'aprèn un de cada 3 fotogrames de cada fitxa quieta, sense mà a sobre i de 0,6–1,6×
  base (ni tapada a mitges ni enganxada a una altra), amb mitjana mòbil (pes ≥ 0,1, així segueix els canvis lents de
  llum). Només es fa servir quan és madura (`LOOK_MATURE` = 10 mostres, uns 2 s quieta). Es buida si canvia el jugador
  del slot, la mida de la imatge processada, l'exposició o el mode. La UI marca ◆ (après) / ◇ (aprenent) a cada fila.
- **De qui és** (`assignBlobs`), cada slot encès i amb jugador és una identitat:
  1. continuïtat: una identitat que el fotograma anterior **es veia** es queda la taca més propera a on era (≤ 1,2 ×
     √àrea de base), de la parella més propera a la menys (lliscar la fitxa la segueix);
  2. reaparicions (aixecada, tapada per la mà, o encara no vista): cada parella taca–identitat lliure té un **cost
     combinat** = aspecte (`lookDist` amb la memòria; 0,3 si no és madura) + 0,6 × distància a on era / diagonal (0,3
     si no se sap) + 0,4 × diferència de to / 180 (només si el slot i la taca tenen color) − 0,2 si la taca és sobre
     la rodona del seu token; es reparteix de la parella més barata a la més cara. Una identitat que no s'ha vist mai
     només pot començar sobre la seva rodona; en combat (`turn` del STATE, a `TrackerWorld`), fora de la rodona només
     la del jugador (o grup `together`) que té el torn. Una taca amb aspecte > 0,6 de la memòria no pot ser aquella
     fitxa.
  Les taques que no són de ningú (un got, un dau gros) no fan res; la UI diu quantes n'hi ha. (La «màscara del que
  canvia» és el primer pla respecte del tauler buit; el moviment brusc al voltant de cada fitxa, `ActivityMeter`, és la
  mà a sobre, que atura l'aprenentatge de l'aspecte i el moviment del token.) `all[i]` (0 o 1 taca)
  va a `FigureTracker.update`, que fa el de sempre (quieta / es mou / no es veu, àncora, mà a sobre, `TOKEN_MOVE`).
- Per forma, `protectBaseLike` protegeix també les taques sense color (una fitxa que encara no és de ningú) i no hi ha
  adaptació a la llum ni lliscadors de color. La vista Màscara pinta cada fitxa del color del seu slot (gris: de ningú).
- Prova sintètica (3 fitxes grises): començar sobre els tokens, una mà que passa, una fitxa aixecada i deixada 3
  caselles més enllà, un dau, en combat dues aixecades i una deixada (va a la del torn), tornar-ne una sobre el seu
  token i lliscar-ne una 20 px: totes les identitats correctes.
- Prova sintètica mixta (v5.52, 3 papers grisos amb dibuixos diferents: centre fosc, vora fosca, ratlles, amb soroll):
  A i B aixecades alhora i deixades creuades (exacte i a llocs nous), i les tres barrejades i girades: sense aspecte
  s'intercanviaven totes; amb aspecte, totes correctes. Distàncies: mateixa fitxa girada 0,01–0,04; fitxes diferents
  0,41–0,68.
- Prova real (v5.52–v5.54, 3 papers de colors apagats: vermell, blau verdós, groc): un cop arreglades la rodona (v5.53),
  el model dels blancs i la mida provisional (v5.54), les tres arriben a ◆ en ~2 s i en el creuament exacte Jaume III
  (vermell) es reconeix on era Liriandor i el seu token s'hi mou. **El paper blau verdós sobre el terra de fusta** es
  perd: la pantalla es veu a través del paper i, sobre el terra fosc, la càmera el veu gairebé igual que el terra (33,56,43
  contra 47,65,34). Amb l'exposició nova encara es perd quan el token se'n va de sota (el fons torna a ser el predit, amb
  +18 d'incertesa ~1 s). Queda pendent fins a provar-ho amb les figuretes de debò (opaques).
- Límits: dues fitxes **iguals** (mateix paper, sense dibuix) només es distingeixen per on eren, com a la v5.51; un
  objecte de mida de base i aspecte semblant just on era una fitxa aixecada se li pot assignar (un dau gris llis on era
  un paper clar: 0,50 < 0,6). Es corregeix amb «Recol·locar».

### Detecció (`lib/tracker/detect.ts`)
- Imatge reduïda (`procW` 320/480/640), cada píxel a HSV i assignat al color de to més proper dins del seu marge
  (`hueTol`, `satMin`, `valMin`), flood fill de taques connexes i, de cada color, la més grossa (`extra` = quantes més
  n'hi ha: soroll); `all` les guarda totes fins a la meitat de `minArea`.
- **Per què variava tant la detecció**: cada fotograma es classificava **de zero**, píxel per píxel, sense recordar
  res de l'anterior. Amb el soroll de la càmera, la compressió del vídeo i una base a prop dels llindars, els píxels
  de la vora s'encenien i s'apagaven a cada fotograma: en una prova sintètica només sortia una quarta part de la base
  i la mida canviava un ±40 % d'un fotograma a l'altre.
- **Histèresi** (v5.41, `DetectOptions.hysteresis`, per defecte sí): un píxel que el fotograma anterior ja era d'un
  color hi continua amb llindars més fluixos (`HYST`: saturació i brillantor al 75 %, marge de to ×1,35). A la mateixa
  prova: la base surt gairebé sencera i la mida només varia un ±16 %. (El buffer d'etiquetes es reaprofita: `labels`
  encara té les del fotograma anterior quan es classifica.)
- **Tauler buit** (v5.41, `Background`; des de la v5.48 segueix la pantalla, veure més amunt; la idea de la sostracció de fons de les llibreries de visió, com
  `BackgroundSubtractorMOG2` d'OpenCV, però amb un sol gaussià per píxel i sense una llibreria de 8 MB): amb el tauler
  sense figuretes ni mans, «Capturar el tauler buit» en mitjana 30 fotogrames (color mitjà i soroll de cada píxel).
  Després només pot ser una base el **primer pla** (`mask`: algun canal a més de `max(22 + uncert, 3·desviació)` del
  fons, i de tots els veïns), i el que ja hi era (el mapa, un reflex fix) no compta mai. A la vista
  «Màscara», el primer pla sense color de base surt en gris. El fons **s'adapta a poc a poc** (`update`: ~3 s on no
  hi ha res, ~20 s al primer pla, i **gens al voltant de les figuretes**, que si no s'hi integrarien). Només a la
  memòria: es captura a cada sessió, i es descarta si canvia la resolució de procés. En acabar la captura el seguiment
  torna a començar. Opció «Fer-lo servir».
- **Seguiment estable** (`FigureTracker`, v5.39; abans `StillTracker`, que marcava «es mou» qualsevol fotograma
  en què la taca no hi era i feia parpellejar la rodona de la pantalla de figures):
  - **Àncora** = on era quieta. Només és «es mou» si el centre suavitzat se n'allunya més de `moveTol` (2 % de
    l'amplada, ~1 cm en un monitor de 53 cm); torna a «quieta» quan fa `stillMs` (500 ms) que no surt d'un cercle
    de `stillTol`, i l'àncora passa a ser allà.
  - **Pèrdues curtes no canvien res**: sense taca, l'estat es manté («quieta (no es veu)» a la llista); «perduda»
    només al cap de `lostMs` (700 ms), i «perduda» **no és moviment** (si torna a sortir a l'àncora, torna a ser
    quieta de seguida).
  - **Quina taca**: la més propera a on era (dins de `maxJump`) i de mida semblant a la mitjana (0,35×–3×). Si fa
    més de `forgetMs` (2,5 s) que no es veu, n'oblida la mida (v5.41): abans, una taca equivocada presa per la
    figureta (un tros de mapa gros) deixava fora la base de debò per «massa petita» per sempre.
- **Detectar els colors d'un sol clic** (`autoColors`, v5.40): amb totes les figuretes al tauler, agrupa píxels
  saturats veïns de to semblant (≤ 20°: una anella a cavall de dues franges de to no es parteix), descarta taques
  petites o allargades (> 2,2:1) i, si dues tenen to semblant (< 22°), es queda la més grossa. Només dins del tauler
  calibrat, si n'hi ha. Cada color trobat va al slot de to més proper (aparellament de la parella més semblant a la
  menys: el jugador del «Verd» continua al verd); marge de to = la meitat de la distància al color veí − 2 (8–22°);
  saturació i brillantor mínimes al 55 % i 45 % del que es veu. Els noms per defecte es canvien pel del to
  (`hueName`); els posats a mà, no. Els slots sense color trobat es desactiven, i surt un avís.
- **Adaptar-se a la llum** (`baseStats`, opció per defecte encesa, v5.40): amb la figureta quieta, a la vista i
  sense mà a sobre, es mira com es veu ara la seva base (amb llindars més baixos que els de detecció, a la seva caixa
  ampliada) i els llindars efectius s'hi acosten a poc a poc (`k` = 0,03 per fotograma): saturació mínima al 55 %
  (mínim 0,15: una rodona grisa de la pantalla de figures mai no hi arriba), brillantor al 45 %, i el to a ±8° del
  triat com a màxim. No es desen (`adaptRef`); tornen a començar si es toca el color. Prova sintètica (colors que es
  desaturen fins a un 17 %): sense adaptació es perdien 2–3 de 3 figuretes a partir d'un 50 % de desaturació; amb
  adaptació, cap fins al ~70 %.
- **Mà a sobre** (`ActivityMeter`): fracció de píxels que han canviat de brillantor (> 28) respecte del fotograma
  de fa ~250 ms en un cercle al voltant de l'àncora. Per sobre d'`ACTIVITY_FRAC` (0,18) hi ha «mà a sobre» durant
  700 ms (cercle taronja al vídeo). Comparar amb el de fa 250 ms (i no amb l'anterior) fa que també es vegi una mà
  lenta. Gràcia d'1 s després de tornar a ensenyar una rodona, perquè la rodona que apareix no compti com a mà.
- UI: clicar una base al vídeo en dona el color al slot seleccionat (`sampleHsv` + `slotFromSample`), lliscadors per
  color, vistes Càmera / Barrejat / Màscara, fixar l'exposició (temps manual que no crema el tauler, v5.50; o
  `single-shot`) si la càmera ho permet. Tot es desa al
  navegador (`rpg_tracker_v1`, `useStoredString`). **«Moure tokens» comença encès** (v5.41; abans, apagat): la primera
  posició que es veu de cada figureta només és la referència, o sigui que obrir el tracker no mou res.

### Tres pantalles: DM, jugadors i **figures** (v5.38)
- La **pantalla de figures** és la que va al monitor del tauler: `/player?tauler=1` («Obrir la pantalla de figures» al
  menú Pantalles). La **pantalla de jugadors** (`/player`, tele o tablet) funciona com sempre: segueix el DM i hi
  veuen els moviments confirmats.
- A la pantalla de figures, els tokens són **sempre rodones clàssiques** (encara que l'app sigui Píxel):
  `rAppStyle` del `fc` és un ref fix a `'classic'` en aquella pantalla.
- **Rodones en gris** (`FIG_TOKEN_GREY`, v5.39): a la pantalla de figures els jugadors es pinten amb una còpia
  de `rPlayers` amb el color canviat a gris clar. La càmera classifica per color amb saturació mínima, així que
  una rodona grisa **no pot passar mai per una base** (la càmera veu la pantalla sencera).
- **Tokens amagats mentre es mou la figureta** (opció «Amagar la rodona en moure-la», per defecte sí): el tracker
  envia `FIG_HIDE {ids}` (només BC) amb els tokens de les figuretes que **es mouen de debò** (`movent`: lluny de
  l'àncora), que tenen **una mà a sobre** o que esperen la resposta del DM (`isPending`). **Una figureta que la
  càmera perd uns instants sense que res es mogui no amaga la rodona** (v5.39). **Una figureta `movent` que és a
  sobre de la rodona del seu propi token** (sense mà ni moviment pendent) **tampoc l'amaga** (v5.53): una fitxa de
  paper deixa veure el que té a sota i, sense la rodona, canviava d'aspecte, semblava que es movia i la rodona anava i
  venia cada segon (els papers de Liriandor i Yunquerin no arribaven mai a «quieta»). La pantalla de figures no els pinta (`fc.rHiddenTokens`,
  `renderTokenScene`), així la càmera no pot confondre la rodona amb la base. Quan el DM contesta, la rodona torna a
  sortir: a la casella nova si l'ha acceptat, a la vella si no. Es renova cada segon i, sense notícies en 3 s
  (tracker tancat o aturat), es tornen a pintar tots.
  - **Aixecada** (v5.59): una figureta que es perd just després de moure's o d'una mà és a la mà del jugador. La
    rodona continua amagada fins que la figureta torna a sortir (com a molt `LIFT_MS`, 15 s). Abans la rodona
    tornava a sortir **al lloc vell** mentre la figureta era enlaire, i cada moviment feia amaga-ensenya-amaga-ensenya
    (57 canvis per 14 moviments a la gravació del 8-12-2026).
  - **Histèresi** (`UNHIDE_MS`, 400 ms): una rodona que ja no cal amagar no torna a sortir fins al cap d'aquesta
    estona, llevat que la figureta ja sigui quieta. Abans sortia i s'amagava en un sol fotograma.
- **Moviment només si l'han tocada** (v5.59, `touchedRef`, `TOUCH_MS` 4 s): el token només es mou si la figureta
  ha estat tocada. Compta com a tocada:
  - una mà a sobre: l'activitat es mira on era l'última vegada que es va donar per bona (`settledRef`), no a l'àncora
    del seguiment;
  - tapada: la taca es fa més del doble de la seva mida al seu lloc (la pell s'hi enganxa com a vermell);
  - aixecada: estava «perduda» i torna a sortir en un altre lloc.

  Si torna a sortir al mateix lloc, el toc queda anul·lat. El toc ha de ser d'abans que la figureta es quedi quieta
  al lloc nou (o d'1 s després com a molt, `anchorArmRef`). Si el seguiment s'havia enganxat a una taca falsa, la mà
  que després toca la figureta de debò no hi envia el token. Un toc dona per a un moviment. Si no l'ha tocada ningú, no
  s'envia res, el lloc bo continua sent el vell i es grava `blocked`. Origen: a la gravació del 8-12-2026 el token de
  l'Espardeny va saltar 4 cops seguint terra taronja del mapa, sense cap mà a prop.
  - Reproduint aquella gravació amb la regla nova, s'envien els 10 moviments de debò i es bloquegen 3 dels 4 salts.
  - El quart venia d'una àncora ja equivocada, que l'exclusió de sota evita.
- **Una taca a sobre d'una altra figureta no és aquesta** (v5.59, per colors): abans de seguir, es treuen les taques
  d'un slot que tenen el centre dins la caixa de la taca d'una altra figureta quieta més grossa. El slot «Taronja» de
  l'Espardeny s'enganxava als tons taronja de la figureta vermella del Jaume i li enviava el token a sobre.
- **Avís de color que surt al mapa** (v5.59): per colors, si una figureta té de mitjana més d'1,5 taques de més del
  seu color (`extraEmaRef`, `CLASH_EXTRA`), els passos «Figuretes» i «Jugar» diuen que el seu color també surt al mapa
  i que cal una base o un adhesiu d'un altre color. Una base taronja o marró sobre un mapa amb terra taronja no es
  pot seguir bé.
- El DM **no compta** la pantalla de figures com a pantalla de jugadors (indicador del botó Pantalles).
- **Sense rètol del torn** (v5.55): la pantalla de figures no pinta el `TurnBanner` (de qui és el torn i quants peus li
  queden). En començar un combat la càmera el veia aparèixer i canviar a cada torn, i el tracker el prenia per
  figuretes o per una mà. El rang del torn ja surt al mapa en blanc.
- **Ajudes als jugadors** (`lib/render/figures.ts`, v5.40), **tot en blanc** (res amb color que el tracker pugui
  prendre per una base):
  - **Rang del torn**: en combat, les caselles on pot arribar el jugador que té el torn (`activeRange`: peus que li
    queden, `movementLimit`, parets i portes, mapa de caselles, terreny difícil; la mateixa regla que el drag de
    `/player` i que valida el DM). `renderMoveRange` amb color `255,255,255`. Cachejat per posició, peus i refs.
  - **«Torna-la aquí»**: anella discontínua que batega als tokens amb un moviment de figureta rebutjat. El DM ho envia
    al camp lleuger `figBack` del STATE/STRUCT (`Object.keys(R.rPhysPending)`; efecte a `DMView` quan canvia).
  - **Pols de moviment confirmat**: ona blanca (`PULSE_MS` 700 ms) quan un `TOKEN_RELAY` porta un token de jugador a
    una posició nova.
  - **Recol·locació** (`FIG_PLACE {off, ok}`, només BC, cada 400 ms): «Posa-la aquí» a les que falten i una marca a
    les que ja hi són. Caduca als 3 s sense notícies.

### Mode tauler (`lib/board.ts`, `BoardView`)
- **Per què**: una figureta física no es mou quan el DM fa pan o zoom. Amb el mode tauler, la pantalla oberta amb
  `?tauler=1` (`isTableScreenUrl`) **no segueix l'enquadrament del DM**: mostra el mapa a **1 casella = 1 polzada
  física**, centrat a `BoardView.cx/cy`. `boardCam(board, W, H, gs)` en dona el rectangle de mapa (px per polzada =
  `W / widthCm × 2,54`); sense graella o sense amplada torna `null` i mana `cam`, com sempre.
- **DM** (menú **Pantalles → Tauler de figuretes**, `BoardSection` a `TopBar`): interruptor, **amplada de la imatge**
  en cm (`rpg_board_cm`, es recorda al navegador), **«Centrar on mires»** (el centre passa a ser el de l'enquadrament
  del DM; en encendre'l per primer cop també) i **«Obrir la pantalla del tauler»** (`openPlayerWindow(true)`; si ja hi
  ha amplada i graella, també encén el mode). Diu quantes caselles hi caben (`boardCells`). **L'encès es recorda al
  navegador** (`rpg_board_on`, v5.56: qui juga amb figuretes el vol sempre); el centre no es desa amb la partida (si
  falta o queda fora del mapa, `useBoardFollow` el posa al grup o al mig del mapa).
- ⚠️ **Amb el tracker, sempre encès**: apagat, la pantalla de figures segueix el pan i el zoom del DM i cada moviment de
  càmera desquadra les figuretes (el tracker ho avisa en color d'avís).
- **Rectangle del tauler al mapa del DM** (`renderBoardOverlay`, `lib/render/board.ts`, cridat des de `useRafLoop`
  dins d'un `translate/scale` propi): discontinu i daurat, amb la mida de la pantalla que ha enviat `VIEWPORT` amb
  `tauler: true` (`rPlayerScreens`).
- Viatja com a camp lleuger `board` del `STATE` i del `STRUCT` (`R.rBoard`, efecte a `DMView` com el del Fòsfor).

### Seguir el grup (`hooks/useBoardFollow.ts`, `followCenter` a `lib/board.ts`, v5.56)
- **Problema**: les figuretes no poden anar més enllà de la vora del monitor. Quan el grup hi arriba, el tauler ha de
  lliscar, i cada lliscament obliga a moure totes les figuretes. Es vol que passi sol, poques vegades i sense que el DM
  hi pensi (el DM mou la seva càmera lliurement: amb el mode tauler no afecta la taula).
- **Interruptor «Seguir el grup»** (sota el del mode tauler, `rpg_board_follow`, encès per defecte) i botó **«Centrar al
  grup»** (a més de «Centrar on mires»).
- **Quan llisca sol** (cada 400 ms es mira; el grup = tokens de jugador visibles):
  - **Fora de combat**: si algú té el centre a la casella de la vora, i el grup fa `CALM_MS` (2,5 s) que no es mou (ningú
    no té la figureta a la mà), i han passat `COOLDOWN_MS` (6 s) de l'últim. Mode `edge`: **passar pàgina** — el grup
    queda a la banda d'on ve (una casella o un 20 % de marge darrere) amb tot l'espai endavant, perquè el següent
    trigui. Si el grup és massa ample per fer-ho, centrat. Mínim `FOLLOW_MIN_CELLS` (3) caselles: mai petits tocs.
  - **En començar un combat**: si algú del combat (jugadors i enemics visibles de l'ordre de torn) és fora del tauler,
    un sol lliscament per encabir-los (`fit`). **Durant el combat no llisca mai sol**, excepte si un token de jugador
    queda fora del tauler (no es podria jugar); el DM té «Centrar al grup».
  - Un token de jugador fora del tauler (el DM l'ha portat lluny, mapa nou) → el grup centrat (`fit`), sense mínim.
- **Sempre caselles senceres** (`round(Δ / gs) · gs`): la graella no es mou de lloc al monitor i cada figureta es
  desplaça un nombre exacte de caselles. Mai ensenya res de fora del mapa (si el mapa és més petit que el tauler,
  centrat).
- Lliscar = canviar el centre del tauler: la pantalla de figures hi va amb el LERP de càmera de sempre (es veu com el
  mapa llisca), i el tracker veu un enquadrament nou i entra sol a **Recol·locar** (no mou cap token fins que cada
  figureta és a la seva marca). La pantalla de figures pinta una **fletxa** de cada figureta a la seva marca.

### De la càmera al mapa (`lib/tracker/geometry.ts`)
- **Calibratge**: el DM clica al vídeo les 4 cantonades de la imatge del monitor (en l'ordre de `CORNER_NAMES`, tal
  com la veu el DM). `homography` (4 punts, eliminació gaussiana) porta càmera (0..1) → pantalla (0..1).
- **Orientació** (v5.41): si les cantonades es cliquen en un altre ordre (o la càmera mira girada o en mirall), el
  botó **«Girar l'orientació»** va passant per les 8 combinacions (4 girs × mirall, `orientCorners`, desat a
  `settings.orient`) fins que quadra. Al vídeo, el costat de dalt de la imatge del monitor surt marcat amb «DALT»,
  i la graella i els cercles discontinus dels tokens s'han de posar damunt de la pantalla de figures. Tornar a
  calibrar torna a l'orientació 1.
- **Pantalla → mapa**: la regla «contain» de `camToView` (`screenToMap`) amb l'enquadrament que mostra la pantalla
  del tauler (`tableCam`: el del mode tauler si està encès, si no el `cam` del DM) i la seva mida. La pantalla del
  tauler es tria sola: la triada a mà, si no la que porta `tauler: true`, si no l'única. Les pantalles de jugador
  contesten el `PLAYER_READY` del tracker amb el seu `VIEWPORT` (sense això, fins a 15 s sense mida). El tracker
  **no envia `VIEWPORT`**: el DM no el compta com a pantalla.
- **Comprovació visual**: damunt del vídeo es pinten la graella del mapa i on són ara els tokens de jugador (cercles
  discontinus), passats per la homografia inversa.

### Moure els tokens (`useTrackerSync` + bucle de `TrackerView`)
- ⚠️ **El bucle no va amb `requestAnimationFrame`**: el navegador l'atura quan la finestra del tracker queda darrere
  de la del DM o minimitzada, que és on serà durant la partida. El rellotge és un *web worker* (`startTicker`, 30 per
  segon): els temporitzadors d'un worker no s'alenteixen a les pestanyes de fons.
- El tracker demana l'estat amb `PLAYER_READY` (cada 3 s fins que arriba un `STRUCT`) i n'escolta `players`, `pos`,
  `cam`, `board`, la graella i `tokenSizeOverride`, i `TOKEN_RELAY`.
- Cada color s'assigna a un jugador. Quan la figureta passa a «quieta» **en una altra casella respecte d'on era la
  darrera vegada** (`settledRef`, en coordenades de càmera i comparat amb la transformació d'ara), s'envia
  `TOKEN_MOVE {id: 'pl_N', x, y, src: 'figureta'}` amb la posició encaixada com el drag de `/player` (`tokenPosFor` =
  `snapPos`). El primer cop que es veu una figureta només en pren la referència. **Només envia quan algú mou una
  figureta**: si el DM mou el token a mà, el tracker no el torna on és la figureta.
- **«Posar els tokens on són les figuretes»**: envia la posició de totes les figuretes quietes (per començar, o
  després de «Centrar on mires» o d'un pan del DM sense mode tauler). També acaba la recol·locació.
- **Mode recol·locació** (v5.40): quan l'enquadrament del tauler canvia des de l'última sincronització
  (`camMovedSince`: «Centrar on mires», o pan/zoom del DM sense mode tauler) el tracker hi entra sol; també amb el
  botó «Recol·locar les figuretes». Mentrestant **no mou cap token ni n'amaga cap**: compara cada figureta quieta
  amb la casella del seu token (`samePlace`) i ho envia a la pantalla de figures (`FIG_PLACE`, amb `at`: on és ara
  cada figureta quieta que no hi és, per a la fletxa «porta-la allà», v5.56). Quan totes hi són
  durant 1 s, s'acaba sol (o amb «Ja està»), i la posició de cada figureta torna a ser la referència.

### Moviments rebutjats: silueta al DM (`PhysPending`, `PhysPendingPanel`)
- El DM valida com sempre (`handlePlayerTokenMove`: bloqueig, 0 de vida, torn, estats, peus, parets). Una figureta,
  però, **no pot rebotar**: si el `TOKEN_MOVE` porta `src: 'figureta'` i es rebutja, a més del `TOKEN_RELAY` a la
  posició vella es desa a `R.rPhysPending` amb el **motiu** (l'argument de `bounceBack`).
- El DM veu al mapa una silueta «?» del color del jugador amb una fletxa des del token, i el panell **«Figuretes fora
  de lloc»** (a dalt al mig de l'escenari) amb el motiu: **«Acceptar»** hi porta el token igualment
  (`handlePlayerTokenMove(..., { force: true })`: se salten les regles i **no gasta peus**; desfeible en combat com
  qualsevol moviment) i **«Ignorar»** el deixa on era. El tracker diu al jugador «el DM no ho permet: torna la
  figureta on era».
- L'avís desapareix sol quan la figureta torna a la casella del token: el tracker envia el moviment encara que el
  token ja hi sigui, i el DM, en rebre aquest «eco» d'una figureta, esborra el pendent i contesta amb `TOKEN_RELAY`.
  També desapareix quan aquell token fa un moviment vàlid.

- **Proves sense càmera**: Chromium accepta un vídeo `.y4m` com a webcam falsa
  (`--use-fake-device-for-media-stream --use-file-for-fake-video-capture=fitxer.y4m`). Amb Playwright, cada pàgina és
  una pestanya i **només la del davant pinta** (`requestAnimationFrame`): `bringToFront()` abans de mirar-la. El
  tracker, amb el seu rellotge de worker, continua processant encara que no sigui al davant.
