# malles2: famílies de malla d'efecte (ronda 2)

Codi: `D:\DIVAS\magies-wt\src\lib\three\bg3fx\materials\malles2.ts` (14 `registerFamily`; passa `tsc --noEmit`).
Font de tot: `D:\DIVAS\DIVASRPG3D_prova_magies\build\shaders\<font>\{FOR_0_vs,FOR_1_ps,STI_FOR_0_vs,STI_FOR_1_ps}.asm` + `params.json`.
Els números de línia són del `.asm` llegit amb `grep -av "^//" | tr -d '\000'`, i són del fitxer FOR (el Model). Els STI fan el mateix amb les dades d'instància.
[V] = llegit a l'asm. [I] = interpretació o aproximació meva.

## 0. Convencions comunes (totes les famílies)

- cb1 = paràmetres del material. `cb1[0]`/`cb1[1]` són `DynamicParameter` i `_MeshVertexColor`. L'ordre canvia segons la família (mirat a cada `params.json`) [V].
  - Al codi, `_MeshVertexColor` és `vColor` i `DynamicParameter` és `vDyn`. A l'STI són el color d'instància (v2/v4) i el dinàmic d'instància (v0/v5) [V].
- `cb13[0].x` = temps (`uTime`) [V]. `cb13[0].y ≠ 0` → el PS torna negre (mode del motor): s'ignora [I].
- `cb0[0..2]` = files de la matriu objecte→món (eixos amb escala). `cb0[3]` = posició de l'objecte. `cb0[4].y` = FadeOpacity (aquí 1) [V].
- `cb11` = càmera: `cb11[13]` és la posició, la columna `.y` de `cb11[0..2]` és l'amunt [V].
- Cap d'aquests shaders multiplica pel color de vèrtex de la malla. El VS no té COLOR a l'entrada, excepte les famílies VC, VertexAlpha i Add_Vertex_Colour [V].
  - El vertexChunk el separa de `vColor` (`vMeshColor` / `MESH_COLOR`), amb el mateix truc que malles.ts.
- Mapes normals: el joc agafa `(a, g, b)` amb la X a l'alfa (BC3), i en una variant `(a, b, g)` [V]. La base ve del QTangent del vèrtex [V].
  - L'app no té tangents: base per derivades de pantalla (`fxTBN`) [I]. El signe de B no està verificat.
  - Si el material no porta el mapa, `u_fxHas_<nom>` = 0 → normal plana (la blanca del renderitzador no és un normal pla).
- `log`/`exp` del DXBC són en base 2. La potència és `exp2(log2(max(|x|,1e-4))·e)` [V].
- Omès a totes les famílies, i ho dic a cada una:
  - boira volumètrica (t24)
  - ambient/SH (t25, cb6), ombres, refracció d'escena (t29) i soft depth (t30): omesos fins a la v6.97. Des de la v6.98 hi són
    (`fxEnvLight`, `fxPbr`, `fxSceneAt`, `softDistance`), tret del que es diu a cada família
  - SeeThrough (cb7)
- Mescla: no surt al bytecode. Ve del nom de la font (Additive / AlphaBlend / AlphaTest / TwoSided / NoDepthWrite) i de l'estructura del PS (discard ≥ 0,5 als AlphaTest). Per tant és [I fort] a totes.

## Ordre per ús

1. Fake_Raymarch (3 materials)
2. CustomMask_3Layers_PolarUV (3)
3. …NoLateAlpha (3)
4. WPO_01 (WigglySphere, diversos efectes)
5. TextureDistortion (2 materials de cilindre, molts efectes)
6. Lit_Threshold_MicroDetail (Rock)
7. VC_GradientMap_WPO_MaskScrolling (2, cadenes)
8. WPO_AlphaErosion (LightningBolt, 1, però prioritari)
9. Refraction_Cubemap_ColorRamp (MageArmor)
10. 3LayersPanning_VertexAlpha (Shockwave_Jump)
11. 3LayersPanning (CandleFlame)
12. Refraction_Masked_2LayersPanning (HeatHaze)
13. Thunderwave
14. Emissive_Cubemap (Sleeping bubble)

---

## 1. VFX_Model_Additive_SphereMask_Fake_Raymarch_01

- **Posició** (FOR_0_vs 14-77) [V]: la malla s'orienta a la càmera.
  - F = normalize(centre − càmera), U = amunt de càmera, R = normalize(U × F).
  - món = centre + R·(p.x·sx) + U·(p.y·sy) + F·(p.z·sz), amb s = escala de l'objecte.
  - Al codi es retorna `fxW2O(vector)`, perquè el VERTEX comú hi torni a aplicar la rotació i l'escala.
- **PS** (FOR_1_ps 21-51) [V]:
  - d = |món − (centre − ObjectPos_Offset)|
  - m1 = (d/Dyn.x·Hardness)^SphereMaskEXP
  - m2 = (d/Dyn.z·SubtractiveHardness)^SubtractiveSphereMaskEXP
  - m = sat(m1 − Use_SubtractiveSphereMask·m2)
  - color = MVC.rgb · Dyn.y · Color · m · Intensity · soft(=1); alfa = Fade.
- **Mescla**: Additive (nom), sense escriure profunditat [I].
- **VS→PS**: posició de món, centre de l'objecte (o2 = cb0[3]). Al codi és un varying propi `vFxCenter` = iPos.
- **Buits del contracte**: cal `vDyn.xyz` animat (radi, brillantor, radi de resta), que als materials ve de corbes Dynamic Value amb Modifier. Si Dyn.x = 0 → màscara 0 (com al joc).

## 2. …CustomMask_3Layers_PolarUV_UVDistortion_01

- **Posició** (FOR_0_vs 15-24) [V]:
  - món += normalize(món − càmera)·CameraOffset + Dyn.z·WPO_Offset_Direction·Switch_WPO_AlongX.
  - És en món, sense matriu.
- **PS** (FOR_1_ps 33-205) [V]:
  - Fresnel: f = min(|N·V|,1), invertit opcional, ^FresnelPower.
  - C = mix(MVC, colorVèrtexMalla·MVC, Add_Vertex_Colour).
  - Màscara: MaskTexture a l'UV girada Rotation_Angle al voltant de MaskRotationCentre, ^MaskEXP, min 1.
  - Polars: P = (v·Sy+Cy, u·Sx+Cx)·2−1. radial = 1−(1−|P|)^PolarUVExp. angle = (atan2(P.x,P.y)+π)/2π.
    - La UV principal fa servir (radial, angle).
    - La de distorsió fa servir (|P|, angle).
  - Desplaçament: frac(t·velocitat) o Dyn.xy (Switch_UseDynParam). La capa 2 fa servir Dyn.xy·(0,51, 0,77).
  - Distorsió (nivell 0) sumada a la UV.
  - main = (màscara·L1·L2)^MainTextureEXP.
  - Fons: bg = min((1−min(|P|,1))^BackgroundExp,1), amb smoothstep.
  - o = sat(bg·BackgroundIntensity + main).
  - Exponent: Opacity_Power, MaskEXP o Dyn.z segons els interruptors.
  - op = sat(o^exp·Opacity).
  - alfa = C.a·soft·op·fres·near + basecolor.a·HackParamNeverChange·ID_Depth.a. Es fa discard si alfa < ClipTest.
  - near = mix(1, sat(|cam−món|/Radius·Hardness), floor(UseNearCameraFade)). Està implementat amb la distància real.
  - Color: c = C.rgb·main·soft·PreRamp·fres. g = (ColorRamp[lum(c)]·PostRamp)^PostRamp_EXP. color = mix(g, c, Switch_ColorInsteadOfGradientMap)·ColorOffset.
- **Omès** [I]: el terme additiu per diferència de profunditat (t30). Sense profunditat val 0.
- **Mescla**: AlphaBlend (nom) [I].
- **VS→PS**: UV, normal, posició de món i color de vèrtex de malla (només si Add_Vertex_Colour).
- **Buits**: vDyn.xyzw si els interruptors Dyn estan actius; color de vèrtex de malla.

## 3. …_NoLateAlpha_01

Com la 2 [V], amb aquestes diferències:
- UV principal = mix(uv + Dyn.w, polar). UV de distorsió = mix(uv·Dyn.w, polar). Llegit així a l'asm [V].
  - Amb Dyn.w = 0, la distorsió no polar queda a UV 0. És el que fa el joc.
- C = MVC (sense color de vèrtex).
- Sense UseMaskEXP, sense Hack/ClipTest, sense Switch_ColorInstead.
- alfa = soft·op·MVC.a·fres·near.
- color = rampa·PostRamp^EXP·ColorOffset.
- **Buits**: vDyn.w és imprescindible. Als materials Fireball_Aftermath ve de corbes; si arriba a 0, la textura queda congelada.

## 4. VFX_Model_AlphaTest_Unlit_Emissive_WPO_01

- **Posició** (FOR_0_vs 68-133) [V]:
  - Tres sinus. X: fase t·X_Speed + p.z·X_Tiling. Y: t·Y_Speed + p.z·Y_Tiling. Z: t·Y_Speed + p.x·Z_Tiling.
  - Cada sinus fa mix(−Sine, Sine, sin·0,5+0,5).
  - Es multiplica pels eixos de l'objecte, per WPO_Mult i per Dyn.x.
  - Ondulacions: normal de món × component del mapa normal t0 (UV + t·Ripples_Speed) × (1,0,1) × Ripples_WPO_Mult × _Use_Ripples. La component exacta és [I].
- **PS** [V parcial]:
  - Discard només si Fade < 0.
  - Per defecte (WigglySphere: _Use_TexturesInstead 0, _Use_Ripples 0): color = MVC.rgb [V].
  - Camí de textures (lin. 58-140) [V en estructura]:
    - Triplanar de MainTexture amb distorsió, en posició local o de món.
    - Pesos |normal d'objecte|^contrast normalitzats.
    - base = mix(ColorMin, ColorMax, m^Power).
    - Glow de Fresnel amb potència polsant |frac(t·v+0,5)·2−1| entre PowerMinMax i smoothstep.
    - Segona textura amb màscara de vora en V.
  - El terme d'ondulació del PS és aproximat [I].
- **Mescla**: AlphaTest, escriu profunditat [I].
- **VS→PS**: posició i normal d'objecte → varyings propis `vObjP`, `vObjN`.
- **Buits**: Dyn.x (=1 al material).

## 5. VFX_Model_AlphaBlend_Unlit_Emissive_TwoSided_TextureDistortion_01

- **PS** (FOR_1_ps 27-119) [V]:
  - UV de textura = uv·Texture_UV + t·PanningSpeed·Axis.
  - d = Distortion_Map(...).r, invertit si Distortion_Invert ≥ 0,001.
  - I = DI o DI·Dyn.x.
  - uv += UseDistortion·(2·d·I − 1).
  - t = Texture_Map.r^Power·Mult, × màscara (pan, ^pow·mult) si _Switch_UseMaskTexture.
  - t^Dyn.y si _Switch_UseDynYForOpacityPower.
  - Màscara procedural: smoothstep de dalt/baix i, opcionalment, dels costats.
  - alfa = sat(depth·t2·OpacityMult·MVC.a).
  - color = mix(MVC, MVC·t2, Switch_MultColorWithTexture), després mix amb GradientMap[sat(t2)].
- **Omès**: soft depth (=1; si InvertDepthBlend val 0) [I].
- **Mescla**: AlphaBlend, dues cares (nom) [I].
- **VS→PS**: només UV.
- **Buits**: Dyn.x i Dyn.y quan els interruptors estan actius.

## 6. VFX_Model_AlphaTest_Lit_TwoSided_Threshold_MicroDetail_01

- **PS** [V el tall, I la llum]:
  - a = Opacity_ThresholdCurve[(Opacity_Mask(uv·Opacity_UV).r, MVC.a)].r amb sampler de clamp. Discard si a < 0,5 (lin. 46-60).
  - albedo = basecolor·MVC.rgb.
  - Microdetall a uv·escalaObjecte·MicroDetailTiling, amb escala = |món−centre|/|p| (lin. 54-61).
  - AO = physical.b·min(MicroDetailMap.r^DetailAOStrength, 1).
  - La llum PBR (IBL t33/t34, sol, ombres) s'omet. Al codi hi ha una llum simple d'hemisferi [I].
- **Mescla**: AlphaTest, dues cares (nom) [I].
- **Estat**: parcial. A la roca, les textures del material són majoritàriament nul·les.

## 7. VFX_Model_AlphaBlend_Unlit_NoDepthWrite_VC_GradientMap_WPO_MaskScrolling_01

- **Posició** (FOR_0_vs 24-85) [V]. cb1[0] = MVC, cb1[1].xyz = WPO_AxisAffected.
  - s = frac(t·ScrollingCurve_Speed)·2−1.
  - c = ScrollingCurve[vc.r + s]^WPO_ScrollingCurvePower·2−1.
  - off = 2·c·(M·eix) − 1, tal com és a l'asm.
  - k = WPO_Intensity, o WPO_Intensity/escala.
  - món += M·(k·off).
- **PS** (FOR_1_ps 27-91) [V]:
  - f = 1 − sat(n·V), amb n del mapa normal: base per derivades [I].
  - fo = f^Opacity_Fresnel.
  - st = StaticCurve[vc.r]^Power, × ScrollingCurve[vc.r+s] si l'interruptor és actiu.
  - alfa = sat(mix(st·fo, fo, OnlyFresnel)·MVC.a). Discard < ClipTest.
  - e = f^Emissive_Fresnel × remap(sc)·Mult (si l'interruptor és actiu), després ^Contrast, min 1.
  - color = mix(GradientMap[e], mix(Min,Max,e), interruptor)·EmissiveMult. No es multiplica per MVC.rgb [V].
- **Mescla**: AlphaBlend sense escriure profunditat (nom) [I].
- **Buits**: el color de vèrtex de la malla (canal R) al VS i al PS és imprescindible. Sense ell, vc.r = 1.

## 8. VFX_Model_AlphaTest_Unlit_Emissive_WPO_AlphaErosion_01 (raig del Lightning Bolt)

- **Posició** (FOR_0_vs 33-146; STI_FOR_0_vs equivalent, amb v0 = dyn, v2 = color d'instància, v4-6 = matriu) [V]:
  - Màscara per v:
    - mix(v, 1−v, OneMinus)
    - mix(·, ona triangular, TriangleWave)
    - smoothstep(SS.x, SS.y)
    - mix(1, ·, UseMask)
  - Sinus com la família 4, amb fase + MVC.r·_Use_TimeRandomWithMVC.
  - Soroll de textura, a l'escala de la instància [M] (v6.98): els arcs de Lightning Bolt (Axis Scale 0,45) se separen
    de l'eix 0,23–0,25 m al vídeo del joc; sumat en metres de món en feien 0,50–0,60. La lectura de l'asm deia «en món,
    sense matriu»: cal tornar a mirar `STI_FOR_0_vs`.
    - UV = uv, o |món−origen| si AdjustToObjSize.
    - Dues lectures de WPOTex (nivell 0) amb Tiling/Speed propis + MVC.r / MVC.g.
    - rgb·2−1 × Mult, o × mix(RMM.x, RMM.y, MVC.r/g) si RandomMult.
  - off = mix(sinus, soroll, UseTextureInstead)·màscara·WPO_Mult·Dyn.x.
- **PS** (FOR_1_ps 19-53) [V]:
  - e = ErosionMap(uv·ErosionMap_UV).r. th = 1 − MVC.a.
  - a = mix(1, smoothstep(th−Soft, th+Soft, e), _Use_Erosion). Discard a < 0,5.
  - base = mix(MVC.rgb, EmissiveColor, interruptor)·Emissive_Mult.
  - Glow per sat(z d'objecte)·Dyn.y, opcional.
  - LightningBolt: color = (0,049, 0,289, 1)·40.
- **Mescla**: AlphaTest, escriu profunditat, una cara [I].
- **VS→PS**: UV, posició d'objecte abans del WPO (`vObjP`).
- **Buits**:
  - `iDyn.x` = 0,7613 (Material Appearance.Dynamic Value). Si arriba a 0, no hi ha desplaçament.
  - `iColor.xy` com a llavor aleatòria per partícula. El material té color gris, i el joc fa servir el color d'instància (que pot variar per partícula).
  - ErosionMap nul·la → blanca → e = 1 → amb alfa 1 sempre visible. Correcte.

## 9. VFX_Model_AlphaBlend_Unlit_FX_Refraction_Cubemap_ColorRamp_01 (Mage Armor)

- **PS** (FOR_1_ps 30-89) [V]:
  - uv' = uv + (2·Distortion(uv·UV + t·Pan).r − 1)·Distortion_Intensity.
  - o = OpacityMap(uv').r·Opactiy_Intensity.
  - n del mapa normal (a, b, g), pla si no n'hi ha. d = n·V.
  - fr = (1−sat(d))^FresnelPower·Contrast, × o si Use_Fresnel.
  - alfa = sat(o·MVC.a). Discard < ClipTest.
  - R = 2n·d − V. «Cubemap» 2D a (R.x, R.z). c = Cube.rg^ContrastIntensity. s = c.r + c.g.
  - color = mix(s, ColorRamp[s·Pre]·Post, Use_ColorRamp)·Light_Intensity. No es multiplica per MVC.rgb [V].
- **Omès**: la composició sobre l'escena refractada (t29, Reflection_Intensity). Al codi és una mescla alfa [I].
- **Buits**: textura d'escena per a la refracció.

## 10. …_3LayersPanning_VertexAlpha_01

- **PS** (FOR_1_ps 29-248) [V]:
  - T = t·Time_Acceleration. uvP = (|u|, |v|^UV_Power).
  - Cada capa: base = (uvP+Offset)·Tiling.
    - Panning = T·Pan_Axis + base.
    - Absoluta = base + Axis·mix(Min,Max,Dyn.x/y/z): capa 1 Dyn.x, capa 2 Dyn.y, capa 3 Dyn.z.
    - Clamp U/V opcional. mix per PanOrAbsolutePosition.
  - L1 distorsiona L2 i L3 amb (2·L1−1)·Distortion_Scale.
  - Textures: t0 = L1, t1 = L3, t2 = L2. Els noms del material ja són Layer_0x.
  - Combinació: capa' = senar ? mix(1,L,Vis) : L·Vis. Operació: 0 suma, 1 producte, 2 màxim, 3 mínim (paritat de b/2 i b ≥ 2).
  - Opacitat: ((L1∘fons)∘L2)∘L3. Després remap Min/Max, ·Multiply, ^Contrast i ·MVC.a.
  - Erosió opcional: ErosionMap[(o, MVC.a)].
  - Esvaïment per distància càmera–pivot de l'objecte (Min/Max).
  - × alfa de vèrtex de malla^Opacity_BakedMeshVertexAlpha_Amount. Discard < ClipTest.
  - Emissiu: mateixa cadena en vec3 amb Background_Emissive_Color, ^Emissive_Contrast.
  - color = mix(e·MVC·Colour, GradientMap[lum e], ColorOrGradientMap)·Brightness.
- **Mescla**: AlphaBlend, dues cares [I].
- **Buits**: alfa de vèrtex de malla; pivot de l'objecte (`vFxCenter` = iPos).

## 11. …_3LayersPanning_01 (flama d'espelma)

Mateixa cadena que la 10 [V], amb aquests canvis:
- Textures: t1 = L1, t2 = L3, t3 = L2. t0 = soroll de SeeThrough, omès [I].
- Després del contrast, en ordre:
  - gradient per v
  - smoothstep combinat
  - erosió
  - màscara de vora smoothstep(|edge.u|·|edge.v|)
  - Fresnel opcional (invertible, ^power)
  - esvaïment proper
- Sense alfa de vèrtex.
- Emissiu × gradient / smoothstep / vora segons els interruptors *AffectsEmissive.
- **Buits**: cap de nou.

## 12. …_Refraction_Masked_2LayersPanning_01 (calitja de calor)

- El PS (FOR_1_ps 22-89) només torna el color d'escena (t29) a una UV desplaçada per dos mapes normals × màscara [V]. És refracció pura.
- Al codi: `discard` (no pinta res), sense textura d'escena [I].
- **Buits**: textura d'escena.

## 13. …_Panning_VertexAnimation_Thunderwave_01

- **Posició** (FOR_0_vs 20-63) [V]:
  - f = frac((1−t)·Framerate/N_of_Frames), o Dyn.x si !Use_GPU_Time.
  - P = PosTex(uv1.x, uv1.y + f), nivell 0.
  - P = bmin + (bmax−bmin)·P, amb bmax = Bounding.x·0,01 i bmin = Bounding.y·0,01.
  - p += escala·(P.x, P.z, −P.y)·Dyn.x·WPO_Mult. És SUMAT a la posició.
- **PS** (FOR_1_ps 25-140) [V]:
  - Màscara = smoothstep(EdgeMask_X, |frac(u+0,5)·2−1|)·smoothstep(Y_Start, 1−v)·smoothstep(Y_End, v).
  - Flipbook per temps: fotograma = t·FB_FrameRate·24. Cel·la (trunc(frac(t/X)·X), trunc(frac(t/XY)·Y)).
  - a = sat(R^Opacity_Power·Textures_Opacity). alfa = sat(màscara·a·MVC.a). Discard < ClipTest.
  - color = (2·es·B·SmokeColor_Front + G^Emissive_Power·SmokeColor)·MVC.rgb, amb es = smoothstep(Emissive_EdgeMask, 1−v).
- × mix(1, llum de l'escena, FogAmount) (`fxEnvLight`, v6.98); FogAmount és 0,7 al material [I].
- **Mescla**: AlphaBlend [I].
- **Buits**:
  - UV1 de la malla; PosTex (RGB10A2) sense filtrar sRGB.
  - `iDyn.x` és l'amplitud: el material té DynamicParameter 0 i corba. Si arriba a 0, l'ona no es mou.
  - La textura `t0` del material està marcada `actiu: false` a materials.json: cal que el renderitzador la carregui igualment (clau `t0` → `t_t0`).

## 14. VFX_Model_AlphaBlend_Unlit_Emissive_Cubemap_01 (bombolla del Sleeping)

- **PS** (FOR_1_ps 25-98) [V]:
  - Distorsió, mapa normal (a, b, g) i reflex com la família 9.
  - m = sat((c.r+c.g)·CubeMap_Mult).
  - alfa = sat(OpacityMap·Intensity (·Fresnel)·MVC.a·m). Discard < ClipTest.
  - Degradat de 3 colors: c1 = mix(Min, Mid, sat(m/mid)^E1). c = mix(c1, Max, sat((m−mid)/(1−mid))^E2).
  - color = mix(MVC, c·MVC, Use_ColorGradient)·Emissive_Mult.
- **Mescla**: AlphaBlend [I].
- **Buits**: tangents (base per derivades [I]).

---

## Dades que el renderitzador hauria de passar i que no són al contracte

1. **Color de vèrtex de la malla separat de `vColor`**: VC_MaskScrolling, VertexAlpha i Add_Vertex_Colour. Resolt dins el vertexChunk amb `vMeshColor`, però depèn que la malla porti l'atribut `color`.
2. **`vDyn` animat** (corbes Dynamic Value amb Modifier): Raymarch (xyz), NoLateAlpha (w, crític), WPO (x), AlphaErosion (x), Thunderwave (x). Amb 0, efectes congelats o invisibles.
3. **Color d'instància per partícula com a llavor aleatòria** (AlphaErosion, `iColor.xy`).
4. **Pivot/centre de l'objecte i posició/normal d'objecte al PS**: resolt amb varyings propis des de `iPos`/`position`/`normal`.
5. **Tangents**: no n'hi ha; base per derivades [I].
6. **Textura d'escena (t29)**: HeatHaze ja la llegeix (`fxSceneAt`, v6.98; factor 0,1 [I]); MageArmor, encara amb mescla per alfa. **Profunditat (t30)**: soft depth fet a material.ts; falta el terme additiu de la família 2.
7. **Ambient/SH**: Thunderwave FogAmount. **IBL i llums**: Rock.
8. **Textures del material marcades `actiu: false`** (Thunderwave `t0`).

## Taula

| família | llegit | notes |
|---|---|---|
| Additive_SphereMask_Fake_Raymarch_01 | [V] | orientació a càmera al VS; necessita vDyn.xyz |
| …CustomMask_3Layers_PolarUV_UVDistortion_01 | [V] | terme additiu per profunditat omès |
| …_NoLateAlpha_01 | [V] | UV + Dyn.w (cal vDyn.w) |
| AlphaTest_Unlit_Emissive_WPO_01 | parcial | WPO sinus [V]; ondulacions i el seu terme al PS [I]; camí triplanar [V en estructura] |
| AlphaBlend_…TwoSided_TextureDistortion_01 | [V] | soft depth = 1 |
| AlphaTest_Lit_TwoSided_Threshold_MicroDetail_01 | [V] | tall i albedo [V]; llum PBR de l'escena (v6.98) [I] |
| AlphaBlend_…VC_GradientMap_WPO_MaskScrolling_01 | [V] | cal color de vèrtex R; mapa normal amb base per derivades |
| AlphaTest_Unlit_Emissive_WPO_AlphaErosion_01 | [V] | Lightning Bolt; cal iDyn.x i iColor.xy |
| AlphaBlend_Unlit_FX_Refraction_Cubemap_ColorRamp_01 | [V] | refracció d'escena omesa |
| …_3LayersPanning_VertexAlpha_01 | [V] | alfa de vèrtex de malla |
| …_3LayersPanning_01 | [V] | SeeThrough omès |
| …_Refraction_Masked_2LayersPanning_01 | [V] | només refracció → transparent |
| …_Panning_VertexAnimation_Thunderwave_01 | [V] | t0 `actiu:false` |
| AlphaBlend_Unlit_Emissive_Cubemap_01 | [V] | base per derivades |
