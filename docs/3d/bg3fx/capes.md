# Shaders de BG3 · grup «capes» (capes sobre el personatge i decals a terra)

Codi: `D:\DIVAS\magies-wt\src\lib\three\bg3fx\materials\capes.ts` (passa `npx tsc --noEmit`; el GLSL **no** s'ha
compilat en un navegador: no s'han engegat servidors).
Shaders llegits: `D:\DIVAS\DIVASRPG3D_prova_magies\build\shaders\<font>\ST_FOR_0_vs.asm`, `ST_FOR_1_ps.asm` (i
`ST_DEF`, `ST_EMI`, `ST_DEP` quan es diu). Els números de línia són els de `grep -av "^//" fitxer | tr -d '\000' | cat -n`.
Paràmetres: `params.json` del mateix directori (cb1[i] = paràmetre). Exemples de valors: `docs/3d/magies-comparativa/components/*.json`.

**[V]** = llegit al shader (o al `.lsf` del material font). **[I]** = suposició, amb el motiu.

---

## 0. Coses comunes a tot el grup

### 0.1 Estat de mescla, cares i profunditat (del `.lsf` del material font) [V]
Cada material font té `BlendStateID`, `RasterizerStateID`, `DepthStateID` (llegits del `.lsj` a `build/shaders/raw/lsj`):

| material | Blend | Raster | Depth |
|---|---|---|---|
| totes les `OverlayMaterial_AlphaBlend_*` llegides | 0 | 1 | 6 (Fresnel_Default: 5) |
| `Decal_Deferred_AlphaBlend_*` | 0 | 1 (Shockwave: 0) | 6 |
| `*_Additive_*` (d'altres grups, per comparar) | 1 | – | 6 |
| `BASE_AlphaTest_FX_VT`, `Decal_Deferred_AlphaTest_*` | 7 | 1 | 5 |

- Blend 0 = **AlphaBlend normal, no premultiplicat** [I fort]: tots els materials `AlphaBlend` del joc tenen 0 i tots els
  `Additive` 1; a més, el pixel shader escriu (color, alfa) sense multiplicar el color per l'alfa. → `blend: 'alpha'`.
- Blend 7 = opac amb tall d'alfa (`AlphaTest`) [I]: només el tenen els materials `AlphaTest`, i el tall és al shader. → `'alphatest'`.
- Raster 0 només surt als materials amb `TwoSided` al nom → 0 = dues cares, 1 = es descarten les cares del darrere [I].
  Capes: `twoSided: false`. Decals: hi poso `twoSided: true` igualment (un quadre a terra o una caixa vista des de dins
  ha de pintar-se; al joc la caixa la talla el shader).
- Depth 6 als transparents i 5 als `AlphaTest` → 6 = prova sense escriure, 5 = prova i escriu [I]. `depthWrite: false`
  a tot menys a `BASE_AlphaTest_FX_VT`.

### 0.2 Buffers del motor
- `cb0` (per objecte) — noms llegits del `.lsj` (`ShaderDesc_StaticForward`) [V]: `WorldOffsetMatrixCurr = 0` → cb0[0..3]
  = matriu de món (files 0-2 rotació/escala, cb0[3] = translació relativa a la càmera); `VirtualTexture_CB_Texture = 64`
  → cb0[4..5]; `TransformedVerticesOffsetCurr = 96` → **cb0[6].x = desplaçament dins del buffer de vèrtexs ja
  transformats (skinning a part, `t126`)**; `VirtualTexture_TilesetDataIndex = 100` → cb0[6].y; `FadeOpacity = 104` →
  **cb0[6].z = opacitat d'esvaïment de l'objecte**. Als decals cb0 té 10 registres: cb0[4..7] = inversa de la matriu de
  la caixa (món → local) [V per l'ús, vegeu §3], cb0[8] = escala/desplaçament de la UV [I], cb0[9].y (FOR) / cb0[9].w
  (EMI) = FadeOpacity [I].
- `cb11` = càmera [I fort]: cb11[0..2] matriu de vista, cb11[8..11] vista-projecció, cb11[12].y = pla llunyà (divideix
  la profunditat), cb11[13] = posició de la càmera en món (es suma a les posicions relatives).
- `cb12[3..5]` (decals) = inversa de la vista (vista → món) [I]: transforma el raig reconstruït.
- `cb13[0].x` = temps en segons [I]: multiplica totes les velocitats de desplaçament/pols. → `uTime`.
  `cb13[0].y ≠ 0` posa el color a 0 [V]; deu ser un mode de passada (p. ex. render sense emissió) [I] → l'ignoro (= 0).
- `cb6`, `cb9`, `cb10`, `t24` = boira volumètrica (textura 3D amb filtratge bicúbic, final de cada ps) → **omesa**.
- `t125`, `t0..t3` + `overlayvirtualtexture` = textura virtual (només amb `UseVT > 0`; tots els exemples tenen 0) → **omesa**.

### 0.3 Convencions del codi
- `log`/`exp` del DXBC són en base 2, i el joc fa sempre `max(|x|, 0.0001)` abans del `log` → `fxPow`.
- Mostrejos: `_DefaultWrapSampler` (s15) → `fxWrap` (repetició amb `fract` + `textureGrad`, sense costura de mip);
  `sample_l … l(0)` → `fxWrap0` (nivell 0); `_DefaultClampSampler` (s14) → `fxClamp0` (rampes a `(x, 0)`).
  Cal WebGL2 (`textureGrad`, `textureLod`).
- Totes les famílies declaren i omplen elles mateixes els seus uniforms (`u_<Param>`, `t_<Param>`, i `u_has_<Param>` =
  1 si la textura no és null) amb el valor de l'efecte o el per defecte del material font. Si una textura no arriba, el
  shader fa servir un valor neutre (normalment 1) en lloc de mostrejar negre.
- Compte: alguns noms tenen dos guions baixos (`u__Use_ColorRamp`, `u__WorldExtents`), perquè el paràmetre comença per
  `_` i el contracte diu `u_<ParameterName>`. En GLSL ES 3.00 són identificadors reservats però no donen error; si
  l'ANGLE es queixés, cal canviar el saneig a `san()` de `capes.ts`.

### 0.4 El color del component [I fort]
Els components `OverlayMaterial` del joc només porten `Dynamic Parameters.Color` i `Dynamic Parameters.Alpha` (comptat
a tots els JSON de la comparativa: 203 i 185 vegades; cap altra propietat). El shader no té cap entrada de color per
vèrtex ni per instància: el color ha d'entrar pel paràmetre `Color` (cb1). Prova: als 5 materials `FresnelScroll` el
`Color` del material és `1 1 1 0` (alfa 0 → invisible) i al joc es veuen, i als 135 `Preskinned_Mask` és sempre
`1 1 1 1` (sense color propi: el blau/verd/taronja ha de venir d'algun lloc). Per tant **el motor escriu el color i
l'alfa del component al paràmetre `Color`**. A l'app: `Color = vColor` (uniform `uFxUseCompColor = 1`; posant-lo a 0
es fa servir el `Color` del material). `FadeOpacity` (cb0[6].z) no es multiplica a part per no comptar dues vegades
l'alfa del component.

Decals: el component `Decal` porta `Appearance.Color`, `Alpha`, `Brightness`, `Dynamic Value` (4 corbes) i
`Modifier X/Y/Z/W`, `Dimensions` (2 corbes), `Distance`, `Axis` (`0 -1 0`), `Tiling X/Y`, `Rotation`, `Uniform Scale`
(llegit del `.lsfx` de Bless) [V]. Suposo [I]: `_MeshVertexColor.rgb ×= Color × Brightness` (→ `vColor.rgb`),
`FadeOpacity = Alpha` (→ `vColor.a`), `DynamicParameter = Dynamic Value × Modifier` (→ `vDyn`), `Tiling X/Y` = cb0[8].xy.

### 0.5 Què cal que passi el renderitzador i NO és al contracte
1. **Capes: posició de repòs (bind pose) per vèrtex** → varying propi `vRestPos`, que escriu el `vertexChunk` de la família
   (`fxPosition(p)` hi copia `p`). **El renderitzador ha de cridar `fxPosition` amb la posició del GLB abans del
   skinning** (l'atribut `position`), i ha d'incloure el `vertexChunk` també per a `kind = 'overlay'`. Ha d'estar en el
   mateix espai que el GR2 (BG3: Y amunt, metres, origen als peus); si el pipeline escala o gira la malla en convertir-la,
   cal desfer-ho aquí, perquè `BonePosition` (p. ex. `0.6 1.2 -0.04`, la mà en posició de repòs) és en aquest espai.
2. **Capes: `uTime` també al vertex shader** (els `vertexChunk` de Fresnel_Default el fan servir) i l'atribut `normal`
   (el del prefix de three).
3. **Capes: alfa del material del personatge** (`basemap_RGBA.a`, `basemap_A.a` a l'UV 0). Al joc, amb `Enabled=false`
   apunten al GUID `e88ef955…`, que és la textura per defecte de `basecolor` dels materials de personatge
   (`CHAR_BASE_AlphaTest_2S_Dither`, `CHAR_Horns`) [V]; per això crec que el motor hi lliga el mapa de color del
   personatge [I] (amb `UseVT` el treu de la textura virtual del personatge, capa 0 = BM, canal A [V]). Serveix per tallar
   cabells i robes amb `AlphaTest` (discard si `A·A < 0,001`). Si el renderitzador posa `inp.textures.basemap_RGBA` =
   mapa de color de la malla de sota, es fa; si no, es pren 1.
4. **Decals: `vUv` = UV de la caixa** (§3) i el `vertexChunk` dels decals (desa l'origen del decal, `modelMatrix[3]`).
5. **Decals: `vDyn` del component** (Dynamic Value × Modifier). Molts decals multipliquen l'opacitat per `Dyn.w`: si arriba
   0 (i el material també té 0, que és el cas de tots els exemples), **el decal és invisible**, igual que al joc.
6. **`BASE_AlphaTest_FX_VT`: `t_BaseColor`** = mapa de color del model (capa BM de la textura virtual); no és cap paràmetre del material.
7. Per pintar la capa damunt la mateixa malla sense z-fighting: `depthFunc = LessEqual` o `polygonOffset` negatiu (el joc
   ho resol amb el seu DepthState) [I].

### 0.6 Què vol dir «Preskinned» [V]
El vertex shader té dues posicions: la **transformada** (si `cb0[6].x ≠ 0` es llegeix del buffer `t126`, que conté els
vèrtexs ja deformats pel skinning, 20 bytes per vèrtex: posició float3 + quaternió de tangents empaquetat; si no, de
`POSITION`) i la **d'entrada `POSITION`**, que es copia tal qual a un TEXCOORD cap al pixel shader
(`Preskinned_Mask` vs l.114 `mov o5.xyz, v0.xyz`; `Fresnel_Default` vs l.141 `mov o6.xyz, v2.xyz`). Com que el skinning es
fa a part (compute) i el resultat va a `t126`, `POSITION` és la **posició de repòs (bind pose) a l'espai d'objecte**.
«Preskinned» = el shader calcula la màscara esfèrica i la UV projectada amb aquesta posició de repòs: per això la taca
segueix la mà o l'ull quan el personatge s'anima, sense haver de saber on és l'os. No és una UV de la malla: és una
projecció plana de la posició de repòs.

### 0.7 El tall per vèrtexs `VertexColor_MSK` [V], omès
Tots els vertex shaders de capa fan (Preskinned_Mask vs l.38-51): `i = COLOR.g`; mostreja `VertexColor_MSK` (textura
del vertex shader, t0, sampler punt) a `(frac(16·i), floor(16·i)/16)`, canal G; si ≥ 0,01 el vèrtex s'enfonsa a
l'origen de l'objecte (es fa invisible). El GUID per defecte `8f1f209a…` és el mateix `VertexColor_MSK` de
`CHAR_BASE_AlphaTest_VertCut_VT` [V]: és **el sistema de tallar el cos sota la roba** (docs/3d-bg3-motor.md §2). El
motor hi lliga la màscara del personatge. A l'app la malla clonada ja ve amb els trossos amagats tal com el model
original, així que no ho repeteixo.

---

## 1. `VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Preskinned_Mask_01` — 149 usos · **kind `overlay`**
Llegit sencer: `ST_FOR_0_vs.asm` (116 l.), `ST_FOR_1_ps.asm` (274 l.). [V]

Què és: una taca brillant esfèrica sobre el cos (mans que brillen en preparar un conjur, ulls que brillen), centrada en
un punt de l'espai de repòs. Als 135 exemples: 48 són ulls (`Default_Generic_Eye_*`: centre `(-0.0025,0,0)`, radi
0,022, `MaskIntensity` 2,5), la resta mans (`BonePosition` `±0.6 1.2 -0.04`, radi 0,15-1). `Color` sempre `1 1 1 1`.
`basemap` sempre un soroll BC4 (`CausticRings`, `Cloud`…); rampa en 29.
[I] Els ulls: centre a l'origen amb radi de 2-4 cm només té sentit si la malla dels ulls té els vèrtexs de repòs al
voltant de (0,0,0) (malla d'ull amb origen propi); aplicat al cos sencer il·luminaria les plantes dels peus. El
renderitzador ha d'aplicar els `*_Eye_*` només a la malla dels ulls.

### VS → PS [V]
| sortida | contingut |
|---|---|
| o0 | posició de pantalla (vs l.52-57, `cb11[8..11]`) |
| o1, o2, o3 | base de tangents en món desempaquetada del quaternió `NORMAL` (o de `t126`); o1 = normal (l.70-108) |
| o4 | posició de món relativa a la càmera (l.113) → al ps `-v4` normalitzat = direcció a la càmera |
| o5 | **`POSITION` d'entrada = posició de repòs** (l.114) |
| o6.xy | `TEXCOORD0` (UV0) (l.115); o6.z = profunditat lineal / pla llunyà (l.109-112) |

A l'app: `vNormal`, `vViewDir`, `vUv` del contracte + `vRestPos` (§0.5). No hi ha cap dada de partícula.

### Fórmula (ps) — cb1: [0] Color, [1] DynamicParameter, [2] BonePosition_Offset/Switch_InvertFresnel, [3] BonePosition/FresnelPower, [4] _WorldExtents/Switch_Fresnel, [5] 1_Projection_Sub/Pulsing_GM_Speed, [6] 1_Projection_SphereCenter/_Use_Pulse_Opacity_GM_Texture, [7] 2_Projection_Sub/MaskRadius, [8] 2_Projection_SphereCenter/SphereMaskAdjust_ClampMax, [9] Pulsing_GM_Range/Scrolling, [10] _Use_SphereMaskAdjustToSize,_Use_DynZMultMaskRadius,MaskIntensity,_Use_ValuesInParameterForScroll, [11] UV_Scale,Use_StandardUV,MainTexture_Opacity_Power,_Use_MultMainTextureWithOpacity, [12] OpacityMult,UseVT,MainTexture_Power,EmissiveMaskIntensity, [13] _Use_AddEmissiveMask,_Use_Pulse_GM_Texture,_Use_SphereMask_Before_GradientMap,PreRamp_Intensity, [14] PostRamp_Intensity,_Use_ColorRamp.

1. **Fresnel** (l.32-49) [V]: `ndv = min(|N·V|, 1)`; `f = ndv + InvertFresnel·(1−2·ndv)`; `fres = lerp(1, f^FresnelPower, Switch_Fresnel)`.
   (Per defecte i a tots els exemples Switch_Fresnel = 0 → fres = 1.) Compte: sense invertir és **brillant de cara**, no a la vora.
2. **Pols** (l.50-58) [V]: `pulse = lerp(Range.x, Range.y, Pulsing_GM_Texture.r(frac(t·Pulsing_GM_Speed), 0))`;
   `op = lerp(1, pulse, _Use_Pulse_Opacity_GM_Texture) · Color.a`.
3. **Màscara esfèrica** (l.59-79) [V]: `C = BonePosition_Offset + BonePosition`;
   `rad = lerp(vec3(MaskRadius), clamp(_WorldExtents·MaskRadius, 0, ClampMax), _Use_SphereMaskAdjustToSize) · lerp(1, Dyn.z, _Use_DynZMultMaskRadius)`;
   **`R = length(rad)`** (un vector: amb radi escalar R = MaskRadius·√3); `m0 = sat((R − |C − pRepòs|)/R)`;
   `sphere = m0^MaskIntensity`.
4. **UV projectada** (l.80-92) [V]: `vel = lerp(Dyn.xy, Scrolling, _Use_ValuesInParameterForScroll)`;
   `rp = pRepòs − C`; `puv = (dot(rp, 1_Projection_Sub)·dot(C, 1_Projection_SphereCenter), dot(rp, 2_Projection_Sub)·dot(C, 2_Projection_SphereCenter))·UV_Scale + t·vel`;
   `uv = lerp(puv, UV0, Use_StandardUV)`. (Amb els valors per defecte: u = rp.x·C.x, v = rp.z·C.y. Amb `UV_Scale = 0`,
   73 dels 135, la UV és constant: el soroll dona un sol valor.)
5. **Opacitat** (l.93-101, 158-167) [V]: `b = basemap.r(uv)` (BC4, sampler wrap);
   `op ·= sat(lerp(sphere, b^MainTexture_Opacity_Power·sphere, _Use_MultMainTextureWithOpacity)·OpacityMult)`;
   `A = basemap_RGBA.a(UV0)·basemap_A.a(UV0)`; **discard si A < 0,001**; `alfa = sat(op·A·fres)·FadeOpacity`.
6. **Color** (l.168-184) [V]: `e = b^MainTexture_Power + _Use_AddEmissiveMask·m0^EmissiveMaskIntensity`;
   `c = Color.rgb · lerp(1, pulse, _Use_Pulse_GM_Texture) · lerp(1, sphere, _Use_SphereMask_Before_GradientMap) · e · fres`;
   `c = lerp(c, ColorRamp_Texture.rgb(lum(c·PreRamp_Intensity), 0)·PostRamp_Intensity, _Use_ColorRamp)` (lum = Rec.709).
   El color **no** porta la màscara esfèrica (llevat del switch): la forma la dona l'alfa.
7. Boira (l.188-271) omesa; sortida `max((c, alfa), 0)` (l.272).

Mescla: AlphaBlend (§0.1). `twoSided: false`, `depthWrite: false`.

## 2. `VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Fresnel_Default_01` — 27 usos · **kind `overlay`**
Llegit: `ST_FOR_0_vs.asm` (142 l.), `ST_FOR_1_ps.asm` (boira i textura virtual saltades). [V]

VS → PS [V]: o1.xy UV0, o1.z profunditat; o2 = normal de món; o3/o4 tangents; o5 = posició relativa a la càmera;
**o6 = `POSITION` (posició de repòs)** (vs l.137-141).

**Posició (WPO)** (vs l.83-99) [V]: `k = lerp(WPO_Mult, Dyn.w, _Use_DynWForWPOMult)`;
`s = lerp(WPO_PulseSineMinMax.x, .y, sin(t·Pulse_Speed)·0,5+0,5)`; `desp = lerp(N·WPO_Value, N·s, _Use_WPOPulsing)·k·_Use_WPO`
(N = normal de món després del skinning; a l'app normal d'objecte abans del skinning [I], igual si no hi ha escala).
Tots els exemples tenen `_Use_WPO = 0`.

**Pixel** — cb1: [0] DynamicParameter, [1] Color, [2..4] BonePos/WPO, [5] Color_Min/Pulse_Speed, [6] Color_Mid, [7] Color_Max, [8] WPO_PulseSineMinMax/Pulse_SineMinMax, [9] Fresnel_Pow_Pulse_MinMax,UseVT,Fresnel_Pow_Pulse_Sharp, [10] Fresnel_Pow_Pulse,Fresnel_Power,OneMinus_Fresnel,SmoothStep_Max, [11] Opacity_Pulse_Invert,Opacity_Pulse,Basemap_Step,_Use_BasemapStep, [12] SphereMask_*, _Use_OpacitySphereMask, [13] ClipTest,Fresnel_Power_Emissive,OneMinus_Fresnel_Emissive,_Use_DyP_Z, [14] Use_EmissiveMultByOpacityValues,Min_Mid_Exponent,Mid_Max_Exponent,Mid_Position, [15] _VertexColor_x_Fresnel,_Mult_by_VertexColor,_Use_ColorGradient,_Use_GradientMapInstead, [16].x EmissiveMult.
1. Normal: de `normalmap` (A, B, −G a l'espai de tangent; ps l.102-107) o de la textura virtual [V]. **A l'app: `fxCosN()`** (v6.98):
   el mateix mapa sobre la tangent de la malla, o la que surt de les UV si no en porta.
2. `pulse = lerp(Pulse_SineMinMax, sin(t·Pulse_Speed)·0,5+0,5)`; `powMul = lerp(1, lerp(Fresnel_Pow_Pulse_MinMax, pulse^Sharp), Fresnel_Pow_Pulse)` (l.109-121).
3. **Exponent del Fresnel = powMul · Fresnel_Power · Dyn.x** (l.122-123) [V]; `fr = (1 − sat(N·V))^exp`;
   `fr = lerp(fr, 1−fr, OneMinus_Fresnel)`; `op = smoothstep(Dyn.y, SmoothStep_Max, fr)·Color.a·lerp(1, pulse o 1−pulse, Opacity_Pulse)` (l.124-144).
   → Amb `DynamicParameter = 0` (els 19 exemples) l'exponent és 0, `fr = 1` i la capa és **un tint pla de tot el cos** amb
   l'alfa del component. És el flaix taronja de Bless, etc.
4. `A = basemap_RGBA.a·basemap_A.a`; `op ·= lerp(A, A ≥ Basemap_Step, _Use_BasemapStep)` (l.200-208).
5. Esfera opcional (radi `length(clamp(_WorldExtents·SphereMask_Radius, 0, ClampMax))`, posició de repòs) (l.209-226);
   **discard si op < ClipTest**; alfa = op·FadeOpacity (l.227-230).
6. Color (l.298-348): `frE` igual amb `Fresnel_Power_Emissive·Dyn.z` i `OneMinus_Fresnel_Emissive`;
   `s2 = smoothstep(Dyn.y, SmoothStep_Max, lerp(fr, frE, _Use_DyP_Z))`; `base = lerp(Color, Color·s2, Use_EmissiveMultByOpacityValues)`;
   degradat de 3 colors `lerp(lerp(Min, Mid, sat(s2/Mid_Position)^Min_Mid_Exponent), Max, sat((s2−Mid)/(1−Mid))^Mid_Max_Exponent)`,
   multiplicat (switch) per `lerp(Color, Color·s2, _VertexColor_x_Fresnel)`; `c = lerp(base, degradat, _Use_ColorGradient)`;
   `c = lerp(c, GradientMap(lum(sat(base)), 0), _Use_GradientMapInstead)`; `c ·= EmissiveMult`.

Mescla AlphaBlend; DepthState 5 (aquest sí escriu profunditat al joc [I]); a l'app `depthWrite: false`.

## 3. `VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01` — 24 usos · **kind `decal`**
Llegit: `ST_FOR_0_vs.asm`, `ST_FOR_1_ps.asm` (l.1-206) i, per comparar, `ST_DEF_1_ps.asm`, `ST_EMI_1_ps.asm`. [V]

### Com es calcula la UV d'un decal (vàlid per a tots els decals del grup) [V]
- VS (36-39 l.): l'entrada és només `POSITION` d'una caixa; o1.xyz = posició a l'espai de vista, o1.w = profunditat/far,
  o2 = cb0[3] (origen del decal, relatiu a la càmera).
- PS l.28-42: `uvPantalla = SV_Position·cb10[0].zw`; `d = t30.r(uvPantalla)` (profunditat lineal 0..1 de l'escena);
  `pVista = v1.xyz·(far/v1.z)·d` (es reconstrueix el punt de l'escena al llarg del raig); `W = cb12[3..5]·pVista`
  (món relatiu a la càmera); **`local.xz = W·cb0[4..7]`** (inversa de la matriu de la caixa: només x i z, Y és l'eix de
  projecció); **`u = (local.x + 0,5)·cb0[8].x + cb0[8].z`, `v = (0,5 − local.z)·cb0[8].y + cb0[8].w`**.
  La caixa és la unitat (−0,5..0,5); cb0[8] = (1,1,0,0) normalment [I] (deu ser `Tiling X/Y` del component).
- La passada DEF (`ST_DEF_1_ps` l.40-46) a més **descarta fora de la caixa** (`|local| > 0,5` en qualsevol eix) i fa
  esvair per l'angle de la normal respecte de l'eix del decal (cb0[9], cb0[13].z) [V]. La FOR no ho fa (la deu limitar
  el motor) [I].
- **A l'app**: un `PlaneGeometry(amplada, llargada)` girat −90° en X, a terra a la posició del decal, dona exactament
  `vUv = (local.x + 0,5, 0,5 − local.z)` [V, és la convenció de three]. Mida = `Dimensions` × `Uniform Scale` del
  component [I]. Si es fa amb una caixa i la profunditat de l'escena, cal calcular `vUv` amb la fórmula de dalt i
  descartar fora de la caixa.
- `|N.y|` (normal de la superfície de l'escena, de les derivades de W, l.43-52) fa `UpAngleFade`: a l'app `vNormal.y`.
  L'alçada del píxel respecte del decal (`W.y − origen.y`, l.53-54) fa `Height`/`HeightEXP`: a l'app
  `vWorldPos.y − vDecalOrigin.y` (0 en un quadre pla).
- Al joc el decal «Deferred» es pinta amb la passada DEF (enfosqueix el G-buffer) + EMI (color emissiu, mateixa fórmula
  que FOR però alfa × cb0[9].w) [V per les sortides]. Faig servir la FOR (igual de color i alfa) i ometo la DEF.

### Fórmula (ps) — cb1: [0] Dyn, [1] _MeshVertexColor, [2] UV_Center/MaskTiling, [3] MaskScrollingSpeed/DistortionTiling, [4] DistortionScrollingSpeed/Tiling, [5] ScrollingSpeed/FadeOut_SmoothStep, [6] FadeInMiddle_SmoothStep,NonPolarMaskTexture_Power,MaskIntensity, [7] PolarUVExp,_Fix_FlippedUV,MaskTexture_Power,MaskTexture_Power_DyP_Y, [8] Distortion_Invert,_Temp_Distortion_Debug,DistortionIntensity,MainTexture_is_RGB, [9] MainTexture_Power,Switch_ClampUvInput,MaskFadeOutExp,Switch_UseFadeOutUseSmoothStep, [10] Switch_UseFadeInMiddle,Switch_DynXSmoothStepMaxUseBaseValue,Switch_AnimateFadeInMiddle_SmoothStepMin_DynX,OpacityMult, [11] UpAngleFade,Height,HeightEXP,Use_WorldSpace_HeightFalloff, [12] AlphaClip,EmissiveToColor,Intensity,PostRamp_Intensity, [13] PostRamp_EXP,Switch_UseColorRamp.
1. `npm = NonPolarMask.r(uv)^NonPolarMaskTexture_Power` (l.55-59).
2. Polars (l.62-98): `q = 2·(uv + UV_Center) − 1`; `r = |q|`; `radial = 1 − (1−r)^PolarUVExp`;
   `ang = (atan2(q.y, q.x) + π)/2π`; `pa = (radial, ang)`, `pb = (r, ang)` (intercanviats si `_Fix_FlippedUV`).
3. Màscara (l.99-108): `m = sat(MaskTexture.r(pa·MaskTiling + t·MaskScrollingSpeed) + 1 − sat(MaskIntensity))^lerp(MaskTexture_Power, Dyn.y, …DyP_Y)`.
4. Distorsió (l.109-117): `d = DistortionTexture.r(pb·DistortionTiling + t·DistortionScrollingSpeed)` (0..1, no centrada),
   invertible; `uvMain = (pa + d·DistortionIntensity)·Tiling + t·ScrollingSpeed`.
5. `c = MainTexture(uvMain)` (rgb si `MainTexture_is_RGB ≥ 0,01`, si no rrr) `^MainTexture_Power`; `v = m·c·npm` (l.118-130).
6. Vora (l.131-155): `rr = lerp(r, min(r,1), Switch_ClampUvInput)`; `vora = lerp((1−rr)^MaskFadeOutExp, smoothstep(FadeOut.x, FadeOut.y, 1−rr), Switch_UseFadeOutUseSmoothStep)`;
   × (switch) `smoothstep(FadeInMiddle.x, .y, min(r,1))`; `v ·= vora`.
7. Anell animat per Dyn.x (l.157-167): `v = lerp(v, v·smoothstep(Dyn.x, lerp(Dyn.x+0,4, FadeInMiddle.y, switch), min(r,1)), Switch_Animate…DynX)`.
8. **Opacitat** (l.168-189): `o = v·Dyn.w·OpacityMult·upFade·alçada`; discard si **algun** canal de `o` < AlphaClip;
   **alfa = o.r**·FadeOpacity. Cal `Dyn.w > 0`.
9. **Color** (l.190-203): `col = lerp(_MeshVertexColor, _MeshVertexColor·c, EmissiveToColor)·v·Intensity` (v sense Dyn.w ni
   alçada); rampa opcional `(ColorRamp(lum(col),0)·PostRamp_Intensity)^PostRamp_EXP`.

## 4. `VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_Default_01` — 16 usos · **kind `decal`**
Llegit `ST_FOR_1_ps.asm` l.1-99. UV com al §3 (l.28-38) [V].
cb1: [0] Dyn, [1] _MeshVertexColor, [2] OpacityPower,UseRGBA,Erosion_Softness,Switch_UseDynYForSoftness, [3] Switch_UseDynXForErosion,OpacityMultiplier,UpAngleFade,ClipTest, [4] EmissivePower,TextureAmount_Switch_OneMinusTheTexture,PreRamp_Power,TextureAmount.
- `T = Texture(uv)` (wrap, amb mip). `op = lerp(T.r^OpacityPower, T.a^OpacityPower, UseRGBA)` (l.49-55).
- Erosió: `op = lerp(op, min(smoothstep(Dyn.x, Dyn.x + lerp(Erosion_Softness, Dyn.y, switch), op), 1), Switch_UseDynXForErosion)` (l.56-66).
- `op = sat(op·Dyn.w·OpacityMultiplier)·upFade`; discard si < ClipTest; alfa = op·FadeOpacity (l.67-76).
- Color (l.77-95): `c = lerp(T.r^EmissivePower, T.rgb^EmissivePower, UseRGBA)`, invertible, `^PreRamp_Power`;
  **`col = lerp(_MeshVertexColor, _MeshVertexColor·ColorMap(lum(c), 0), TextureAmount)`**: sense rampa la textura només
  dona la forma (alfa) i el color és el del component.

## 5. `VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_FresnelScroll_GradientMap_Preskinned_SphereMask_01` — 11 usos · **kind `overlay`**
Llegit `ST_FOR_0_vs.asm` (igual que el §1: o1 = posició de repòs, o2.xy UV0, o3 normal, o6 posició relativa a la
càmera) i `ST_FOR_1_ps.asm` sense VT ni boira. [V] És el vel de Mage Armor / Shield / Cure Wounds.
cb1: [0] Dyn, [1] Color (`1 1 1 0`!), [2] BonePosition_Offset/SphereMask_Radius, [3] BonePosition/ClampMax, [4] _WorldExtents/SphereMask_Intensity, [5] UseVT,FresnelScroll_Power,_Use_DynParamXScroll,FresnelScroll_Speed, [6] FresnelScroll_Mult,FresnelBorder_Power,FresnelBorder_Mult,OpacityMult, [7] Fade_Distance,Fade_Scale,_Use_BypassCameraFade,GradientMap_Contrast, [8] _Use_GradientMap,EmissiveMult,_Use_DynYForEmissiveMult.
1. Esfera (l.42-58): `R = length(clamp(_WorldExtents·SphereMask_Radius, 0, ClampMax))`, `sph = sat((R − |C − pRepòs|)/R)^SphereMask_Intensity`.
2. Fresnel que corre (l.127-149): `om = 1 − sat(N·V)`; `ex = lerp(FresnelScroll_Power, Dyn.x, _Use_DynParamXScroll)`;
   `sc = min(frac(t·FresnelScroll_Speed)·2, 1)·(1 − _Use_DynParamXScroll)`; **`curve = FresnelScroll_RampCurve.r(sc + 1 − om^ex)`**
   (corba BC4 `Gradient_Curve_Wisp`, mostrejada a (x, x), wrap); `border = om^FresnelBorder_Power·FresnelBorder_Mult`;
   `o0 = sat(curve·FresnelScroll_Mult + border)`; `o = sat(min(o0·sph, 1)·OpacityMult)`.
3. **Distància a la càmera** (l.150-157): `cf = sat((dist + Fade_Distance)·Fade_Scale)` (Fade_Distance negatiu → s'apaga de
   prop); `a = lerp(o·Color.a·cf, o·Color.a, _Use_BypassCameraFade)`. **L'he mantingut** (uniform `uFxCameraFade = 1`; posar 0
   per ometre-ho, com permet el brief) perquè 4 dels 5 exemples el fan servir; compte que amb càmeres a < 5 m l'efecte es veu
   més fluix.
4. Alfa del personatge: discard si `A·A < 0,001`; `alfa = sat(a·A)·FadeOpacity` (l.213-221).
5. Color (l.289-314): `e = min(o0·sph, 1)^GradientMap_Contrast`; `col = lerp(Color.rgb, GradientMap_Texture(e, 0), _Use_GradientMap)·lerp(EmissiveMult, Dyn.y, …)`.
   [V] Les dues lectures del normal map fan servir canals diferents (A,B,−G a l.120-125; B,G,−R a l.282-287); a l'app totes dues
   són `fxCosN()` (v6.98) [I].

## 6. `VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_Ramp_Shockwave_01` — 9 usos · **kind `decal`**
Llegit `ST_FOR_1_ps.asm` l.1-215. UV com al §3. Raster 0 (dues cares). [V]
cb1: [0] _MeshVertexColor, [1] Dyn, [2] DistortionTiling/Speed, [3] Layer1_Tiling/Speed, [4] Layer2_Tiling/Speed, [5] Mask_Exp,MaskFadeOutExp,Mask_Smoothness,Shockwave_TimeSpeed, [6] _Use_ShockwaveUseTimeToScroll,PolarUVExp,Layer1_Flip90UV,Distortion_Flip90UV, [7] UV_Scrolling_Use_DyP_Y,Layer1_DistortionIntensity,Layer2_Flip90UV,Layer2_DistortionIntensity, [8] _Layer_2_Intensity,Layers_One_Minus,Texture_Mix,Texture_Mix_DyP_Z, [9] Shockwave_Ramp_Exp,SecondWaveTimeOffset,_Use_AddSecondWave,Opacity_Exp, [10] _Opacity_Exp_DyP_W,AlphaClip,UpAngleFade,Height, [11] HeightEXP,Use_WorldSpace_HeightFalloff,Opacity,Emissive_Intensity, [12] Emissive_Mult_Alpha_Intensity,PostRamp_Intensity,PostRamp_EXP,Switch_UseColorRamp.
1. `mask = Mask_Texture.r(uv)^Mask_Exp`; `q = 2uv−1`, `r = |q|`; `vora = smoothstep01((1 − min(r,1))^MaskFadeOutExp / Mask_Smoothness)` (l.56-74).
2. **Front d'ona**: `tw = lerp(Dyn.x, frac(t·Shockwave_TimeSpeed), _Use_ShockwaveUseTimeToScroll)`; `w = r + 1 − 2·tw` (l.75-81).
   Per defecte el radi de l'ona el mana **Dyn.x** (la corba `Dynamic Value` X del component, 0 → 0,1 a Bless).
3. Polars (`radial`, `ang`) amb intercanvis `*_Flip90UV` per capa (l.82-114). Desplaçaments: `lerp(frac(t·vel), vel·Dyn.(x|y), UV_Scrolling_Use_DyP_Y)`
   (distorsió amb Dyn.x, capes amb Dyn.y) (l.115-135).
4. `d = DistortionTexture.r`; capa 1 i 2 = `LayerN_MainTexture.r((polar + (d, d−1)·LayerN_DistortionIntensity)·Tiling + desplaçament)` (l.120-136).
5. `n = ((L2−0,5)·_Layer_2_Intensity + 0,5)·L1`; `n = lerp(2n, 1−2n, Layers_One_Minus)·2 − 1`; `mix = lerp(Texture_Mix, Dyn.z, …DyP_Z)` (l.137-145).
6. `w1 = Ramp_Texture.r(sat(n·mix + w)^Shockwave_Ramp_Exp, 0)`; segona ona igual amb `SecondWaveTimeOffset`; `ones = (w1 + _Use_AddSecondWave·w2)·vora` (l.146-167).
7. **Opacitat** (l.168-196): `op = (ones·mask)^lerp(Opacity_Exp, Dyn.w, …)`; discard < AlphaClip; `× upFade × alçada`; `sat(·Opacity)`;
   `× _MeshVertexColor.a`; **`× round_pi_sat(Dyn.w)`** (= 0 si Dyn.w ≤ 0, 1 si no); `× FadeOpacity`.
8. **Color** (l.197-211): `col = _MeshVertexColor.rgb · lerp(1, mask·ones, Emissive_Mult_Alpha_Intensity) · Emissive_Intensity · alçada`; rampa opcional com al §3.

## 7. `VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_VerticalWPO_Biplanar_2Layers_Panning_01` — 7 usos · **kind `overlay`**
Llegit `ST_FOR_0_vs.asm` (126 l.) i `ST_FOR_1_ps.asm` sense VT ni boira. [V] Foc que puja pel cos (Burning Hands, Fireball).
No fa servir la posició de repòs: o2 = posició de món relativa a la càmera, **o3 = cb0[3] (origen de l'objecte)**, o4 normal.
- **WPO** (vs l.82-83, 98): `desp = (N.x, sat(N.y), N.z)·WPO_Scale` en món. Tots els exemples: `WPO_Scale = 0 0 0`.
- `rel = W − origen` (ps l.35-36, 109). `t = temps·Time`.
- Biplanar (l.111-134), per a cada capa: `a = Tex.r((rel.z, −rel.y)·Tiling + t·Panning)` (pla ZY), `b = Tex.r((rel.x, −rel.y)·Tiling + t·Panning)` (pla XY);
  `w = max(|N| − min(TightenFactor, 0,576), 0)`; `n = (a·w.x + b·w.z)/(w.x + UseVerticalCap·w.y + w.z)` (la «tapa» no té textura:
  només enfosqueix les cares horitzontals).
- `n = (min(n1, n2)·Pre_GradientIntensity)^ContrastPower` (l.135-140).
- Fresnel en campana (l.208-221): `f = (1 − sat(N·V))^FresnelPower`; `op = f²·(1−f)·n·A`; discard si `op·Color.a < Clip`; alfa = op·Color.a·FadeOpacity.
- Color (l.227-236): `g = n^lerp(ContrastPower, Pre_GradiantPower, floor(Use_Pre_GradiantPower))`; **`col = GradientMap(g, g)·Color.rgb·Brightness`** (rampa mostrejada a (g, g)).
A l'app: l'origen de l'objecte surt de `modelMatrix[3]` al `vertexChunk` (varying `vObjOrigin`).

## 8. `VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_GradientMap_Mask_Noise_Rotating_Threshold_01` — 5 usos · **kind `decal`**
Llegit `ST_FOR_1_ps.asm` l.1-141. UV com al §3 (l.38-44). [V] Glifs de terra (Bless, Druid).
cb1: [0] Dyn, [1] _MeshVertexColor, [2..4] ColorGradient_ColorMin/Mid/Max + Height, HeightEXP, Use_WorldSpace_HeightFalloff, [5] Noise01_UVOffset/TextureUV, [6] Noise02_UVOffset/TextureUV, [7] Noise01_TextureRotatorSpeed,Noise01_TexturePower,Noise01_TextureMultiply,Noise02_TextureRotatorSpeed, [8] Noise02_TexturePower,Noise02_TextureMultiply,_Use_Noise02_GreenChannel,OpacityMult, [9] Fade_Distance,Fade_Scale,_Use_CameraFade,ClipTest, [10] Contrast,_Use_DynYToModulateContrast,PreRamp_EmissiveMult,_Use_GradientMap, [11].x EmissiveMult.
- Soroll 1 (l.54-70): UV girada al voltant del centre (0,5, 0,5) un angle `t·Noise01_TextureRotatorSpeed` (rad), `× Noise01_TextureUV`; `n1 = R^Power·Multiply`.
- `MainMask_Texture` (R, G) a la UV del decal; `v = n1·M.r` (l.71-72).
- Soroll 2 (l.73-91): girat `0,5·t·Noise02_TextureRotatorSpeed`; `v += _Use_Noise02_GreenChannel·M.g·(n2 − v)`.
- **`v = lerp(v, M.r + _Use_Noise02_GreenChannel·M.g, Dyn.x)`** (l.92-94): Dyn.x passa de soroll a glif sencer.
- `th = ThresholdMask.r^Dyn.z`; `a = th·Dyn.w·v·alçada·OpacityMult`; esvaïment opcional per càmera
  `sat(1 − (dist + Fade_Distance)·Fade_Scale)` si `_Use_CameraFade` (0 a tots els exemples); discard < ClipTest (l.95-113).
- Color (l.114-137): `g = sat((v·th)^lerp(Contrast, Dyn.y, …)·alçada)`; degradat de 3 colors (Min→Mid amb `min(2g,1)`, →Max amb `max(2g−1,0)`)
  o `GradientMap(g·PreRamp_EmissiveMult, 0)` si `_Use_GradientMap`; `× EmissiveMult × _MeshVertexColor`.

## 9. `BASE_AlphaTest_FX_VT` — 5 usos · **kind `model`** (no és capa ni decal)
Material base del motor, il·luminat (ShadingModel 0), opac amb tall (Blend 7, Depth 5) i textura virtual. El fan servir
malles d'efecte (`VFX_Static_Leaves_01`, `VFX_Static_WildShape_Debris_01`, a Entangle) [V].
- `ST_DEF_1_ps.asm` (G-buffer) [V]: normal de la capa NM de la textura virtual (t1; l.74-92), albedo = capa BM (t2 array, l.112-114),
  capa PM a o1.w/o2 (l.125-158), `o2.y = sat(SeeThroughEnabled)`.
- `ST_DEP_1_ps.asm` [V]: **discard si alfa(BM) · seeThrough < 0,5** (l.107-111); `seeThrough` = 1 si `SeeThroughEnabled ≠ 1`; si és 1 fa un
  tramat amb la textura sense nom (t2, a UV·2) i dues càpsules de cb7 (veure el personatge a través de les fulles). Els exemples tenen 0.
- A l'app: `t_BaseColor` (mapa de color del model, l'ha de posar el renderitzador) `.rgb × vColor`, tall a 0,5, sense llum [I: el joc l'il·lumina;
  el contracte no vol llum d'escena].
- `ST_FOR_1_ps.asm` (982 l., il·luminació forward completa) no llegit: no cal per a un material opac.

---

## 10. Famílies no traduïdes (shaders extrets, no llegits)
Els `.asm` de totes són a `build/shaders/<font>/` (`all`), però no les he traduït per prioritat (1-3 usos cadascuna).
A `capes.ts` hi ha dues **reserves [I] que no són el shader del joc**, i ho diuen al camp `font`:
`VFX_OverlayMaterial_*` (vel de Fresnel amb `vColor`) i `VFX_Decal_*` (la primera textura de forma de l'efecte, canal R,
com a alfa × `vColor`). Les famílies exactes registrades a dalt tenen prioritat sobre les reserves.

## 11. Taula final

| # | família (usos) | kind | llegit | notes |
|---|---|---|---|---|
| 1 | Overlay Preskinned_Mask_01 (149) | overlay | **[V]** vs+ps FOR | cal `vRestPos` (bind pose); Color = component [I]; VT, boira i VertexColor_MSK omesos |
| 2 | Overlay Fresnel_Default_01 (27) | overlay | **[V]** vs+ps FOR | exponent Fresnel = ·Dyn.x → amb Dyn 0 és un tint pla; WPO per normal al vertexChunk; normal map → `fxCosN` (v6.98) |
| 3 | Decal PolarUV_UVDistortion_01 (24) | decal | **[V]** ps FOR (+DEF/EMI comparats) | UV de la caixa documentada; cal Dyn.w > 0 |
| 4 | Decal Default_01 (16) | decal | **[V]** ps FOR | sense rampa, color = component |
| 5 | Overlay FresnelScroll_GradientMap_Preskinned_SphereMask_01 (11) | overlay | **[V]** ps FOR (vs = el de l'1) | Color material alfa 0 → cal color del component; fade de càmera mantingut |
| 6 | Decal PolarUV_UVDistortion_Ramp_Shockwave_01 (9) | decal | **[V]** ps FOR | radi de l'ona = Dyn.x; apagat si Dyn.w ≤ 0 |
| 7 | Overlay VerticalWPO_Biplanar_2Layers_Panning_01 (7) | overlay | **[V]** vs+ps FOR | origen de l'objecte via modelMatrix |
| 8 | Decal GradientMap_Mask_Noise_Rotating_Threshold_01 (5) | decal | **[V]** ps FOR | cal Dyn.w > 0 |
| 9 | BASE_AlphaTest_FX_VT (5) | model | **parcial** (DEF+DEP sí, FOR no) | cal `t_BaseColor`; sense llum |
| 10 | Decal AlphaBlend_FX_MotionVector_Threshold_Normal_01 (3) | decal | no llegit | reserva genèrica |
| 11 | Decal AlphaTest_Unlit_Emissive_UvDistortion_MotionVector_Threshold_Normal_01 (1) | decal | no llegit | reserva genèrica |
| 12 | Decal AlphaBlend_Base_Burning (1) | decal | no llegit | reserva genèrica |
| 13 | Decal GradientMap_SubUV_FrameBlending_MotionVector_01 (1) | decal | no llegit | reserva genèrica |
| 14 | Overlay SceneColor_Fresnel_DepthBlend_WPO_01 (2) | overlay | **[V]** | `capes2.md` §8–10 |
| 15 | Overlay Triplannar_DynamicParamWPO_01 (1) | overlay | no llegit | esborrany [I]: `capes3.md` §taula, fila 3 |
| 16 | Overlay PreskinnedUV_PolarUV_MultiLayerTexture_01 (1) | overlay | **[V]** | `capes2.md` §8–10 |
| 17 | Overlay AlphaErosion_SphereMask_GradientMap_01 (1) | overlay | no llegit | esborrany [I]: `capes3.md` §taula, fila 6 |
| 18 | Overlay AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01 (1) | overlay | no llegit | esborrany [I]: `capes3.md` §taula, fila 1 |
| 19 | Overlay Emissive_Unlit_SphereMask_GradientMap_MultiTexture_Panning_01 (1) | overlay | no llegit | esborrany [I]: `capes3.md` §taula, fila 2 |
| 20 | Overlay DefaultLit_AlphaErosion_UVDist_Glow_Preskinned_Decal_01 (1) | overlay | no llegit | esborrany [I]: `capes3.md` §taula, fila 4 |
| 21 | Overlay AlphaErosion_ScreenSpaceUV_MultiLayerTexture_Panning_Electricity_01 (1) | overlay | no llegit | esborrany [I]: `capes3.md` §taula, fila 5 |
| 22 | Overlay Fresnel_WPO_InvisibleStatus_01 (1) | overlay | **[V]** | `capes2.md` §8–10 |
