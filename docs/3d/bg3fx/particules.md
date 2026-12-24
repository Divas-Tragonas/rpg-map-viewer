# Grup «particules»: materials de ParticleSystem i Billboard

Codi: `D:\DIVAS\magies-wt\src\lib\three\bg3fx\materials\particules.ts` (23 famílies registrades, passa `npx tsc --noEmit`;
els 23 fragment shaders s'han compilat d'un en un en un context WebGL2 real, amb el mateix prefix que posa three.js:
tots compilen).

Font: el shader compilat del joc de cada material, desassemblat amb `tools/divas3d/vfx_shader.py <Mat> FOR STI_FOR`
(fitxers a `D:\DIVAS\DIVASRPG3D_prova_magies\build\shaders\<Mat>\{FOR,STI_FOR}_{0_vs,1_ps}.asm` i `params.json`).
Quan dic «l.N» em refereixo a la línia N de `FOR_1_ps.asm` (la numeració de l'eina, comptant les declaracions). El PS de
STI_FOR és el mateix codi; només canvien d'on surten `_MeshVertexColor`, `DynamicParameter` i `FadeOpacity` (vegeu §1).

Marques: [V] = llegit a l'asm; [I] = inferit o aproximat.

---

## 0. Convencions del codi

- **UV.** El joc treballa amb UV de DirectX (v = 0 a dalt). El quadre de three (PlaneGeometry) té v = 0 a baix i les textures
  es carreguen amb `flipY = true` (TextureLoader). Per això el codi fa `fxUvDX()` = (u, 1 − v) i totes les mostres passen
  per `fxS(t, uv)` = `texture2D(t, (x, 1 − y))`. Amb això les fórmules del joc (coordenades polars, cel·les de flipbook,
  vectors de moviment) es copien tal qual i la imatge surt dreta.
- **Potències.** `log`/`exp` de DXBC són en base 2: `fxPow(x, e) = exp2(log2(max(|x|, 1e-4)) · e)`, igual que el joc
  (el `max(…, 1e-4)` hi és sempre a l'asm).
- **frac() amb signe.** fxc compila `frac`/`fmod` amb el patró `ge / frc |x| / movc` → `fxFracS`. Es fa servir allà on el
  joc ho fa (flipbooks dels Billboard i de SubUV), perquè canvia el resultat amb índexs negatius.
- **Noms dels paràmetres.** Escalars: `u_<Param>` (el renderitzador els declara; la família dona el valor per defecte del
  material font a `uniforms`). Vectors: `pv_<Param>`, declarats per la família (el renderitzador declara com a `float`
  qualsevol `u_…` que el material concret no porti, i un vector absent trencaria la compilació). Textures: `t_<Param>`
  (paràmetre sense nom → `t_t<n>`, p. ex. la rampa `t_t1` del Billboard).
- **Problema trobat (cal arreglar-ho al renderitzador):** GLSL ES 3.0 reserva els identificadors amb `__`. Molts paràmetres
  comencen per `_` (`_Use_FogColor`, `_Use_AngleFade`…), i `u_` + `_Use_FogColor` = `u__Use_FogColor` **no compila**
  (comprovat: «identifiers containing two consecutive underscores (__) are reserved»). A `particules.ts` faig
  `san(n)` = treure el `_` inicial i reduir les tires de `_` a una (`_Use_FogColor` → `u_Use_FogColor`). Però
  `material.ts` declara també `u_` + `glslName(k)` per a tots els escalars del material, i això dona `u__…` → el shader
  sencer falla. `glslName` ha de fer el mateix: `s.replace(/[^A-Za-z0-9_]/g,'_').replace(/_+/g,'_').replace(/^_/,'')`
  (dins de cada família he comprovat que no hi ha cap col·lisió de noms). Passa el mateix a les altres famílies que tinguin
  paràmetres amb `_` inicial.
- **Uniforms propis** (tots amb valor per defecte, el renderitzador els pot canviar):
  `uFxFogColor` (color de boira/cel del motor, neutre 1,1,1), `uFxSunDir` (cap a la llum, per defecte
  normalize(0,4; 1; 0,3)), `uFxSunColor` (1,1,1), `uFxAmbient` (0,35; 0,37; 0,42), `uFxUnit` (unitats de l'app per metre,
  per a les distàncies dels fades de càmera; per defecte 1), `uFxAddUseAlpha` (1). Refracció: `uFxSceneColor`,
  `uFxHasScene`, `uFxViewport` (px), `uFxRefrScale` (0,01; 0,01), `uFxRefrFallback` (4), `uFxInscatter`.
- **La profunditat suau contra l'escena (t30)** la posa material.ts a totes les famílies (`softDistance`, v6.98).
- **S'ometen (= 1), com permet el brief:** la boira
  volumètrica i la llum ambient del motor (bloc `if cb6[25].w ≥ 0` amb t24/t25, ~80 línies a cada PS), ombres, i
  l'interruptor del motor `cb13[0].y ≠ 0 → color × 0`. Els fades per distància a la càmera **sí** que es fan
  (`fxCamFade`, amb `vWorldPos` i `cameraPosition`).
- **Blackbody.** Diversos shaders llegeixen la LUT de cos negre del motor (t124, coordenada x = Kelvin/12000). No la tenim:
  `fxBlackbody(K)` és una aproximació Kelvin→RGB (Tanner Helland) passada a lineal i apagada per sota de ~1000 K [I].
- **Llum de l'escena.** Els materials il·luminats (AlphaTest DefaultLit, AlphaTest Threshold_Normal, 4DLighting) al joc fan
  servir els cubemaps, el sol (cb12) i les llums locals. Aquí, des de la v6.98, `fxPbr` (`materials/light.ts`): el sol de l'escena de
  l'app amb la seva ombra, cel i terra (`setFxSceneLight`), l'entorn dels models i les llums dels mateixos efectes [I la suma].

---

## 1. Com arriben les dades de cada partícula a la GPU (VS del joc)

### ST_FOR (no instanciat) — el que fan servir els ParticleSystem [I: evidència als dos costats, vegeu més avall]

Entrades del VS [V, signatura de `FOR_0_vs.asm`]:

| entrada | què és |
|---|---|
| `POSITION` | **posició ja expandida de la cantonada del quadre**, en espai d'objecte. El VS NO fa billboarding: només multiplica per `WorldOffsetMatrixCurr` (cb0[0..3], món relatiu a la càmera, cb0[3] = translació) i per la viewProj (cb11[8..11]). Per tant **la mida, la rotació i l'orientació cap a la càmera les calcula el CPU** i ja vénen dins de POSITION. |
| `SV_VertexID` | índex per llegir la posició transformada del frame anterior (buffer t126, `TransformedVerticesOffsetCurr` = cb0[4].x, passos de 20 bytes; només per al motion blur / velocitat). |
| `COLOR0` | **color RGBA de la partícula** (corba de color × alfa del sistema). Passa tal qual al PS. |
| `TEXCOORD0` | UV de la cantonada. **El fotograma del flipbook ja hi és aplicat pel CPU** (UV de la cel·la) als shaders que no fan flipbook al PS (Default, AlphaErosion, Additive Default, DefaultLit…). |
| `NORMAL` (alguns) | qtangent (xyzw) → el VS en treu la base T/B/N (o2..o4 o o5..o7) per als shaders que en necessiten (PolarUV Billboard, SubUV MV, 4DLighting, Threshold, DefaultLit). Eix creuat = normal, un eix = +u, l'altre = amunt (−v). |
| `SV_InstanceID` (alguns) | Sparks i GradientMap_UvDistortion: 4 aleatoris = hash de (SV_InstanceID + (0, 682, 1367, 2039))·0,000488 + `MeshRandom` (cb0[4]) → TEXCOORD al PS. |

Constants per dibuix: `_MeshVertexColor` (cb1, color del component; el PS fa `COLOR0 × _MeshVertexColor`),
`DynamicParameter` (cb1, els «Dynamic Parameters» x,y,z,w), `FadeOpacity` (cb0[4].y; multiplica l'alfa final).

### STI_FOR (instanciat) — el que fan servir els Billboard (malla estàtica `VFX_Static_Billboard_1x1m_*.glb`)

| entrada | què és |
|---|---|
| `POSITION` | vèrtex de la malla estàtica. |
| `COLOR1..3` | **matriu 3×4 de la instància** (files; la translació a w) + `WorldOffsetCurr` (cb0[0].xyz). Aquí hi van la mida, la rotació i la posició de cada instància. |
| `COLOR0` | color de vèrtex de la malla. |
| `COLOR4` | **color de la instància** (si `InstanceColorEnabled`): substitueix `_MeshVertexColor` del FOR (al Billboard Default el color surt d'aquí). |
| `COLOR5` | **DynamicParameter de la instància** (si `DynamicParameterEnabled`). |
| `TEXCOORD0` | UV. |
| `FadeOpacity` | cb0[0].w. |

Per què dic que les partícules són ST i els billboards STI [I]: els Billboard tenen `VertexColorEnabled = False,
InstanceColorEnabled = True` i fan servir una malla estàtica; el Default dels ParticleSystem té `InstanceColorEnabled = False`
i tot el que és per partícula (color, UV de cel·la, mida, rotació) cap a les entrades per vèrtex. Els Sparks treuen
l'aleatori de `SV_InstanceID`, però al FOR també hi és (variable per dibuix + `MeshRandom`).

### Resum per al renderitzador de l'app (bg3fx/material.ts)

- **color** → `vColor.rgb` (lineal, × brillantor); **alfa** → `vColor.a` (alfa de la partícula; el renderitzador hi pot
  multiplicar també el FadeOpacity del component).
- **mida / rotació / orientació** → ja les fa el VS comú de l'app (iScale, iPos.w, iQuat); al joc les fa el CPU. Els
  shaders del joc no en saben res, excepte els que fan servir la base tangent: aquí es reconstrueix per derivades
  (`fxTBN`: T = dP/du, Up = −dP/dv(DX), N = vNormal girada cap a la càmera), que dona el mateix resultat sense haver de
  passar la rotació.
- **fotograma** → `vFrame` + `uFlipbook` (`fxCpuCell`, files de dalt a baix) per als shaders que reben la UV de la cel·la del
  CPU. Els shaders que fan el flipbook al PS el calculen ells: Billboard (per temps, `Texture_Flipbook_Framerate`), SubUV
  (per `1 − Dyn.x` o el temps), SubUV MV (per `Dyn.x`), 4DLighting (per `Dyn.w`), Additive SubUV (per `1 − alfa`).
- **paràmetres dinàmics** → `vDyn`. **Molt important: s'han d'avaluar per partícula a l'edat normalitzada de la partícula**
  (els fum/foc SubUV en treuen el fotograma). El `player.ts` actual ja ho fa (`iDyn` per partícula amb `lt`) — correcte.
- **aleatori per partícula** → `vRandom` (`fxRand4()` en treu 4 valors) [I].

Dades que el shader del joc fa servir i el contracte no dona (i què he fet):

| dada | on la fa servir el joc | aquí |
|---|---|---|
| profunditat de l'escena (t30) | fade suau, prova d'oclusió de la refracció | `fxSceneGap()` i `softDistance` (v6.98) |
| còpia del color de l'escena (t29) | refracció | `fxSceneAt(off)` (v6.98); pintat directe, lluentor [I] |
| `cb9[10].xy` (escala de la refracció) | refracció | `uFxRefrScale` = 0,01 [I, valor desconegut] |
| direcció i color del sol (cb12[0..1]), cel/boira (bloc t24/t25) | 4DLighting, 3Layers, Lit, Threshold, `_Use_FogColor` | la llum de l'escena de l'app (`setFxSceneLight`) + la dels efectes (`litByEffects`) (v6.98) |
| LUT de cos negre (t124) | SubUV_GM, Threshold, 4DLighting | aproximació [I] |
| origen de l'objecte (cb0[3]) | fade de càmera del Default i Radial | posició del píxel (`vWorldPos`) [I] |
| unitats (el joc en metres) | tots els fades de càmera | `uFxUnit` |

---

### Orientació dels quads (v6.98) [V als vídeos, I la lectura dels camps]
`Render Style`: 0 = cartell cap a la càmera; 1 = alineat a un eix; 2 = cartell dret; 3 = quad fix (normal = `Orientation`).
Amb «Align To Velocity», l'eix Y del quad va en la direcció de la velocitat, o en la d'emissió si està quieta; l'estil 1
no fa cas d'`Orientation` i l'estil 3 l'aplica abans, dins del quad. Detall i fórmula: `docs/3d-bg3-lsfx.md` §7.3.

## 2. Famílies, per ordre d'ús

Mescla: `BlendStateID` del `.lsj` del material: 0 = AlphaBlend (`'alpha'`), 1 = Additive (`'add'`), 7 = sense mescla
(AlphaTest i refracció). `DepthStateID` 6 = prova sense escriure, 5 = prova i escriu [I pel nom, coherent amb el tipus].
`RasterizerStateID` és 0 als materials «TwoSided» i 1 a d'altres; cap dels dos no pot ser «cull back» per a quadres que el
CPU gira cap a la càmera → totes les famílies amb `twoSided: true` [I].

### 2.1 VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_TwoSided_Default_01 — 499 usos — [V]

Flags: Blend 0, Depth 6, VertexColor. Textura `Texture` (t0, wrap). Fotograma: UV de cel·la del CPU (els materials concrets
fan servir textures 05x05, 08x04).

- l30-40: gir de la UV al voltant de (0,5; 0,5) per `Rotate` (graus, per defecte 180), x' = c·u + s·v, y' = −s·u + c·v;
  `lerp(uv, girada, RotateTextureSwitch)`. Al joc el gir s'aplica a la UV que dona el CPU (ja de la cel·la); aquí igual.
- l42-47: `op = lerp(|R|^OpacityPower, |A|^OpacityPower, UseRGBA)`.
- l48-52: pols `|frac(T·PulsingSpeed + 0,5)·2 − 1|·(1 − Pulsing_MinimumAmount) + Pulsing_MinimumAmount`; `op ×= pols × alfa`.
- l55-59: × profunditat suau (omès). l60-69: fade a prop de la càmera amb la distància a l'origen de l'objecte,
  `f = sat((d − Min)/(Max − Min))`, `1 + floor(UseNearCameraFade)·(f − 1)` (Min 0,25, Max 0,5).
- `op = sat(op × OpacityMult)`; `discard op < ClipTest` (0,005); alfa = op × FadeOpacity.
- l119-138 color: `c = lerp(R^EmissivePower, RGB^EmissivePower, UseRGBA) × pols`;
  `c2 = lerp(color, c × color, TextureToEmissiveColor)` (quasi sempre 0 → **el color és el de la partícula, la textura
  només fa d'alfa**); `c3 = lerp(c2, V3_Colour, Use_V3_Col)`; `lerp(c3, (boira^FogColor_Power + FogColor_AddValues)·c2, _Use_FogColor)`.

### 2.2 VFX_Billboard_AlphaBlend_Unlit_Emissive_TwoSided_01 — 167 usos — [V]

Flags: Blend 0, Depth 6, InstanceColor (el color ve de `_MeshVertexColor` al FOR, de COLOR4 a l'STI). Textures `Texture`
(t0) i rampa sense nom (t1, clamp).

- l27-60 flipbook per temps al PS: `N = cols·files`, `F = T × Texture_Flipbook_Framerate`; dos índexs
  `fracS(1/N)·N + F` i `fracS(2/N)·N + F` (és a dir F+1 i F+2 si N > 2; F+0 si N = 1; així ho fa el joc);
  cel·la = (trunc(fracS(x/cols)·cols), trunc(fracS(x/cols/files)·files)) amb x = índex + 1e-5; uv = (cel·la + uv)/graella.
  Barreja `frac(F)` (l61).
- l62-90 alfa: `lerp(A.ra, B.ra, f)^Opacity_Contrast`, R o A segons `Texture_UseRGBAChannels`, × alfa del color,
  × fade de càmera (`Opacity_CameraFade_Min/Max`, 0,1/1), `sat(× Opacity_Brightness)`, `discard < Opacity_ClipTest`, × Fade.
- l91-105 color: `lerp(A.rrgb, B.rrgb, f)^Emissive_Contrast` → R o RGB; `lerp(color, tc·color, Emissive_MultiplyAlpha)`;
  amb `Emissive_UseGradientMap` es substitueix per la rampa a lum709(tc).

### 2.3 VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01 — 164 usos — [V]

Flags: Blend 0, Depth 6, VertexColor + InstanceColor + DynamicParameter. Textures Distortion (t0), Mask (t1), Main (t2),
GradientMap (t3, clamp). PS sencer llegit.

- Polars: `p = (v·Stretch.y + Center.y, u·Stretch.x + Center.x)·2 − 1`; `r = |p|`;
  `radial = 1 − |1 − r|^PolarUVExp`; `angle = (atan2(p.x, p.y) + π)/2π` (atan2 de fxc verificat: y = component v, x = component u).
- Scroll de cada capa: `lerp(frac(T·vel), vel × Dyn.x, Dyn.y)` (amb Dyn.y = 1 el moviment el porta Dyn.x).
- `d = Distortion((r, angle)·DistortionTiling + scroll)`; `m = Mask(((radial, angle) + _Use_DistortionMapOnMaskToo·d·DI)·MaskTiling + scroll)`;
  `mk = sat(1 − sat(MaskIntensity) + m)`; `main = Main((lerp((radial,angle),(angle,radial),ToggleInvertUV) + d·DistortionIntensity)·Tiling + scroll)`.
- `c = lerp(R, RGB, _Use_RGBFromMainTexture)·mk`; `fade = (1 − min(r,1))^MaskFadeOutExp`, opcionalment × smoothstep
  (`FadeInMiddle_SmoothStep`); `r4 = c·fade`; fons `bg = smooth01(min((1−r)^BackgroundExp, 1))`;
  `r3 = sat(bg·BackgroundIntensity + r4)^lerp(Opacity_Power, Dyn.z, OpacityPower_UseDynParam)`; vores del quadre
  (`Opacity_BordersMask_*`); `discard` si algun canal < AlphaClip; alfa = `sat(r3.x·Opacity)·alfa·Fade`.
- Color: `color × lerp(1, r3, Color_Mult_With_Alpha) × Intensity × lerp(r4, rampa(lum709(sat(r4^PreGradient_Power·PreGradient_Mult))), Use_GradientMap)`,
  opcionalment × `V3_Colour`. (Intensity per defecte 8; als efectes 8 i 25.)

### 2.3b …PolarUV_UVDistortion_02 — 1 ús — [V]

Anell que s'obre: `e = 1 − alfa`, `k = lerp(e², Dyn.x, Dyn.y)`, `rw = r(1 + 8k) − 8k`; dues mostres de Main a
(rw, angle)·Tiling·{2,1}; `w = frac(sat((1 − n1)·r⁴ + rw − 0,5(1 − n2)))`; perfil amb `ColorGradientMask_MidPosition`;
`forma = a(1 − b)·n2^Exp·mk`; alfa = `sat(forma·alfa·Opacity)`; color = `color·Intensity·forma`.

### 2.4 VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_Procedural_Sparks_01 — 132 usos — [V]

Flags: Blend 0, Depth 6, OutputDepth (escriu profunditat a una UAV; s'ignora). Sense textura. A l'app el quadre ve estirat
al llarg de la velocitat (mode 2): v = 0 (DX) és el cap.

- l27-38 tipus 0 (traç): vores `e = smooth01(sat((1 − |p|)/EdgeSoftness))` per eix, `A0 = 2·(1 − v)⁴·ex·ey`.
- l39-53 tipus 1 (punt): `t = max(1 − |p|, 0)`; `lerp(Size·t⁴/(1 − t⁴), t^GlowExp, round_sat(SwitchToGlow))`.
- l54-66 tipus 2 (estrella): `m = (1 − min(|p|,1))⁴`, `gl = 1 − GlowIntensity·m`,
  `A2 = 1 − gl·(1 − m²·(1 − |px·py|)^BeamsExp)`.
- l67-75 `tipus = max(round(SparkType), 0)`; `forma = sat(lerp(A0, lerp(A1, A2, max(min(tipus,2) − 1, 0)), min(tipus,1)))`.
- l76-95 alfa: `sat(forma·Opacity)` × fade de càmera `f²`, `f = sat((d − FadeByCamDistance)/FadeByCamRadius)`, × alfa;
  `discard alfa < AlphaTest`; × Fade.
- l96-99 color `color·Intensity`, `lerp(c, c·forma, sat(AlphaToColor))`.
- l100-122 parpelleig: `rq = lerp(1, sat(round(rnd·100)/100), USE_Random_Time_Signature)`; tres triangles
  `frac(rq.{x,z,w}·T·{0,5; 0,1; 0,75} + 0,5)·2 − 1` i un `frac(rq.y·T + 0,5)`, tots `|·|·(1 − Min_Random_Glow) + Min`;
  `g = lerp(lerp(Pa, Pb, Pc), Pd, Pc)` limitat a [0,01; 100]; `lerp(c, c·g, Use_Random_End_Result)`.
  L'aleatori `rnd` surt del VS (hash de SV_InstanceID); aquí `fxRand4()` des de `vRandom` [I].

### 2.5 VFX_Billboard_AlphaBlend_Unlit_Emissive_PolarUV_UVDistortion_01 — 70 usos — [V]

Flags: Blend 0, Depth 6, InstanceColor; VS amb NORMAL (base tangent).
Polars sense estirament; `m = Mask((radial,angle)·MaskTiling + T·vel)`, `mk = sat(1 − sat(MaskIntensity) + m)`;
`d = Distortion((r,angle)·…)`; `main = Main(((radial,angle) + d·DI)·Tiling + T·vel).r`; `forma = mk·main·fade(MaskFadeOutExp, FadeInMiddle)`;
`discard < AlphaClip`; alfa = `forma·alfa`, opcional `|N·V|^SideFade_Power` (`Use_SideFade`), `sat(× Opacity_Mult)·Fade`;
color = `lerp(color, color·main, EmissiveToColor)·forma·Intensity`.

### 2.6 …SubUV_FrameBlending_GradientMap_MotionVector_01 — 40 usos — [V]

Flags: Blend 0, Depth 6, VertexColor + DynamicParameter. Textures OF (vectors de moviment, t0), D (densitat, t1),
Alpha_Gradient (t2, clamp), RampTexture (t3, clamp).

- l29-41: `t = clamp(lerp(1 − Dyn.x, frac(T·Time_Scale), Dynamic_or_Time), 0, 0,9999) + Random_Using_VrtxColor_R·(cols + files)·fracS(color.r)`.
  Als efectes `Dynamic_or_Time = 0` → **el fotograma el porta `1 − Dyn.x`** (corba Dynamic Value de la partícula).
- l42-52: `F = t·Frames`; cel·les A (F + 1e-5) i B (F + 1,00001) amb la fórmula del Billboard i `SubFrames_XxY`.
- l53-68 vectors de moviment: `mvA = (OF(uvA).rg·2 − 1)·frac(F)·OF(uvA).b`, `uvA −= MVI·mvA`; B igual amb `(1 − frac)` i `+`;
  `dens = lerp(D(uvA).r, D(uvB).r, frac)`.
- l70-88: `g = Alpha_Gradient(dens)`; alfa = `|g|^lerp(Opacity_Power, Dyn.y, …)·alfa·Alpha_Mult`; `discard < ClipTest`; sat; × Fade.
- l89-112 color: `pc = lerp(color, lum709(clamp(color, 1, 99999)), Random_…)`; `dc = dens^RampTexture_Contrast`;
  `c = Ramp(dc)·dc·pc`, o cos negre `(BMin + dc·(BMax − BMin))·pc` (`Use_Blackbody`); `× Gradient_Emissive·lerp(g, 1, _Use_DontMult…)`.

### 2.7 …AlphaTest_Unlit_Luminance_TwoSided_UvDistortion_MotionVector_Threshold_Normal_01 — 37 usos — [V] material, [I] llum

Flags: Blend 7, Depth 5 (escriu), InstanceColor + DynamicParameter, NORMAL. `blend: 'alphatest'`.
`e = 1 − alfa` (o `frac(T)` amb Debug); `uv' = uv + e·(MV.rg·2 − 1)·MV.b·MotionVector_Strengh`;
`x = sat(Erosion(uv') − e)`; `discard` si x < 0,1 (les dues proves del joc, `x < 0,01` i `x·Fade < 0,1·Fade`);
vora `w = clamp(smooth01(x)·Border_Sharpness − 1, −1, 0)`; emissiu
`min(max(step(0,01,Invert_Emissive)(1 + 2w) − w)^(Dyn.x·Emissive_Contrast), 1)`; `base = lerp(FluidColor, FluidColor_Light, (−w)^ShadowContrast)`;
cos negre opcional amb Dyn.z; `× step(Use_Emissive)·lerp(EM, EM·Dyn.y, …)`. Normal del NormalMap barrejada amb la vora.
El joc fa PBR complet (cubemaps + sol + llums, ~650 línies); aquí `fxLit` [I].

### 2.8 VFX_ParticleSystem_Additive_Unlit_SubUV_FrameBlending_MotionVector_01 — 33 usos — [V]

Flags: Blend 1 (additiu), Depth 6. **L'alfa de la partícula és el progrés de l'animació**: `fadeIn = smooth01(sat(alfa·3,333))`;
`t = 1 − alfa` (o temps o `frac(Dyn.x)`), `F = t·(Frames − 1)`, cel·les `(fmod(i, cols), floor(i/cols))` i i + 1;
vectors de moviment com 2.6; `color = lerp(D(uvA), D(uvB), f)·color·fadeIn·Fade`; el joc escriu alfa = Fade.
Com que three fa additiu amb `SrcAlpha, One`, la família escriu alfa = 1 i no premultiplica per l'alfa (seria doble).

### 2.9 VFX_ParticleSystem_Additive_Unlit_Emissive_TwoSided_Default_01 — 26 usos — [V], alfa [I]

`c = lerp(R^Power, RGB^Power, UseRGB)·color·fade de càmera·Emissive_Intensity·Fade`; el joc **no fa servir l'alfa** de
la partícula. Els artistes posen corbes d'alfa igualment, i al joc el CPU probablement ja les aplica al color [I]: aquí l'alfa
de sortida és l'alfa de la partícula (`uFxAddUseAlpha = 1`, three la multiplica pel color). Posar-lo a 0 per fer-ho literal.

### 2.10 VFX_ParticleSystem_AlphaBlend_Unlit_Emissive_SubUV_FrameBlending_MotionVector_01 — 26 usos — [V]

Flags: Blend 0, Depth 6, NORMAL. `F = Dyn.x·Frames` (cel·les com 2.6, `ColumsRows`), vectors de moviment; D_Texture: R =
densitat, G = segon canal (ombra o emissiu). Alfa `R^lerp(Opacity_Power_Contrast, Dyn.y, …)·alfa·Opacity_Contrast`, fade per
angle `smoothstep(AF, N·V)` opcional, `discard < ClipTest`. Color: `base = lerp(R, R(1 + G_Shadow_Intensity(G − 1)), floor(Use_G_Shadow))`;
emissiu `G^lerp(Emissive_Contrast, Dyn.z, …)` per rampa opcional (`(Ramp(e·PreRamp)·PostRamp)^PostRamp_EXP`);
`lerp(base·color, em·color + Smoke_Color, floor(_Use_G_Emissive))`; `Emissive_Add_R`, boira al final opcional.

### 2.11 …TwoSided_UvDistortion_AlphaErosion_01 — 22 usos — [V]

`D = Distortion_Map(uv·Distortion_UVTiling + T·PanningSpeed·PanningAxis)`; `dd = lerp(D.rr, D.rg, Use_RG)·2 − 1`;
uv de textura = `dd·Distortion_Mult + uv·Texture_UVTiling` (o `dd·lerp(DDM.x, DDM.y, 1 − Dyn.x)`), clamp opcional, i fora de
[0,1) → 0. `tex = Texture_Map.r`; erosió `tex − (1 − alfa)` (o per llindar amb Texture_Noise/Texture_Threshold a (soroll, Dyn.z));
`op = lerp(tex·alfa, erosió, Texture_UseErosion)`; alfa = `sat(op·(1 − Dyn.y)·Opacity_Mult)^Opacity_Power`;
color = `lerp(color, op·color, TextureToEmissiveColor)`. (Als efectes `Texture_UseErosion = 0`: alfa = tex × alfa.)

### 2.11b …AlphaErosion_GradientMap_01 — 1 ús — parcial

Gradient vertical en v (repetit `round(Dyn.y)` vegades) amb tres valors (`Gradient`), erosió per alfa opcional, fade de
càmera sense `floor`. La barreja exacta dels dos sorolls de distorsió (n1, n2) no la vaig acabar de llegir: aquí
`(n1·n2 − 0,25)·Distortion` [I].

### 2.12 …Procedural_LightingBeam_01 — 21 usos — [V]

`vora = smooth01(min((1 − |2u − 1|)², 1))`; `fade = (smooth01(sat((1 − v)·8))·v)^FadeOutExp`;
màscara `MaskTexture(u·Tiling.x + Offset, v·Tiling.y + T·ScrollingSpeed)`, `m = 1 − sat(MI)·(1 − (1 − v·sat(MBI))·màscara)`;
`forma = sat(fade·vora·m·Opacity)`; alfa = forma·alfa; color = `color·Intensity`, `lerp(c, c·forma, sat(AlphaToColor))`.

### 2.13 …Luminance_4DLighting_01 — 20 usos — [V], llum [I]

Fum il·luminat amb un mapa de 4 direccions de llum. `F = clamp(Dyn.w, 0, 0,97)·Frames`; MV; Texture_Heat_Alpha_BC5:
R = alfa, G = calor, B = mapa de llum puntual. Alfa `sat(R·Opacity)^lerp(1, Dyn.z, …)·alfa·fade de càmera`.
Calor: `lerp(a·HeatColorMid, HeatColorMax, b)` amb `a = sat(G/Mid)^ExpMinToMid`, `b = sat((G − Mid)/(1 − Mid))^ExpMidToMax`;
rampa o cos negre opcionals; × HeatIntensity. Llum: direcció del sol en l'espai del quadre `Lt = (L·T, L·Up, L·N)`;
`sel = ceil(sat(Lt))`; `LD` = mapa RGBA (barreja de fotogrames);
`l = lerp(LD.x, LD.y, sel.x)·Lt.x² + lerp(LD.z, LD.w, sel.y)·Lt.y²`, més el terme de davant/darrere amb `Lt.z²`;
`(l(1 − ILI) + ILI)^Contrast`; color = `colorCelSol·FogColorAmount·SmokeColor·l + calor + PointLightColor·Intensity·B^Exp·Dyn.x`.
El «color de cel/sol» surt del bloc de boira del motor; aquí `uFxSunColor` [I]. La base T/Up/N és la del qtangent del VS;
aquí per derivades.

### 2.14 …TwoSided_GradientMap_UvDistortion_01 — 16 usos — [V]

Distorsió com 2.11; `+ (fracS(rnd.xy) − 1)·Use_RandomData + T·Texture_PanningSpeed + 1`; `tex = Texture_Map.r`;
alfa = `sat(min(tex^Texture_Opacity_Power, 1)·Mask_Map^Mask_Power·Opacity_Mult·alfa)` (sense profunditat suau);
color = `lerp(GradientMap(sat(tex)), gradient de 3 colors, _Use_EmissiveColorGradient)·EmissiveIntensity·color`.

### 2.15 …TwoSided_Refraction_Default_01 — 11 usos — [V]

Vegeu §3. `mask = MaskTexture.r`, `discard < MaskTexture_Clip`; desplaçament `(RefractionNormalMap(uv·UV).rg·2 − 1)·mask²·alfa·RefractionFactor`,
**amb `sat()`: els valors negatius no desplacen** (és així a l'asm); color final = `lerp(escena desplaçada, boira, Opacity)`
amb Opacity = 0,0001 → refracció pura.

### 2.16 …GradientMap_CustomMask_3Layers_PolarUV_UVDistortion_01 — 11 usos — parcial

[V] forma i alfa: màscara girada (`Rotation_Angle` al voltant de `MaskRotationCentre`)^MaskEXP; UV polar o normal (+Dyn.w);
distorsió; dues capes de Main amb tilings/velocitats propis (o Dyn.xy, i ×(0,51; 0,77) a la segona); `(L1·L2·màscara)^MainTextureEXP`;
fades com 2.3, fade per angle. [I] color: rampa de `lum(pre·color)` × PostRamp_Intensity ^PostRamp_EXP, més el color de cel/sol
del motor (`uFxFogColor`); `Rotation_Angle` en graus; `WorldPositionTimeOffset` amb la posició del píxel en lloc de l'origen.

### 2.17 …AlphaTest_DefaultLit_Luminance_TwoSided_Default_01 — 7 usos — [V] material, [I] llum

Flags: Blend 7, Depth 5. l42-47: soroll de distorsió on **el canal G del color de la partícula desplaça el temps**
(`(T·Distortion_Speed + color.g)·PanSpeed`); l48-54: `src = lerp(BMA.a, BMA.r, _Use_BMA_Red…)`, `discard` si `src·Fade < 0,5·Fade`;
l85-88 `base = |BMA.rgb|^0,75`; l89-98 Fresnel a dos colors opcional; l99-112 PM: metall/rugositat/oclusió (o valors fixos),
`F0 = lerp(0,16·Reflectance², base, metall)`. El VS té també un gir de la normal per `round(color.r)` (truc de doble cara);
no es reprodueix. Llum: `fxLit` [I].

### 2.18 VFX_Billboard_…TwoSided_Refraction_01 — 6 usos — [V]

El Billboard 2.2 (amb `Opacity_UseAbsoluteValue` → alfa fixa) pintat sobre l'escena refractada: desplaçament
`(Texture_NormalMap_Refraction.rg·2 − 1)·lerp(R^RC, A^RC)·Refraction_Amount·alfa`; color final `lerp(escena, color, alfa)`.
El joc fa també una prova d'oclusió (no desplaça si al punt desplaçat hi ha una cosa més a prop); s'omet.

### 2.19 VFX_Billboard_…PolarUV_UVDistortion_Refraction_01 — 2 usos — [V] forma, [I] composició

Forma de 2.5 (l26-93); alfa `forma·alfa·Opacity_Mult`; desplaçament **diagonal** `(s, −s)` amb `s = forma·alfa·Refraction_Intensity`
(l193-198). La composició final (després de l198) la suposo igual que 2.18.

### 2.20 …Refraction_TwoSided_Procedural_Wave_01 — 2 usos — [V]

Ona de xoc sense paràmetres: `d = min(|p|, 1)`, `s = 0,2·(w − z·w)` amb `w = clamp(d/0,9, 1e-4, 1)⁴`, `z = sat((d − 0,9)·10)²`;
desplaçament `s·(sin(3,14·px), cos(3,14·py))·Dyn.x`. Aquí × alfa (Fade) [I].

### 2.21 …UVDistortion_Radial_Refraction_Mask_DepthFade_01 — 1 ús — [V]

Flags: Blend 7, Depth 5. l36-72 anells: `a = frac((atan2(u − 0,5, v − 0,5)/2π + 0,5)·Slices)`, `rr = frac(2·|q|)`;
uv = `(a + PanX·T, (rr + PanY·T)·Tiling_Shape)`; dos mapes de desplaçament → soroll `Noise(dA, dB)`. l77 Fresnel `|N·V|`;
l82-93 fade de càmera **invers** (`1 − floor(Use)·sat((d − Min)/(Max − Min))`: s'apaga de lluny). l96-121 dues màscares radials
(interior i exterior, lineals o quadràtiques, invertibles). l205-212 desplaçament diagonal `min(max(màscara²·soroll, 0), IOR)`.
l246-248 color = `lerp(escena, boira, alfa)`: enfosqueix l'escena cap al color de la boira → `uFxInscatter`.

---

## 3. Refracció: què fa el joc i què fem

Els 6 materials «Refraction» (`IsRefracting = True`, `BlendStateID 7`) no barregen: llegeixen la **còpia del color de
l'escena** (t29) en una posició de pantalla desplaçada i escriuen el píxel opac. El desplaçament surt d'un normal map o d'una
forma procedural, es multiplica per la relació d'aspecte (alt/ample) en x, s'inverteix en y (pantalla DX), s'escala per
`cb9[10].xy` (constant del motor) i per FadeOpacity, i la coordenada es repeteix en mirall dins del viewport (cb9[4]).
Alguns fan una prova d'oclusió amb la profunditat (t30) per no portar a primer pla coses que són davant.

A l'app (v6.98: la passada d'efectes dona sempre l'escena ja il·luminada, amb la prova d'oclusió de t30; el que segueix
és el comportament sense aquesta còpia, al pintat directe) [I]:
- **Si el renderitzador dona una còpia de l'escena** (`uFxSceneColor` = render target del que ja s'ha pintat,
  `uFxHasScene = 1`, `uFxViewport` = mida en px), es fa com el joc (sense la prova d'oclusió) i s'escriu alfa = 1.
  `uFxRefrScale` (= cb9[10]) és desconegut: 0,01 dona desplaçaments raonables amb els valors dels efectes
  (Refraction_Amount 15, RefractionFactor 1).
- **Si no**, els materials de refracció pura (Default, Wave) pinten una lluentor blavosa molt tènue proporcional al
  desplaçament (alfa ≤ 0,25), i els que tenen color propi (Billboard) pinten el seu color amb la seva alfa. El Radial pinta
  un vel fosc (`uFxInscatter`) amb la seva alfa.
- Alternativa més barata que una còpia d'escena: un pas de postprocés de distorsió de pantalla on aquests materials
  escriuen només el desplaçament (rg) en un target propi. No l'he fet perquè toca el renderitzador.

---

## 4. Taula final

| família | usos | estat | notes |
|---|---|---|---|
| PS AlphaBlend TwoSided_Default_01 | 499 | llegit [V] | fotograma del CPU (`fxCpuCell`); fade de càmera amb el píxel |
| Billboard TwoSided_01 | 167 | llegit [V] | flipbook per temps al PS, idèntic al joc |
| PS PolarUV_UVDistortion_01 | 164 | llegit [V] | Dyn.x/y porten el scroll, Dyn.z la potència |
| PS PolarUV_UVDistortion_02 | 1 | llegit [V] | |
| PS Procedural_Sparks_01 | 132 | llegit [V] | aleatori per partícula [I] |
| Billboard PolarUV_UVDistortion_01 | 70 | llegit [V] | |
| PS SubUV_FrameBlending_GradientMap_MotionVector_01 | 40 | llegit [V] | fotograma = 1 − Dyn.x; cos negre [I] |
| PS AlphaTest Threshold_Normal_01 | 37 | llegit [V] (material) | llum PBR → `fxLit` [I] |
| PS Additive SubUV_FrameBlending_MotionVector_01 | 33 | llegit [V] | alfa = progrés; sortida alfa 1 |
| PS Additive TwoSided_Default_01 | 26 | llegit [V] | × alfa de la partícula [I] |
| PS AlphaBlend Emissive SubUV_FrameBlending_MotionVector_01 | 26 | llegit [V] | fotograma = Dyn.x |
| PS UvDistortion_AlphaErosion_01 | 22 | llegit [V] | |
| PS UvDistortion_AlphaErosion_GradientMap_01 | 1 | parcial | barreja de sorolls [I] |
| PS Procedural_LightingBeam_01 | 21 | llegit [V] | |
| PS Luminance_4DLighting_01 | 20 | llegit [V] | llum del cel/sol → `uFxSunColor` [I] |
| PS TwoSided_GradientMap_UvDistortion_01 | 16 | llegit [V] | |
| PS TwoSided_Refraction_Default_01 | 11 | llegit [V] | refracció §3 [I] |
| PS GradientMap_CustomMask_3Layers_PolarUV_01 | 11 | parcial | color de cel/sol [I] |
| PS AlphaTest DefaultLit_Luminance_TwoSided_Default_01 | 7 | llegit [V] (material) | llum [I]; normal sense el gir per color.r |
| Billboard TwoSided_Refraction_01 | 6 | llegit [V] | sense prova d'oclusió |
| Billboard PolarUV_UVDistortion_Refraction_01 | 2 | llegit [V] (forma) | composició [I] |
| PS Refraction_TwoSided_Procedural_Wave_01 | 2 | llegit [V] | |
| PS UVDistortion_Radial_Refraction_Mask_DepthFade_01 | 1 | llegit [V] | |

Cap família sense llegir.
