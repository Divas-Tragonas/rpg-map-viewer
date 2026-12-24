# Shaders de BG3 · grup «capes3» (les sis capes del cos que faltaven): ESBORRANY

Codi: `src/lib/three/bg3fx/materials/capes3.ts`. Fins a la v6.97 aquestes sis famílies queien a la capa genèrica (Fresnel sense
textures), que deixava el personatge tot blanc. Estan escrites al núvol, sense el shader del joc: amb els **noms i els valors
dels paràmetres** de cada material (`materials.json`) i amb la forma de les famílies germanes ja llegides (`capes.md`,
`capes2.md`). Tot el que hi ha aquí és **[I]** fins que es compari línia a línia amb `build/shaders/<font>/ST_FOR_1_ps.asm`.

Comú a les sis: barreja alfa, una cara; el color del component substitueix el `Color` del material (`vColor`), `Dynamic
Parameters.Dynamic Value` arriba com a `DynamicParameter`; es descarta el píxel on l'alfa del personatge és 0 (`basemap_RGBA`,
`basemap_A`); la normal porta el relleu del personatge (`fxCosN`). «ScreenSpaceUV» = posició a la pantalla respecte dels
peus, en metres, perquè la trama no rellisqui quan es mou la càmera.

| # | Font (`VFX_OverlayMaterial_AlphaBlend_…`) | On surt | Què se suposa | Què cal mirar a l'asm |
|---|---|---|---|---|
| 1 | `Unlit_Emissive_AlphaErosion_ScreenSpaceUV_GradientMap_TargetHeight_Panning_01` | Hold Person, estat | Rampa per alçada (0 als peus, 1 al cap), desplaçada amb `Ramp_Speed` o amb Dyn.x; soroll en espai de pantalla; contorn de Fresnel sumat; tot passa per `GradientMap_Map` | d'on surt l'alçada (cb de l'objecte?), l'ordre rampa × soroll + contorn, si l'alfa és el mateix valor |
| 2 | `Emissive_Unlit_SphereMask_GradientMap_MultiTexture_Panning_01` | Light, estat (1 s) | Esfera a la posició de repòs al voltant de l'os (`BonePosition`), `2 · t1 · t2` amb `Textures_SmoothStep`, vora de Fresnel | el centre de l'esfera, com entra `BoneMask_Intensity`, el canal dels sorolls |
| 3 | `Unlit_Emissive_Triplannar_DynamicParamWPO_01` | Sacred Flame (arrel i cos) | Triplanar al món (`Tiling`, `BlendContrast`), distorsió amb la mateixa projecció, alfa = Fresnel (`RimPower`) | el WPO (l'engreix amb `Dynamic Value`: ara **no es fa**), els eixos de cada pla |
| 4 | `DefaultLit_AlphaErosion_UVDist_Glow_Preskinned_Decal_01` | Sacred Flame, cremada al pit (10 s) | Calc il·luminat (BMA, NM, PM) projectat de davant a la posició de repòs; la brasa és `PM.a` o l'oclusió | on és la brasa, el radi amb `Dyn.x`, si `t1` és la distorsió, l'erosió |
| 5 | `Unlit_Emissive_AlphaErosion_ScreenSpaceUV_MultiLayerTexture_Panning_Electricity_01` | Shocking Grasp, estat | Dues capes: soroll + temps → `ThresholdCurve_Texture` (un pic estret = un fil prim), tallat per la màscara; aquí el `Color` del material (blau) **multiplica** el del component | si el color multiplica o substitueix, com es combinen les capes, `TimeOffset` |
| 6 | `Unlit_Emissive_AlphaErosion_SphereMask_GradientMap_01` | Dread, estat (1 s) | Esfera al voltant del personatge × Fresnel, ona amb el temps, `ColorRamp` | si la rampa es llegeix amb `v` o amb l'opacitat, l'erosió amb Dyn.x, l'ona |

Als vídeos del joc només es veu la 1 (Hold, bg3.wiki, fotogrames 56–77): és sobretot el contorn, amb les vores i els plecs de
color rosa clar i l'interior tal com era. Les altres cinc no tenen vídeo per comparar.
