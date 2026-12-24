# Shaders de BG3 · grup «capes2» (cintes, decals i capes que faltaven)

Codi: `D:\DIVAS\magies-wt\src\lib\three\bg3fx\materials\capes2.ts` (passa `npx tsc --noEmit`; el GLSL **no** s'ha
compilat en un navegador perquè no s'han engegat servidors). No toca `index.ts`: cal afegir-hi `import './capes2';`.
Shaders llegits: `D:\DIVAS\DIVASRPG3D_prova_magies\build\shaders\<font>\` → cintes `FOR_0_vs.asm` / `FOR_1_ps.asm`,
decals i capes `ST_FOR_0_vs.asm` / `ST_FOR_1_ps.asm`. Els números de línia són els de
`grep -av "^//" fitxer | tr -d '\000' | cat -n`. Estat de mescla, cares i profunditat: `build/shaders/raw/lsj/<font>.lsf.lsj`.
Valors per defecte: `params.json` de cada font. Ús real: `assets3d/fx/materials.json` (cada família la fa servir **un sol
material**; SceneColor, dos).

**[V]** = llegit al shader. **[I]** = suposició, amb el motiu.

---

## 0. Coses comunes

### 0.1 Mescla (del `.lsj`) [V els números, I el significat, com a capes.md §0.1]
| família | Blend | Raster | Depth | a l'app |
|---|---|---|---|---|
| Ribbon_Additive_SubUV_CameraAligned | **7** | 0 | 6 | `add` (vegeu §1) |
| Ribbon_AlphaBlend_3Layers | 0 | 0 | 6 | `alpha`, dues cares |
| Ribbon_Fixed_AlphaBlend | 0 | 0 | 5 | `alpha`, dues cares |
| Decal_AlphaBlend_* (Burning, SubUV, FX) | 0 | 1 | 6 | `alpha` |
| Decal_AlphaTest_UvDistortion | 7 | 1 | 5 | `alphatest` (escriu profunditat) |
| Overlay SceneColor | 0 | 0 | 5 | `premul` (vegeu §8) |
| Overlay PreskinnedUV | 0 | **0** | 6 | `alpha`, dues cares |
| Overlay InvisibleStatus | 0 | 1 | 5 | `alpha` |

Blend 7 el tenen tots els materials opacs/AlphaTest i **tots els de refracció** (Billboard/ParticleSystem `_Refraction_`):
el shader ja hi suma el color d'escena desplaçat i escriu alfa = FadeOpacity, o sigui que és una mescla «substitueix» [I].

### 0.2 Convencions del codi
- UV en convenció DX (v = 0 a dalt) i mostra amb `fxS(t, uv)` = `texture2D(t, (u, 1 − v))`, perquè les textures es
  carreguen amb `flipY = true` (`data.ts fxTexture`, TextureLoader). **Nota per a capes.ts**: allà es mostreja
  `fxWrap(t, vUv)` directament amb la UV DX del decal; si el renderitzador dona vUv com diu el seu informe, les textures
  dels decals de capes.ts surten **mirallades en vertical** [I fort]. Per a soroll no es nota; per a formes sí.
- `fxPow` = `exp2(log2(max(|x|,1e-4))·e)`; vectors amb prefix `pv_` (com particules.ts) perquè el renderitzador
  declararia amb el tipus del material un vector que el material no porti; escalars `u_`, textures `t_` + `u_has_`.
  Noms amb `_` inicial / `__` col·lapsats igual que `glslName` (`__Use_GPU_Time` → `u_Use_GPU_Time`,
  `1__Use_Terrain_Maps` → `u_1_Use_Terrain_Maps`, paràmetre sense nom t2 → `t_t2`).
- FadeOpacity (cb0[4].y a cintes, cb0[9].y a decals, cb0[6].z a capes) → dins de `vColor.a` [I].
- `fxDyn(matDyn)`: `vDyn` si no és 0, si no el `DynamicParameter` del material (Burning en porta `1 1 1 1`).
- **Omesos** (= 1 o 0): profunditat tova (t30), boira (t24), ombres (t36), refracció/color d'escena (t29) excepte
  SceneColor si se li dona, textura virtual (UseVT), cubemaps d'entorn (t33/t34) i especular GGX, LUT de cos negre (t124).
  Els materials il·luminats es fan amb `fxLit` = albedo·(uFxAmbient + uFxSunColor·max(N·L,0)) [I] (uniforms propis,
  mateixos valors per defecte que particules.ts).
- `cb13[0].x` = temps (`uTime`); `cb13[0].y ≠ 0` apaga el color (mode del motor, ignorat) — igual que capes.md.

---

## 1. `VFX_Ribbon_Additive_Unlit_SubUV_FrameBlending_MotionVector_CameraAligned_01` — magic_missile · **kind `ribbon`**
Llegit sencer: `FOR_0_vs.asm` (84 l.), `FOR_1_ps.asm` (199 l.); `STI_FOR` és igual amb la matriu per instància. [V]
Material: `..._Projectile_Force_01` (Rotate 0, Time_Scale 1, Alpha_or_Time 1, SubFrames 4×4, D_Texture = flipbook BC7
4×4 de càustiques, MaskTexture = DXT5NM). Component: `Ribbon 2.0` de `VFX_Projectiles_Force_MagicMissile_Projectile_01`.

### Què arriba al VS d'una cinta (clau per al renderitzador) [V signatura i vs]
| entrada | contingut |
|---|---|
| POSITION (v0) | punt de l'eix de la cinta (espai d'objecte; amb `Coordinate Space` 0, món) |
| COLOR6.y (v1.y) | **mig ample amb signe**: cada punt de l'eix dona 2 vèrtexs, +w/2 i −w/2 |
| NORMAL (v2) | **quaternió** d'orientació del punt (xyzw, es normalitza) |
| COLOR0 (v4) | color·alfa del punt (Color × Brightness, Alpha del component segons l'edat) |
| TEXCOORD0 (v5) | UV |
| SV_VertexID + t126 | vèrtexs ja transformats (no cal) |

Posició (vs l.23-62): `k = normalize(càmera − punt)`; `t = eix X del quaternió` (l.38-47); `t⊥ = normalize(t − (t·k)k)`
(l.48-53); costat = `t⊥` girat 90° al voltant de `k` (matriu de Rodrigues `[k]× + kkᵀ`, l.32-37, 54-60) = `k × t⊥`;
**vèrtex = punt + costat · COLOR6.y** (l.61-62). És a dir: cinta encarada a la càmera, amb l'eix X del quaternió com a
tangent. VS → PS: o1 = COLOR0, o2.xy = TEXCOORD0, o2.z/w = profunditat (l.80-82). **Cap dada d'edat ni de vida arriba al
PS** (el que canvia amb l'edat ja és dins de COLOR0). Codi de referència: `RIBBON_VERTEX_GLSL` (exportat).

UV [I]: el shader només la fa servir; la genera la CPU. Per `Texcoord Type = 2` (els 3 materials del grup) i que el
mateix shader faci `1 − alfa` per triar el fotograma, suposo u = 0..1 al llarg de tota la cinta (cap → cua) i
v = 0 / 1 a les dues vores (signe de COLOR6.y). `Invert Texcoord` deu girar u. No he trobat on es defineix.

### Fórmula (ps) — cb1: [0].xy SubFrames_XxY, [0].z Rotate, [0].w Time_Scale, [1].x Alpha_or_Time, [1].y DDB, [1].z RefractionFactor
1. UV girada `Rotate` **graus** al voltant de 0,5 (l.27-35); fora de [0,1) després del gir → 0 (l.36-39). [V]
2. Fotograma: `f = sat'(lerp(1 − COLOR0.a, frac(t·Time_Scale), Alpha_or_Time))` (clamp 0..0,9999), **`n = f·24`**
   (24 fixos al shader, l.47) → columna `trunc(frac(n/X)·X)`, fila `trunc(frac(n/X/Y)·Y)` (l.48-56). [V]
   Malgrat el nom, **no hi ha barreja de fotogrames ni vectors de moviment** al PS. [V]
3. Color: `sat(D_Texture.rgb · dins) · COLOR0.rgb · COLOR0.a` (l.57-61) × profunditat tova (omesa) × FadeOpacity. [V]
4. Refracció (l.150-196): `MaskTexture.r · alfa · RefractionFactor` desplaça el color d'escena (t29), que se suma:
   sortida = `(emissiu + escena desplaçada)·Fade`, alfa = Fade. **Omesa**: a l'app es fa `add` amb alfa 1 [I].

## 2. `VFX_Ribbon_AlphaBlend_Unlit_Emissive_GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01` — Bless/Cleric (mans) · **ribbon**
Llegit: `FOR_0_vs.asm` (157 l.), `FOR_1_ps.asm` l.1-218 (boira saltada). [V]
VS: com §1 (CameraAligned, l.26-71) + **CameraOffset**: el vèrtex s'allunya de la càmera `CameraOffset` metres (l.78-84).
VS → PS: o1 COLOR0, o2 = direcció a la càmera (normal de la cinta), o3/o4 costat/tangent, o5 posició, o6.xy UV,
**o7 = COLOR5 (Dynamic Parameters, entrada extra v6)**, o8 = origen de l'objecte.
PS (cb1 [0] _MeshVertexColor, [1] MaskRotationCentre/Mask_UV, [2] Mask_Speed/UV_Stretch, [3] UV_Center/DistortionTiling,
[4] DistortionScrollingSpeed/Tiling_01, [5] ScrollingSpeed_01/Tiling_02, [6] ScrollingSpeed_02/FadeInMiddle, [7]
BordersMask/CameraOffset/Fresnel_Intensity, [8] Rotation_Angle,MaskEXP,PolarUVExp,Switch_UsePolarUV, [9] WPTO*,UseDynParam,
DistortionIntensity, [10] MainTextureEXP,MaskFadeOutExp,UseFadeInMiddle,BackgroundExp, [11] BackgroundIntensity,
Opacity_Power,…, [12] AlphaClip,Opacity,DDB,Sky, [13] Sun,PreRamp,UseSkySun,PostRamp, [14] UseMultRamp,PostRamp_EXP):
1. `fres = 1 − (1 − sat(N·V))^Fresnel_Intensity` (l.34-51); amb N = direcció a la càmera val ≈ 1. [V]
2. Màscara: `q = uv·Mask_UV − Centre`, girada `Rotation_Angle` **radiants** (sincos directe, l.53-59), `+Centre + t·Mask_Speed`;
   `mask = min(MaskTexture.r^MaskEXP, 1)` (l.52-66). (particules.ts suposa graus i gir invers per a la versió de partícula.)
3. Polars: `p = 2·(uv·UV_Stretch + UV_Center) − 1`, `radial = 1 − (1−r)^PolarUVExp`, `ang = (atan2(p.y,p.x)+π)/2π` (l.67-102).
   `base = lerp(uv + Dyn.w, (radial, ang), UsePolarUV)`; `dbase = lerp(uv·Dyn.w, (r, ang), UsePolarUV)` (l.103-107). [V]
4. Desplaçaments `frac(t·vel + origen.xy/WPTODivide·Switch)` o `Dyn.xy` (capa 2: `Dyn.xy·(0,51, 0,77)`) (l.108-128);
   distorsió `DistortionTexture.r(dbase·Tiling + s)·DistortionIntensity` sumada a `base`; `L1, L2 = MainTexture.r`. [V]
5. `v = (L2·L1·mask)^MainTextureEXP · vora`, vora = `(1−min(r,1))^MaskFadeOutExp` (× smoothstep FadeInMiddle opcional) (l.129-150).
6. Opacitat `(sat(fons·BackgroundIntensity + v))^lerp(Opacity_Power, Dyn.z)`, × vores de la UV opcional; discard si
   `fres·op < AlphaClip`; `alfa = sat(op·fres·Opacity)·COLOR0.a·MVC.a` (l.151-187). [V]
7. Color: `k = fres·v·PreRamp`; rampa `ColorRamp(lum(lerp(color·k, k, UseMult)))·PostRamp` `^PostRamp_EXP`;
   `col = lerp(ramp, ramp·color, UseMult)` + `UseSkySun·color·k·(cel·Sky + sol·Sun)` (cb12[2], cb12[1] → llum fixa [I]) (l.188-215).
   Al material `ColorRamp` no hi és → textura per defecte `d6c95f3c…` desconeguda → blanc [I] (com particules.ts).
Falta al contracte: **COLOR5 → vDyn** per vèrtex de cinta; **origen de l'objecte** (`uFxObjOrigin`, només amb
Switch_WorldPositionTimeOffset); CameraOffset al VS.

## 3. `VFX_Ribbon_Fixed_AlphaBlend_01` — AcidArrow · **ribbon**
Llegit: `FOR_0_vs.asm` (100 l.) i `FOR_1_ps.asm` l.37-45, 640-774 (el mig és llum del motor). [V]
VS: **no** mira la càmera: vèrtex = punt + **eix Y del quaternió**·COLOR6.y (l.25-38); o3 = normal, o4 = posició.
PS: `alfa = Opacity_Mask.r(uv)·COLOR0.a·Fade` (l.37-39); `emissiu = Emissive_Mask.r(uv)·Emissive_Intensity·COLOR0.rgb`
(l.40-42); color final = emissiu + capa especular GGX (F0 0,04, rugositat per derivades de la normal ≈ 0,5, sol +
cubemap + atmosfera, l.43-684) (l.687, 771). L'especular s'omet. [V]

---

## 4. Decals: UV i dades [V, igual que capes.md §3]
UV del decal = `(local.x + 0,5, 0,5 − local.z)·cb0[8].xy + cb0[8].zw` (Burning ps l.67-69; SubUV l.38-40; AlphaTest
l.49-51; FX l.54-56). El codi treu `local` de `vUv` (`fxDecalLocal`) en lloc de demanar-lo. Normal de la superfície =
derivades de la posició (`vNormal` a l'app).

## 5. `VFX_Decal_Deferred_AlphaBlend_Base_Burning` — fireball (`VFX_Projectiles_Fireball_4m_Impact_01`) · **decal**
Llegit: `ST_FOR_1_ps.asm` l.47-237 (màscara i brasa) i l.455-500, 1100-1152, 1234 (com s'ajunta). [V] Il·luminat (PBR).
cb1: [0] Color, [1] DynamicParameter, [2].xyz BonePosition/.w MaskRadius, [3] PanningSpeed/Mask_Feather, [4] Coverage
pan/MaskRadius_Use_DynParam/Switch_Local_or_World, [5] Tiling,MaskEdge_Distortion,MaskIntensity,OpacityMult, [6]
CovTiling,CovContrast,_Use_DynW_ForAlpha,Clip, [7] Glow_*, [8] ramp, [9] Use_ColorRamp/Temperature, [10] Blackbody/Reflectance.
1. Radi `R = length(vec3(MaskRadius·lerp(1,Dyn.y,…)))` = MaskRadius·√3 (l.70-75). Coordenades `P` = local o món (l.76-77).
2. Triplanar del joc: pla XZ, barrejat amb XY per `|N.z|` i amb ZY per `|N.x|` (l.79-100). A terra només XZ.
3. Vora distorsionada: `NM_Map` (A, B, −G) triplanar → `(x, z)·MaskEdge_Distortion` desplaça el punt local;
   `md = (R − |Bone − (L+d)|)/R`, `mu = (R − |Bone − L|)/R`, `m = sat(lerp(md, mu, smoothstep(sat(mu·1,667))))` (l.101-119).
4. `m = min(m·AlphaMask.r(uv)^Dyn.z, 1)` (l.120-126); `op = smoothstep(Feather, min(m^MaskIntensity,1))·OpacityMult·Color.a`;
   cobertura triplanar `Coverage_Map^Contrast`; `a = sat(cov·op)·basecolor.a(uv)` (lerp ×Dyn.w); **discard si a < Clip**;
   alfa = a·Fade (l.127-163).
5. Brasa: `glow = lerp(PM.a, PM.b, Glow_Use_PM_Occlusion)^Dyn.x`; `rim = lerp(m³, tri(frac(m+Offset+0,5))^Rim_Sharpness, Use_Glow_Mask_Rim)`;
   `E = glow·cov·rim·Color.rgb·GM_Map` (l.164-202); rampa `ColorRamp(lum(E^PreRamp_EXP·PreRamp_Int))·Post^PostEXP` amb
   `Use_ColorRamp` (l.203-217). Cos negre (LUT t124) omès.
6. Superfície: `BMA_Map` = color, `PM.r` metall, `PM.g` rugositat, F0 = 0,16·Reflectance² (l.231-237, 464-469); llum
   del motor (sol amb ombres, cubemaps) + **emissiu sumat al final** (l.1152). A l'app `fxLit(BMA·(1−metall)) + E` [I].
Exemple: Dyn = 1 1 1 1, MaskRadius 0,15 (R ≈ 0,26 de la caixa), Use_ColorRamp 1 (rampa Fire_02), PreRamp 8 / EXP 1,5.

## 6. `VFX_Decal_Deferred_AlphaBlend_Unlit_Emissive_GradientMap_SubUV_FrameBlending_MotionVector_01` — DryIce (Debuff root) · **decal**
Llegit sencer (`ST_FOR_1_ps.asm` 215 l., fins a la boira). [V]
1. Fotograma `f = lerp(N·Dyn.x, N·frac(t·GPU_Time_Speed), Use_GPU_Time)`, N = cols·files (l.51-56); cel·les de `f` i
   `f+1` (l.57-66).
2. Barreja amb vectors de moviment: `OF_Texture` rg·2−1 = vector, b = intensitat; `uvA = uv0 − MVI·mv0·frac·b0`,
   `uvB = uv1 + MVI·mv1·(1−frac)·b1`; `D = lerp(D_Texture.rg(uvA), .rg(uvB), frac)` (l.67-82); Debug_1 → D(uv).
3. `op = sat(lerp(R^OpacityPower, ·màscara, MaskOnTop))·Dyn.w·OpacityMultiplier`·angle; discard < ClipTest (l.86-108).
4. Color: `col = lerp(MVC, lerp(G^G_Emissive_Contrast, rampa(G^PreEXP·PreInt), UseOnRamp)·MVC + Fons·(1−UseOnRamp), floor(Use_G_Emissive))` (l.109-127).
Material: Use_GPU_Time 1 (no cal Dyn.x), **però l'opacitat va per Dyn.w: si el component no en dona, invisible** (com al joc).

## 7. Decals de fluid (àcid)
### 7a. `VFX_Decal_Deferred_AlphaTest_Unlit_Emissive_UvDistortion_MotionVector_Threshold_Normal_01` — MelfsAcidArrow impact
Llegit: `ST_FOR_1_ps.asm` l.40-138 i 770-787 (la resta llum). [V] Només t0, t1 a la FOR (NormalMap és de la DEF).
`e = lerp(1 − Dyn.w, frac(t), Debug)` (l.52-57); `uv' = uv + e·(MV.rg·2−1)·MV.b·Strength`; `er = sat(Erosion.r(uv') − e)`;
discard si er < 0,01 i si er < 0,1 (l.63-71); vora `b = clamp(smoothstep(er)·Border_Sharpness − 1, −1, 0)`,
`em = min((Invert ? 1+b : −b)^(Dyn.x·Emissive_Contrast), 1)` (l.72-87); emissiu = em·MVC·(Use_Emissive≥0,01);
albedo = `lerp(FluidColor, FluidColor_Light, em^ShadowContrast)` + llum PBR (l.99-138, 778-787). Opac (`alphatest`).
### 7b. `VFX_Decal_Deferred_AlphaBlend_FX_MotionVector_Threshold_Normal_01` — BreathWeapon àcid
Llegit: `ST_FOR_1_ps.asm` l.44-130. [V] Diferències: `e = lerp(Dyn.w, frac(t), Debug)` (**sense 1 −**, l.64-68); Erosion
amb sampler clamp; alfa = `sat(corba_t2(er0 − e·angle, 0))` (paràmetre sense nom t2 = `GM_Curve_02`) (l.74-85);
mapes de terreny opcionals per món XZ (l.114-124), Metalness/Roughness.

---

## 8. `VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_SceneColor_Fresnel_DepthBlend_WPO_01` — 2 usos (MinorIllusion, HoldPerson) · **overlay**
Llegit: `ST_FOR_0_vs.asm` l.20-78, 161-164; `ST_FOR_1_ps.asm` l.41-367 (branques VT saltades). [V]
VS: WPO = `WPO·(1 − Dyn.y)` + `Switch_WPO_HeightShimmerWave · rot(WPO_Strenght · w)`, `w = |x|²(3−2|x|)`,
`x = frac(repòs.y/(0,02·_WorldExtents.y) + t + 0,5)·2−1` (l.42-62); o2 = POSITION (repòs).
PS:
1. DepthBlend = `sat((profEscena − prof)/max(Dyn.w·DepthBlendDistance, 1e-4))` (l.42-47) → **omès (=1)**.
2. Alfa del personatge `A` (l.104-107), llindar opcional, `s = smoothstep(sat((A'−0,02)·33,3))`; discard < ClipTest;
   `alfa = lerp(depth·s, 1, _Use_OpacityIs1)·Fade` (l.108-123).
3. **Color d'escena** `S = escena·Brightness`, dessaturat opcional (fracció o Dyn.x) (l.138-146); `S = lerp(S, basecolor, BaseColorBlend)` (l.205-208).
4. Textura triplanar sobre la posició de repòs (l.209-218) o projecció de pantalla amb paral·laxi (l.219-251, **aproximada** [I]);
   `tm = tex^EXP·Mult`; Fresnel `(1−N·V)^lerp(Fresnel_Power, Dyn.x)`; `e = lerp(fr·tm, tm+fr−tm·fr, _Use_FresnelAddInsteadMult)` (l.252-345).
5. Rampa `ColorRamp(e·PreRamp)·Dyn.z·PostRamp` opcional; `em = Color.rgb·e'·A·Color.a`; **sortida = em + S**, o només S
   amb `_Use_OnlyUseSceneColor` (HoldPerson: personatge gris «congelat») (l.346-364).
A l'app: mescla `premul`; si el renderitzador dona `uFxSceneColor` (+`uFxHasScene = 1`, `uFxViewport`) es fa com el joc;
si no, la part d'escena es deixa passar (alfa 0) i només se suma l'emissiu → MinorIllusion es veu com un brill de
Fresnel; HoldPerson **no fa res** sense còpia de l'escena.

## 9. `VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_PreskinnedUV_PolarUV_MultiLayerTexture_01` — Healing prepare (pit) · **overlay**
Llegit: `ST_FOR_1_ps.asm` l.31-234 (VT saltada), vs sortides l.112-115. [V]
1. UV «preskinned» (**no és la UV0**): `pu = sin((repòs.yx − C.yx)·C.y)·0,5 + 0,5`, C = BonePosition + Offset (l.40-46).
2. Polars `atan2(q.x, q.y)` (eixos girats respecte d'altres famílies) (l.47-80); dues capes de MainTexture amb vel·locitat
   per temps o `·Dyn.x`; `n = 2·L1·L2` (l.81-91).
3. `mask = min((1−r)^MaskFadeOutExp, 1) − smoothstep(CenterMask.y, CenterMask.x, 1−r)`; `o = min((sat(n)·mask)^Opacity_Sharpness, 1)`;
   `o = sat(fr·o·Alpha_Mult)`, fr = `(1−N·V)^FresnelPower` (l.93-119); discard A < 0,001 i o·A < AlphaClip (l.178-186).
4. Esfera opcional (radi SphereMaskRadius·√3, posició de repòs) i `·Color.a`·Fade (l.187-203).
5. Color: `g = fr·n·mask^Mask_Color_Amplitude`; degradat de 3 trams → `GradientMap(x)·Intensity_Max`; `col = n·Color·rampa` (l.204-232).
Exemple: FresnelPower 0 → fr = 1.

## 10. `VFX_OverlayMaterial_AlphaBlend_Unlit_Emissive_Fresnel_WPO_InvisibleStatus_01` — Invisible · **overlay**
Llegit: ps l.29-37, 99-111, 167-175, 243-257; vs l.38-54. [V]
`fr = (1 − sat(Nmap·V))^FresnelPower` (normal del normal map del personatge: `fxCosN()`, v6.98); discard A < 0,001;
**alfa = fr·A·FadeOpacity** (Color.a no hi entra: el material té Color.a = 0); brillantor `c = x·(3 − 0,5y) + 0,5y`
amb `y = min(5fr,1)`, `x = sat((fr−0,2)·1,25)`; `col = lerp(c, c·Color.rgb, _Use_MultColor)`. VS: ona d'alçada sempre activa
amb `WPO_Strenght` (com §8).

---

## 11. Què ha de passar el renderitzador i NO és al contracte
1. **Cintes (kind `ribbon`)**: geometria de tira (2 vèrtexs per punt) amb, per vèrtex: punt de l'eix, mig ample amb
   signe, quaternió (tangent = eix X; a `Ribbon_Fixed` el costat = eix Y), color·alfa del punt (→ `vColor`), UV (→ `vUv`,
   DX), i a la 3Layers **COLOR5 → `vDyn`**. Expansió: `RIBBON_VERTEX_GLSL`. `vNormal` = direcció a la càmera (Fresnel ≈ 1).
   No cal edat al PS. CameraOffset (3Layers) desplaça el vèrtex lluny de la càmera.
2. `uFxObjOrigin` (3Layers, només si Switch_WorldPositionTimeOffset = 1; el material el té a 0).
3. Decals: `vUv` = UV de la caixa (com capes.ts), `vNormal`, `vWorldPos`; **`vDyn` del component**: SubUV i els dos de
   fluid depenen de `Dyn.w` (sense → invisible o tot erosionat, com al joc).
4. Capes: `vRestPos` via `fxPosition` (posició abans del skinning), `vColor` = color/alfa del component; alfa del
   personatge `basemap_RGBA`/`basemap_A` (si no, 1).
5. SceneColor: còpia de l'escena `uFxSceneColor` + `uFxHasScene` + `uFxViewport` (opcional).
6. Burning i els decals de fluid: la llum de l'escena de l'app (`fxPbr`, v6.98).

## 12. Taula final
| família | usos | estat | notes |
|---|---|---|---|
| Ribbon_Additive_SubUV_FrameBlending_MotionVector_CameraAligned_01 | 1 (magic_missile) | **[V]** vs+ps | refracció omesa; additiu; 24 fotogrames fixos, sense barreja |
| Ribbon_AlphaBlend_…_3Layers_PolarUV_UVDistortion_01 | 1 (2 efectes) | **[V]** vs+ps | cel/sol [I]; ColorRamp per defecte = blanc [I] |
| Ribbon_Fixed_AlphaBlend_01 | 1 | **[V]** forma/emissiu | especular del motor omès |
| Decal_Deferred_AlphaBlend_Base_Burning | 1 (fireball) | **[V]** màscara/brasa, [I] llum | llum PBR de l'escena (v6.98) |
| Decal_…_GradientMap_SubUV_FrameBlending_MotionVector_01 | 1 | **[V]** ps sencer | cal Dyn.w |
| Decal_AlphaTest_…_UvDistortion_MotionVector_Threshold_Normal_01 | 1 | **[V]** forma, parcial llum | opac; cal Dyn.w < 1 |
| Decal_AlphaBlend_FX_MotionVector_Threshold_Normal_01 | 1 | **[V]** forma, parcial llum | corba t2 |
| Overlay_SceneColor_Fresnel_DepthBlend_WPO_01 | 2 | **parcial** | escena opcional; paral·laxi [I]; DepthBlend omès |
| Overlay_PreskinnedUV_PolarUV_MultiLayerTexture_01 | 1 | **[V]** ps | |
| Overlay_Fresnel_WPO_InvisibleStatus_01 | 1 | **[V]** ps/vs | normal map → `fxCosN` (v6.98) |
| Overlay_AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01 | 1 | no llegit | esborrany [I]: `capes3.md`, fila 1 |
| Overlay_AlphaErosion_ScreenSpaceUV_MultiLayerTexture_Panning_Electricity_01 | 1 | no llegit | esborrany [I]: `capes3.md`, fila 5 |
| Overlay_Emissive_Unlit_SphereMask_GradientMap_MultiTexture_Panning_01 | 1 | no llegit | esborrany [I]: `capes3.md`, fila 2 |
| Overlay_Triplannar_DynamicParamWPO_01 | 1 | no llegit | esborrany [I]: `capes3.md`, fila 3 |
| Overlay_DefaultLit_AlphaErosion_UVDist_Glow_Preskinned_Decal_01 | 1 | no llegit | esborrany [I]: `capes3.md`, fila 4 |
| Overlay_AlphaErosion_SphereMask_GradientMap_01 | 1 | no llegit | esborrany [I]: `capes3.md`, fila 6 |
