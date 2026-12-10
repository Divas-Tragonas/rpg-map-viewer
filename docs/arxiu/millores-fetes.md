# Millores fetes (arxiu)

> Lots de [`millores.md`](../millores.md) ja acabats, tal com eren en tancar-los (arxivats a la v5.64).
> El que s'hi va anotar i no es va fer és a `millores.md`, «Anotat dels lots acabats».

## Lot A — Polit d'UI i textos
- [x] 1. Bestiari tallat: graella `1fr 1fr` → `minmax(0, 1fr)` (v4.77)
- [x] 2. Mida inconsistent Castell de la Fumarola / Bestiari: era el mateix defecte; ara comparteixen `GRID`
- [x] 3. «Party»/«la colla» → «DIVAS» (text visible; identificadors intactes)
- [x] 4. Textos tipus tutorial (v4.78; #16 TurnTracker, #7 sense ShortcutsHelp)
- [x] 5. Botons de mida estable: Partida, Pantalles, Desfer, punts d'estat, Copiar (v4.77)
- [x] 6. Icones + ☰ (v4.78). Pendent d'ajustar segons ús
- [x] 7. Menú principal: ☰ a la dreta (no a l'esquerra), Vista dins (v4.78)
- [x] 8. Alternativa A: rail de la dreta (v4.78)

### Anotat fora d'abast
- El lateral té un `ScrollArea` dins d'un altre (`SidebarSection maxBodyHeight={420}` a Biblioteca): doble scroll a pantalles baixes.
- Textos de FloatingToolbar (radi de llums) i resta de TurnTracker no tocats (fora d'abast).
- Pendent: línia de dreceres de la paleta de caselles a `ShortcutsHelp`.

## Lot B — Tokens (render i interacció)

Decisions de l'usuari: ombra al centre de la cel·la (la figura la trepitja); fix mínim a `useDMActions` (radi ↔ posició dels jugadors); el «submenú» és `ContextMenuOverlay`; la tasca 4 queda per després.

- [x] 1. Halos: jerarquia (v4.79 amb claudàtors; a la v4.80 tornen a ser tres anells, veure Ronda 2)
- [x] 2. Centroide: ombra i peus de la figura al centre de la cel·la; figura centrada pel seu contingut real (bbox alfa, per sprite); ombra dels discos concèntrica
- [x] 2b. `sizeAllTokens` / reset d'AutoSize compensen la posició dels jugadors (cantonada + R)
- [x] 3a. Hit-test únic (`lib/render/token-geom.ts`) en ordre z visual; el seleccionat es pinta i es clica a sobre
- [x] 3b. Tokens apilats: s'obren en passar-hi per sobre (offset visual, animat al rAF), tolerància `TOKEN_STACK_TOL`
- [x] 4. Colors i textures del grup (v4.95): figuretes pròpies `templar_axe` (Jaume) i `warrior_green` (Espardeny), Liriandor `wizard`, Cigarramic `halfling_thief~2`
- [x] 5. Menú del token (`ContextMenuOverlay`) al costat del token, centrat verticalment i dins la pantalla
- [x] Verificació: tsc + lint + captures (1, 2 apilats, 5 junts, vora, zoom)
- [x] CHANGELOG + APP_VERSION + docs

### Ronda 2 (v4.80, comentaris del DM)
- [x] Halos: tornen a ser tres anells (selecció blava discontínua de sempre), cadascun al seu carril a distància fixa de l'ombra/vora
- [x] Peus i ombra una mica per sota del centre de la casella (`FOOT_DROP` 0,3·R)
- [x] Salt en canviar la mida d'un jugador (pantalla de jugador: LERP de la cantonada) corregit
- [x] Ventall: espera de 0,4 s i augment del token assenyalat
- [x] Menú: Dades, Conjurs, Estats, Parla, Nivell

- [x] Torn i ressaltar enemics: sense aro daurat/groc; el halo de color es queda al seu lloc, més gruixut, una mica més viu i amb un vel que respira (v4.85, opció B)
- [x] Ordre dels halos de dins a fora (estats < color < selecció) i halo de color amb +15 % de saturació (v4.90)

### Fora d'abast (anotat, no tocat)
- El menú no segueix el token si canvia de mida (capsa del moment d'obrir-lo).
- `usePlayerTokenDrag` (pantalla de jugador) té el seu propi hit-test circular: no fa servir el nou `token-geom` (no agafa el cap de les figuretes).
- La selecció per marquee (`useMouseHandlers`, `inside(...)`) llegeix els centres a mà; funciona, però podria passar per `tokenSlots(R, false)`.
- `selectAndArmDrag` afegeix el token a la selecció múltiple encara que només n'hi hagi un de seleccionat (clic a A i després a B → tots dos seleccionats). Comportament previ; revisar si és volgut.
- Les figuretes es pinten en ordre d'array, no per Y: en una vista 3/4, la de més avall hauria de tapar la de dalt. Canviar-ho també canviaria l'ordre z del hit-test.
- ~~Al tàctil no hi ha hover~~ — resolt a la v4.95: pulsació llarga a la pantalla de jugador.

## Lot C — Interacció: desfer global, sales, portes (v4.87)

Decisions de l'usuari: model aprovat + eliminar tokens també es desfà; «sala seleccionada» = la sala fosca ressaltada (ull) i el clic la commuta; les portes dolentes són les del mode Píxel (peces del sprite), resoltes mirant els exemples del paquet; push a `master`.

- [x] 1a. Inventari del que entrava a l'historial
- [x] 1b. Model: pila única d'ordres reversibles (veure `docs/ui-dm.md`, «Desfer / refer únic»)
- [x] 1c. Implementació: tokens (moure, PV, estats, derrotat, mida, visibilitat, eliminar), geometria, portes, sales, llums, zones, traços, moviments de combat; refer (Ctrl+Maj+Z, Ctrl+Y, botó); límit 100; agrupar clics seguits
- [x] 1d. Prova llarga (Playwright): 21 accions → desfer fins a l'inici → refer fins al final; DM (export .json) i jugador (BroadcastChannel) idèntics als dos extrems, cap error
- [x] 2. Clic a la sala ressaltada = revelar/amagar d'un sol gest (tokens i portes primer)
- [x] 3. Portes Píxel: peces col·locades com a `uf_example_*.tmx` (vora sota la porta lateral, ombra de la porta horitzontal, mur de dues files); captures abans/després
- [x] tsc + lint (cap error de tipus; el lint només afegeix avisos del mateix patró que ja tenia el fitxer: refs mutades dins de `useCallback`)
- [x] CHANGELOG + APP_VERSION + docs (`ui-dm.md`, `mapa-sales-llum.md`)

### Ronda 2 (v4.88, comentaris del DM)
- [x] Fil negre arran de paret a la sala il·luminada: la foscor ja no s'eixampla amb un contorn (`fillDarkness`)
- [x] Portes Píxel tallades per la foscor: es tornen a pintar per sobre (`drawTileDoorsOver`)
- [x] ~~Portes laterals dobles~~ — tretes a la v4.89 a petició del DM (cada casella és una porta)

### Ronda 3 (v4.89)
- [x] Fil negre: al jugador ja no en queda cap (mesurat: el píxel de la vora passa de 74/57 a 174/133, el valor del terra)
- [x] Portes horitzontals seguides: el mur entre portes ja no és un pilar solt
- [x] Fora les portes dobles

### Ronda 4 (v4.91)
- [x] Mapa de caselles: no es pot passar per una porta tancada, ni estar-hi a sobre, ni a sobre d'una paret o al buit (rang del jugador + validació del DM). Provat amb Playwright: abans travessava la porta tancada; ara s'atura a la casella del davant
- [ ] Pendent de decidir: si el DM també ha de quedar limitat en arrossegar (ara mou lliure, com sempre)

### Fora d'abast (anotat, no tocat)
- Afegir tokens (DIVAS, un enemic de la biblioteca) no es desfà: només eliminar-los.
- «Estat» sobre una selecció múltiple des del menú fa una entrada per token (treure'ls tots sí que és una sola).
- Dibuixar una sala nova contra una paret que ja té porta (classe Clàssica) no la detecta si es comença a la cantonada: cal partir-la des de dins (vist en reproduir les portes).
- ~~Els llocs de missió (`pd_`)~~ — eliminats amb Cony Cirera (v4.94).
- Les ordres de desfer apilen fins i tot canvis que no canvien res (−1 PV amb 0 PV); són inofensius però ocupen una entrada.

## Ronda de neteja (v4.94–v4.95)
- [x] Fora Cony Cirera i el sistema de missions sencer (decisió de l'usuari): mapa, cases, full de poble, scripts, ajust de color, escenes/llocs, mòduls d'exemple. Es manté la demo de la taverna i el tauler de missions de la wiki
- [x] Colors i figuretes de la colla (v4.95)
- [x] Ventall dels apilats amb pulsació llarga a la pantalla de jugador (v4.95)
