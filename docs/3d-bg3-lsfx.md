# Màgies de BG3: SpellAnimation i efectes (.lsfx)

Notes de recerca per a `tools/divas3d/build_spells.py` (des. 2026). **[C]** = confirmat a les dades del joc
(fitxers citats); **[I]** = suposició o deducció que no s'ha pogut comprovar del tot. És el §8 de
[`3d-bg3-motor.md`](3d-bg3-motor.md) (v6.75).

Lliurables: `python tools/divas3d/build_spells.py [--no-vfx] [tipus …]` escriu `WORK/sheets/spells-map.json`
(`conjurs`, `rigs`, `vfx`) i les textures/malles a `WORK/assets3d/vfx/`. Re-executable; les conversions es desen a
`WORK/build/spells/` (`fx_index.json`, `projectiles.json`, `png/`, `glb/`): esborrar-les si canvia el joc.

## 1. El conjur (Stats)

- Fitxers `Public/<mòdul>/Stats/Generated/Data/Spell_{Projectile,Target,Shout,Zone,…}.txt`, format
  `new entry` / `using` (herència) / `data "Camp" "Valor"`. **[C]**
- Ordre de càrrega fet servir: `Shared`, `SharedDev`, `Gustav`, `GustavDev`, `GustavX` (els posteriors manen).
  `Honour` és el mode Honor: no es llegeix. **[I]** (l'ordre és el dels mòduls; no s'ha trobat cap entrada que
  canviï de valor entre mòduls en els conjurs triats).
- Camps d'efecte que existeixen (recompte a tots els conjurs): `CastEffect` 1374, `PrepareEffect` 1124,
  `TargetEffect` 665, `Trajectories` 374, `HitEffect` 186, `PositionEffect` 130, `BeamEffect` 53, `PreviewEffect` 5,
  `DisappearEffect` 5, `ImpactEffect` 4, `TargetHitEffect` 3, `SpellEffect` 2, `TargetProjectiles` 2,
  `TargetGroundEffect` 1. **[C]** No hi ha cap `ProjectileEffect`: el projectil ve de `Trajectories`. Els estats
  (`Status_*.txt`) en tenen més: `StatusEffect` 1177, `ApplyEffect` 278, `StatusEffectOnTurn`, `BeamEffect`,
  `EndEffect`. **[C]**
- `SpellAnimationIntentType`: `Aggressive`, `Peaceful`, `Action`, `None` (481 entrades en tenen). **[C]** Ús al
  motor: **[I]** (probablement tria entre el subconjunt de combat i el de pau).

### SpellAnimation

`SpellAnimation` = **9 posicions separades per `;`**, cada una `GUID,GUID,GUID`. **[C]** (4569 de 4577 entrades;
`DualWieldingSpellAnimation` té el mateix format i s'aplica amb dues armes).

| Pos. | Nom al script | Què és (resolt a clips de HUM_M, SPEC_A, IMP, DRAGON_Red) |
|---|---|---|
| 0 | prepare | `…_Prepare` (entrar en preparació) **[C]** |
| 1 | antic | `…_Antic`, anticipació just abans de llançar (criatures; als humanoides sol ser buida) **[C]** |
| 2 | cast | `…_Cast` / `…_Attack`: el llançament **[C]** |
| 3 | recover | `…_Recover` **[C]** |
| 4 | prepare_loop | `…_Loop`: bucle mentre s'apunta **[C]** |
| 5 | dash | `…_Dash` a l'atac amb arma (`Target_MainHandAttack`); a l'espectador repeteix l'`Antic` **[C]** · ús: atac en moviment **[I]** |
| 6 | cancel | `…_Cancel` **[C]** |
| 7 | cast_self | llançar sobre un mateix (`Target_CureWounds` → `DFLT_SPL_Somatic_Self_02_Cast`) **[C]** |
| 8 | recover_self | recuperar-se d'aquest **[C]** |

Els tres GUID de cada posició són **(normal, `_LOW`, `_HIGH`)**: variants segons l'alçada de l'objectiu
(`Target_MainHandAttack` pos. 1 → `BOAR_Rig_DFLT_CMBT_Attack_Melee_RHand_01_Antic_LOW` / `…_HIGH`). **[C]** Gairebé
tots els conjurs només omplen el primer (els alès en repeteixen un tres cops). El script fa servir el primer.

**Resolució a clips** **[C]**: cada GUID és un `MapKey` de tipus d'animació dels `AnimationSubSets` dels
AnimationSets de la cascada (`AnimationWaterfall` + `AnimationSetOverrides` del VisualBank `<RIG>_Base`, sense
els conjunts `CINE`), subconjunt `''` i la seva cadena de `FallBackSubSet`. El primer conjunt que el té guanya →
recurs d'AnimationBank → `SourceFile` (GR2). Els tipus genèrics de conjur estan mapats també a les cascades de les
criatures (l'imp «fa» Mage Armor amb `IMP_Rig_DFLT_SPL_Somatic_Cone_01_Cast`); els conjurs propis de criatura
porten GUID propis (`Shout_Invisibility_Imp`, `Target_*Ray_Spectator`, `Projectile_Fireball_Dragon`).

**Temps d'impacte** **[C]**: `Events` del recurs d'AnimationBank del clip de llançar, l'event `ID = Cast` amb
`TextKeyType = 8` (`HUM_M_Rig_DFLT_SPL_Somatic_Projectile_01_Cast`: `Cast` a 0,7 s de 1,433 s). Altres events del
mateix clip: `VFX_Somatic_01/02` (TextKeyType 0, pista 1: on surten els efectes de la mà) i `React` (15). Quan hi ha
`Antic`, `impacte_t` = durada de l'Antic + temps del `Cast` (el clip `llancar` és `Antic+Cast`).

Al JSON (`rigs.<RIG>.<tipus>`): `preparar` = `Prepare+Loop`, `llancar` (amb `Antic+` davant si n'hi ha),
`impacte_t`, `recuperar`, `llancar_propi` (pos. 7), `bg3` (només si l'entrada no és la genèrica). Noms curts sense
`<RIG>_Rig_`; amb `@<nom sencer>` si el clip és d'un altre esquelet de la cascada (el goblin cau a HUM_M). Per a les
criatures només es desen els tipus amb clip propi (no els que cauen a HUM_M), i les variants d'un conjur només si
el nom de l'entrada diu la criatura (`Projectile_FOR_Ogre_FireBolt` per a OGRE_M).

## 2. Del camp d'efecte al fitxer .lsfx

```
PrepareEffect/CastEffect/TargetEffect/HitEffect/BeamEffect/PositionEffect… = GUID
  → Public/<mòdul>/MultiEffectInfos/<GUID>.lsf                       [C]
      { Name: "Fireball_PrepareEffect", EffectInfo[] = { EffectResourceGuid, TargetBone[]/SourceBone[]
        (Dummy_R_HandFX, Dummy_RootFX…), BindSourceTo/BindTargetTo, Pivot, KeepRotation, KeepScale,
        UseScaleOverride, MainHand/OffHand, DetachSource/Target, Enabled } }
  → EffectBank (Public/<mòdul>/Content/Assets/Effects/**/[PAK]_*/_merged.lsf)               [C]
      { ID, EffectName, Duration, Looping, SourceFile = …/Assets/Effects/Effects_Banks/…/*.lsfx, Dependencies }
Trajectories = GUID de plantilla de projectil (RootTemplates/_merged.lsf, Type "projectile")  [C]
      { TrailFX, BeamFX, ImpactFX (noms d'EffectBank), CastBone, InitialSpeed, ShiftB*_Bezier4, PreviewPathImpactFX }
```

- `banks.sqlite` **no** té els bancs d'efectes (EffectBank 1 fila). El script fa el seu índex de les 240
  `_merged.lsf` de `Content/Assets/Effects` (11 314 efectes, 6 512 materials, 1 761 textures, 2 334 visuals). **[C]**
- Exemple: `Projectile_Fireball` → `PrepareEffect fdbf8e88…` (`Public/Shared/MultiEffectInfos/fdbf8e88-….lsf`) →
  `VFX_Spells_Prepare_Wizard_Projectile_Fireball_Root_01` (a `Dummy_RootFX`) +
  `…_Utility_HandFX_Fire_Overlay_01` (a `Dummy_R_HandFX`) …; `Trajectories f5855e43…` →
  `VFX_Projectile_Spell_FireBall_01` (TrailFX `VFX_Projectiles_Fireball_01`, BeamFX `…_Fireball_Beam_01`,
  ImpactFX `VFX_Projectiles_Fireball_4m_Impact_01`, `InitialSpeed` 45). **[C]**

## 3. Format .lsfx

És un recurs LSF normal: `Divine -a convert-resource -s x.lsfx -d x.lsx` (o `.lsj`) funciona sense opcions. **[C]**
Regions: `Dependencies` (GUID de recursos: sons, materials, visuals, textures) i `Effect`.

```
Effect { Duration, Phases[ Phase{Duration, PlayCount} ], EffectComponents[ EffectComponent{
    ID, Name, Type, StartTime, EndTime, Track, Properties[ Property{AttributeName, FullName, Type, Value | Frames…} ],
    (alguns: Modules / ParentComponent) } ] }
```

- **Fases** **[C]**: p. ex. `Fireball_Root_01` (3 s) = 0,83 s ×1, 0,1 s ×−1, 2,07 s ×1. `PlayCount −1` = fase en
  bucle (introducció / bucle / sortida) **[I]**: casa amb `Looping` de l'EffectBank i amb la preparació que dura
  el que vol el jugador.
- **Components** (comptats a 81 fitxers): `ParticleSystem` 360, `BoundingSphere` 81, `Billboard` 72, `Light` 63,
  `TurbulenceForce` 40, `Model` 30, `OverlayMaterial` 27 (capa sobre la pell del personatge), `GravityForce` 19,
  `CameraShake` 16, `Sound` 15, `RadialForce` 11, `Decal` 9, `PostProcess` 5, `VortexForce` 4, `Ribbon 2.0` 2. **[C]**
  `Track` = fila de l'editor; `StartTime/EndTime` en segons dins de l'efecte. **[C]**
- **Tipus de propietat** (`Type`) **[C]**: 0 bool · 1 int32 · 2 rang enter (`Min`/`Max`) · 3 gradient de color
  (`Frames` de `{Time, Color fvec4}`) · 4 float · 5 rang float · 6 corba float (`Frames`) · 7 text · 8 fvec3 ·
  10 referència (GUID de material/malla/efecte/so; `"<click to select effect>"` = buit). Algunes porten `Input` o
  `Parameter` (enllaç a un paràmetre extern) **[C]**, ús **[I]**.
- **Corbes** **[C]** el format, **[I]** la fórmula: `FrameType 0` = claus lineals `{Time, Value}`; `FrameType 1` =
  trams cúbics `{Time, A, B, C, D}` (D = valor a l'inici del tram; valor ≈ A·t³+B·t²+C·t+D amb t local) **[I]**.
  El `Time` va de 0 a 1 (normalitzat a la vida del component o de la partícula) **[C]** el rang, **[I]** la base.
- **Propietats que fa servir el script** (noms `FullName`, tots **[C]** com a existents):
  - Partícules: `Emitter.Type`, `Emitter.Behavior.Maximum Particle Count`, `…Emit Rate` (corba),
    `…Initial Particle Count` (rang), `Emitter.Behavior.Lifespan` (corba), `…Initial Velocity`, formes
    `Emitter.Sphere/Cylinder/Cone/Box/Fixed Line/Fixed Circle/Mesh.*`, `Particle.Appearance.Uniform Scale`
    (corba, mida), `Scale Modifier X/Y/Z`, `Particle.Appearance.Color` (gradient), `…Alpha`, `…Brightness`,
    `Particle.Appearance.Material GUID`, `Particle.Appearance.Mesh GUID` (partícules de malla),
    `Particle.Appearance.Render Options - Flipbook.{Horizontal Image Count, Vertical Image Count, Frame Rate,
    Use Image Controller, Image Controller, Use Random Start Frame, Initial Frame, Frame Range}`,
    `System.Appearance.{Uniform Scale, Color, Brightness}`, `Coordinate Space`, `Warm Up Time`.
  - Billboard: `Appearance.Size` (corba), `Appearance.Uniform Scale`, `Appearance.Color`, `Appearance.Alpha`,
    `Appearance.Material GUID`, `Appearance.Facing`, `Offset`.
  - Model: `Model Appearance.Mesh GUID` (VisualBank), `Model Appearance.{Color, Alpha, Brightness}`; el material el
    diu el VisualBank (`Objects[].MaterialID`), no el component. **[C]**
  - Light: `Appearance.{Intensity, Radius, Color}`, `Behavior.Position`. **[C]**
- **Flipbook**: el nombre d'imatges és al component (`Horizontal/Vertical Image Count`) i, a vegades, al material
  (`Texture_Flipbook_UVCount`, `Texture_Flipbook_Framerate`). **[C]** Si `Use Image Controller`, la imatge la mana la
  vida de la partícula (0→1) i el script posa `fps = cols×rows / Lifespan` **[I]**.

## 4. Materials i textures d'efecte

- MaterialBank d'efectes (`Content/Assets/Effects/Materials/[PAK]_*`), `SourceFile` = material font
  (`Public/Shared/Assets/Materials/Effects/Billboard/VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_01.lsf`). El nom
  del material font diu la mescla: `AlphaBlend` / `Additive`, `Unlit`, `Emissive`, `TwoSided`, `GradientMap`,
  `SubUV_FrameBlending`, `PolarUV`, `UVDistortion`, `VAT`… **[C]** els noms; **[I]** que el nom equivalgui al
  blend state (no s'ha llegit el shader). El script posa `additiu` = el nom conté `Additive`.
- Paràmetres de textura: `Texture`/`MainTexture` (la imatge), `MaskTexture`, `DistortionTexture`, `ColorRamp`
  (`VFX_BC6H_GM_Color_Blackbody_05`: rampa de color dels materials `GradientMap`). **[C]** Amb rampa, la partícula és
  blanca i el color surt de la rampa indexada per la luminància de la textura **[I]**: el script exporta la rampa
  (`rampa`) i posa com a `color` la mitjana de la meitat clara. Una rampa amb `Enabled = false` és la per defecte
  (grisa) i no es fa servir. Les rampes es reconeixen pel paràmetre (`ColorRamp`, `GradientMap_Texture`) o pel nom
  del fitxer (`VFX_BC6H_GM_Color_*`); `FresnelScroll_RampCurve` **no** és una rampa de color (és una corba en BC4).
- **OverlayMaterial** **[C]**: component que posa un material sobre la malla del personatge (paràmetre
  `Material GUID`; `Debug Mesh.Mesh GUID` és només per a l'editor **[I]**). És com es veuen els estats:
  `VFX_Status_MageArmor_01`, `VFX_Status_Invisible_Overlay_01`, `VFX_Status_Buff_ChestFX_01` (SHIELD). Materials
  `VFX_OverlayMaterial_*_Fresnel*_Preskinned_*`: un vel de Fresnel amb rampa. Al JSON la Part porta `"capa": true`.
- Un `EffectInfo` del MultiEffectInfo pot tenir `Enabled = false` (tots els de `SHIELD_StatusEffect` i
  `MAGE_ARMOR`). El script els fa servir només si no n'hi ha cap d'actiu, i ho avisa a `font`. **[C]** la marca,
  **[I]** què fa el joc (potser els activa un altre sistema, o no es veuen).
- Moltes textures són **BC4 (un canal)**, p. ex. `Generated/Public/Shared/Assets/Effects/Textures/VFX_BC4_Glow_Circle_01.DDS`:
  són intensitat/alfa i el color el posa la partícula. **[C]** El script les desa blanques amb aquest canal a l'alfa.
- Malles d'efecte: VisualBank `…/Assets/Effects/Models/{Static,VAT}/…GR2`; es converteixen a GLB amb
  `Divine -a convert-model`. Les `VAT` (Vertex Animation Texture) s'animen al shader amb una textura de posicions
  que no s'exporta: el GLB només dona la forma de repòs. **[C]** el camí, **[I]** el funcionament.

## 5. Com tria el script cada fase (`vfx.<tipus>`)

Tot **[I]** (és criteri del pipeline, no del joc):
- `preparar` ← `PrepareEffect`; `projectil` ← `TrailFX` de la plantilla de `Trajectories`; `raig` ← `BeamEffect` o
  `BeamFX`; `impacte` ← `ImpactFX`, `HitEffect`, `TargetEffect`, `PositionEffect` (el primer que hi hagi); `aura` ←
  el següent; `CastEffect` és `impacte`/`aura` als `Zone_*`/`Shout_*` (el con, l'ona) i `llancar` (flaix de la mà)
  als altres.
- `aura` ← sobretot el `StatusEffect` de l'estat que aplica el conjur (`ApplyStatus(SHIELD,100,1)` →
  `Stats/Generated/Data/Status_BOOST.txt` `SHIELD` → `StatusEffect` = MultiEffectInfo) **[C]** la cadena. És
  l'únic efecte visual de `Shout_Shield_Wizard` (el conjur no té cap camp d'efecte). Als conjurs de dany l'estat
  (p. ex. `BURNING`) només omple l'aura si no n'hi havia.
- De tots els efectes del camp, el component visual (`ParticleSystem`, `Billboard`, `Ribbon`, `Model`, `Decal`) amb
  textura que puntua més: durada × √mida × partícules × (flipbook ×1,5) × lluminositat del color; es penalitzen
  els fons foscos (`…PrepareBackground`), les capes de pell/ulls (`Overlay`, `EyeFX`) i les partícules de malla.
- Valors: `mida` = màxim de la corba `Uniform Scale` (× `System.Appearance.Uniform Scale`) o `Appearance.Size` ×
  `Uniform Scale` al billboard (l'app la llegeix en metres; les parts amb `malla` i les capes no en porten, perquè
  allà l'escala és de la malla); `color` = el color més lluminós del gradient; `durada` = `EndTime − StartTime` del
  component; `particules` = `Maximum Particle Count`. El camp `font` de cada Part diu fitxer, component, material,
  textura i les suposicions.

Un efecte de BG3 són molts components alhora (llum, so, fons, espurnes, malla, decal…): una Part n'és el principal,
no l'efecte sencer.

## 6. Peces: totes les partícules d'una fase (v6.89)

La comparativa amb el joc (`docs/3d/magies-comparativa/`, v6.88) va mostrar que una sola Part per fase no s'assembla
a res: 45 de 122 parts eren textures de soroll (pintades com un quadrat), 8 graelles de fotogrames sense partir, 20
rampes de color sense aplicar, i un efecte del joc són de 10 a 40 components. Ara cada fase porta també `peces`:

- `effect_pieces` (build_spells.py) agafa de **tots** els efectes del camp els `ParticleSystem` i `Billboard` amb
  imatge, fins a 8 per puntuació (`score`). Es salten les capes de pell i ulls (`Overlay`, `EyeFX`), les partícules
  de malla i les textures que no són imatge (`NO_IMATGE`: `Tileable`, `Noise`, `Caustic`, `Cells`, `Gaussian`,
  `Anisotropic`, `Distortion`, `_VAT_`…) **[I]**: al joc deformen o retallen una altra textura.
- Graella: les propietats `Flipbook.Horizontal/Vertical Image Count`, si no el `Texture_Flipbook_UVCount` del
  material, si no el nom de la textura (`_06x06_`). **[C]** els tres llocs.
- Corbes: `curve_at` avalua les cúbiques (FrameType 1) així: cada clau tanca un tram que comença a la clau anterior
  (o a 0); valor = A·dt³ + B·dt² + C·dt + D, amb D el valor a l'inici del tram i dt en unitats de t. **[C]**
  comprovat amb dades: cada tram acaba exactament al D de la clau següent (p. ex. `Emit Rate` de la bola de foc).
  Es desen com a 9 mostres `[[t, v]]` (o un número si és constant).
- Camps de cada peça (tipus `CatalogFxPiece` a `catalog.ts`): `tipus` (`particules`/`billboard`), `tex`, `cols`,
  `rows`, `fps`, `perVida` (Image Controller), `inicaleatori`, `rampa`, `additiu`, `t0`/`t1` (component), `os`
  (`mà`/`arrel`, dels ossos del MultiEffectInfo), `mida`/`alfa`/`color` (vida de la partícula), `midaSistema`/
  `colorSistema` (vida del component), `brillantor`, `vida`, `max`, `inicial`, `ritme` (partícules/s), `vel`,
  `angle`, `eix`, `forma`, `alineat`, `rot`, `rotVel`, `infinit`, `despl`.
- `forma` **[I]**: el número d'`Emitter.Type` no està documentat; com que l'editor posa 2,0 per defecte a totes les
  formes, es tria la que té valors propis (con si n'hi ha cap camp, després esfera, cilindre, caixa; si no, punt).
  El número del joc es desa a `forma.joc` per poder-ho comprovar.
- L'app (`src/lib/three/gameFx.ts`) simula les partícules a la CPU i les pinta amb un sol `InstancedBufferGeometry`
  per peça (quadrats de cara a la càmera o alineats amb la velocitat). Amb `rampa`, el color surt de la rampa
  indexada per la intensitat de la textura i l'alfa és aquesta intensitat **[I]** (GradientMap).
- `vfx.ts`: si la fase té `peces`, es pinten elles en lloc de la Part sola (preparar a la mà i als peus, flaix de
  llançar, estela del projectil, partícules al llarg del raig, esclat de l'impacte, aura).
- v6.91, després de les captures amb les peces (`docs/3d/magies-comparativa/app2/`): les textures sense alfa (BC5
  `…_MSK_…`) es pinten amb el vermell com a opacitat (`markOpaque` + `uMask`) **[I]**; les partícules de més de
  `BIG_M` (1,5 m) s'apaguen en proporció i els billboards es limiten a 3 m **[I]**: al joc no tapen la pantalla
  (els aguanta l'escena, la càmera i el bloom), aquí sí. Els rajos de textura, com a molt 15 cm d'amplada.
- Pendent: malles dels rajos i cons (`Model`), `Ribbon`, `Decal`, forces (gravetat, turbulència) i capes de pell;
  treure les resplendors de fons (`…PrepareBackground`) de les peces al pipeline.

## 7. Motor d'efectes del joc a l'app (`src/lib/three/bg3fx/`, v6.95)

Les peces de la §6 eren imitacions (una textura per peça, simulació pròpia). La v6.95 reprodueix els efectes **tal
com els guarda el joc**: tots els components dels `.lsfx`, amb els materials del joc i els seus shaders traduïts a
GLSL. Llegenda: **[V]** llegit al shader compilat (`.bshd` → asm DX11) o a les dades; **[I]** suposició nostra.

- **Exportador** `tools/divas3d/export_fx.py` (WORK de proves; no toca el catàleg real): per a cada màgia, els rols
  (`preparar`, `llancar`, `projectil`, `raig`, `impacte`, `aura`) com `roles()` a la §5, amb tots els efectes i
  components → `fx/spells.json`, `fx/effects/<efecte>.json`, `fx/materials.json` (paràmetres del material de l'efecte
  sobre els del material font; els no `Enabled` prenen el valor del font **[V]**), `fx/tex/` i `fx/mesh/` (GR2 → DAE →
  GLB amb `dae_glb.py`, UV 0-3 i color de vèrtex). Les reaccions (Shield) fan servir `VFX_Status_Passive_<prototip
  d'interrupció>_01` **[V nom]**.
  - Textures: BC4 es llegeix com (R,0,0,1) i BC5 com (R,G,0,1) a la GPU **[V format]**; texconv les escampava a gris,
    `bc4_rg_fix` ho desfà. Les VAT (`_VAT_`, posicions de 10 bits) es desen com a `.hdr` en coma flotant.
  - Corbes: 2 corbes = mín/màx per partícula, 3 = xyz, 4 = xyzw (Dynamic Value → `vDyn`) **[V]**; cúbiques com a la §6.
- **Reproductor** `player.ts`: emissors (Box 0, Sphere 1, Cylinder 2, Point 3, línies 4-5, cercle 6, malla 7, con 8
  **[V estadística de 11.412 efectes, `docs/3d/bg3fx/motor_lsfx.md`]**), forces només de la mateixa pista **[V]**, espai
  local amb `Coordinate Space 1` **[V]**, rajos cap a −Z local amb la distància real **[V]**, malles amb l'eix de
  referència −Z **[V]**, Render Style 0/1/2/3 (càmera, eix, vertical, pla) **[I fort]**, flipbook calculat a la CPU
  **[V]**, capes sobre el personatge (`OverlayMaterial`: es torna a pintar la malla amb skinning) **[V]**, cintes
  (`Ribbon 2.0`: un punt cada `Emit Distance` m, vida per punt, ample, color al llarg de la vida) **[V]**, decals
  (es pinten al terra) **[I]**.
- **Materials** `material.ts` + `materials/*.ts`: unes 90 famílies de shader del joc traduïdes (partícules, malles, VAT,
  capes, decals, cintes); informes amb les línies de l'asm a `docs/3d/bg3fx/*.md`. `pow` com fxc:
  `exp2(log2(max(|x|,1e-4))·e)` **[V asm]**. Una família sense traduir cau a un material genèric (es nota).
  Omès o aproximat **[I]**: il·luminació PBR del motor (llum fixa), boira, refracció i color d'escena, profunditat
  (les partícules toves només contra el terra), tonemapping (ACES per fragment, sense passada HDR), bloom.
  L'additiu no suma alfa al framebuffer (amb el llenç transparent faria quadres negres).
- **Màgia sencera** `spell.ts` (`playGameSpell`, cridat des de `vfx.gameSpell` i `Scene3D.attackFx`): projectils
  amb `InitialSpeed`/`Acceleration` de la plantilla **[V]**, salves (Magic Missile) amb desplaçament lateral **[I]**,
  impacte quan arriba, cada efecte al seu os (`Dummy_*`) **[V MultiEffectInfo]**.
- **Proves**: `/dev/models3d?magia=<tipus>&view=magia&diana=<model>` (diana per als impactes) i `rec=1` (rellotge pas
  a pas per gravar vídeos: `capture_fx.mjs`, §7.6). Vídeos i estat de cada màgia: `D:\DIVAS\magies-out\export\` (fora del
  repositori).

- **Primera vegada (v6.96)**: els fitxers d'una màgia (efectes, malles i textures) es demanen quan pot sortir d'aquí a no res:
  la que el DM apunta (`SpellPreview.spellType`, també a la pantalla de jugador) o la que té sota el ratolí al menú d'un token
  (`soon3D`, per a les personals, que surten a l'instant) → `FrameInput.soon` → `preloadGameSpell`, que no diu que és a punt fins
  que han arribat totes les textures (8 s com a molt). Si es llança abans, `Scene3D.attackFx` comença el gest i els efectes s'hi
  afegeixen quan arriben. Les formes de la §6 només surten si el WORK no té els fitxers del joc. Fins a la v6.95, el primer
  llançament de cada màgia després d'obrir la pàgina es feia sencer amb les formes antigues.

### 7.1 Correccions del motor (v6.95, ronda de comparació amb els vídeos del joc)

- **Tonemapping sobre el color × alfa.** El joc barreja els efectes en HDR i comprimeix la imatge sencera. L'app
  comprimia cada fragment *abans* de barrejar-lo: un cian ×88 (raig de Ray of Frost, cúpules, flames) quedava blanc i
  les vores toves, blanc × alfa = gris. Ara `tone()` (material.ts) comprimeix `rgb × alfa` i la mescla és
  (One, 1−SrcAlpha) per a AlphaBlend i (One, One) per a l'additiu. Resultat: raig cian saturat amb el nucli blanc,
  flames taronges en lloc de «parets blanques», esclats de Magic Missile vermells. [I fort]. La mescla de cada família
  coincideix amb el `BlendStateID` del material font (0 = AlphaBlend en 64 de 64, 1 = additiu en 3 de 3) [V .lsf]; el
  shader del joc no premultiplica el color [V asm `..._TwoSided_Default_01` PS], així que AlphaBlend **no** és
  premultiplicat.
- **Cada fase al seu lloc (spell.ts).** Les fases amb camp `TargetEffect`, `StatusEffect` i `HitEffect` van als ossos
  del **destí** (Root/peus = posició del personatge destí, cap/ulls = +1,6 m, la resta = el pit) i les `PositionEffect`
  al **terra** del punt de destí. Abans l'estat (p. ex. `VFX_Status_HoldPerson_01`, cercle i cadenes) sortia sota qui
  llança, i els núvols/greix a l'alçada del pit. L'estat del destí comença quan hi arriba la màgia. [V camp; I posició
  dels ossos del destí]. El núvol persistent de Stinking Cloud i el toll de Grease no són als camps d'efecte de la
  màgia: són la **superfície** que crea (`SurfaceType`), que encara no s'exporta.
- **Decals plans a terra.** El decal es projecta per `Appearance.Axis` (0 −1 0 en 2.730 de 2.881 decals del joc
  [V]): del marc de l'efecte només se'n pren el gir horitzontal. Abans heretava la inclinació mà → destí i el decal de
  20 m de Fireball (`Base_Burning`) quedava mig sota terra: el terra el tallava amb una vora recta (la «taca cremada
  quadrada»). Ara és el cercle de la màscara del shader (`MaskRadius` × √3 ≈ 5 m de radi). Vista de proves des de dalt:
  `/dev/models3d?...&view=magiadalt`.
- **Capes que substitueixen** (`Overlay Type` 1). Els 245 casos del joc són desaparicions (Invisible, Disintegrate,
  Death_Chasm, Wardrobe, TurnIntoBat, ShadowWalk): la capa **substitueix** el material del personatge; 0 (2.890) = capa a
  sobre, 2 (28) = armes i objectes [I fort, pels noms]. `Overlay` posa el material de l'efecte a la malla mateixa i
  torna l'original en acabar. Vanish: el personatge queda translúcid amb el contorn de Fresnel, com al joc. Pendent: la
  part baixa de la túnica (malla de roba) surt massa opaca.
- **Exposició: el conveni del joc.** El buffer HDR del joc està **pre-exposat**: `PPExposure` (histograma en EV =
  log2(lum)+3) desa E = 1/(1,2·2^EV) a un buffer estructurat. Els PS il·luminats (`..._Lit_AlphaErosion`,
  `..._DefaultLit_Luminance`) i el cel (`PPEmissiveSkydome`) multipliquen la llum per E (`t26[0]`); `PPReExpose`
  i `PPCalculateEV` ho confirmen. L'**emissiu s'escriu sense E** (cap PS Unlit/Emissive llegeix `t26` per al color)
  [V asm]. Llums de l'atmosfera en unitats físiques (sol 90.000, cel 8.000) [V `[PAK]_Atmospheres`]. Tonemapper:
  ACES RRT+ODT (`PPComputeDisplayLUT_ACESv1`, LUT en log2 de 2^-9,72 a 2^7,8; compressió de gamma ACES 1.3 a
  `PPToneMap_ApplyLUT_v21`), més una LUT de gradació (Oklab, paràmetres desconeguts) [V]. A l'app: `tone()` fa servir
  l'ajust de Hill de l'ACES i **codifica a sRGB** (abans s'escrivia el valor lineal al framebuffer sRGB). L'escala
  de l'emissiu és `FX_TONE` = 0,1 [I, calibrat amb els vídeos: a 1, que seria el valor «literal», els impactes es
  queden blancs]. La llum dels materials il·luminats (`materials/light.ts`, `FX_LIGHT`, compartida per capes2,
  particules, malles, malles2, malles3 i capes) es divideix per `FX_TONE`, perquè el que surt il·luminat no en
  depengui, com passa al joc. Proves: `?fxexp=<k>&fxcurve=0|1|2` (0 Narkowicz ×k lineal, 1 Hill lineal, 2 Hill + sRGB).
  Pendent: el blanc que queda és la suma de moltes capes, cadascuna comprimida per separat (caldria una passada HDR),
  i un resplendor de 6-9 m amb brillantor 100 (`Glow_Circle_Thorn_02`, `SunDog_`) a l'impacte de Ray of Frost.
- **Ronda 2 A — dades, temps, lloc i superfícies** (export_fx.py, build_spells.mei/rig_keys, tex_index.py, spell.ts).
  `spells.json` porta cada EffectInfo sencer (`ossos` = TargetBone, `font` = SourceBone, `clau` = StartTextKey, pivot,
  marques, etiquetes, slots), una fase per camp de l'Stats (preparar, llancar, raig, projectil, impacte, cop, diana,
  posicio, estat, superficie), `stats` (CastTextEvent, CastTargetHitDelay…) i `claus` (claus de text dels clips de cada
  esquelet: VFX_Prepare_01, VFX_Somatic_01/02/03, Cast). Condicions per a un humà normal [V dades, I la regla]:
  cauen les torxes de BURNING (TargetTag TORCH*), l'Automaton d'eye_ray (CONSTRUCT), el Bladesinger de grease
  (WIZARD_BLADESINGING); els 8 VFX_Status_MageArmor són Enabled=false i van per classe (WIZARD, SORCERER… WARLOCK).
  spell.ts: cada efecte a la seva clau, a l'os Dummy_* real (els GLB els porten animats), −Z local = endavant de
  l'entitat (o de l'os amb KeepRotation, o origen→destí amb UseOrientDirection) [V Thunderwave/BurningHands a z −3],
  un sol raig de l'os d'origen al de destí (charm_person, eye_ray), TargetEffect mai sense diana, «Distance To Target»
  només amb destí. Textures: tex_index.py indexa tots els TextureBank (Engine_Black, Engine_Default_White, roques,
  lianes): 0 textures nul·les a les 36. Superfícies (CreateSurface → plantilla `surface` de RootTemplates): efecte
  sintètic `SURFACE_<nom>` amb un disc del radi amb el DecalMaterial i les InstanceVisual en graella [I la graella]. `GridSize` es compta en caselles de 0,5 m (`SURFACE_TILE`,
  v7.29) i no en metres [I hipòtesi: les dades no ho decideixen; amb metres la boira del núvol pudent eren 21 quads i al
  joc és espessa]: núvol 21 → 83 instàncies, vinyes 8 → 42.
  Ampliació: cada component porta `emissor` (GLB de `Emitter.Mesh.Mesh Proxy GUID`, del MeshProxyBank de [PAK]_Proxy;
  la de Ray of Frost, `VFX_Proxy_Line_01`, no té triangles i Divine no la converteix → null) i `adjunt` (efecte de
  `Particle.Appearance.Attached Fx`, exportat també: runa de Fireball, SubEmit de Fire Bolt, bola de Grease, Guiding
  Bolt, Acid Splash). Magic Missile: corba de la plantilla, desviació fins a `PathRadius` m amb el màxim a la fracció
  `PathShift` del camí, dards en ventall al voltant de l'eix i orientats per la tangent [I la lectura dels camps].
- **Motor (player.ts, ronda 2 B).** Forces amb els noms reals de les dades i de bg3se: Vortex (`Rotation Axis`, `Spin
  Velocity` voltes/s, gira la posició), Spin (`Spin Axis`, gira la velocitat), Drag (`Damping` X/Y/Z, exp(−d·dt) per
  eix), Radial amb `Lock Distance Applied` (òrbita) i `Influence Radius Applied`; Deflector amb el `Physical Material`.
  Malles: `Axis Scale`, `Initial Rotation`, `Rotation` i `Rotation / Life` amb les tres corbes (abans només la X,
  aplicada a Y); `Keyframed Offset` (l'ona de Thunderwave avança de +2,5 a −3,25 m arran de terra); `Snap To Ground`.
  Emissors: `Use Normals`/`Flip Normals`, `Cone.Fill` (closca), `Spawn Direction` 2, `Box Dimensions` X/Y/Z, `Emit
  Velocity Axis Rotation`, `Inherit Velocity`, `Emit Stutter` [I], malla d'emissor (`c.emissor`, cal a l'exportador).
  `Scale By Particle/Effect Distance` = distància a la càmera [I fort]; `Local Origin` X/Z (i XYZ de les malles);
  `Pivot Rotation`; billboards `Facing` 1; efectes enganxats (`c.adjunt`) i de mort (`c.mort`). Llums: fons de 8,
  intensitat = Intensity × 1000 (plantilla) × 2/90.000 (sol app / sol joc): **error**, 600–1.000 cops massa fluixes; la
  bona és a §7.2. PostProcess: `fxPostProcess(scene)` → {darken, radialBlur, grading,
  chromatic} per al renderitzador. `orient` (quaternió de l'os) mana sobre `forward`. Test B8:
  `src/lib/__tests__/bg3fxProps.test.ts` (propietats no per defecte llegides o justificades).
- **Passada HDR única i superfícies (agent C, ronda 2).** `materials/hdr.ts` (`FxHdr`): els materials d'efecte (capa 29)
  es pinten en lineal HDR a un objectiu propi (rgb premultiplicat, alfa = transmitància) amb la profunditat de l'escena
  (personatges inclosos): prova de profunditat i partícules toves al shader amb la `DepthDifferenceBlendDistance`/`EXP`
  de cada material (asm Billboard_TwoSided PS l.92-97 [V]); composició escena × T + fx, postprocés dels components
  (`fxPostProcess`: darken, radial blur, grading, cromàtica) i un sol ACES + sRGB. Demo: `outputBufferType` HalfFloat +
  `setEffects`; Scene3D: objectiu propi només si hi ha efectes. Exposició única `FX_TONE` = 1,4 (**després 0,6, §7.2**), calibrada així: mitjana
  logarítmica de l'escena de prova (`__m3dLum`, 0,23) contra la del joc pre-exposat (1/(1,2·2^EV100), ≈ 0,104) i
  escombrat 0,4–2,2 de la signatura de la taula E (`firma.py`, % de píxels cremats) als 6 vídeos: 1,4 deixa fireball,
  hold i burning_hands a ±30 %; ray_of_frost/lightning/cure cremen més a qualsevol exposició (altres causes). El Fresnel
  de les capes (lightning/hold) és fidel a l'asm (exponent = Fresnel_Power × Dyn.x, pow(·,0) = 1 → cos sencer): el blanc
  venia del tonemapping per fragment. Famílies noves: Vine_01, Splash_01 (`malles4.ts`) i les superfícies
  (`surfaces.ts`: Grease, Stinking Cloud Dual_Flowmap, lianes Base_GM, àcid Fluid_Bubbles, partícules VAT FakeParticles
  encarades a la càmera, fulles i arrels de les lianes) amb la màscara = COLOR_0.a del disc [I]; les superfícies no fan
  partícules toves (`noSoft`). «Apply Lighting» de les malles no s'usa: 18 dels 21 són Procedural_Sparks Unlit (l'asm no
  llegeix llum) i els 3 DefaultLit ja s'il·luminen. Demo: terra gris il·luminat, càmera com als vídeos, 1 s de
  preparació (`?prep=`).
- v6.96 (agent 4) **Invocacions** (mage_hand): `export_fx.summon` llegeix `Summon(plantilla, torns…)` de SpellProperties
  (amb la condició IF(HasPassive) com conditions()), resol plantilla → CharacterVisual → VisualBank (resolve.plan), posa
  la malla amb pell amb el primer fotograma del clip IDLE_Still del seu esquelet (`posed_mesh`: pell lineal, Divine amb
  conform) → `fx/summon/<visual>.glb`, i fa l'efecte sintètic `SUMMON_<visual>` (Model amb el material del VisualBank;
  ossos Dummy_* a la pose). Els efectes del clip UTIL_Spawn (esdeveniments TextKeyType 2: capa a Dummy_BodyFX i
  Spawn_01) van a la fase nova `invocacio` (la v6.95 la carrega i no la pinta). `spell.ts playSummon`: al terra del destí
  (enrere cap a qui llança si hi ha criatura [I]), capes sobre una còpia invisible de la malla; mentre dura una capa
  Overlay Type 1 la criatura no es pinta amb el seu material. **[V]** dades; pendent: família del material MageHand.
- v6.96 (agent 2) **Use Random Orientation ≠ Use Random Yaw** (`player.ts randQuat`): són dos camps (bg3se
  `AspkParticleRenderStyle1.Flags`). Yaw = gir a l'atzar al voltant de l'eix (com abans); Orientation = orientació
  sencera a l'atzar (uniforme, fixa en néixer) a les malles de partícula i als quadres d'estil 1 sense velocitat que
  mani. Abans les malles només llegien el Yaw: les dues anelles de Cure Wounds (Curve_Trail_Spell_020, eix Z aixafat
  0,2) sortien les dues de cantell al costat de la diana; ara a inclinacions diferents com al vídeo. Mateix camp a les
  roques de Thunderwave, fulles d'Entangle, vidres de Mage Armor i els rajos de Sleep/Hold [I fort].
- v6.96 (agent 2) **`release` al rellotge de qui crida** (`player.ts effTime`): spell.ts passa `release` (prepEnd,
  castEnd) al mateix rellotge que `delay`, però el reproductor el comparava amb el temps des que comença l'efecte. Un
  efecte engegat a la clau VFX_Prepare_01 (0,63 s) es deixava anar 0,63 s tard; els de llançar a Cast, 0,7 s tard. Ara
  `rel = release − delay` [V codi]. Thunderwave: la pols i la runa de preparar paren en acabar la preparació.
- v6.96 (agent 3) **Fase de la llum d'entorn en unitats de l'app** (`surfaces.ts fxEnvLight`, 7fef5bd): Dual_Flowmap i
  FakeParticles fan ambient + sol·fase HG; amb sol_app = E_sol/π, E·fase isòtropa = sol_app/4 (abans 1/4π, π vegades
  massa fosc) [V unitats]. El núvol pudent continua massa fosc: g de la fase i la boira volumètrica del joc desconegudes.
- v6.96 (agent 3) **Capa `AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01`** (`capes2.ts`, 13cff5d): era
  sense traduir i Hold Person queia a la capa genèrica (personatge blanc i opac). Traduïda de ST_FOR_1_ps: textura a UV de
  pantalla centrada a l'objecte, erosió × rampa d'alçada, contorn de Fresnel, GradientMap^Power × Emissive_Intensity [V];
  paral·laxi amb la profunditat d'escena i normal map omesos [I].
- v6.96 (agent 2) **Emissor Cylinder de l'origen cap a +Up Axis** (`player.ts spawn`): la posició al llarg de l'eix va
  de 0 a Height (abans centrada, −h/2..h/2). Als rajos (Height 1 o 0,8 × «Distance To Target», Up 0 0 −1) les
  espurnes i les boles del llamp i del raig de gebre quedaven mig darrere de qui llança; ara van de la mà al destí,
  com diu la BoundingBox dels rajos (centre 0 0 −6, mida 10) [I fort]. Mage Armor (columnes a l'arrel) gairebé igual.
  Captures: magies-cache/a2/rof_cmp.png, light_desp.png.
- v6.96 (agent 2) **Pas de simulació a les fases en bucle** (`player.ts update`): el pas era T − T_anterior, que val 0 a
  cada volta del bucle (T torna enrere). En un bucle de 0,1 s (projectils: Magic Missile, preparacions) les partícules
  envellien i naixien un terç menys. Ara el pas és el del rellotge (i en deixar anar el bucle, el salt de T no fa un
  pas llarg) [V codi].
- v6.96 (agent 2) **Cinta sense material no es pinta** (`player.ts Ribbon`): mateixa regla que la resta de components
  (les dues Ribbon 2.0 de la preparació d'Eldritch Blast tenen un Material GUID que no és a cap banc → `mat_absent`;
  abans sortien negres amb el material genèric). Captura magies-cache/a2/mb_ribbon.png.
- v6.96 (agent 4) **magic_beam, formes negres** (+0,4 s, a la mà): són les dues «Ribbon 2.0» de la preparació d'Eldritch
  Blast; el seu `Material GUID` (15e3a43a…) no és a cap banc del joc (només a les Dependencies), l'exportador el treia
  sense dir res i el reproductor les pintava amb el material genèric i Color.Brightness 0 → negre. Ara el component porta
  `mat_absent`; cal que el reproductor no pinti cintes sense material (petició a agent 2). **[V]** dades.
  **eye_ray, pla lila**: les dues cúpules Dome_Concave_Control_Aoe (#13, #14) del raig, a l'os d'origen (Dummy_CastFX);
  amb un humà és la mà, al costat del cos (a l'espectador, l'ull, davant), i el radial blur de l'impacte les escampa.
  Dades correctes; la demo ha de fer servir l'espectador (petició a agent 1). **Mòduls** del .lsfx: ara s'exporta quina
  propietat controla el motor (`moduls[].props`). Test B8: camps de les entrades, marques i camps dels components.
- v6.96 (agent 4) **Estats del Summon**: `Summon(plantilla, torns, …, StackId, ESTAT…)` posa els estats a la criatura
  invocada; l'exportador els afegeix a la fase `invocacio` (`invocacio: 'estat'`, als ossos de la criatura, tota la vida).
  `spell_status` ja no llegeix els camps `Tooltip*` (només text del consell): Il·lusió menor posava MINOR_ILLUSION
  (el vel fosc) al bandit en lloc de al gat il·lusori. **[V]** Spell_Target.txt.

### 7.2 Color, llums i escena: el que feia que sortissin blanques (v6.98, ronda 3)
Mesurat sobre els 15 vídeos propis de bg3.wiki, fotograma a fotograma contra els de l'app (mateix índex), passant els
píxels a l'entrada del tonemapping (invers sRGB + invers ACES de Hill). [V] = mesurat o llegit a l'asm; [I] = suposat.

1. **Color dels components** (`curves.ts`): n'hi ha de dues menes.
   - **Light i PostProcess** [V]: són de pantalla; el joc interpola el gradient i després el passa a lineal, x^2,2, només rgb
     (`grad()`). Les llums de fireball, burning_hands i cloud i el «Darken» de ray_of_frost només quadren així.
   - **Tot el que es pinta amb un material** (ParticleSystem, Billboard, Model, Decal, Ribbon, Overlay): van tal com són al
     fitxer (`gradRaw()`). [V] ParticleSystem (v7.66), a cure_wounds: G/B 0,55–0,60 al vídeo i 0,54–0,57 aquí. [V] Billboard
     (v7.67): el resplendor (0,353 0,455 1) de vanish fa G/B 0,43–0,50 i R/B 0,40 al vídeo (amb x^2,2 seria 0,18), i el
     #3c205a de cure_wounds, 0,25–0,31 (amb x^2,2, 0,10). [I] la resta, perquè hi arriben pel mateix camí. Fins a la v7.66 els
     Billboard anaven en lineal i els resplendors de colors sortien massa foscos i blaus.
   Els vectors dels materials no es toquen: els shaders ja els reben tal com són [V asm].
2. **L'emissiu és el que entra a l'ACES** [V]: `FX_TONE` = 0,6 (three divideix per 0,6), no 1,4. L'escena de proves s'ha
   d'exposar com la del joc de dia (`__m3dLum().logMean` ≈ 0,104: llums i fons × 0,452 a `view=magia*`).
3. **Llums dels efectes** (component Light) [V mesurat a fire_bolt, ray_of_frost, cure_wounds i lightning]: una paret
   blanca encarada a la llum, a 1 m, torna J = 4,5 (lineal de three) per unitat d'`Appearance.Intensity` amb la plantilla
   normal (`VFX_PointLight_Template_FXLight_01`, Intensity 1000, Radius 1); Lambert, 1/d² × (1 − (d/R)⁴)². No depèn de
   l'exposició de l'escena [I fort: `PreExpose` de la plantilla]: de dia es veuen igual que de nit. Fireball (impacte) surt
   5–6 cops més fort per unitat: té una altra plantilla. `export_fx.py --llums` escriu `fx/lights.json` (Intensity, Radius,
   Color, FlatFalloff, PreExpose per UUID); sense el fitxer, totes són la normal.
   L'app les posa a la composició (`hdr.ts` RELIGHT_FS), no com a llums de three.js: posició i normal surten de la
   profunditat i l'albedo del que ja és pintat (÷ la llum fixa que hi arriba, amb l'ombra del sol si tot és il·luminat).
   Així il·luminen també el mapa, que és una imatge sense llum (`FxHdr.whiteLevel` a Scene3D), n'hi pot haver 16 alhora
   i no es recompila cap material. A les vores el píxel barreja dues cares: es calcula cada cara i es reparteix pel color.
4. **«Darken Environment» multiplica** l'escena (no els efectes) pel color, amb pes `Opacity`; no la barreja cap al color
   [V ray_of_frost: 0,74/0,75/0,78 contra 0,752/0,757/0,776]. Sense `Falloff` a les dades, arriba a tot el que es veu.
5. **«Radial Blur»**: amb 8 mostres es veien 8 còpies (traços repetits). 24 mostres amb soroll per píxel.
6. **Talls rectes amb el terra**: la distància de «Depth Difference Blend» té 8 noms diferents segons el material
   (`material.ts` SOFT_DIST); només en llegíem dos.
7. **Refracció (t29)**: el joc hi llegeix el color de l'escena desplaçat i la torna a pintar; sense ella les famílies
   pintaven un vel blanquinós (20 màgies). Ara `fxSceneAt(off)` (COMMON_FRAG) dona l'escena ja il·luminada, en mirall fora
   de la pantalla i sense portar endavant el que és davant [V asm]. Els materials que refracten es pinten primer.
8. **Fum, pols i roques** (materials «Lit» i 4DLighting): tenen la llum de l'escena (`setFxSceneLight`), no una de fixa que
   els feia fins a 2,6 cops més clars que el terra, i hi sumen la dels efectes (`litByEffects`): el fum d'una explosió agafa
   el color de la flama [I fort].

Proves: `?fxlight=<k>` (força de les llums), `?fxexp=<k>` (FX_TONE), `?fxonly=<re>`.

### 7.3 Temps, mides, girs i qui rep cada peça (v6.98, ronda 3)
[V] = mesurat als vídeos o llegit a les dades; [I] = suposat.

1. **Fases d'un efecte** [V]: entrada, bucle i sortida (`fases`; `PlayCount` −1 = bucle fins que l'aturen, en trossos de ~0,1 s).
   En deixar-lo anar es fa la sortida sencera. El rellotge dels materials no torna mai enrere: els bucles no reinicien
   el soroll. Les partícules d'un emissor en bucle no neixen totes de cop al primer tomb.
2. **Un efecte dura el que diu el fitxer** (8–60 s): el tall fix de 8 s deixava la cremada de Sacred Flame a mitges.
3. **EndTextKey** atura l'efecte; `MinDistance`/`MaxDistance` només compten si l'EffectInfo porta `UseDistance`.
4. **Mida** [V]: la del fitxer, en metres, la llanci qui la llanci. Només `UseScaleOverride` l'escala amb el cos.
   «Distance to Target» = metres de l'origen al destí: un raig del camp `BeamEffect` fa 1 m de llarg cap a −Z i s'estira; el
   `Beam Effect` d'una plantilla de projectil en fa 10 i l'estira el motor [V docs.baldursgate3.game, «VFX – Part 4»].
5. **Girs** [V als vídeos de Cloud, Ray of Frost, Vanish i Cure Wounds]. `Orientation` gira la peça dins del seu marc
   (les malles, de −Z a l'eix; els quads plans, de +Z; els «axis aligned» no en fan cas). «Align To Velocity» posa l'**eix Y**
   de la peça en la direcció en què va o, si està quieta, en la que l'han emès: q = Q · rotTo(Y, direcció) · gir a l'atzar sobre Y
   · rotTo(ref, Orientation). Sense alinear, «Use Random Orientation» és un gir 3D a l'atzar. Les peces d'espai món es
   queden amb el gir que tenien en néixer. Abans els raigs de llum de Bless i Cloud s'ajeien i l'anell de Ray of Frost anava de cara.
6. **Ordre de pintat** (`drawOrder`): refracció, i després `RenderChannel` (Background, NearBackground, Default,
   NearForeground, Foreground). `materials.json` porta `canal`; sense, es mira el nom del material.
7. **Rampes i coordenades polars**: les rampes es llegeixen a mig texel de la vora (la textura es repeteix i l'extrem es
   barrejava amb l'altre). El soroll en polars tenia una costura i puntets on l'angle salta de π a −π: `FX_SEAM_GLSL`
   (`materials/sample.ts`) tria bé el nivell de mip. El joc llegeix el nivell 0 i el suavitza amb TAA, que aquí no hi és.
8. **Capes del cos** [V a Cure Wounds]: segueixen el relleu de la roba (mapa de normals del personatge, `fxCosN`) i respecten
   els forats del cabell i les fulles (`basemap_RGBA`). Hi ha sis famílies noves, escrites pel nom i els paràmetres
   (`capes3.ts`), que encara s'han de comparar amb l'asm: `docs/3d/bg3fx/capes3.md`.
9. **Qui rep la màgia** (`spell.ts`). `Shout_*` no té diana; `Target_*` sense diana es fa sobre qui la llança (Invisibility,
   Mage Armor, Bless); `Zone_*` no toca mai qui la llança. Abans, sense diana, no sortia ni `HitEffect` ni `TargetEffect`.
   L'estat el porta qui diu l'Stats (`estat.qui`, de `build_spells.spell_status`): la diana, qui llança (`ApplyStatus(SELF,…)`,
   reaccions, Shout), l'arma (Light: `HasWeaponInMainHand()`) o la criatura invocada (Mage Hand, Minor Illusion): surt al lloc
   sense pintar el token que hi hagi. El BURNING de `breath_fire` només és per a objectes.
10. **Sacsejada de càmera** (`CameraShake`) [V]: és a 30 de les 36 i es veu a 14 dels 15 vídeos; l'exportador la llençava. Tota
   la imatge es desplaça amb soroll de 20–35 Hz, fins a 0,18 m a la càmera (Fireball) i menys a la resta (Lightning, 0,03).
   `withFxShake` mou la càmera només mentre es pinta: ni els noms ni el ratolí tremolen. Amb «reduir el moviment», no es fa.
   Comprovat al PC (v7.04): els noms són `Shake Strength`, `Shake Vibration Frequency` i `Falloff Start-End`, i la força NO és
   en metres (15–122): `SHAKE_M` = 0,0015 m per unitat (ajustat amb l'impacte de Fireball, 122 → 0,18 m) [I] i topall de 0,2 m.
11. **Projectils** (`spell.ts`): surten del punt on era la mà en llançar (abans se n'anaven amb ella) i arriben a la diana just quan
   toca, encara que es mogui. Un projectil amb `BeamFX` porta el raig de la mà al cap del projectil mentre vola; amb
   `DetachBeam`, el raig surt del punt de llançament i no segueix la mà [I]. Una màgia `Projectile_*` llançada sobre un token
   enganxat a qui llança (o a ell mateix) va al seu pit (`SpellAnchors.near`), no al terra. La plantilla s'exporta amb tots els
   camps de vol (`build_spells.flight_fields`: `ProjectilePath`, `Offset*`/`Shift*` Min/Max `_Bezier3`/`_Bezier4`, `VelocityMode`…).
   L'app encara no dibuixa els arcs Bezier: la bola de foc del vídeo va recta, a ~45 m/s [V].
12. **Una dècima del servidor** [V, a 30 fps]: `CastEffect`, `TargetEffect`, `BeamEffect` i `PositionEffect` comencen a la seva
   TextKey; el projectil, `HitEffect`, l'estat i la superfície, 0,10–0,15 s després (`SERVER_LAG` = 0,12 a `spell.ts`). Fotogrames
   dels vídeos (flaix de la mà → sortida o raig → impacte): Ray of Frost 34 → 37 → 41, Fireball 47 → 51,5 → 59, Fire Bolt
   40 → 45 → 48, Magic Missile 85 → 90 i cada 0,1 s → 93, Hold 50 (l'estat, 52–53). Abans tot sortia alhora.
13. **Un `Billboard` fa amplada × alçada** [V a Grease i a les 5.241 peces del joc]: les dues corbes de `Appearance.Size` (i de
   `Appearance.Dimensions` d'un `Decal`) no són mínim i màxim (`num2`). Els raigs que pugen de Grease fan ≈ 5 × 30 m → 0 en
   0,31 s; amb la mitjana omplien la pantalla. I un quad de cara a la càmera **s'escala i després es gira**: al revés, tota
   resplendor allargada quedava torçada i sempre horitzontal.
14. **Forces i empenta de sortida** [V a Detectar pensaments]: el valor d'una força va sobre l'edat de cada partícula, no sobre
   la durada de la força, i `Velocity Offset` empeny cap on va la partícula en aquell moment (`motor_lsfx.md` §1.4 i §4). Al joc
   les espurnes s'obren, s'aturen i tornen al cos; aquí pujaven rectes i no tornaven. Toca gairebé totes les espurnes i fums.
15. **Emissors rodons** [V al cilindre de Fireball; I a l'esfera i el con]: el radi on neix una partícula és uniforme (`R · atzar`), no
   l'àrea. Al joc les flames omplen el cercle i són més espesses al mig; aquí feien una corona.
16. **La V de les malles** [V, v7.29]: els GLB d'efecte porten la v del joc (0 a dalt): Divine la gira en escriure el DAE i `dae_glb.py`
   la desfà. Les textures, en canvi, es carreguen amb `flipY`: damunt d'una malla es llegien cap per avall (màscares, degradats,
   flipbooks), i les files dels VAT de `malles3.ts` també. Ara `fxMesh` (`flipMeshUv`) deixa la V de cara amunt, com als quads. **Regla per a tota família nova**
   (`FX_DX_GLSL`, `materials/sample.ts`): el cos calcula amb `fxDX(vUv)`, tota textura es llegeix amb `fxS` (o `fxSL`, `fxSeamDX`),
   i `fxNormalMap`/`nrmAt`/`physAt` reben la UV de three (`fxDX(uv)`). Les textures VAT (`.f16`) no es giren mai: `fxSV`.

17. **Pendent: la llum de Light** (`VFX_LTS_LightCantrip_01`, Intensity 6000, Radius 11, Gain 5; només la fa servir la
    màgia Light). Amb l'escala de les llums de la v6.98 tot el terra sortia blanc. `export_fx.LLUMS_EXCLOSES` la treu de
    `lights.json` i l'app hi posa la plantilla normal, com abans. No és una correcció: cal mesurar-la amb el vídeo del joc.
18. **Hora global dels shaders** [V asm, cb13[0].x; v7.66]: el temps dels materials és el rellotge del motor, no el de l'efecte. Per
    això la fase dels flipbooks, VAT i desplaçaments canvia a cada llançament (les bombolles de Grease, p. ex.). `FxInstance.epoch`
    és aquesta hora; `?fxhora=<s>` la fixa a la pàgina de proves perquè les gravacions es puguin repetir.
19. **«Overlay Priority»** [V .lsfx; v7.66] ordena les capes del cos: la de més prioritat es pinta a sobre. A Hold, la dessaturació de
    Paralyzed (20) tapava el contorn (21). La capa de Hold és la de `capes2.ts` (asm); un esborrany de `capes3.ts` la substituïa.
20. **Boira de Thunderwave** [V asm; v7.66]: 2·es·B²·SmokeColor_Front (hi teníem B un sol cop). Al joc la làmina a penes es veu, com
    un rastre lila baix a ~3 m i 0,17 s: per comparar-la cal gravar amb la diana a 3 m (`dist=3`).
21. **Efectes que s'aguanten amb un bucle curt** (v7.67): un bucle de ≤ 0,2 s no és un batec, és la manera del joc de deixar
    l'efecte encès fins que l'aturen. A `VFX_Status_Invisible_Overlay_01` (bucle 0,25–0,35 s) la corba de sortida de l'alfa hi
    cau a dins (0,48 → 0,04): llegida tal com és, el contorn feia pampallugues a 10 Hz; al vídeo del joc és fix i ple [V]. Mentre
    l'efecte s'aguanta (`isHeld`), les capes del cos no baixen de l'alfa i la brillantor que ja han tingut. Els bucles llargs
    (≥ 0,25 s) sí que bateguen i es toquen tal com són.
22. **Ona de tro: la cortina de fum** (v7.67): `Root_Textkey` comp. Model «Wave_Retiming» és una cortina de 5,8 × 2,5 m que
    passa de darrere de qui llança (+2,5 m) a 3,2 m al davant (el davant és −Z). Al vídeo no es veu fins a 4 fotogrames després
    de la dessaturació que fa el mateix efecte, quan ja és lluny i lila [V]; les dades no ho diuen (`SEEN_AFTER` a `player.ts`).
23. **`Local Origin` Z dels quadres de cara a la càmera** (v7.69 i v7.71): metres cap a la càmera (positiu) o cap enrere. La bola
    de la Invisibilitat (`Invisibility_Impact_BodyFX`, 0,8) tapa el cos al vídeo del joc [V el sentit]. Abans anava enrere, el
    terra la tallava i en sortia mig disc. No són fraccions de la mida, com la X i la Y: els «Sundog» de Guiding Bolt (Z 2, mides
    de 9 a 29 m) anirien a parar darrere de la càmera [I fort]. 14 peces de 7 màgies en porten: vanish, radiant_bolt,
    thaumaturgy (positives), magic_beam, shield, eye_ray i dread (negatives: resplendor darrere del cos).

### 7.4 Superfícies (v6.98)
- `superficie` porta la forma, el creixement i les velocitats d'aparèixer i desaparèixer (`FadeInSpeed`, `FadeOutSpeed`); el
  disc es deforma amb soroll i creix, no és una el·lipse. Els efectes que la superfície escampa (`repartits`: grup, i un punt
  `[x, y, z, escala, gir]` per cel·la) surten un a cada lloc i duren el mateix.
- A l'app, la superfície és l'àrea del DM (`SurfaceArea`): té el seu radi, la segueix quan l'arrossega i, quan l'esborra, fa la
  sortida (`surfaceTime`: s'espera sencera just abans d'esvair-se). Les que l'app no guarda com a àrea (Cloud, Entangle)
  s'hi queden 10 s (`SURFACE_STAY`).
- Lianes i fulles d'Entangle: textura virtual del joc (GTex). `tex_index.vt_build()` troba el fitxer de cada GTex i
  `export_fx.vt_files()` en treu tres mapes: color + alfa, normal i físic (`VT_*`). **No s'ha executat mai amb dades de veritat.**

### 7.5 Que no s'encalli el primer cop (v6.98)
`FxWarmer` (`warm.ts`): mentre el DM apunta (`FrameInput.soon`, a les dues pantalles) es descodifiquen les textures fora del fil
principal, es pugen, i es compilen tots els programes de la màgia, també els de l'escena quan passa a HDR. A trossos de
10 ms, a les estones mortes. Mesurat amb les 36: abans, fins a 23 programes en ple llançament; ara, 0. Es queden preparades
les 10 últimes màgies (`MAX_READY`); de les que fa 90 s que no surten se n'alliberen les textures que ningú més fa servir (mai les
d'una màgia que encara s'està carregant). Un fitxer que no arriba (xarxa) es torna a demanar un cop, al cap de 0,4 s.

### 7.6 Revisió automàtica i exportador (v6.98)
- `BG3FX_DIR=<WORK>/assets3d/fx npx vitest run src/lib/__tests__/bg3fxDades.test.ts` toca les 36 sense pantalla i diu què
  falla: fitxers que falten, materials sense traduir, peces que no surten, que no s'acaben o que se'n van lluny, textures buides.
  `BG3FX_INFORME=<fitxer.md>` escriu l'informe; `BG3FX_MAGIA=<tipus>` en mira una. Els errors fan fallar la prova; els avisos («!») no.
- `materials.json`: `canal` (RenderChannel) i `estat` (barreja, cares, passades). `tex[].srgb` ja no es posa als formats que la
  targeta llegeix sempre lineals (BC4, BC5): `dds_format`, `srgb_ok`.
- **Gravar i comparar amb el joc**: `node tools/divas3d/capture_fx.mjs --out <dir> --model <qui llança> --diana <qui la rep>`
  grava les 36 (vídeo, portada i full de quadres; `--nomes`, `--extra fxbloom=0`, `--llavor` perquè els daus siguin els mateixos)
  i `python tools/divas3d/compare_fx.py --joc <vídeos de bg3.wiki> --app <dir>/videos --abans <gravació anterior> --out <dir>` fa
  els fulls joc/app/abans amb els mateixos instants (comptats des del moment de més llum) i **els mateixos metres**, i
  `compara.md`: temps, color, mida i zones cremades, amb avisos. Els avisos diuen on mirar; si s'hi assembla ho diu qui mira els
  fulls. Les escales de cada vídeo del joc (píxels per metre a qui llança i a la diana) són a la taula `JOC` de l'script.
- `export_fx.py --llums` → `fx/lights.json`. Tots els camps nous són opcionals: una app més vella els ignora i aquesta
  funciona amb les dades d'abans.
