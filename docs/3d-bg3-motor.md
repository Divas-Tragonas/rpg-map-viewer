# Com munta BG3 els models (i què n'ha de copiar el pipeline)

Guia de referència per a `tools/divas3d`. Tot el que hi ha aquí surt d'una font: el codi de LSLib
(Norbyte/lslib: `GLTFExporter.cs`, `GLTFExtensions.cs`, `DivinityMesh.cs`, `AnimationCurveData.cs`),
les estructures del motor que publica el Script Extender (Norbyte/bg3se: `Resources.h`,
`RootTemplates.h`) i les pàgines de modding de bg3.wiki. **[C]** = confirmat a la font; **[I]** =
deduït; **[V]** = llegit del shader compilat del joc (DXBC desassemblat, vegeu §5). Una regla del pipeline que contradigui aquesta guia és un error del pipeline, no del joc.

La idea de base: **el pipeline no ha de decidir res a ull**. Cada pas copia el que fa el motor, i el
resultat el comprova `verify/verify_model.mjs` amb números (vegeu el final).

## 1. Com es compon un personatge

`CharacterVisualResource { BaseVisual, VisualSet { BodySetVisual, Slots[{Slot, VisualResource, Bone}],
LocatorAttachments, MaterialOverrides, Materials, MaterialRemaps, ShowEquipmentVisuals } }` **[C]**

- `BaseVisual`: l'esquelet. `BodySetVisual`: el cos nu. `Slots`: cap, cabells, barba, banyes, cua…
- L'**equip** de la plantilla (`Equipment`, `EquipmentRace`) s'hi afegeix si `ShowEquipmentVisuals`. **[I]**
- Cada `VisualResource` porta `Slot`, `AttachBone`, `NeedsSkeletonRemap`, `RemapperSlotId` **[C]**. Amb
  `NeedsSkeletonRemap` la peça (feta per a un altre cos) es mou **pel nom dels ossos** de l'esquelet del
  personatge, que és el que fa el `conform` de LSLib.
- Codis de cos: HUM (humans, elfs, drows, mig elfs), TIF, GTY, DWR, HFL, GNO, HRC (mig orc), DGB; `_M`/`_F` i
  `_MS`/`_FS` (cos fort). Els elfs fan servir les malles HUM amb materials propis. **[C]**

## 2. El cos sota l'armadura: màscares de color de vèrtex

**No es treu mai el cos nu.** **[C]** Cada visual d'equip declara a `VertexColorMaskSlots` quines zones tapa,
i el cos (`SupportsVertexColorMask`) amaga els triangles d'aquelles zones. La zona de cada vèrtex del cos és
el **canal G de `COLOR_0`** (R i B del mateix color són de la simulació de roba):

| Zona | G | Zona | G |
|---|---|---|---|
| Torso | 0x32 | Thighs | 0xB9 |
| Shoulders | 0x1E | knees | 0x0F |
| upperarm | 0x41 | shins | 0x24 |
| lowerarm | 0x50 | feet | 0x96 |
| wrists | 0x3A | decolletage_01 / _02 | 0x6E / 0x82 |
| hands | 0x5F | Sleeves · Pants | 0x38 · 0x14 |

Es compara el byte exacte (0x36, 0x38 i 0x3A són a prop). Cap, orelles i barba s'amaguen per `Tags` de la
peça («Hide Head/Beard/Ears»; «Never Hide Hair» als cascos). **[C]**

Conseqüències: treure el cos (`nude_body: false`) deixa el personatge sense mans o sense braços allà on
l'armadura no en porta; deixar-lo sencer fa sortir peus i genolls a través de l'armadura (Sildar).

Implementat a `blender/assemble.py` (`mask_body`, v6.52): es treuen les cares del cos que toquen un vèrtex amagat
(un triangle amb un vèrtex descartat no es pinta) **[I]**. Els 12 codis del `HUM_M_NKD_Body_A` i del
`GOB_M_NKD_Body_A` són exactament els de la taula. Blender, en importar, mou el byte ±1: s'ajusta al codi més
proper abans de comparar.

## 3. Malles d'una peça

- `Object { ObjectID, MaterialID, LOD }`; `ObjectID = <gr2>.<malla>.<índex>` **[C]**. LSLib reanomena les
  malles repetides `nom_1`, `nom_2` **[C]**: el pipeline ha de casar per nom **sense** aquest sufix.
- LSLib escriu a cada malla del glTF `LOD`, `MeshProxy`, `Cloth`, `ClothPhysics`, `Rigid`, `ParentBone`,
  `Occluder`, `Impostor`, `ExportOrder` **[C]**. **Al PC del DM no són a les `extras`** (buides) sinó a l'extensió
  `EXT_lslib_profile`, que gltf-transform no llegeix («Missing optional extension»): s'ha de llegir del JSON del
  GLB. Els LOD1-4 porten el sufix `_LODn`; les malles de simulació (`…_Cloth_Mesh`) porten Cloth+ClothPhysics. Es pinta només el que té `LOD == 0` i no és
  proxy, oclusor ni impostor. Les malles `Rigid` van enganxades al seu `ParentBone`.
- **Cap malla es pot descartar en silenci**: si una malla LOD0 del banc no arriba al GLB, és un error
  (`verify_model.mjs`, comprovació «peces»).
- Opcions de LSLib que importen: `FlipMesh` i `MirrorSkeleton` apagats; les animacions sempre amb
  `--conform-path` a l'esquelet de la criatura.

## 4. Roba amb simulació (faldilles, capes, túniques)

- El canal **R** del color de vèrtex és quant simula cada vèrtex (negre = enganxat a l'os; B alenteix). **[C]**
- Una malla de simulació de baixa resolució mou les malles visibles per proximitat (`ClothProxyMapping`). Les
  malles de simulació no es pinten (són claus del mapatge, no objectes amb material). **[I]**
- Cada peça amb roba porta `ClothParams` (un per malla de simulació, `UUID` = ObjectID: `AnimDriveSpringForce`,
  `StretchLimit`, `CompressionLimit`, `TetherConstraint*`, `SolverFrequency`…) i `ClothProxyMapping`
  (`MapKey` = malla de simulació → `Name` = malla visible, `ClosestVertices` = 3 índexs uint16 per vèrtex visible,
  base64 + zlib, 0xFFFF = cap). **[C]** (`resolve.cloth`, al pla com a `part['cloth']`).
- La simulació estira la roba cap a la posa de la pell amb una molla, però no deixa allargar cap aresta més de
  `StretchLimit` (×1,2 a la faldilla del hobgoblin). Els pesos dels vèrtexs vermells són només l'objectiu de la
  molla. **[I]**
- El motor té un mode «roba sense simular» (`UnsimulatedCloth`) que fa servir només els pesos **[C la marca;
  I l'ús]**: és el que fem nosaltres, i per això les faldilles s'estiren. **No** és per ossos de física que les
  animacions no mouen: a la faldilla del hobgoblin tots els ossos són de la cama i els clips els mouen. És que
  cada meitat del panell va al 100 % al seu genoll i les dues meitats estan cosides a la línia del mig: amb les
  cames separades el panell s'obre com una cortina (arestes ×90 a idle, ×153 a walk). Solució actual: pas
  «roba» d'`assemble.py` (vegeu docs/3d.md, «Roba simulada»). Pendent: simular-la a l'app amb la malla de
  simulació i el mapatge (fidel al joc).

## 5. Materials i textures

- **CHAR_BASE**: BM (color; alfa als `AlphaTest`), PM (**R metall, G rugositat, B oclusió**), NM (**X a
  l'alfa**, Y al G en convenció DirectX, R buit). MSKColor: regions de tint (taula a `prepare_textures.py`,
  de bg3.wiki «Clothing_Texture_Maps»). **[C]**
- **Pell** (`CHAR_Skin_*`): HMVY (R hemoglobina, G melanina, B venes, A groguesa), CLEA (R cavitats, G celles,
  B llavis, A oclusió), MSK (R no-pell: ungles, banyes; G pigmentació). Paràmetres `MelaninAmount`,
  `HemoglobinAmount`… La fórmula exacta del shader no és pública: la nostra és una aproximació. **[C/I]**
- **Cabell**: `ID_Depth_Root_Alpha_MSKA` i els colors `Hair_Color`, `Highlight_Color`, `Hair_Graying_Color`…
  dels presets. **[C]**
- **Pelatge, plomes, ulls, pell de criatura**: no hi ha documentació pública. Regla: llegir **tots** els
  paràmetres del material (`Texture2DParameters`, `Vector3Parameters`) i mapar-los pel `ParameterName`, mai pel
  nom del fitxer. La comprovació «parametres» llista les textures del material que el pipeline no fa servir:
  si hi surt una màscara, segurament hi falta un color (os mussol).
- **`Enabled = false` no vol dir «sense textura»** (v6.46, trol). El shader mostreja igual tots els seus
  paràmetres; amb `Enabled = false` el valor és el per defecte del material font (el `.lsf` de `SourceFile`,
  que `resolve.py` llegeix amb `shader_textures`). El 58 % dels paràmetres de textura del MaterialBank són així.
  `resolve.py` els desa tots amb `enabled`; `prepare_textures.py` només fa servir els desactivats al
  pelatge (`CHAR_Fur`, `IDMsk` de `CHAR_Fur_IDmsk`) i a les plomes (la resta de camins continuen amb els
  activats, per no canviar tints de molts models alhora). Pendent: `MSKcloth` al ratpenat i al minotaure,
  màscares dels ulls dels goblins. **[V]**
- **Llegir el shader compilat** quan no hi ha documentació: els `*_DX11.bshd` porten blocs DXBC (sense noms de
  recursos) que `D3DDisassemble` (`d3dcompiler_47.dll`, amb ctypes) desassembla. `_DEP_` = passada de
  profunditat (on hi ha el tall d'alfa), `_DEF_` = G-buffer (o1 = albedo), `_FOR_` = endavant. El que es mostreja
  a `v1.zw` és l'UV 1. **[V]**
- **Pelatge `CHAR_Fur`** (sense IDmsk; la pell de l'espatlla de l'ogre/trol), llegit de `CHAR_Fur_ST_DEP/DEF`:
  cobertura = `basecolor.A` a l'UV 0 (tramat; la mitjana de l'alfa, 0,14, és la fracció > 0,5, o sigui que el
  tall a 0,5 dona la mateixa densitat); albedo = `Body_color_texture.rgb` a l'**UV 1** × paràmetre `Color`
  (+ brutícia i sang, 0 per defecte); `Fur_normalmap` i `Fur_physicalmap` a l'UV 0. El RGB del `basecolor`
  **no** es fa servir. El `Color` el posa el CharacterVisual (`MaterialOverrides` sense `MaterialResource` =
  a tots els materials que tenen el paràmetre; a l'ogre només el pelatge, `1 0.21 0.17`). Surt pel mateix
  camí que el pelatge IDmsk (color de l'UV 1 cuit als vèrtexs, fils a l'alfa). **[V]**
- **Plomes `CHAR_Feathers`** (ós-mussol), llegit del SPIR-V de `CHAR_Feathers_ST_DEF/DEP` (v6.56): igual que
  `CHAR_Fur`. Albedo = `Body_color_texture` a l'**UV 1** × `Color`; el `basecolor` (gris) només dona l'alfa a l'UV 0
  (tall a 0,5). Es fa amb `fur_plain`. Abans: `basecolor` × to mitjà de tot el cos × 1,3, igual a totes les plomes
  (flancs de l'ós-mussol #977e6e; al joc #7b5b4a, ara #7d5d4b). Comprovat amb la geometria: el color a l'UV 1 de
  cada ploma correlaciona 0,81 amb el del cos de sota (a l'UV 0, −0,11). **[V]**
- **Pelatge `CHAR_Fur_IDmsk`** (llop, ós, ós-mussol, minotaure, ratpenat…), SPIR-V de `CHAR_Fur_IDmsk_ST_DEP`
  (v6.56, `fur_idmsk`): cobertura = `IDMsk.A × (1 − smoothstep(DitherSoftenMinimum 0,6, DitherSoftenMaximum 1,0,
  IDMsk.B))` (i un terme de Fresnel amb tramat que no fem). Compte: el shader passa els extrems al revés del que
  diuen els noms, de manera que l'arrel (B baix) queda sòlida i la punta s'esvaeix; al dret, el pelatge de
  l'ós-mussol desapareixia del tot. La `IDMsk` sovint ve amb `Enabled = false` (la del shader, `FUR_Atlas_A_MSKA`)
  i es llegeix igualment; abans es descartava i el pelatge sortia com un material opac. Abans també es feia servir
  `IDMsk.R` (variació per fil). Cobertura per àrea, abans → després: llop 14 → 21 %, ós 16 → 22 %, minotaure
  4 → 9 %, ratpenat 56 → 19 %, ós-mussol (pelatge) 0 → 17 %. Pendent: el factor de color per fil (`R·1,8+0,2`) i
  l'arrel → punta (`pow(G, 2,2)·1,5+0,5`) del G-buffer no es fan; el bugbear (sense `MSKcloth` al TextureBank)
  queda gairebé sense pelatge. **[V]**
- `assemble.py` refà `<mat>_mask_rgba.png` quan la màscara és més nova (abans el reaprofitava i una màscara nova
  no canviava el GLB).
- **Textures virtuals**: capes 0/1/2 = BM/NM/PM segons l'ordre de LSLib (**[I]**, comprovat amb el llop).
- **Sobreescriptures**: valors del material → preset (`MaterialPresetBank`) → `MaterialOverrides` del
  CharacterVisual. **[I]**

- **Pell de criatura `CHAR_Skin_Head_Creature`** (passada `_ST_DEF_DX11`, 2n bloc DXBC). Registres: `.lsj` del
  material, `Texture2DParameters[].StaticDeferred[0].DxPsIndex` = `tN` i `.StaticDeferred` dels paràmetres = byte
  dins de `cb1`. Entrades: t6 HMVY, t4 CancelMSK, t3 CLEA, t9 BaseColor_NonSkin; tot lineal.
  `inv = 1−HMVY.g; a = sat(inv/MDT); b = sat((inv−MDT)/(1−MDT)); m = (b·(MDM−a·MDT)+a·MDT+MelaninAmount)·(1−Cancel.g);
  mel = 1−e^(−m²); hb = 1−e^(−sat(HMVY.r·HemoglobinAmount)²); c = Melanin^mel · lerp(Hemoglobin^hb, Vein,
  sat(HMVY.b·VeinAmount)); c = lerp(c, c·Yellowing, HMVY.a·YellowingAmount); t = c·(0,952, 0,744, 0,595);
  c = lum(t) + (1−hb·mel)·(t−lum(t)); c = lerp(c, Body_Hair_Color·CLEA.r, CLEA.g); c = lerp(c, NonSkinColor·NonSkin,
  Cancel.r)`. Maquillatge, tatuatges, brutícia i sang: 0 per defecte. Hobgoblin: vermell ataronjat com al joc;
  goblin: color pell clar (el verd del joc ve d'una altra banda, pendent). **[V]** per al hobgoblin.

## 6. Animacions

- Els GR2 de BG3 van a **60 fps** (`TimeStep` 1/60). El recurs d'animació té `Duration` i `Looping`. **[C]**
  La durada del clip és `Duration`, no l'última clau: si les claus acaben un pas abans, el bucle salta.
  Resolt a la v6.43 (`loopSeam.mjs`, `check_loops.mjs`).
- LSLib exporta els punts de control de les corbes de Granny com a claus (STEP si el grau és 0). **[C]**
  Són B-splines de grau 2 amb un control cada ~0,33 s: el pipeline les refà i les mostreja a 60 Hz des de la
  v6.58 (`gr2info` + `grannyCurve.mjs`; vegeu «Corbes de Granny» a `3d.md`).
- `_Start` / `_Loop` / `_End` són recursos separats; només els `_Loop` tenen `Looping`. **[I]**
- **Quin clip fa cada criatura** (comprovat al PC, des. 2026): `CharacterVisual.BaseVisual` → VisualBank →
  `AnimationWaterfall` (llista ordenada d'AnimationSets; el primer que té el tipus guanya) + `AnimationSetOverrides`.
  Cada AnimationSet: `AnimationSubSets[] = {MapKey: subconjunt, FallBackSubSet, Animation[] = {MapKey: GUID del
  tipus, ID: recurs d'AnimationBank}}`. Els subconjunts depenen de l'arma (1HS, 1HSSH, 2H, BOW, ST…): l'atac
  canvia segons l'arma. Els GUID de tipus no tenen nom a les dades: s'identifiquen pel clip a què apunten
  (llop: `ab6fb758` idle de combat, `5cff24c4` idle, `eecf9fb5` deathpose, `722df2d7` atac). El goblin cau a
  `HUM_M_Base` per als tipus que no té. **No triar pel nom**: el drac va acabar amb una «mort» de cinemàtica
  (`SCENE_TUT_DragonFall`, 6,35 m enlaire). `auto_rig.py` (v6.54) ja tria entre els clips de la cascada (`game_clips`).
- **Armes**: `EquipmentTypes` diu els ossos (`BoneMainUnsheathed`, `BoneOffHandUnsheathed`, `…Sheathed`) i
  l'esquelet té `Sockets`. L'arma es posa amb el seu `SourceBone` sobre l'os de destí. **[C]** Cadena comprovada
  (goblin): plantilla `Equipment` = `EQP_Goblin_Scimitar` → `Stats/Generated/Equipment.txt` (`add equipment entry
  "WPN_Goblin_Scimitar"`) → `Data/Weapon.txt` (`RootTemplate`) → plantilla d'objecte (`EquipmentTypeID`,
  `VisualTemplate`) → VisualBank `WPN_GOB_Scimitar_A` (GR2 a `Assets/Weapons/Resources/`). Espases, cimitarres i
  espases curtes: `Dummy_R_Hand` (desenfundada), `Dummy_Sheath_Upper_R` (enfundada), `SourceBoneSheathed`
  `Dummy_Sheath`; `Public/Shared/EquipmentTypes/EquipmentTypes.lsx`, 40 tipus. Els hobgoblins no tenen `Equipment`
  a la plantilla (les armes són dels personatges col·locats als nivells): cal triar-ne una de la seva llista
  `EquipmentTypes`. Ho fa `build_weapons.py` (vegeu «Armes de cada criatura» més avall).
- **Subconjunts per arma (v6.74, `animsets.py`)**. El subconjunt (MapKey dels `AnimationSubSets`) és un GUID.
  Qui el tria és `Public/Shared/WeaponAnimationSetData/WeaponAnimationSetData.lsx` **[C]**: 42 entrades
  `{MainHand, OffHand, AnimationSetUUID}` amb el `WeaponType` de cada mà (`Slashing1H`, `Piercing1H`, `Small1H`,
  `Sword2H`, `Generic2H`, `Polearm2H`, `Spear2H`, `Javelin1H`, `Staff2H`, `Bow2H`, `Crossbow1H/2H`, `Sling1H`,
  `Shield1H`, instruments…). El `WeaponType` de l'arma surt del seu `EquipmentType` (`EquipmentTypes.lsx`):
  `WeaponType_OneHanded`, o `WeaponType_TwoHanded` si l'arma és `Twohanded` (o `Versatile` portada a dues mans)
  **[C els camps; I la regla del versàtil]**. Exemples: espasa llarga `Slashing1H` (versàtil → `Sword2H`), espasa a
  dues mans `Sword2H`, destral gran `Generic2H`, bastó `Slashing1H` (versàtil → `Staff2H`), arc `Bow2H`, daga
  `Small1H`, escut a l'esquerra `Slashing1H+Shield1H`. Sense arma, el subconjunt per defecte (MapKey `''`).
  Cada subconjunt té un `FallBackSubSet` (p. ex. `Piercing1H` → `Slashing1H`, `Spear2H` → `Polearm2H`).
  Els noms dels clips confirmen el mapa: `Sword2H` → `2HS_*`, `Generic2H` → `2H_*`, `Polearm2H` → `POLE_*`,
  `Staff2H` → `ST_*`, `Bow2H` → `BOW_*`, `Crossbow2H` → `XB_*`, `Slashing1H+Shield1H` → `1HSSH_*`.
- **Tipus d'animació**: els `MapKey` d'`Animation[]` són GUIDs sense nom. Per saber quin és el «atac 1» es busca el
  tipus que apunta al clip del slot per defecte (si n'hi ha diversos, el que surt a més subconjunts) i després el
  clip d'aquest tipus a cada subconjunt **[I]**. L'ordre de cerca que fa servir el pipeline és primer el subconjunt
  a tota la cascada, després el seu fallback (l'arma abans que l'esquelet: un goblin amb espasa a dues mans fa
  servir el `2HS` d'HUM_M conformat) **[I]**; els conjunts sense cap subconjunt d'arma (zombi, gul) no en tenen.
- **Instant de l'impacte**: cada recurs d'animació porta `Events` (text keys). El de `TextKeyType` 8 (`Cast`) és
  quan el joc aplica el cop o llança el conjur (`HUM_M_Rig_1HS_CMBT_Melee_RHand_01_Attack`: 0,086 s, amb
  `VFX_Slash_Hit_01` al mateix instant) **[C l'event; I el sentit]**. `animsets.impact_time` hi suma els trossos
  d'abans (Antic) i el catàleg el dona a `rigs[].impacte[<clip>]` per als clips dels subconjunts.
- **Quan es guarda l'arma** (text keys de 8.522 animacions d'HUM_M, `animsets.anim_res(...)['Events']`) **[C]**:
  - `Unsheathed_R` / `_L` (l'arma passa a la mà en aquell instant): `<SUB>_CMBT_Draw_01`, `<SUB>_CMBT_Initiative_01_End`
    (entrar en combat) i `<SUB>_SPL_Weapon_01_Cast` (conjurs d'arma).
  - `Sheathed_R` / `_L` (torna a la funda): `<SUB>_CMBT_Stow_01` i `<SUB>_CMBT_Victory_01_End` (acabar el combat).
  - `SheathedOverride` (guardada només mentre dura el clip): 312 conjurs del bard amb instrument i els
    `*_Bard_Stow`. `UnsheathedOverride`: `1HS_SPL_Weapon_01_Cast`.
  - Els conjurs genèrics (`DFLT_SPL_*`) **no** porten cap d'aquests events i només són al subconjunt per defecte,
    que val per a totes les armes: **es llancen amb l'arma a la mà** (si ja hi era). Si el joc la guardés, els
    conjurs portarien `SheathedOverride` com els del bard. **[I, deduït de les dades]**
  - Caminar en combat: els `LOCO_*_Combat` són de cada subconjunt (amb l'arma). Fora de combat el subconjunt es
    manté (postures `2HS_IDLE_Still_Peace`), però l'arma és a la funda des del `Victory_End` / `Stow`.
  - Caure i morir (`DIE_*`, `STAT_Fallen_*`, `STAT_KO_*`): cap event d'arma, el joc no la mou **[C]**; el que passa
    després és el ragdoll (no l'imitem: l'app l'amaga de la mà).
  - Al catàleg: els subconjunts porten també `cast_short` / `cast_long` (el clip de sempre) perquè l'app no guardi
    l'arma en llançar.
- **On va l'arma enfundada** **[C]**: l'`EquipmentType` diu l'os del personatge (`BoneMainSheathed`, p. ex.
  `Dummy_Sheath_Upper_R`) i el node de l'arma que s'hi posa (`SourceBoneSheathed`, `Dummy_Sheath`). L'arma es penja
  de manera que el seu node `Dummy_Sheath` coincideixi amb l'os: transformació de l'arma respecte a l'os = inversa
  de la del node dins del GR2 de l'arma (`build_weapons.attach`). A dues mans, les versàtils fan el mateix amb
  `SourceBoneVersatileUnsheathed` (`Dummy_Attachment_Versatile` de la llança, 0,53 m cap a la punta des de l'arrel). Desenfundada
  no hi ha `SourceBone`: l'arrel de l'arma (el puny) va a `BoneMainUnsheathed` (`Dummy_R_Hand`; arcs i escuts,
  `Dummy_L_Hand`).
- **Mida de les armes** **[C]**: el GR2 de l'arma ja és en metres i la plantilla d'objecte no porta escala
  (`WPN_HUM_Longsword_A_0` → `BASE_WEAPON_Longswords` → `BASE_WEAPON` → `BASE_LOOT`, cap `Transform.Scale`). L'espasa
  llarga fa 1,52 m de punta a pom (`Dummy_FX_01` a la punta, −1,02 m; pom a +0,36 m), l'espasa a dues mans 1,93 m,
  la daga 0,52 m. L'esquelet HUM_M té la pelvis a 1,06 m: les proporcions són les del joc (les armes de BG3 són
  grans). No es corregeix.
- **Armes de cada criatura** (`build_weapons.py`, `MODEL_EQP`): primer el camp `Equipment` de la plantilla; si no en
  té (els personatges dels nivells porten l'equip a la instància, no a la plantilla), un conjunt de
  `Equipment.txt` de la mateixa criatura o classe (`EQP_Bugbear_MorningStar`, `EQP_Ogre_Greatclub`,
  `EQP_Goblin_Shortbow`, `EQP_CC_<Classe>` = equip inicial de la creació de personatge…). Només s'agafen armes i
  escuts (els conjunts també porten armadura, torxes i llanternes).
- **Mort de criatures grans**: el joc acaba amb ragdoll (`RagdollResourceID`). Un desplaçament d'arrel al final
  no s'arregla amb una constant: es mesura (comprovació «terra»).

## 7. Mida

Escala del model = unitats del GR2 (metres) × `Transform.Scale` de la plantilla (heretada per
`ParentTemplateId`). La mida 5e (Medium, Large…) **no** és una escala de render. **[C/I]**

## 8. Màgies: SpellAnimation i efectes (.lsfx)

Detall a [`3d-bg3-lsfx.md`](3d-bg3-lsfx.md) (`tools/divas3d/build_spells.py`, v6.75). Resum:

- Cada tipus de màgia de l'app té un conjur de `Stats/Generated/Data/Spell_*.txt` (taula `TYPES` de
  `build_spells.py`; quatre sense equivalent directe, justificats a `spells-map.json` `conjurs[].nota`).
- `SpellAnimation` = 9 posicions separades per `;` (prepare, antic, cast, recover, prepare_loop, dash, cancel,
  cast_self, recover_self), cadascuna amb 3 GUID de tipus d'animació (normal, `_LOW`, `_HIGH` segons l'alçada de
  l'objectiu) **[C]**; es resolen a clips amb la cascada del rig com els subconjunts (§6). L'impacte és l'event `Cast`.
- Efectes: camp del conjur (`PrepareEffect`, `CastEffect`, `TargetEffect`, `HitEffect`, `Trajectories`…) →
  MultiEffectInfo (amb ossos) → EffectBank → `.lsfx` (Divine el converteix a LSX) → components (fases amb inici i fi)
  → material → textura (flipbook, sovint d'un sol canal: el color el posa la partícula) **[C]**. Quin component és
  «el principal» d'un efecte el tria el script per puntuació **[I]**: revisar a ull (sacred_flame, shield).
- Al catàleg: `rigs[].conjurs = { <tipus>: { preparar?, llancar, recuperar?, impacte_t? } }` (clips de la llibreria
  del rig, `<tipus>:<fase>` o el slot que ja era el mateix clip) i `vfx = { <tipus>: { preparar?, projectil?, raig?,
  impacte?, aura?, llancar? } }` amb les parts de `3d-bg3-lsfx.md` §5.

## 9. Verificació automàtica

```
node verify/verify_model.mjs <model.glb> --plan WORK/build/plans/<id>.tex.json --anims <rig.glb>
node verify/verify_all.mjs [ids…]          # tots els del catàleg; informe a WORK/evidence/verify/
node --test verify/verify_model.test.mjs    # proves amb models sintètics (no cal el joc)
```

| Comprovació | Error quan… |
|---|---|
| peces | una malla LOD0 del banc de visuals no és al GLB, o el pla treu el cos nu (`nude_body: false`) |
| cobertura | un humanoide no té vèrtexs als dits, avantbraços, braços o peus |
| caixa | l'alçada en repòs s'allunya més d'un 10 % de la unió dels `Bounds` de les peces, o els peus no són a 0 (avís) |
| textures | normals amb mitjanes impossibles, talls d'alfa buits, color pla (avís) |
| parametres | textures del material del joc que no fa servir cap pas (avís) |
| mascara | el cos conserva vèrtexs d'una zona que l'equip declara tapada |
| pesos | pesos que no sumen 1; vèrtexs lligats a ossos que cap clip mou (avís) |
| estirament | l'1 % de les arestes d'una malla s'allarga més de ×3, o alguna de ×20 (avís a partir de ×2). No compten (v6.92): malles amb tall d'alfa (pèl, plomes), llengües, vèrtexs de roba simulada (R del COLOR_0 > 0,1, que l'app simula) ni arestes que s'allarguen menys d'1 cm |
| terra | un clip travessa el terra, o un clip d'estirar-se acaba flotant (no compten el pèl, les plomes ni la roba simulada que freguen el terra) |
| esquelet | el repòs local d'un os del model no és el mateix que a la llibreria d'animacions (> 1° o > 5 mm) |
| bind | repòs de les animacions × IBM no dona la mateixa matriu per a tots els ossos (no la identitat: la quantització hi plega la desquantització) |
| animacions | el catàleg diu una llibreria d'animacions que no existeix |
| bucles | `check_loops.mjs` (salt de la volta per os) |

Els GLB d'`assets3d` estan quantitzats (meshopt): el verificador desfà la quantització abans de mesurar
(v6.48; abans sortien alçades de milions de metres).

### Què hi canvia Blender (mesurat al PC el 2026-12-22, `verify/blender_loss.mjs`)

`node verify/blender_loss.mjs WORK/build/models/<id>` compara les peces de Divine (GLB) amb el `.hi.raw.glb`
que surt de Blender. Resultat amb goblin, hobgoblin i Liriandor **[C]**:

- **Esquelet: Blender no el canvia.** 0 ossos amb un altre repòs (goblin 257, hobgoblin 267 ossos), i esquelet i
  bind coincideixen amb la llibreria d'animacions de Divine. Excepció buscada: les peces d'un altre cos (Liriandor
  porta peces HUM_M sobre ELF_M) es reposen a l'esquelet propi (6 ossos twist, 1–2°), com `NeedsSkeletonRemap`.
  Per tant, dits girats o posses enfonsades **no** vénen de Blender: vénen del clip o de la malla.
- Es conserven NORMAL, TEXCOORD_0/1, COLOR_0 (màscares i simulació), JOINTS/WEIGHTS i el nombre de vèrtexs de
  totes les peces d'equip.
- Es perd TANGENT (three.js la calcula per derivades; diferència petita al relleu) i `EXT_lslib_profile`
  (les dades de LSLib per malla; el pipeline les llegeix de les peces de Divine, no del GLB final).
- El cap i les orelles surten amb un vèrtex per cantonada (3.566 → 20.032): pes de més, no error visual.
- Les malles de simulació (`*_Cloth`), Tearline, Eyelashes, Eyeshadow i Scalp no surten, a propòsit.
- Les peces que van pel camí DAE (ós-mussol) encara no es poden comparar.

`pipeline.py verify <id> ok` no deixa marcar un model com a verificat si l'última verificació automàtica
té errors (`--force` per saltar-ho, deixant-ne el motiu a la nota).
