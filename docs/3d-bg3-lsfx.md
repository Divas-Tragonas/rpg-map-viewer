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
