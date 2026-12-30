# Shaders del joc — grup «malles3» (ronda 2)

Fitxer: `src/lib/three/bg3fx/materials/malles3.ts` (a `D:\DIVAS\magies-wt`). Shaders a
`D:\DIVAS\DIVASRPG3D_prova_magies\build\shaders\<Mat>\` (`FOR_*` = `ST_FOR`; per a
`…UvDistortion_AlphaErosion_GradientMap_WPO_01` l'he extret ara amb `all` i els fitxers es diuen `ST_FOR_*`).
Estats de mescla llegits del `.lsj` (`build\shaders\raw\lsj\<Mat>.lsf.lsj`), amb el codi de malles.md §0.2
(BlendStateID 0 = AlphaBlend, 7 = opac/tall; RasterizerStateID 0 = dues cares, 1 = una; DepthStateID 6 = no escriu,
5 = escriu). **[V]** = llegit al shader (fitxer/línies); **[I]** = suposició.

Convencions comunes: les de malles.md §0 (temps `cb13[0].x` → `uTime`; `_MeshVertexColor`/COLOR4 d'instància →
`vColor`; `DynamicParameter`/COLOR5 d'instància → `vDyn`/`iDyn`; el color de vèrtex de la malla NO multiplica el del
component → `meshChunk`, igual que malles.ts). Omesos a tot arreu: boira (t24), soft depth (t30 → 1), il·luminació PBR
del joc (IBL, sol, ombres, llums): els materials «Lit» fan servir `fxPbr` (la llum de l'escena de l'app, v6.98) **[I]**. El desplaçament
temporal del soroll de tramat (cb13.zw, TAA) s'omet.

**No he pogut compilar els shaders a WebGL** (no hi ha validador GLSL i no s'havia d'engegar servidor). `tsc` net.

---

## 1. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_WPO_UVDistortion_GradientMap_AlphaErosion_Projectile_01 — fire_bolt
Material: `VFX_Static_Sphere_Half_Projectile_01_Projectile_FireBolt_01` (Model). Tot llegit **[V]**.
- **Posició** (FOR_0_vs 15-24, 32-39): `s = sin(p.zyzx·(4,4,2,2) − T·(10,10,15,15))`; desplaçament de MÓN
  `(2·s.z·s.x, 2·s.w·s.y, 0) · VertexOffset_Mult` (0,01) sumat després de la matriu d'objecte → `fxW2O`.
- **Color/opacitat** (FOR_1_ps 21-70): `n = (T01(uv·UV1 + T·Speed1·Axis1).r · T02(uv·UV2 + T·Speed2·Axis2).r)^Textures_Power`;
  `e = n·(v·MaskOnY_Mult) + smoothstep(Textures_SmoothStep, v)`; alfa = `smoothstep(Opacity_SmoothStep, e)^Opacity_Power ·
  FadeOpacity`; color = `GradientMap[min((mix(smoothstep(0,1,e), e, Skip)·MultBeforeRamp)^PreRamp_Power, 1)] ·
  GradientMap_Mult · _MeshVertexColor.rgb`. L'alfa del component NO surt al PS: l'he posada com a FadeOpacity
  (`cb0[4].y`) = `vColor.a` **[I]** (si no, la cua no s'esvaeix mai).
- Mescla: AlphaBlend, dues cares, sense escriure profunditat **[V .lsj]**.
- VS→PS: només UV0 (v1.xy) i profunditat de vista (o1.z, boira).

## 2. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_UvDistortion_AlphaErosion_GradientMap_WPO_01 — Ray of Enfeeblement
Material `…_RayOfEnfeeblement_Beam_01`, **ParticleSystem amb malla** (STI). ST_FOR llegit sencer **[V]**; STI_FOR_0_vs
mirat: mateixes fórmules amb COLOR5 = paràmetre dinàmic i COLOR4 = color d'instància.
- **Posició** (ST_FOR_0_vs 18-41 normal local del QTangent; 42-85 normal de món; 86-134): `N = mix(Nlocal, Nmón,
  _Use_LocalORWorldNormal)` (**la local NO es gira** i es suma en món, tal com fa el joc); inflat
  `sw = f((1−v)·EndWidth + EndOffset)·Dyn.w + f(v·StartWidth + StartOffset)·Dyn.z` amb
  `f(x) = |a|²(3−2|a|), a = frac(sat(x)+0,5)·2−1`; ones `(sin(v·WPO_UV1.y + T·WPO_Speed.y)·0,5+1)·(sin(T·WPO_Speed.y +
  v·WPO_UV2.y)·0,5+1)·Dyn.y·sat((1−2|v−0,5|)·5)`; desplaçament = `N·(sw + ones)` en món.
- **PS** (ST_FOR_1_ps 27-117): forma = `Texture_Shape(uv·UV_Shape + Offset + T·Scrolling).r^ShapePower · Mult`;
  distorsió = `(DistTex(uv·DistUV + T·Pan).r, DistTex(uv·DistUV + 0,9·T·Pan).r)·2−1 · Distortion`;
  `st = forma · Texture(uv·UV + dist + PositionOffset·Dyn.x + T·UVSpeed).rgb`; `v = mix(st.r, 1−st.r, Inverse)`;
  `a0 = mix(v, lum(st), Use_RGB)`; opacitat = `mix(smoothstep(Opacity_SmoothStep, a0), smoothstep(p+s, p−s, a0),
  UseAlphaErosion)` amb `p = vColor.a^Opacity_Power`; × `mix(p, 1, UseAlphaErosion)` × (opcional) scroll de gradient
  × esvaïment prop de càmera (distància càmera–origen de l'objecte, `v2 = cb0[3]`) × soft depth (=1); tall a
  `ClipTest`. Color = `GradientMap[v^Input_Power]·v·GradientMap_Emissive_Premult` (o `st·lum·RGB_Emissive_Premult` si
  Use_RGB), després `mix(c·vColor.a, c·vColor.rgb, Use_RGB_VertexColor)`.
- Mescla: AlphaBlend, dues cares, sense profunditat **[V .lsj]**.
- VS→PS: UV0, profunditat, origen de l'objecte (o2) → varying propi `vObjO = iPos.xyz`.
- Nota: el material diu `Texture` (BC4 de soroll) amb `srgb: true` al materials.json; el joc el llegeix lineal **[I]**:
  revisar l'exportador.

## 3. VFX_Model_VAT_RBD_01 — fireball (trossos de terra, «Ground_Slam»)
Material `VFX_Model_VAT_RBD_Fireball_Ground_Slam_01` (Model). FOR_0_vs llegit sencer **[V]**; FOR_1_ps línies 1-340
(material) llegides **[V]**, la resta (340-1109) és il·luminació PBR/boira i s'ha substituït per `fxPbr` **[I]**.

**Com llegeix el VAT (FOR_0_vs.asm):**
- Entrades: `TEXCOORD0` (v0), **`TEXCOORD1` (v1) = UV del tros al VAT**, TEXCOORD2 (v2, si `UV1_or_UV2 = 1`),
  `POSITION`, **`COLOR.xyz` (v4) = PIVOT del tros**, `TEXCOORD3` (v6, només passa al PS), `NORMAL` (QTangent).
- 31-38: `r = mix(PaddedSize, ActivePixels, 1_Pad_To_Power2) / PaddedSize`; `uvVAT = mix(UV1, UV2, UV1_or_UV2) · r`.
- 39-48: `t = mix(T·Speed, Dyn.x, Switch_UseDynParameter)`; `f = frac(t·Frame_rate/Frames)·Frames`;
  **fotograma A = ceil(f)** (round_pi), **B = A+1**; barreja `frac(f)`. Fila: `v = uvVAT.y + A/Frames` (B: `+1/Frames`),
  **sense escalar per r.y** (a diferència del fluid). Columna: `uvVAT.x`.
- 52-54, 63-65: quaternió `q.xyz = RotationlTexXYZ.rgb·2−1`, `q.w = RotationlTexW.r·2−1` (sampler `_LinearWrapSampler`,
  `sample_l` LOD 0; els UV cauen al centre del texel → equival a NEAREST).
- 55-58: `pivot = COLOR.rgb·(PivotMax−PivotMin)·0,01 + PivotMin·0,01`; `d = POSITION − pivot`.
- 59-93: `rot = mix(2·cross(qA, cross(qA,d) + wA·d), 2·cross(qB, …), frac f)` (= gir de `d` menys `d`).
- 94-103: `pos = mix(PosA, PosB, frac f)·(PosMax−PosMin)·Scale·0,01 + PosMin·Scale·0,01` (textura `PositionTexXYZ`, t2 del VS).
- 104: `objecte = POSITION + rot + pos` → és a dir `pivot + gir(d) + translació`, tot en espai d'objecte. Cap
  canvi d'eixos dins el shader.
- La normal es gira igual al PS (222-266), amb els mateixos dos quaternions; aquí es fa per vèrtex (`vVatN`).

**PS (material):** opacitat per tramat (69-84): visible si `Dyn.y ≥ soroll` quan `Switch_EnableOpacity = 1`
(**el fireball el té a 1: cal la corba Dynamic Value Y, si no queda gairebé invisible**); × alfa de
`Outside_basecolor` (uv0) × alfa de `Inside_basecolor` (UV3·Inside_UVTiling); dissolució opcional (146-193,
`Use_Dissolve = 0` al fireball); tall a 0,5. Cares interiors: `inside = ceil(UV3.x)` (v1.z = TEXCOORD3). Emissiu =
`mix(Outside_emissive(uv0), Inside_emissive(UV3·tiling), inside)·EmissiveColor` + vora de cremat (LUT del motor t124,
aproximada **[I]**). Base = `mix(outside (× Outside_ColorMult opcional), inside, inside)`. Textura virtual
`Outside_VT` omesa.
- Mescla: opac amb tall (BlendStateID 7), dues cares, escriu profunditat **[V .lsj]**.

## 4. VFX_Model_VAT_AlphaTest_Fluid_01 — acid_arrow i el seu esquitx
Materials `VFX_VAT_Fluid_AlphaTest_Acid_Arrow_01`, `…_Impact_Splash_01`, **ParticleSystem amb malla** (STI).
STI_FOR_0_vs llegit sencer **[V]**, FOR_0_vs (Model) comparat **[V]**; STI_FOR_1_ps 1-160 (material) **[V]**, resta = PBR → `fxPbr` **[I]**.
- El cb1 de l'STI és el del ST sense els dos primers vec4 (DynamicParameter i _MeshVertexColor): comprovat paràmetre a
  paràmetre.
- **VAT** (STI_FOR_0_vs 30-67): fa servir **TEXCOORD0** (v0), no l'UV1. `r = mix(Padded, Active, 6_Pad_To_Power2)/Padded`;
  `t = frac((Σ posició d'instància /WPTOD·Switch_WPTO + T)·Frame_rate/FrameRange)`; `t = frac(mix(Dyn.x, t,
  Dynamic_or_GPUTime))` (**l'acid_arrow hi té 40: extrapola, Dyn.x + 40·(t − Dyn.x)** — tal qual el joc);
  fila = `(ceil(t·N)/N + 1/N)·r.y + uv0.y·r.y`; **un sol fotograma, sense barreja**; `_PointWrapSampler` LOD 0.
  `posició = PosTex.rgb·(Max−Min)·Pos_MaxMin_Scale + Min·Scale` (Scale = 0,01 als materials). **La posició de repòs
  es descarta** (65-83: `instància + M·vat`). Normal = `NormalTex_XY.rgb·2−1` al mateix texel (t0 del VS STI; BC5 →
  B = 0 → z = −1, com al joc), girada per la instància.
- **PS** (52-136): `N·V`; `cd = CdTex_ZW` al mateix texel; opacitat = `sat(cd·CdTex_Opacity_R_or_G)^mix(1,Dyn.y,…)`,
  `min(·, alfa)`, × (1 − Fresnel opcional); **tramat**: visible si opacitat ≥ soroll, però si `Enable_Opacity = 0`
  (els dos materials) sempre visible. Emissiu = `GradientMap[min(cd.r^pow,1)]` (o `.rrr` si BC4) × (color de
  partícula si Enable_ParticleColor) × Emissive_Intensity. Difús = `Albedo·(1−N·V)^Fresnel_Power·(1−Metal)`.
- Mescla: opac (BlendStateID 7, tall per tramat), dues cares, escriu profunditat **[V .lsj]**.
- VS→PS: COLOR4 (color), COLOR5 (Dyn: x per al fotograma, y per a l'opacitat), uv0, normal/tangents, posició.

## 5. VFX_Model_AlphaTest_DefaultLit_PBR_Emissive_WPO_AlphaErosion_Flipbook_01 — greix (Grease_Explode)
FOR_0_vs 25-111 **[V]**, FOR_1_ps 13-95 **[V]**, resta PBR → `fxPbr` **[I]**.
- `F = mix(T·Displace_AnimSpeed, Dyn.x, UseDyn_X)` (el desfasament aleatori per instància es multiplica per 0, línia 47);
  cel·la = `trunc(fmod(F+1e-5, X), fmod((F+1e-5)/X, Y))`, `uv = (cel·la + uv0)/XY`; fotogrames F i F+1 barrejats.
- **VS**: desplaçament `(Displace_Map.rgb − 0,5)·2 · Dyn.y` en espai d'objecte.
- **PS**: `g, a` = G i A del flipbook; opacitat `smoothstep(0,1,(2(g−0,5)−0,01)·25)·vColor.a` contra el soroll de
  tramat; emissiu `smoothstep(Emissive_FromDisp_Smoothstep, 2g−1)·a·vColor.rgb`; base `BaseColor(uv·Base_Texture_Scale)·
  (1−metall)·AO(mix(1,a,Use_AO))`. Normal de `Displace_NM` en espai tangent → sense tangents, normal de vèrtex **[I]**.
- Mescla: opac amb tall, una cara, escriu profunditat **[V .lsj]**.
- Les textures del flipbook es converteixen de la UV del joc (V avall) a la de three (V del GLB girada + flipY).

## 6. VFX_Model_AlphaTest_DefaultLit_PBR_Emissive_WPO_Vertex_AlphaErosion_UVDistortion_01 — bombolles de greix
FOR_0_vs 2-60 i FOR_1_ps 1-99 **[V]**; resta PBR **[I]**. No hi ha .lsj: BlendStateID 7 suposat pel nom **[I]**.
- **VS**: `Nlocal · WPOMap(uv·WPO_UV + T·Scroll).r · WPOAmount · smoothstep(X, |vora.x|)·smoothstep(Y, |vora.y|) ·
  Dyn.w · WPO_Enable` en món (WPO_Enable = 0 al material). El VS **llegeix COLOR** (color de vèrtex de la malla).
- **PS**: `llindar = 1 − vColor.a·GlobalOpacity`; `e = ErosionMap(uv·Tiling + T·Scroll).r · COLOR_malla.r`
  (triplanar opcional, aproximat per l'eix dominant **[parcial]**); opac = `e ≥ llindar ? 1 : COLOR.r·VertexColor_Threshold`;
  tall 0,5. Emissiu de Fresnel `(1−N·V)^(Dyn.x·Emissive_FresnelPower)` (invers/activació per flags ≥ 0,01; GradientMap
  opcional) × color × Use_EmissiveColor. Base = BaseColor o BaseColor_Color, × (1−metall).

## 8. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Triplanar_UVDistortion_Fresnel_DepthBlendHighlight_ScreenColor_01 — cúpula
`VFX_Static_Dome_Sphere_Silence_01`: **3 efectes** (fireball, stinking cloud, frightful presence). FOR_1_ps 1-99 **[V]**.
- Opacitat = `clamp((1−|N·V|)^Opacity_Fresnel_Power, Clamp_Min, Clamp_Max)` × escombrat vertical opcional (Y de món
  entre `cb0[4].y` i `cb0[5].y` [I: capsa de l'objecte], llindar 1−Dyn.w) × `vColor.a`.
- Soroll triplanar sobre la **posició LOCAL** (o7 = POSITION) amb pesos `|n|^BlendContrast` normalitzats; cada
  projecció distorsionada pel seu `DistortionTexture`; `t = smoothstep(0,1, sat(0,8·Σ))`.
- Color = `(sat(max((1−|N·V|)^Emissive_Fresnel_Power, t, contacte) + escena))^Emissive_Power · Emissive_Color ·
  Brightness · vColor.rgb`. L'escena refractada (t29) i el ressaltat de
  contacte (t30) hi són des de la v6.98 (`fxSceneAt`, `fxSceneGap`) [I la fórmula del contacte].
- Mescla: AlphaBlend, una cara, sense profunditat **[V .lsj]**.
v6.98 [I]: el desplaçament de la vora (`DepthBlendHighlight`) empeny la cúpula al llarg de la normal i no cap amunt; falta llegir la
fórmula a l'asm.

## 10. BASE_AlphaTest_FX_VT — fulles i runa (no VFX_)
No té passada FOR; el joc el pinta deferred (ST_DEF/ST_DEP). Tall a 0,5 per l'alfa de BaseColor (llegit per capes,
capes.md) + `fxPbr` **[I]**. **Conflicte**: capes.ts ja el registra (sense llum); guanya l'últim mòdul importat a
index.ts. Tria tu quin vols (o esborra el d'un dels dos).

## 7 i 9. No fets
- `VFX_Model_AlphaTest_Lit_TwoSided_UvDistortion_MotionVector_Threshold_Normal_Curve_Splash_01` (Acid_Cone, 1 efecte):
  només params; opac/una cara/escriu **[V .lsj]**. No llegit.
- `VFX_Model_AlphaBlend_DefaultLit_Emissive_DirectionalOnly_Displace_Animated_Vine_01` (ControlVines, 1 efecte): malgrat
  el nom és **opac** (BlendStateID 7, una cara, escriu). No llegit.

---

## Què ha de canviar el renderitzador / el pipeline
1. **Textures VAT** (`PosTex`, `RotationlTexXYZ`, `RotationlTexW`, `PositionTexXYZ`, `NormalTex_XY`, `CdTex_ZW`): el
   shader ja fa `texelFetch` (NEAREST, sense mips) i desfà el `flipY` i la descodificació sRGB llegint
   `texture.flipY` / `texture.colorSpace` en crear el material (`u_fxVatCfg*`). Tot i així, el correcte és que
   `fxTexture` (data.ts) les carregui amb `flipY = false`, `colorSpace = NoColorSpace`, `minFilter = magFilter =
   NearestFilter`, `generateMipmaps = false` (detectar-les per `_VAT_` al nom del fitxer). Si es canvia el
   carregador **després** de crear el material, cal tornar a crear-lo (el flag es llegeix una vegada).
2. **Precisió**: els PNG de VAT són de **8 bits** (comprovat: bitdepth 8). El joc té 10 bits (R10G10B10A2). Per al
   fireball la translació va de −40 a +32 m → passos de **28 cm** (el joc: 7 cm) i el quaternió perd precisió:
   tremolor visible. Cal exportar-los a PNG de 16 bits (o .hdr/EXR flotant) i sense sRGB.
3. **UV2/UV3**: `dae_glb.py` només exporta TEXCOORD_0/1, però el DAE del Ground_Slam porta `uvs0..uvs3`. El VAT_RBD
   necessita **TEXCOORD3** (cares interiors amb el foc: `ceil(uv3.x)` i textures Inside). Cal exportar TEXCOORD_2/3 i
   que el renderitzador defineixi `FX_UV3` (el chunk declara `attribute vec2 uv3`). Sense això només es veuen les cares
   exteriors (emissiu negre) → trossos grisos.
4. **COLOR_0 = pivot** al VAT_RBD: ha d'arribar com a float sense conversió de color (el GLB ja és float VEC4; el
   `meshChunk` el treu de `vColor`). `dae_glb.py` el retalla a 0..1 (correcte: és normalitzat).
5. **V girada** en carregar la malla (`flipMeshUv`; tots els cossos la desfan amb `fxDX`; vegeu `docs/3d-bg3-lsfx.md` §7.3, punt 16) (`dae_glb.py` fa `v = 1 − v` a UV0 i UV1): els chunks VAT/flipbook la desfan per calcular la fila
   del joc. Si algun dia s'elimina aquest gir, cal treure `1.0 - uv.y` dels chunks.
6. **Dynamic Value**: RBD (Dyn.x = fase, Dyn.y = opacitat per tramat), fluid (Dyn.x fase, Dyn.y opacitat), raig
   (Dyn.x desplaçament de textura, Dyn.y ones, Dyn.z/w inflat), greix (Dyn.x fotograma, Dyn.y desplaçament) →
   `iDyn`/`vDyn` han de portar les corbes `Model/Material Appearance.Dynamic Value` × Modifier.
7. **FadeOpacity** (`cb0[4].y`/`cb0[0].w`): al Projectile l'he pres de `vColor.a` [I].
8. Capsa de l'objecte (`cb0[6..7]` al RBD, `cb0[4..5].y` a la cúpula) no és al contracte: uniforms `u_fxBBoxMin/Max`
   i `u_fxWipeY` amb valors per defecte; només calen amb `Use_Dissolve` / `DirectionalWipe_Enable` (0 als materials).
9. Textures de dades amb `srgb: true` al materials.json (soroll BC4 del raig, `Displace_Map` HM del greix, CdTex,
   PosTex…): el joc les llegeix lineals; revisar l'exportador.

## Taula
| Família | Estat | Notes |
|---|---|---|
| …WPO_UVDistortion_GradientMap_AlphaErosion_Projectile_01 | llegit [V] | FadeOpacity = vColor.a [I] |
| …UvDistortion_AlphaErosion_GradientMap_WPO_01 | llegit [V] | STI mirat; normal local sense girar (com el joc) |
| VFX_Model_VAT_RBD_01 | VS [V], PS parcial | PBR → fxPbr; cal UV3, PNG 16 bits, Dyn.y |
| VFX_Model_VAT_AlphaTest_Fluid_01 | VS [V], PS parcial | STI; PBR → fxPbr; posició de repòs descartada |
| …PBR_Emissive_WPO_AlphaErosion_Flipbook_01 | VS [V], PS parcial | tramat; normal de vèrtex [I] |
| …PBR_Emissive_WPO_Vertex_AlphaErosion_UVDistortion_01 | VS [V], PS parcial | triplanar aproximat; .lsj no trobat |
| …Lit_TwoSided_…_Normal_Curve_Splash_01 | no llegit | opac, una cara |
| …Triplanar_…_DepthBlendHighlight_ScreenColor_01 | llegit [V] (part material) | color d'escena i contacte omesos |
| …DefaultLit_Emissive_DirectionalOnly_Displace_Animated_Vine_01 | no llegit | opac malgrat el nom |
| BASE_AlphaTest_FX_VT | parcial | duplicat amb capes.ts |

---

## MageHand_01 — la mà de Mage Hand (v7.29, `malles4.ts` §3)
Font: `build\shaders\VFX_Model_AlphaBlend_Unlit_Emissive_MageHand_01\{FOR,STI_FOR}_{0_vs,1_ps}.asm` + `params.json`,
extret amb `tools/divas3d/vfx_shader.py VFX_Model_AlphaBlend_Unlit_Emissive_MageHand_01 FOR STI_FOR`. Material del joc:
el de la criatura invocada `SUMMON_HAND_Mage` (malla `fx/summon/HAND_Mage.glb`, posada amb el clip quiet). Abans no hi
havia família i la mà no es veia com al joc. Cos amb `fxDX(vUv)` i textures amb `fxS` (regla §7.3 punt 16).
- **VS** (FOR_0_vs): passa la posició LOCAL al PS (`o1.xyz = v0`), la normal del quaternió (× signe de w) i la tangent [V].
- **Màscara del braç** (FOR_1_ps 64-104) [V]: `g = (z_local + PositionOffset.z − Range.x) / |Range.y − Range.x|`
  (`GlowAlongArm_Range`). Vora suau `smoothstep(Mask_Feather, 1 − g)`, més `smoothstep(5·(0,5 − g))`. Passat el mig
  (g > 0,5) es resta `|g|³ · (1 − Splash(uv_local.xz/Texture_01_UV + t·Scrolling + dist))^7`, amb `dist` = `(1 − Cloud(xz/Dist_01_UV
  + t·Dist_01_Scrolling))·2 − 1` × `Dist_Intensity`. × `_MeshVertexColor.w`, × `Opacity`; tall a 0,005; alfa × alfa del component (cb0[6].y).
- **Color** (l.122, 213-280) [V]: `bm = smoothstep((basemap.g − 0,05)·3,33)`, `ao = PMA.b^AO_Power`.
  `F = (1 − sat(N·V))^(Fresnel_Power·(1 + Fresnel_DyP_X·(Dyn.x − 1)))`, invertible amb `OneMinus_Fresnel`.
  `x = sat(bm·ao·F + |g|^GlowAlongArm_Power)`. Rampa de tres colors `Color_Min → Color_Mid → Color_Max` amb
  `Mid_Position`, `Min_Mid_Exponent` i `Mid_Max_Exponent`, × `Emissive_Intensity`.
- **Normal** [I l'ordre dels eixos]: mapa de la mà (`NM`) + segon mapa `TT_SecondNormal_Hill` a `xz_local·(0,5, 0,25) + t·(0,1, −0,1)`
  amb pes `(−1, 0,1)`.
- Omesos [I]: la textura virtual (`_Use_VirtualTextureInstead` = 0), la profunditat suau (`USE_Depth` = 0) i la boira (t24).
- Comprovat amb la gravació `mage_hand` (v727): la mà blava translúcida surt al costat de la diana, amb la pose del clip.
- **Durada de la invocació**: l'app no té fitxa per a la criatura. Abans es quedava els 60 s de l'efecte SUMMON_*; ara dura
  `SURFACE_STAY` (10 s), la mateixa regla que una superfície sense àrea (`spell.ts playSummon`). Val per a Mage Hand i Minor Illusion.

## TwoSided_Distortion — el pol·len de les vinyes d'Entangle (v7.29, `malles4.ts` §4)
Font: `build\shaders\IP_VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Distortion\{FOR,STI_FOR}_{0_vs,1_ps}.asm` + `params.json`.
Abans no hi havia família i els plans de pol·len (`VFX_Surface_Vines_Pollen_Plane_A`) sortien com a quadres blancs; amb
`GridSize` en caselles n'hi ha 4 a Entangle i es veien.
- **VS** [V]: el pla (x −0,5..0,5, y 0..1) mira la càmera: eixos `R = normalize(amunt de la càmera × d)`, `U` = amunt de la
  càmera, `d` = càmera → peça, × la llargada de cada eix de l'objecte; el gir de l'objecte no hi compta. A l'app es torna a
  l'espai de la peça (iQuat, gir, escala) perquè el VERTEX comú el posi igual [I]. Soroll per instància de l'SV_InstanceID.
- **PS** [V]: `a = Emissive_Map.r(uv + flux·Warp_Intensity) × Noise.r(uv + t·(−1, 1) + món.xy/Noise_Tilling + o3.xy)`,
  `t = temps × Flickering_Speed`. Alfa `sat(Debug_Alpha·(1 − a) + a)` × esvaïment a prop de la càmera; tall a `Opacity_Clip`;
  × alfa del component. Color `a × Emissive_Intensity × Emissive`.
- Omesos [I]: el tramat de distància (`_FadingInterp`), SeeThrough (= 0) i la boira (t24).
