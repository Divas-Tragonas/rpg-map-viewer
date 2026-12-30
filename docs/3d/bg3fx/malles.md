# Shaders del joc — grup «malles» (materials de malla d'efecte)

Fitxer: `src/lib/three/bg3fx/materials/malles.ts` (a `D:\DIVAS\magies-wt`). Els shaders s'han extret amb
`tools/divas3d/vfx_shader.py <Mat> FOR STI_FOR` (DIVAS_WORK = `D:\DIVAS\DIVASRPG3D_prova_magies`), i els fitxers
citats són a `D:\DIVAS\DIVASRPG3D_prova_magies\build\shaders\<Mat>\`: `FOR_0_vs.asm`, `FOR_1_ps.asm` (Model,
`_ST_FOR`) i `STI_FOR_*.asm` (ParticleSystem amb malla). Els números de línia són els del fitxer .asm.

Notació: **[V]** llegit al shader (cito fitxer/línies); **[I]** suposició (i per què).

---

## 0. Convencions comunes (aplicades a totes les famílies)

### 0.1 Constants del motor
- `cb13[0].x` = temps global dels shaders → `uTime` [V] (tots els PS/VS el fan servir així per als panning).
  `cb13[0].y ≠ 0` posa el color a 0 (mode del motor); s'ignora.
- `cb1` = paràmetres del material [V] (l'eina anota cada `cb1[i].c` amb el nom del paràmetre).
- `_MeshVertexColor` (cb1, Model) / COLOR d'instància (STI) = **color del component o de la partícula** → `vColor` [V]
  (al STI el PS és idèntic al FOR canviant `cb1[_MeshVertexColor]` per l'entrada `v1` de color d'instància).
- `DynamicParameter` (cb1, Model) / paràmetre dinàmic d'instància (STI) → `vDyn` [V]. Al Model ve de les 4 corbes
  `Model Appearance.Dynamic Value` del component; a la partícula, de `Material Appearance.Dynamic Value` [V als .lsj];
  els `Modifier X..W` del component probablement multipliquen [I].
- `FadeOpacity` = `cb0[4].y` (FOR, offset 68 al `ShaderDesc_StaticForward` del .lsj) / `cb0[0].w` (STI): multiplica
  l'alfa final [V]. Aquí = 1 (el renderitzador el pot posar a `vColor.a`).
- Omès a tot arreu (permès pel brief): boira volumètrica (t24), llum ambient/boira de color (t25/cb6/cb12,
  paràmetres `Fog*`). `FogAmount`, la llum PBR i l'ombra del sol hi són des de la v6.98 (`fxEnvLight`, `fxPbr`). El soft depth (t30) el posa material.ts des de la v6.98
  (`softDistance`); la refracció (t29) i la profunditat inversa, `fxSceneAt`/`fxSceneGap` (docs/3d-bg3-lsfx.md §7.2).

### 0.2 Estat de blend / cares / profunditat (com se sap)
Llegit del .lsj del material font (`build\shaders\raw\lsj\<Mat>.lsf.lsj`):
- `BlendStateID`: 0 = AlphaBlend, 1 = Additive, 7 = opac (AlphaTest, o refracció que barreja ella mateixa amb el
  color de l'escena t29) [V per correlació amb els noms de tots els materials].
- `RasterizerStateID`: 0 = dues cares, 1 = una cara [V per correlació: HLOD_TwoSided/pèl = 0, CHAR_BASE_VT i
  «NoTwoSided» = 1, `Panning_UVDistortion_TwoSided` = 0 vs `Panning_UVDistortion` = 1]. **Atenció**: Slash, Cone i
  NoDepthWrite_Refraction tenen 1 malgrat dir «TwoSided» al nom — les seves malles (`…_2Sided_…`, `…_DoubleSided_…`)
  ja porten la geometria duplicada. 6 = desconegut (ERO_WPO), tractat com a dues cares [I].
- `DepthStateID`: 6 = sense escriure profunditat, 5 = escriu [I per correlació amb els noms NoDepthWrite/AlphaTest].

### 0.3 Atributs de vèrtex i color de vèrtex de la malla
- La signatura d'entrada dels VS diu què es llegeix [V]. Slash, Cone, VAT_Mesh, Refraction, Panning_UVDistortion,
  BillboardCamera, AlphaTest_Lit…: `POSITION, SV_VertexID, TEXCOORD0, NORMAL (QTangent xyzw)` (VAT: + `TEXCOORD1`).
  **No llegeixen COLOR**: el color de vèrtex de la malla NO multiplica el del component.
- Només el llegeixen els materials amb `VertexColorEnabled=True` (noms VC / VertexColor / VertexAlpha):
  ERO_WPO (`R` com a erosió), Rotating_Treshold (`R/G` pesos de soroll, `B` bandes), VertexAlphaFlashes (`A` =
  moment del flaix).
- **Problema al renderitzador**: `VERTEX` (bg3fx/material.ts) fa `vColor = iColor * color` amb `FX_MESH`. Les malles
  de ray_of_frost `VFX_Static_Curve_Trail_Spell_012` i `VFX_Static_Dome_Ogive_*` porten `COLOR_0` amb RGB de 0 a 1
  (comprovat al GLB), que enfosquiria el Slash. **Solució ja dins malles.ts** (sense tocar el renderitzador): cada
  família rep un `vertexChunk` embolcallat (`meshChunk`) on `fxPosition` copia `color` al varying propi
  `vMeshColor` i després fa `#define color vec4(1.0)`, de manera que el `vColor = iColor * color` de main() queda
  `= iColor`. Els shaders que necessiten el color de vèrtex el llegeixen com a `MESH_COLOR` (= `vMeshColor` amb
  FX_MESH, 1 sense). Si el renderitzador separa ell mateix els dos colors, es pot treure.
- `fxPosition` es crida al començament de main(), abans d'escriure els varyings: els chunks llegeixen els atributs
  (`uv`, `uv1` amb FX_MESH, `iDyn`, `iPos`, `iQuat`, `iScale`), no `vUv1`/`vDyn`. No hi ha `modelMatrix` útil: la
  transformació d'objecte és la de la instància (mode 1: `iPos + qrot(iQuat, rotZ(iPos.w)(p·iScale))`); `fxW2O`
  converteix un desplaçament de món a espai d'objecte d'aquesta instància. Els modes 0/2 (billboard/estirat) no
  tenen sentit per a aquestes malles.

### 0.4 Noms d'uniforms — **bloquejant per al renderitzador**
- Molts paràmetres comencen per `_` (`_Use_DebugMode`, `_Layer_1_Map`, `_Switch_SeparateEdgeYSize`,
  `_Dist_use_Dyp_W`…). El renderitzador fa `'u_' + glslName(k)` → `u__Use_DebugMode`, i ANGLE/WebGL **rebutja els
  identificadors amb `__`** («identifiers containing two consecutive underscores are reserved»; comprovat al Chromium
  WebGL2). Amb el renderitzador actual, el Slash (i qualsevol material amb aquests paràmetres) **no compila**.
- malles.ts fa servir `uid()`: `('u_' + nom).replace(/[^A-Za-z0-9_]/g,'_').replace(/_{2,}/g,'_')` →
  `u_Use_DebugMode`, `t_Layer_1_Map`. **Cal que el renderitzador generi els noms igual** (col·lapsar `_{2,}` DESPRÉS
  d'afegir el prefix). Mentrestant, cada família passa els valors a `spec.uniforms` amb aquests noms (`uni()`).
- El renderitzador declara els uniforms a partir de les dades del material i dels `t_`/`u_` que troba al
  *fragment* shader. Per als uniforms que només usa el VS, `reg()` els anomena en un comentari del FS
  (textures → sampler2D, escalars → float). Els **vectors només-VS** (VAT: `4_ActivePixels_XY`, `5_PaddeSize_XY`,
  `3_Position_Max_Min`, `Particles_Size_Var_MinMax`; ERO_WPO: `WPO_Tiling`, `WPO_Scrolling`) han de venir a les dades
  del material; si no, el VS no compila. Millor: que el renderitzador escanegi també el `vertexChunk` i agafi el tipus
  de `spec.uniforms` (els vectors hi són com a arrays de 2/3/4).
- `materials/index.ts` encara no importa `./malles` (només `./capes`): cal afegir `import './malles';`.

### 0.5 Comprovacions fetes
- `npx tsc --noEmit -p D:\DIVAS\magies-wt`: cap error a malles.ts.
- Compilació i enllaç WebGL2 (Chromium/ANGLE) de cada família amb el `VERTEX` real de material.ts, `FX_MESH`,
  el `strip()` del renderitzador i els noms de `uid()`: totes OK.

---

## 1. Slash — `VFX_Model_AlphaBlend_Unlit_FX_TwoSided_Panning_UVDistortion_Mask_ScrollingMask_Slash_01` (60 usos) — [V]
Malles de ray_of_frost: `VFX_Static_Curve_Trail_Spell_012`, `Dome_Ogive`. FOR_1_ps.asm línies 33-195 (capes) i
237-268 (sortida); STI idèntic canviant `_MeshVertexColor`→`v1`, `DynamicParameter`→`v3`.

Atributs: només UV0 (+ normal per al Fresnel opcional). Color de vèrtex: no [V].

1. **Capa 1** [V]: `uvL1 = mix(uv·Layer1_UV + T·Layer1_Pan_Speed, Layer1_UV·uv + scrollOff, Layer1_Use_DynParameter_Y)`,
   `scrollOff = mix(Layer1_Scroll_From_To.x, .y, Dyn.y) · Layer1_Scroll_Axis_XY`. Amb `Layer1_Use_DynParameter_Y=1`
   (el cas habitual) el desplaçament el dona la **corba Dyn.y**, no el temps.
2. **UV de màscara (scrolling mask)** [V]: `muv = (uv − piv)/Mask_UV + piv + MASK_T·Mask_Scroll_Axis_XY + Mask_StartOffset`,
   `piv = sat(Mask_UV_ScalePivot)`, `MASK_T = mix(Mask_Scroll_From_To.x, .y, mix(Dyn.x, fract(T·Mask_GPU_Time_Speed), Mask_Use_GPU_Time))`.
   És el que fa avançar el tall del Slash: **Dyn.x** (o el temps) fa córrer la màscara al llarg de l'UV.
3. **Distorsió** [V]: `d = DistortionMap.r(uv·DistortionMap_UV + mix(T·DistortionMap_Pan, Dist_DynParameter_Y_Intensity·scrollOff, Dist_Use_DynParameter_Y))`;
   `dv = (mix(d,1−d,Invert_Distortion)·2−1) · mix(1, mix(d,1−d,Invert_Dist_SelfMasking), Distortion_SelfMasking) · ramp`
   (`ramp = Distortion_Ramp.r(frac(muv.y))` si `Distortion_Use_Ramp`); `dOff = dv · Distortion_Intensity · mix(1, Dyn.w, _Dist_use_Dyp_W)`.
4. **Capa 2** de la **mateixa** textura `_Layer_1_Map` [V]: UV `Layer_2_UV·uv + Layer_2_UV_Offsets` + (temps·`Layer_2_Pan_Speed` o
   `Layer2_DynParameter_Y_Intensity·scrollOff`) + dOff. Barreja MULT = `2·L1·((L2−0,5)·op+0,5)`, ADD = `L1 + op·L2`
   (`Layer_2_Blend_MULT_or_ADD`), activada per `_Use_Layer_2`. `Layers_Use_RGB` = 0 → canal R.
5. **Contrast** [V]: `L = sat(pow(L, mix(Layers_Power, Dyn.z, Layers_Power_Use_DynParameter_Z)))` o smoothstep
   (`Layers_Use_Smoothstep`). **Amb `Layers_Power_Use_DynParameter_Z=1` i Dyn.z=0 → L=1 a tot arreu**: el renderitzador
   ha de passar les corbes Dynamic Value.
6. **Màscara** [V]: `m = Mask_Map.r(muv + Mask_Use_Distortion·dOff)`, retallada fora de [0,1] de `muv` (vora baixa sempre,
   alta × `Mask_UV_Bound`), `pow(m, Mask_Sharpness)`; `L *= m`.
7. **Sortida** [V]: vores `smoothstep(EdgeMask)` a X/Y (opció de mida Y separada `_Switch_SeparateEdgeYSize`), Fresnel
   opcional (smoothstep de |N·V|); `A = sat(edge·L·C.a·Opacity_Multi)`; descarta si algun canal < `Alpha_Clip`;
   `alpha = A.x`. Color = `C.rgb` (per defecte) o `C.rgb·L^contrast` (`Multiply_Color_With_Alpha`), rampa opcional
   `MaskUV_GradientMap` per luminància. Mode debug (`_Use_DebugMode`) reproduït.
- Blend: alpha (B0), una cara (R1), sense escriure profunditat (D6) [V lsj].
- Dades: `vDyn` (x = avanç de la màscara, y = desplaçament de capes, z = potència, w = distorsió) **imprescindible**.

### 1b. `…_ScrollingMask_GradientMap_Slash_01` (14 usos) — [V]
Mateixes capes. Diferències [V FOR_1_ps.asm]: `MASK_T` inclou `fract((C.r + Mask_GPU_Time_Speed)·Mask_GPU_Time_R_Offset + T·speed)`
(el R del color del component desfasa el temps); `L = min(L,1)`; Fresnel `pow(1−sat(N·V), FresnelPower)` amb opció
invertida; esvaïment prop de càmera; color = `mix(GradientMap_Map[lum(EL^Contrast_Before_GradientMap)], EL, _Use_GMOrRGBFromLayer)
× mix(C.rgb, 1, Mask_GPU_Time_R_Offset) × Emissive_Mult`. Blend alpha, una cara.

### 1c. `…_Refraction_FX_…_Slash_01` (2 usos) — parcial
Capes iguals [V]; el joc pinta opac (B7, D5) barrejant amb el color de l'escena distorsionat per `RefractionNormalMap.xy·L.xy·C.w·Refraction_Intensity`
(`rgb = mix(escena, col, a)`). Aquí: alpha blend sense refracció (no hi ha textura d'escena) [I].

## 2. VAT_Mesh — `VFX_Model_AlphaBlend_Unlit_Emissive_WPO_VAT_Mesh_01` (46 usos) — [V]
VS: FOR_0_vs.asm 24-78 (entrades `TEXCOORD0, TEXCOORD1, POSITION, NORMAL`).
- **Coordenades** [V]: `r = 4_ActivePixels_XY / 5_PaddeSize_XY`, `tc = r · UV1` (UV1 = TEXCOORD_1 del GLB; comprovat:
  x = (i+0,5)/N, y = 0,5/alçada; la v del joc és 1 − y: `fxDX`).
- **Fotograma** [V]: `t = T·GPU_Time_Playback_Speed (+ desfasament, núm. 12)`, `t = mix(t, 1−t, GPU_Time_Playback_Reverse)`,
  `ph = frac(t · 2_Frame_rate / 1_Frames_Range)`, `ph = frac(mix(Dyn.x, ph, Dynamic_or_GPUTime))` (0 → la fase la dona
  la corba **Dyn.x**). `f = ph·N`; `vA = (ceil(f)/N + 1/N)·r.y + tc.y`, `vB = vA + r.y/N` (sí, `round_pi` = ceil, tal com
  el joc); `o = mix(PosTex(tc.x,vA), PosTex(tc.x,vB), frac(f)·(1−Disable_Frame_Blending))`.
- **Escala** [V]: `o · (Max − Min) + Min` amb `3_Position_Max_Min · 0,01` (cm → m).
- **Espai** [V]: el desplaçament se suma a la posició de repòs i es transforma amb la matriu d'objecte → espai d'objecte
  (`fxPosition(p) = p + offset`). Eixos: sense permutació al shader; la conversió Divine→GLB pot haver canviat els eixos
  de la malla [I, a verificar visualment].
- **Textura** [V]: `_PointWrapSampler` (s0) i `sample_l` lod 0 → **NEAREST + REPEAT, sense mips, sense flipY**; format del
  joc R10G10B10A2 UNORM (`_P.DDS`) → cal carregar-la com a UNORM (RGB10_A2) sense sRGB.
- **Normals**: no surten del VAT; es fan servir les de la malla (QTangent) [V].
- PS [V]: capa amb scroll per Dyn.z, temps de màscara `mix(Dyn.y, fract((C.r+speed)·R_Offset + T·speed), Mask_Use_GPU_Time)`,
  distorsió, `L = min(pow(L, Layers_Sharpness),1)`, màscara, `L = min(pow(L, mix(Power_FromTo.x,.y, Dyn.w)),1)·edge`,
  `A = L·C.a`, clip, Fresnel (`Switch_InvertFresnel`, `EnableCameraFresnel`, `EnableFresnel`), esvaïment de càmera; color
  `mix(GradientMap_Map[lum c], ColorInsteadGradientMap·c, _Use_ColorInsteadGradientMap) × mix(C.rgb,1,R_Offset) × Emissive_Mult`.
- Blend alpha, dues cares (R0), sense profunditat (D6), UVCount 2 [V lsj].
- STI: `Dyn.x` ve de l'entrada d'instància `v2` (COLOR5) [V STI_FOR_0_vs.asm].

## 3. `…_TwoSided_NoDepthWrite_Refraction_01` (25 usos) — parcial
[V] Sortida visible = anell de Fresnel: `rgb = C.rgb`, `a = sat(pow(1−sat(N·V), mix(RingAround_FresnelPower, Dyn.x, _Use_DynX_FresnelPower))·C.a·Switch_UseEmissiveRingAround)`.
La distorsió de l'escena (Refraction_Texture.rg panejada × gradient en V × Fresnel × C.w × Refraction_Mult) s'omet: cal
la textura de color de l'escena (t29). Una cara (R1).

## 4. Cone — `VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_Cone_01` (20 usos) — [V]
Malla de ray_of_frost: `VFX_Static_Plane_Disc_DoubleSided_01` (COLOR_0 blanc, UV0/UV1 0..1).
- UV de textura: panning `TextureMap_UV·uv + T·TextureMap_Pan`, o la UV de màscara (`_Use_Scrolling_UV`) que corre amb
  `mix(Mask_Scroll_From_To.x,.y, ero)`.
- **Llindar d'erosió** `ero = mix(C.a, Dyn.x, UseDynamicParam)`: per defecte **l'alfa del component és el llindar**
  (no una opacitat) [V].
- Distorsió: `tuv += 2·d·DistortionMap_Mult − 1` (sí, el −1 és constant) [V].
- Màscara: feather smoothstep o textura (`Use_Texture_as_Mask`); vores Y (X opcional); erosió
  `(s − ero)/max(1−ero,1e-4)·m` (s amb smoothstep opcional); alfa de vèrtex/component opcional; `BaseOppacity`; debug;
  `Use_BC7_TextureMap_Instead`; descarta `a < Clip`.
- Color: `GradientMap[tex.r o 1−tex.r]` o color del component (`Use_Vertex_Color` = color del component, no de la malla).
- Blend alpha, una cara (R1), sense profunditat.

## 5. `…_AlphaErosion_WPO_VertexColor_Distortion_01` (20 usos) — [V] (cares [I])
VS [V]: desplaçament en món al llarg de la normal `n·WPO_Map.r(uv·WPO_Tiling + T·WPO_Scrolling)·Dyn.y·WPO_Amount`
(× forma `Directionnal_Shape_Map` opcional); aquí es passa a espai d'objecte amb `fxW2O`.
PS [V]: `op = sat(pow(OpacityMap.r, Opacity_Power)·Opacity_Multiplier)·C.a` (+ forma); erosió = mapa^pow ×
`mix(vc, 1−vc, VertexColor_Inverse)` amb `vc = min(pow(MESH_COLOR.r, VertexColor_Power),1)` (**color de vèrtex de la
malla**); `alpha = op·smoothstep(th+es, th−es, er)` amb `th = 1 − Dyn.w`; color `ColorRamp[pow(ColorMap.r, PreRamp_Power)]·C.rgb`.
RasterizerStateID 6 → dues cares [I].

## 6. `VFX_Model_AlphaTest_Lit_AlphaErosion_01` (14 usos) — [V] el material, [I] la llum (`fxPbr`, v6.98)
[V] `e = ErosionMap.r(uv·ErosionMap_UV)`, `th = 1 − C.a`, `a = smoothstep(th−Softness, th+Softness, e)` (× BaseColor.a
opcional), tall a 0,5 (`a·Fade < 0,5·Fade`). Base = BaseColor (UV `PBR_UV`, scroll `PBR_UV_Scrolling`) o `Color` o
`C.rgb`. Emissiu `pow(1 − sat(N·V), Dyn.x)·C.rgb·_Use_EmissiveColor` sumat després de la llum (línia ~800).
La il·luminació PBR completa (normal map, metall/rugositat, cel, sol) s'omet: es pinta l'albedo + emissiu [I].
AlphaTest (B7), una cara, escriu profunditat (D5).

## 7. `…_BillboardCamera_SubUV_FrameBlending_GradientMap_MotionVector_01` (13 usos) — [V] (vent omès)
VS FOR_0_vs.asm 53-104 [V]: la malla s'orienta a càmera: X = `normalize(cross(amunt_càmera, dir càmera→objecte))`,
Y = amunt de la càmera, Z = direcció, escalats per l'escala de l'objecte. Vent (`_Use_Wind`, cb12) omès.
PS FOR_1_ps.asm 55-153 [V]: `fadeIn = smoothstep(0,1, 5·C.a)`; fotograma `ph = clamp(mix(1−C.a, frac(rnd·T·Time_Scale), Alpha_or_Time), 0, 0,9999)`
amb `rnd = sat(round(vRandom·100)/100)·0,2+0,9` (aleatori d'instància); flipbook `SubFrames_XxY` amb `Frames−1` passos,
**vectors de moviment** (OF_Texture: `xy·2−1`, × z, × `MotionVector_Intensity`) cap endavant/enrere i barreja per `frac`;
`alpha = Alpha_Gradient[d]·fadeIn`, clip `ClipTest`; color `RampTexture[d^contrast]·mix(C.rgb, C.rgb·d^c, Base_MultiplyAlpha)·GlowIntensity`;
cos negre opcional (LUT del motor t124 → aproximació [I]). Dues cares (R0), alpha.

### 7b. `…_BillboardCamera_Flipbook_GradientMap_01` (2 usos) — parcial
PS [V]: flipbook a 128 img/s amb inici aleatori, canal per aleatori si `Use_Packed_Flipbook`, `alpha × (u(1−u))²·20`,
parpelleig opcional. La deformació de la malla al VS (`Distort_Mesh`, D_Texture) s'omet.

## 8. `…_Emissive_Panning_UVDistortion_01` (10 usos) — [V]
FOR_1_ps.asm 77-189: textura principal panejada (+ distorsió opcional) → `pow·Mult`; màscara opcional (potència × Dyn.x
opcional); `OpacityPower`; gradient procedural vertical (dos smoothstep); Fresnel opcional; esvaïment prop de càmera;
`a = sat(o·C.a·nf·Opacity_Mult)`, clip; color `C.rgb` (× textura^EmissivePower si `TextureToEmissiveColor`), rampa
opcional per luminància; `FogAmount` = quant hi compta la llum de l'escena (`fxEnvLight`, v6.98). Una cara (R1), alpha.

## 9. `…_NoDepthWrite_VC_GradientMap_Mask_Noise_Rotating_Treshold_01` (6 usos) — [V] (parcial)
FOR_1_ps.asm 74-238: dos sorolls que giren (`Noise0x_TextureRotatorSpeed`), pesats pel **R/G del color de vèrtex de la
malla**; soroll per posició d'objecte (t2 sense nom, UV = pos.zy·0,5 + T·(−0,015, −0,3)); bandes `|frac(B^GradientContrast+0,5)·2−1|`;
llindar `ThresholdMask^Dyn.z · Dyn.w` (**Dyn.w = 0 → invisible**); color gradient de 3 colors o rampa × `EmissiveMult` × C.rgb.
Omesos: esfera de posició dels jugadors (cb7) i esvaïment de profunditat «invers» (només es veu on talla geometria).

## 10. `…_AlphaTest_Unlit_Emissive_AlphaErosion_VertexAlphaFlashes_01` (6 usos) — [V]
VS [V]: ones `sin((T·SmallWavesSpeed + p.z)·SmallWavesFrequency·(20, 17,5, 16))·SmallWavesAmplitude` en món.
PS FOR_1_ps.asm 33-68 [V]: visible on `DissolveTexture ≤ C.a` (pas dur; **el panning suma `DissolveTexturePanningSpeed`
com a constant, sense temps**); llamp encès si `A_vèrtex ∈ (f − BoltsDuration, f]` amb `f = frac(T·BoltsSpeed·0,5)`;
tall 0,5; color `mix(C.rgb, C.rgb·pow(Emissive_Col·Intensity, Power), Increase_Emissive)`. AlphaTest.

## 11. `…_WPO_VAT_Particles_01` (5 usos) — [V]
VS FOR_0_vs.asm 53-118 [V]: VAT de partícules: **la posició de repòs es descarta**; posició = origen + VAT + quad a càmera.
- `tc = (UV1.x, UV1.y + mix(Dyn.x, T·TimeSpeed, _Use_TimeInsteadOfDynX))` — desplaçament en V directe, sense nº de fotogrames.
- `PosTex(tc)` (VS t1; PointWrap lod 0): `t = Min + (Max−Min)·P.xyz` (`Bounding*·0,01`), **eixos permutats (x, z, −y)** [V 110-116].
- Mida `Particles_Size × lerp(MinMax, CdTexXY.r)` × (Dyn.y opcional) × **P.a** (A2 = viva); quad `dreta·mida·(uv0.x+0,5) + amunt·uv0.y·mida`
  (UV0 = cantonada; signe de V després de la conversió a GLB [I]).
PS [V]: `a = pow(ParticleTexture.r (o .a), Sharp)·C.a` × tall prop de càmera; color `C.rgb` (o la textura) × `pow(CdTexXY.g, …)` opcional.

## 12. `VFX_Model_VAT_Soft_AlphaBlend_3Layer_Noise_GradientMap_01` (4 usos) — [V]
VS [V FOR_0_vs.asm 99-145]: el mateix VAT que el núm. 2 més `t += (obj.x+obj.y+obj.z)/WorldPositionTimeOffsetDivide·Switch_WorldPositionTimeOffset`.
PS [V FOR_1_ps.asm 100-279]: Fresnel smoothstep+pow; màscara girada (`Rotation_Angle`, centre); UV cartesianes (+Dyn.w) o
polars (`1 − (1−r)^PolarUVExp`, angle/2π); distorsió (lod 0); dos sorolls amb scroll (o Dyn.xy, ×(0,51, 0,77) la segona);
fons radial; `Opacity_Power` (o Dyn.z); color `pow(ColorRamp[lum(v·PreRamp·C.rgb·f)]·PostRamp_Intensity, PostRamp_EXP)·ColorOffset`.

---

## Què ha de passar el renderitzador que el contracte no dona
1. **Noms d'uniforms sense `__`** (§0.4) — bloquejant.
2. `import './malles'` a `materials/index.ts`.
3. **`iDyn`** = corbes `Model Appearance.Dynamic Value` (Model) / `Material Appearance.Dynamic Value` (partícula), avaluades
   a la vida del component; sense elles el Slash surt ple (potència = Dyn.z = 0) i la màscara no corre.
4. Color del component a `iColor` **sense** el color de vèrtex (resolt dins la família via `meshChunk`, §0.3).
5. **UV1** (`uv1`, TEXCOORD_1) per als VAT; `PosTex`/`CdTexXY` carregades UNORM (RGB10_A2 per a `_P`), NEAREST, REPEAT,
   sense mips, sense flipY.
6. Vectors només-VS a les dades del material, o escaneig del `vertexChunk` amb els tipus de `spec.uniforms` (§0.4).
7. Textura de color de l'escena (t29) per a les famílies de refracció (1c, 3, i les no llegides Cubemap/Masked).
8. `FadeOpacity` (opcional) a `vColor.a`.

## Taula final (ordre d'ús)

| Família | Estat | Notes |
|---|---|---|
| Slash_01 (60) | [V] | Fog omès; cal Dyn |
| VAT_Mesh_01 (46) | [V] | PosTex NEAREST/UNORM, UV1 |
| NoDepthWrite_Refraction_01 (25) | [V] | distorsió de l'escena amb `fxSceneAt` (v6.98) |
| TwoSided_Cone_01 (20) | [V] | alfa component = llindar d'erosió |
| AlphaErosion_WPO_VertexColor_Distortion_01 (20) | [V] | cares (R6) [I]; usa color de vèrtex |
| GradientMap_Slash_01 (14) | [V] | |
| AlphaTest_Lit_AlphaErosion_01 (14) | [V] | llum PBR de l'escena (v6.98) [I] |
| BillboardCamera_SubUV_…_MotionVector_01 (13) | [V] | vent omès; cos negre aproximat |
| Emissive_Panning_UVDistortion_01 (10) | [V] | |
| NoDepthWrite_VC_…_Rotating_Treshold_01 (6) | parcial | esfera jugadors / profunditat inversa omeses |
| AlphaTest_…_VertexAlphaFlashes_01 (6) | [V] | |
| WPO_VAT_Particles_01 (5) | [V] | eixos (x,z,−y) |
| TwoSided_TextureDistortion_01 (5) | no llegit | |
| VAT_Soft_AlphaBlend_3Layer_Noise_GradientMap_01 (4) | [V] | |
| AlphaTest_Unlit_Emissive_WPO_01 (3) / _WPO_AlphaErosion_01 (1) | no llegit | |
| GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01 (3) / _NoLateAlpha_01 (3) | no llegit | |
| Additive_SphereMask_Fake_Raymarch_01 (3) | no llegit | |
| AlphaTest_DefaultLit_PBR_…_Flipbook_01 (3) | no llegit | |
| FX_Refraction_Cubemap_ColorRamp_01 (3) | no llegit | |
| BillboardCamera_Flipbook_GradientMap_01 (2) | parcial | deformació VS omesa |
| Refraction_…_Slash_01 (2) | parcial | sense refracció |
| VAT_AlphaTest_Fluid_01 (2), VAT_RBD_01 (1) | no llegit | |
| …_WPO_MaskScrolling_01 (2) | no llegit | |
| TwoSided_3LayersPanning_01 (+VertexAlpha), Lit_TwoSided_Threshold_MicroDetail, Projectile, Refraction_Masked_2LayersPanning, Triplanar_…_ScreenColor, Vine, Splash, PBR_…_Vertex, Emissive_Cubemap, Thunderwave, Ribbons (3) | no llegit | 1-2 usos cadascun |
| Emissive_UvDistortion_AlphaErosion_GradientMap_WPO_01 | no llegit | l'eina no troba el material font |
