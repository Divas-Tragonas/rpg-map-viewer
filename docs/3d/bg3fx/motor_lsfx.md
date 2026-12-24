# Com interpreta el motor de BG3 els efectes .lsfx

Recerca per escriure un reproductor fidel dels efectes de màgia (des. 2026). Complementa
`docs/3d-bg3-lsfx.md`.

**Marques:** **[V]** = verificat (amb estadística sobre totes les dades del joc o amb una font fiable);
**[I]** = suposició o deducció (es diu d'on surt).

## 0. Fonts

| Font | Què n'he tret | Fiabilitat |
|---|---|---|
| **Totes les 11.412 `.lsfx` del joc** (10.929 d'`Effects.pak` i 483 de `GustavX.pak`), convertides amb LSLib i compactades a `D:\DIVAS\magies-cache\lsfx_motor\all.jsonl.gz` (41.222 ParticleSystem, 5.241 Billboard, 6.516 Model, 5.876 Light, 316 Ribbon…) | estadística de valors, de combinacions i de noms | [V] per als fets de dades |
| `Norbyte/bg3se`, fitxers `BG3Extender/GameDefinitions/AllSpark.h` i `AllSparkShared.h` (estructures de memòria del motor, tretes per enginyeria inversa) | camps interns de cada component, fases i corbes | [V] que el camp existeix; el que fa, [I] |
| Wiki oficial de Larian de DOS2, *AllSpark effect editor* (docs.larian.com/AllSpark_effect_editor). És el mateix editor | llista de mòduls i d'emissors, fases, «les forces només afecten els sistemes del mateix *track group*» | [V] per a DOS2; per a BG3, molt probable |
| Wiki de la comunitat de BG3 (github.com/ImmortalRDI/BG3-Community-Library, pàgines 6.2, 6.3 i 8) | descripcions informals | sovint errònia: la seva llista d'`Emitter.Type` **no** coincideix amb les dades. Només [I] |
| `RootTemplates` (projectils, plantilla de llum) i els GLB de les malles d'efecte | camps del projectil, mida de les malles del raig | [V] |

Scripts (re-executables) a `D:\DIVAS\magies-cache\lsfx_motor\`: `compact.py` (de .lsj a JSON compacte),
`run_all.sh` (extreure + convertir), `inv.py` (inventari de propietats), `ana.py` (estadística), `rs.py`
(Render Style / Coordinate Space) i `beam.py` (rajos). Sortides completes:
`motor_lsfx_inventari.txt` (cada propietat per tipus de component, amb rang i valors més freqüents) i
`motor_lsfx_estadistica.txt`, al costat d'aquest fitxer.

**Fet general [V]:** cada component porta **totes** les propietats del seu tipus, amb els valors per defecte
de l'editor (p. ex. `Emitter.Box.Box Dimensions` = 2, `Emitter.Sphere.Radius` = 2, `Emitter.Fixed Circle.Radius` = 5,
`Emitter.Fixed Line.Length` = 5 en tots els sistemes). Per tant, que una propietat hi sigui no vol dir res: compta
el seu valor i, per a les formes, l'`Emitter.Type`.

---

## 1. ParticleSystem

### 1.1 `Emitter.Type` → forma [V]

Mètode: per a cada número, quins paràmetres de forma tenen un valor diferent del per defecte (41.222 sistemes).

| Valor | Forma | Recompte | Prova | Paràmetres |
|---|---|---|---|---|
| 0 | **Box** (caixa) | 1.849 | `Box Dimensions` diferent del per defecte: 93 % | `Emitter.Box.Box Dimensions` (corba ×3 = X,Y,Z), `Width/Height/Depth Modifier`, `Offset` |
| 1 | **Sphere** | 5.249 | `Sphere.Radius`: 96 % | `Radius` (corba), `Use Normals`, `Keyframed Sphere Position` |
| 2 | **Cylinder** | 3.467 | `Radius` 95 %, `Height` 93 %, `Up Axis` 12 % | `Radius`, `Height` (corbes), `Height Modifier`, `Up Axis` |
| 3 | **Point** (un punt) | 27.556 | cap paràmetre de forma tocat | `Emitter.Point.Keyframed Point Position` |
| 4 | **Fixed Line** | 64 | `Length` 95 %, `Axis` 58 %, `Emit Position Count` 50 % | `Length`, `Length Modifier`, `Axis`, `Emit Position Count` (punts equidistants) |
| 5 | **Random Line** | 24 | `Length` i `Axis` 100 % | `Length`, `Length Offset`, `Axis` |
| 6 | **Fixed Circle** | 65 | `Radius` 98 %, `Emit Position Count` 72 % | `Radius`, `Up Axis`, `Emit Position Count` |
| 7 | **Mesh** | 307 | `Mesh Proxy GUID` 100 % | `Mesh Proxy GUID`, `Scale` (×3), `Orientation` (×3), `Spawn Location` (0/2/3), `Use Normals` |
| 8 | **Cone** | 2.641 | `Radius Bottom` 85 %, `Radius Top` 80 %, `Fill` 73 %, `Height` 66 % | `Height`, `Radius Bottom/Top`, `Arc` (graus, per defecte 360), `Fill` (0–1), `Axis`, `Rotation`, `Spawn Direction`, `Spawn Position` |

- La llista de DOS2 (Point, Cube, Cylinder, Sphere, Fixed Line, Random Line, Circle, Mesh) té les mateixes
  formes, però BG3 les numera diferent i hi afegeix el con.
- `Emitter.Emit On Surface` = true només apareix amb Sphere (2.542), Cylinder (965) i Box (192) [V]. Per tant: si és
  true, s'emet a la superfície de la forma; si no, a dins del volum [I fort, pel nom].
- **A dins del volum el radi és uniforme, no l'àrea** [V per al cilindre; esfera i con, per analogia]: `r = R · aleatori`, o
  sigui més espès al centre. Mesurat a les flames de terra de Fireball (cilindre de 3,7 m): a la vora n'hi ha 1/7 de les del
  centre; repartides per àrea (√aleatori) n'hi hauria la meitat, i a l'app feien una corona.
- Fixed Line i Fixed Circle reparteixen `Emit Position Count` punts fixos (la llista de DOS2 diu «equally spaced
  points»). Random Line, punts aleatoris al llarg de la línia [I fort].
- Unitats: metres [V, §6]. Mesures: el radi és radi (no diàmetre) i `Box Dimensions` és la mida total, centrada a
  `Offset` [I].
- Eix per defecte: Y amunt (`Up Axis`/`Axis` `0 1 0` en el 88–98 % dels casos) [V].
- Con [I]: `Height` al llarg de l'`Axis`, `Radius Bottom` a la base (origen) i `Radius Top` a l'altura `Height`;
  `Fill` 0 = només la closca, 1 = ple; `Arc` = sector en graus.

### 1.2 Emissió

| Propietat | Lectura | Marca |
|---|---|---|
| `Emitter.Behavior.Emit Rate` (corba, 1 joc de claus) | **partícules per segon**. La corba és sobre el temps normalitzat del component (Start→End) | [I fort]: amb unitats de 1/s, el nombre estacionari de vives (`rate × Lifespan`) queda per sota de `Maximum Particle Count` en el 75 % dels casos (mediana 0,27 × màx.). La torxa: rate 20, vida 0,5 s, màx. 40 |
| `Emit Rate Modifier` | multiplica el ritme. Als rajos va enllaçat a la distància (11 casos): més distància, més partícules | [V] l'enllaç; [I] el producte |
| `Initial Particle Count` (rang enter Min/Max) | ràfega en començar el component: un enter aleatori entre Min i Max | [V] el format; [I] l'aleatori. 28.571 sistemes tenen rate 0 i inicial > 0 (són ràfegues pures); 7.636 tenen rate > 0 i inicial 0 |
| `Maximum Particle Count` | límit de vives alhora (valors 1–1000) | [I fort] (bg3se `MaximumParticleCount`, uint16) |
| `Emit Stutter` (corba) | valors de 5 a 95 (p. ex. 25,16, 47,7). Probablement un % d'intermitència o d'aleatorietat del ritme | [I], gairebé sempre 0 |
| `Warm Up Time` (s) | segons que se simulen abans del primer fotograma (només 141 sistemes; valors 0,1, 1, 10) | [I fort] |
| `Recycle Particles`, `Recycle Radius` | no es fan servir (sempre false/20) | [V] |

### 1.3 Vida

- `Emitter.Behavior.Lifespan`: **2 jocs de claus = mínim i màxim** (vegeu §2.3), en **segons**. Mediana 0,5 s,
  p90 2 s [V]. Cada partícula pren un valor en néixer. La corba es mostreja al temps del component en què neix
  la partícula (és una propietat `Emitter.*`) [I fort].
- `Infinite Lifespan` = true (9.396 sistemes): la partícula viu fins que acaba el component [I fort]. És el cas
  de les partícules úniques que fan de malla o de flaix del raig: `Lifespan` 0,01 amb `Infinite` true.
- Vida de la partícula / durada del component: mediana 1,0 [V].

### 1.4 Velocitat i direcció

| Propietat | Lectura | Marca |
|---|---|---|
| `Initial Velocity` (2 corbes) | velocitat en m/s, entre mín. i màx. (§2.3). Mediana 0,01; p90 3; màx. 100 | [V] valors; [I] fórmula |
| `Emit Velocity Axis` (vec3) | eix de la direcció (per defecte `0 1 0`) | [V] |
| `Emit Velocity Angles` (2 corbes, graus) | angle polar respecte de l'eix, entre la corba 2 i la corba 1. Casos: (0,0) = recte per l'eix (17.860); **(180,0) = totes direccions** (13.189); (30,0) = con de 30°; (90,90) = anell en el pla perpendicular (501); (45,15) = corona entre 15° i 45°. L'azimut és uniforme de 0 a 360° | [I fort]: és l'única lectura en què tots els casos tenen sentit |
| `Emit Velocity Axis Rotation` (3 corbes, graus X/Y/Z) | gira l'eix al llarg del temps del component | [I] |
| `Particle.Appearance.Velocity Offset` (corba sobre la vida de la partícula) | velocitat afegida (m/s) **cap on va la partícula en aquell moment** (les forces la giren); quieta, en la direcció d'emissió. Típic: 10 → 0 (espurnes que surten disparades i frenen). Sovint és més gran que `Initial Velocity` | [V]: a Detectar pensaments cada espurna es mou al llarg del seu traç (±6°, fotogrames 20–23); amb l'empenta fixa en la direcció d'emissió se'n desviaria 13–15° |
| `Inherit Velocity` + `Inherit Velocity Percent` | la partícula hereta un % de la velocitat de l'emissor (projectils). Només 134 sistemes | [I fort] |
| `Particle.Appearance.Local Origin` (3 corbes) | desplaça el pivot del quad (en fraccions de la mida: −0,5 = vora) | [I fort], es veu als rajos (§7) |

### 1.5 `Coordinate Space` (ParticleSystem; Light, Decal i Ribbon també en tenen)

| Valor | Lectura | Prova |
|---|---|---|
| **1** | **local**: les partícules es mouen amb l'emissor/os | [V]: noms `…_Local` / `_LS` → 1 (15 de 16); l'aura, el flare i la cua enganxats a un projectil → 1; llums 96 % → 1 |
| **0** | partícules que es queden **al món** un cop emeses | [V]: `BATS_World`, `Smoke_world`, `World_SmokePushed` → 0; tots els Ribbon (estela) → 0 |
| **2** | també **món** | [V]: `smoke_world`, `World_SmokePushed`, `CigaretteSmoke… - World` → 2; les espurnes i gotes que deixa enrere un projectil → 2 |

Diferència entre 0 i 2: [I]. Hipòtesi: 0 = espai de l'arrel de l'efecte (fix al punt on s'ha creat l'efecte,
encara que l'os es mogui) i 2 = món pur. Per al reproductor tracta 0 i 2 com a món: neixen a la posició i
orientació actuals de l'emissor i després se simulen en coordenades de món.

### 1.6 Aspecte, render i orientació

**`Particle.Appearance.Render Style`** (0: 21.225 · 1: 17.295 · 2: 1.611 · 3: 1.091) [I fort; mètode: noms més
freqüents + quines opcions tenen tocades + bg3se, on `RenderStyle1` és una estructura amb
`AxisAlignedOrientation`]:

| Valor | Lectura | Prova |
|---|---|---|
| 0 | **Billboard de cara a la càmera** | noms smoke, glow, flash, lensflare, sundog; el 69 % estàtiques; el 55 % amb `Initial Rotation` aleatòria (gir al pla de pantalla) |
| 1 | **Alineat a un eix** (Axis Aligned): quad o malla orientats segons `Render Options - Axis Aligned.*` | noms sparks, slash, tendrils, mesh; 55 % es mouen; hi són el 43 % de les malles; és on es toquen `Align To Camera`/`Velocity` (33–38 %), `Use Random Orientation`/`Yaw` (15 %) i `Pivot Rotation` |
| 2 | **Billboard vertical**: gira sobre l'eix vertical per mirar la càmera, però queda dret | noms flame, fire, aura, vertical, directional; el 86 % estàtiques; `Axis Scale` X 0,25 (llengües primes) |
| 3 | **Quad pla fix** (normal = `Orientation`) | noms ring, shockwave, horizontal(e), portal, underglow, distortion; el 95 % estàtiques |

Orientació (v6.98; causes i fórmula a `docs/3d-bg3-lsfx.md` §7.3) [V als vídeos de Cloud, Ray of Frost, Vanish i Cure Wounds]:
- `Orientation` (vec3) gira la peça **dins del seu marc**: −Z → `Orientation` a les malles, +Z → `Orientation` als quads
  plans (estil 3). L'estil 1 alineat a la velocitat no en fa cas.
- `Align To Velocity`: l'**eix Y** de la peça va en la direcció de la velocitat o, si està quieta, en la d'emissió. Per això els
  raigs de llum de Bless i Cloud (v = 0, emissió 0 1 0, `Orientation` 0 0 −1) queden drets.
- `Align To Camera`: el quad gira al voltant del seu eix per mirar la càmera (sprite cilíndric).
- `Use Random Yaw` = gir a l'atzar sobre l'eix Y; `Use Random Orientation`, sense alinear = gir 3D a l'atzar.
- Les peces al món (`Coordinate Space` 0 i 2) es queden amb el gir de l'emissor de quan van néixer.

Mida i escala:
- `Particle.Appearance.Uniform Scale` (2 corbes, sobre la vida de la partícula): mida en metres. Mediana 1, p10 0,1,
  p90 4 [V].
- `Scale Modifier X/Y/Z` (constants): multipliquen cada eix. Als rajos, X/Y/Z s'enllacen a la distància [V].
- `Particle.Appearance.Axis Scale` (3 corbes, vida de la partícula) i `System.Appearance.Axis Scale` (3 corbes,
  vida del component): escala per eix [I fort].
- Mida final [I]: `UniformScale(t_p) × SystemUniformScale(t_c) × AxisScale_p(t_p) × AxisScale_s(t_c) × ScaleModifier`.
- `Scale By Effect/Particle Distance` (atenuació per distància a la càmera): gairebé mai es toca [V], es pot ignorar.

Rotació:
- `Initial Rotation` (2 corbes, graus): gir inicial aleatori entre mín. i màx. El més freqüent és −180..180.
- `Initial Rotation Speed` (2 corbes): velocitat inicial aleatòria. Unitats [I]: voltes/s o rad/s (valors
  ±0,05–3; amb voltes/s, ±0,5 = mitja volta per segon, que casa amb fum que gira lent).
- `Rotation Speed` («Rotation Rate/Life»): velocitat al llarg de la vida (2 corbes; `[2,-2]` = gir aleatori en
  qualsevol sentit).
- `Rotation`: un angle sobre la vida.
- `Random Initial Rotation` (bool): gir inicial a l'atzar.
- `Scale And Rotation.Pivot Rotation`: Euler fix en graus, per a malles.

Color i llum:
- `Particle.Appearance.Color` (gradient sobre la vida de la partícula), `Alpha`, `Brightness`.
- `System.Appearance.Color` i `System.Appearance.Brightness` (sobre la vida del component).
- §2.4 i §6 per al format i les unitats.
- `Use Random Color` (1,3 %): probablement tria un color a l'atzar del gradient en néixer, en lloc de recórrer-lo
  [I].

Altres:
- **Flipbook**: `Horizontal/Vertical Image Count`, `Frame Rate` (24 per defecte), `Use Random Start Frame`,
  `Use Image Controller` + `Image Controller` (corba de vida: quina imatge, de 0 a 1), `Frame Range` (−1 = totes).
- `Material Appearance.Dynamic Value` (4 corbes) i `Modifier X/Y/Z/W`: paràmetres que es passen al shader del
  material. `Parameter Over EffectLife` diu si la corba va sobre la vida del component o de la partícula [I fort,
  pel nom].
- `Particle.Behavior.Particle Death.Spawn Fx`: nom d'un efecte que es llança on mor la partícula, amb
  `Spawn Chance` % (només 29 sistemes: focs artificials, sang, gotes) [I fort; la wiki de la comunitat diu el
  mateix]. `Particle.Appearance.Attached Fx`: un efecte que acompanya cada partícula (≈1 %).
- `Physical Material.Bounce/Friction/Lifetime Loss/Radius Scale`: només actua amb un `Deflector` [I].
- **«Stretch» no existeix** com a propietat. L'allargament es fa amb `Render Style` 1 + `Align To Velocity` +
  `Axis Scale`/`Scale Modifier` [V].
- **No hi ha `Facing` a les partícules**: el diu `Render Style`. `Appearance.Facing` és del Billboard (§3).

### 1.7 Com es combinen `Particle.*` i `System.*`

- `Particle.*` va sobre la vida de cada partícula; `System.*` va sobre la vida del component. Els mòduls de DOS2 en
  diuen «Color Over Effect Life» i «Scale Over Effect Life». bg3se té `ColorOverEffectLife`, `ScaleOverEffectLife`,
  `ColorMultiplier` i `ScaleMultiplier` [V el nom].
- Combinació: **multiplicant** [I fort]. Indicis: els valors per defecte són els neutres (`System.Color` blanc,
  `System.Brightness` 1, `System.Uniform Scale` 1 en el 87 % dels sistemes), i bg3se té camps
  `…Multiplier`.

---

## 2. Temps i corbes

### 2.1 Base de temps [I fort]

| Família | t de 0 a 1 = |
|---|---|
| `Particle.*` (Color, Alpha, Brightness, Uniform Scale, Axis Scale, Rotation…, Velocity Offset, Local Origin, Image Controller) | edat / vida de la partícula |
| `Emitter.*` (Emit Rate, Lifespan, Initial Velocity, Emit Velocity Angles, radis de forma…) | (temps − StartTime) / (EndTime − StartTime) del component, mostrejat en el moment d'emetre |
| `System.*`, i tot el Billboard, Model, Light, Decal i CameraShake | vida del component |
| Forces: `Acceleration`, `Lock Distance`, `Spin Velocity`, `Damping` | **edat / vida de la partícula** que mouen [V, §4] |
| Forces: `Keyframed Offset` (centre) i `Influence Radius` | vida del component [I fort] |
| Ribbon `Color.*`/`Scale.Value` | vida de cada punt de la cinta [I] |

El `Time` de les claus sempre va de 0 a 1 (3,4 M de corbes lineals: la primera clau sempre és a t=0 i l'última
a t=1) [V].

### 2.2 Corbes cúbiques (`FrameType 1`) [V]

Format `{Time, A, B, C, D}`. **La clau k tanca el tram que va de la clau anterior (o de 0) fins al seu `Time`**:

```
per a t a [t_{k-1}, t_k]  (t_{-1} = 0):
  dt = t − t_{k-1}            (en unitats de t; NO normalitzat al tram)
  v  = A·dt³ + B·dt² + C·dt + D      (D_k = valor a l'inici del tram)
```

Prova: amb aquesta lectura, el final de cada tram coincideix amb el D de la clau següent en el **100 %** de
745.101 trams (error mediana 6·10⁻⁸, p99 1,3·10⁻⁵). Les alternatives fallen: «la clau comença el tram» → 12 %;
«dt normalitzat» → 2 %. La primera clau sovint no és a t=0 (87 %) i l'última sempre és a 1. Els A
enormes (10⁵) dels trams diminuts són normals.

Lineals (`FrameType 0`): interpolació lineal entre `{Time, Value}` [I fort].

### 2.3 Propietats amb dues corbes (mín./màx.)

Tenen 2 jocs de claus: `Lifespan`, `Initial Velocity`, `Emit Velocity Angles`, `Uniform Scale`, `Initial Rotation`,
`Initial Rotation Speed`, `Rotation Speed` (partícules) [V]. **No** ho són `Appearance.Size` (billboard) ni `Dimensions`
(decal): dues corbes = amplada i alçada (§3).
3 jocs = X/Y/Z (Axis Scale, Box Dimensions, Keyframed Offset…); 4 jocs = X/Y/Z/W (Dynamic Value) [V].

Relació entre la corba 1 (a) i la 2 (b) a les 41.222 partícules [V]:

| Propietat | b>a | b=0 | iguals | b<a (b≠0) | a=0 |
|---|---|---|---|---|---|
| Lifespan | 21.567 | 18.925 | 272 | 451 | 7 |
| Initial Velocity | 11.130 | 7.766 | 19.973 | 103 | 2.250 |
| Uniform Scale | 20.369 | 19.535 | 771 | 520 | 27 |
| Initial Rotation | 13.690 | 935 | 26.350 | 162 | 85 |
| Emit Velocity Angles | 7 | 20.524 | 18.276 | 2.302 | 113 |
| Billboard Size | – | 0 | 4.520 | 721 dif. | – |

Lectura:
- Són **mín./màx.**: cada partícula pren `lerp(a(t), b(t), r)` amb un r uniforme per partícula fixat en néixer [I
  fort]. Exemples clars: Initial Rotation `[-180, 180]`, Rotation Speed `[2, -2]`, Lifespan `[0.3, 3.0]`, Uniform
  Scale amb dues corbes de la mateixa forma (`0.08→0.02` i `0.1→0.086`). Un sol r per a tota la vida casa amb dues
  corbes paral·leles.
- **Excepció: b tota a 0 s'ha d'ignorar** (vol dir «sense rang», v = a) a Lifespan, Uniform Scale, Initial
  Velocity i les rotacions [I fort]. Prova: la malla del raig de Rayo de Gebre té `Uniform Scale [1, 0]` i ha de
  fer exactament 1, o el raig no arribaria al destí. A més, a Lifespan/Scale ningú no posa el 0 a la corba 1
  (7 i 27 casos) però sí a la 2 (≈19.000): és el valor que l'editor deixa quan no hi ha rang.
- **A `Emit Velocity Angles` el 0 sí que compta** com a límit inferior: (180, 0) ha de ser «totes direccions» i
  no «sempre enrere».

### 2.4 Gradients de color (tipus 3) [V]

- Cada clau és `{Time, "r g b a"}` en **RGBA**. La wiki de la comunitat diu ARGB, però no: el foc
  `0.835 0.267 0 1` és taronja en RGBA i seria blau en ARGB.
- **Cap component passa d'1** en 1,85 M de claus: el color és LDR i l'HDR el posa la Brightness.
- Alfa: el quart valor, que es multiplica per la corba `Alpha` [I].
- Interpolació lineal entre claus [I fort]. N'hi ha de 2 a centenars (les llargues són corbes «cuites»).
- El Billboard té 2 gradients a `Appearance.Color`: el 2n sempre és `1 1 1 1`. Segurament és el color del text
  (el Billboard té `Text`/`Font`), així que s'ignora [I].

### 2.5 Rangs (tipus 2/5)

`{Min, Max}`: enter o float uniforme per instància (per component/ràfega) [I]. Per exemple `Initial Particle
Count`, `Frame Range` o `Falloff Start-End` del CameraShake.

---

## 3. Billboard, Model, Light, Ribbon

### Billboard (un sol quad per component)
- `Appearance.Size` (2 corbes, sobre la vida del component): **amplada i alçada** del quadre en m (mediana 5, p90 13),
  no mínim i màxim (v6.98) [V]. Dades: la segona no és mai 0 als 5.241 billboards (a les propietats mín./màx. ho és
  gairebé la meitat de les vegades, §2.3) i al 86 % és igual que la primera (quadrats). Vídeo de Grease: els raigs que
  pugen del terra són un quadre estret i alt (5 × ~30 m); fent-ne la mitjana (17 m, quadrat) omplien la pantalla.
- `Uniform Scale` i `Modifier X/Y/Z/W`: multipliquen [I].
- **`Appearance.Facing`**: 0 = de cara a la càmera (4.742; `Orientation` 0). 1 = orientació fixa segons
  `Behavior.Orientation` (3 corbes, graus Euler XYZ): el més freqüent és X=90 → estirat a terra (336) [I fort].
- `Offset` (vec3, m), `Keyframed Offset` (3 corbes), `Color`, `Alpha`, `Brightness`, `Material GUID`. Els noms
  `Background`, `BackGround_Dark` i `Backdrop` són resplendors de fons.

### Model
- `Model Appearance.Mesh GUID` (VisualBank; el material ve del visual).
- `Scale And Rotation.Uniform Scale` (corba sobre la vida del component, en m o ×: mediana 1, p90 4).
- `Axis Scale` (×3), `Scale Modifier X/Y/Z`, `Initial Rotation` (×3, graus), `Rotation / Life` (×3),
  `Pivot Rotation`/`Post Rotation` (Euler).
- `Color`/`Alpha`/`Brightness`, `Dynamic Value` (4 corbes, al shader), `Texture Animation.UV Offset`.
- Animació: `Model Appearance.Animation` només en 100 de 6.516 i `Loop Animation` = true en 37 [V]. Les VAT
  s'animen al shader (malles `VFX_VAT_*`).
- `Model Appearance.Snap To Ground`: enganxa la malla a terra.

### Light
- `Appearance.Light UUID` → plantilla. Gairebé sempre `VFX_PointLight_Template_FXLight_01`: Intensity **1000**,
  Radius **1**, color gris, sense ombra (`RootTemplates`) [V].
- `Modulate Light Template Radius` (96 %) → radi = 1 × `Appearance.Radius`, és a dir, **metres** (mediana 5, màx.
  50) [I fort].
- `Override Light Template Color` (96 %) → mana `Appearance.Color` [I fort].
- `Appearance.Intensity` (corba sobre la vida del component; mediana 0,5, p90 2, màx. 26): multiplicador de
  la plantilla [I].
- `Flicker Amount` / `Behavior.Flicker Speed`: parpelleig (només si `Override … Flicker Speed`).
- `Behavior.Position` (3 corbes) + `Offset`: posició.
- `Coordinate Space` 1 (segueix l'os).

### Ribbon 2.0 (316)
- Cinta feta de punts que es deixen enrere [I fort, pels camps de bg3se `EmitRate`, `EmitDistance`,
  `ParticleLife`, `ConnectToEmitter`]:
  - `Emission Behavior` 0 = per temps (un punt cada `Emit Rate` segons, p. ex. 0,02 s) i 1 = per distància (un punt
    cada `Emit Distance` m) [I].
  - Cada punt viu `Lifetime.Particle Life` s (0,2–0,8) i es pot moure amb `Initial Velocity.Value` (vec3, m/s).
  - `Connect To Emitter`: l'últim tram s'enganxa a l'emissor.
- Amplada = `Scale.Value` (corba sobre la vida del punt; 0,03–0,5 m) × `Scale.Modifier`.
- Color/Alfa/Brillantor sobre la vida del punt (típic: alfa 0→1→0).
- UV: `Texcoord Type` 0/2 (2 en el 84 %). Proposta [I]: 0 = U estirada de 0 a 1 de cap a cua; 2 = U per edat del
  punt. `Invert Texcoord` gira U.
- `Coordinate Space` sempre 0 (món).

---

### CameraShake (v6.98)
Falloff (`Falloff Start-End`, rang en m de la càmera a l'efecte), força i freqüència al llarg del component (bg3se,
`AspkCameraShakeComponent`: `ShakeStrengthProperty`, `ShakeVibrationFrequencyProperty`). Al vídeo del joc [V]: tota la imatge es
desplaça junta (la càmera es mou, no gira), amb soroll a l'atzar de 20–35 Hz, exactament mentre dura el component. A l'app,
`Shake` i `withFxShake` (player.ts): soroll interpolat, `strength` en metres [I], canvis per segon = `frequency` [I].

### Ordre de pintat (v6.98)
`RenderChannel` del material [V, enum de bg3se]: 1 Background, 2 NearBackground, 0 Default, 4 NearForeground, 3 Foreground, en
aquest ordre de darrere cap endavant [I fort, pels noms dels materials]; la refracció, abans que tots. Dins d'un canal, `Render
Order` de l'emissor (0–255) i després la distància.

## 4. Forces

**A quins sistemes s'apliquen** [V]: el wiki de DOS2 diu «Forces affect only particle systems in the same track
group». A bg3se el component només té `TrackGroupIndex` (cap «Track»), així que el `Track` del fitxer és el grup
[I fort]. Dades: el 98,4 % de les forces (10.034 de 10.193) comparteixen `Track` amb algun ParticleSystem; les que
no, són restes. Excepció: `WindForce` (59) afecta tot el grup (DOS2) i depèn del vent del món.

Paràmetres comuns:
- `Offset` (vec3) i `Keyframed Offset` (3 corbes): centre.
- `Behavior.Influence Radius` (corba, sempre 50): abast. Només compta si `Influence Radius Applied` = true, cosa que
  passa gairebé mai [V].
- **El valor de la força (`Acceleration`, `Lock Distance`, `Spin Velocity`, `Damping`) va sobre l'edat de cada
  partícula**, no sobre la vida del component [V]. Mesurat a Detectar pensaments (RadialForce del `ShoutSelf_BodyFX`:
  la força dura 2,46 s i les espurnes en viuen 0,75): al joc s'obren, s'aturen als 0,45 s i tornen cap al cos; amb la corba
  sobre la vida del component (v6.95) no tornaven mai. La mateixa corba, recta de ≈ +13 a ≈ −35 m/s², explica els dos vídeos
  (el del joc i el nostre) només si al joc va sobre l'edat. El motor també ho deixa veure: per a aquests valors no guarda cap
  número per component (bg3se només en té la propietat), i sí per a `InfluenceRadius` i `KeyframedPosition`.
- El centre (`Keyframed Offset`) i l'abast (`Influence Radius`) van sobre la vida del component [I fort].

| Força | Paràmetres (valors típics) | Fórmula proposada |
|---|---|---|
| GravityForce (4.172) | `Acceleration` (mediana 3; **9,81** al p75–p90 [V]), `Direction` (`0 -1 0` el 70 %, `0 1 0` per pujar) | `a = Acceleration(t_p) · Direction` (m/s²); `Direction` sense normalitzar (hi ha `0 -0.5 0`) [I] |
| TurbulenceForce (3.157) | `Acceleration` (mediana 5, p90 16) | `a = Acceleration · soroll3D(posició, temps)`, de mitjana 0 i amplitud 1 [I] |
| RadialForce (701) | `Acceleration` (−50..50), `Lock Distance` (+ `Applied`) | `a = Acceleration · normalitzar(p − centre)`: positiu cap enfora, negatiu cap endins [V, el mateix vídeo]. Amb `Lock Distance Applied`, la partícula queda a aquesta distància (òrbita) |
| VortexForce (1.198) | `Spin Velocity` (−0,45..3), `Rotation Axis` | gira la posició al voltant de l'eix que passa pel centre: `ω = Spin Velocity` voltes/s [I] |
| SpinForce (348) | `Spin Velocity` (1–3), `Spin Axis` | igual, però per a «fulles que cauen»: pot ser que giri la orientació de la partícula [I] |
| DragForce (256) | `Damping` (3 corbes X/Y/Z, 0–3,5) | `v *= exp(−Damping · dt)` per eix [I] |
| Deflector (299) | pla: `Position`, `Normal` (`0 1 0`) | rebot: `v_n *= −Bounce`, `v_t *= (1 − Friction)`, la vida perd `Lifetime Loss` (del `Physical Material` de la partícula) [I] |
| OrbitForce (3) | `Orbit Radius` | DOS2: canvia la posició directament, no la velocitat |

---

## 5. Fases, bucles i durada

- Patrons de `PlayCount` [V]: `(1, -1, 1)` = 5.561 efectes (entrada, bucle, sortida); sense fases 5.292;
  `(1)` 312; `(1, -1)` 115; `(1, 1)` 115; casos rars.
- **−1 = bucle indefinit** [V]: casa amb el wiki de DOS2 (fases «Lead in / Loop / Lead out»; cada una pot sonar un
  cop, N cops o en bucle) i amb bg3se (`Timeline.PhaseIndex`, `CurrentPlayCount`, `RemainingPhaseTime`,
  `PlayToEnd`, `JumpToPhase`, `IsHoldingAtPhaseEnd`).
- Fase de bucle típica: 0,1 s (la mínima de l'editor).
- **Com funciona** [I fort]:
  - El temps de l'efecte avança fins al final de la fase de bucle i torna al seu inici mentre el joc no demani
    acabar (fi de la preparació, fi de l'estat). Llavors segueix per la fase de sortida fins a `Duration`.
  - Els components que **cobreixen** la fase de bucle (30.423, la majoria) es queden «congelats» dins del bucle:
    el seu t normalitzat queda atrapat a la finestra del bucle i, per tant, continuen emetent amb els valors
    d'aquell instant.
  - Els que acaben abans del bucle (7.534) són l'entrada; els que comencen després (1.115) són la sortida.
- `Duration` ≥ màxim `EndTime` en el 100 % [V].
- La suma de les fases és < `Duration` en 1.342 efectes [V] (mai >): el tros final es reprodueix sense bucle [I].
- Sense fases, l'efecte dura `Duration`; si l'EffectBank diu `Looping`, torna a començar [I].
- Partícules vives quan acaba el component: s'acaben la vida, amb les forces encara actives [I] (bg3se
  `Component.StayAlive`/`SetStayAlive`).

---

## 6. Unitats

- **Metres i segons** [V]:
  - Gravetat 9,81 com a valor típic.
  - Malla del raig ≈1,07 m de llarg per a un raig de 10 m (§7).
  - `BoundingSphere.Radius` 1–7 m; `Light.Radius` mediana 5 m.
  - Partícules: Uniform Scale mediana 1 m (espurnes 0,05–0,1 m; fum 1–3 m; ones de xoc 4–6 m), al costat d'un
    humà de 1,8 m.
  - Velocitats: mediana 0,01 m/s, p90 3 m/s, màx. 100.
  - Vida mediana 0,5 s.
- Angles en **graus** (Initial Rotation ±180, Arc 360, Orientation 90) [V].
- Velocitats de gir: unitats [I] (vegeu §1.6).
- Projectils: `InitialSpeed` en m/s (Fire Bolt 35, Fireball 45, Ray of Frost 200) [I fort].
- **Brightness** (sense unitats, multiplicador HDR) [I fort]:
  - Particle.Brightness: mediana 4, p90 26, màx. 100. System.Brightness normalment 1, de vegades 10–100.
  - Valor emissiu = `color.rgb × Brightness_p × Brightness_s`, que després passa per l'exposició i el
    tonemapping del joc (amb bloom).
  - El 100 de la malla del raig és normal: la textura/fresnel de la malla és tènue.

---

## 7. El raig (BeamFX) i el projectil

**Com s'estira** [V, amb dades; el comportament del motor, I fort]:
1. Els efectes de raig tenen l'entrada d'efecte `Inputs: Distance To Target` (tipus 0, un escalar; 214 efectes).
   Algunes propietats hi estan enllaçades amb `"Input": "Distance To Target"` i a l'editor valen **10**: és la
   distància de prova. El motor hi posa la distància real en m [I fort].
   - Propietats enllaçades: `Particle.Appearance.Scale Modifier Y` (140) i `Z` (100), `Emitter.Cylinder.Height
     Modifier` (89), `Keyframed Position Modifier Z` (26+10), `Model Scale Modifier Y/Z` (≈100), `Emit Rate
     Modifier` (11), `Emitter.Mesh.Scale Z Modifier`, `Material Appearance.Modifier Z`.
   - Alguns valen 1, 9,5, 20 o 25 en lloc de 10. Possibles lectures [I]: el valor es substitueix pel de
     l'entrada (i el que hi ha escrit només serveix de prova), o es multiplica per distància/10. **Recomanació:
     substituir**, perquè els casos de 10 (la gran majoria) llavors fan la distància exacta.
   - Confirmat [V, docs.baldursgate3.game, «VFX – Part 4»]: el model d'un raig de la columna `BeamEffect` fa 1 m cap a −Z i porta
     `Scale Modifier Z` = «Distance to Target»; el `Beam Effect` d'una plantilla de projectil en fa 10 i l'estira el motor.
2. **El destí és a −Z local de l'efecte** [V]: 82 BoundingSphere dels rajos tenen centre `0 0 -5` (radi 5 = la
   meitat de 10). Les BoundingBox fan `Center 0 0 -6, Size 2 2 10`. La malla
   `VFX_Static_Curve_Trail_Spell_012` (ray_of_frost) va de z = 0 a z = −1,07 (GLB).
   - Per tant: col·loca l'efecte a l'os d'origen i gira'l perquè el seu −Z miri el destí.
   - Fes servir la distància origen→destí (o origen→cap del projectil, vegeu el punt 5).
3. **ray_of_frost, malla del raig** (component `Mesh`, Render Style 1, Point, una sola partícula infinita,
   `Orientation 0 0 -1`, Align To Camera/Velocity false):
   - `ScaleModifierZ = d`, multiplicat per `System Axis Scale` Z = 1,1 (el raig passa un 10 % el destí) i per
     `Uniform Scale` = 1 (la corba 2, que val 0, s'ignora: §2.3).
   - Gruix: Particle `Axis Scale` X/Y 0,50 → 0,52, és a dir, ≈0,3 m.
   - Brillantor del sistema 100 → 97.
4. **ray_of_frost, sprites** (`Beam`, `Flash`, `dark`; Render Style 1, `Orientation 0 1 0`, Align To
   Camera/Velocity true):
   - `Scale Modifier Y = d` i `Local Origin` Y = −0,5. Lectura [I]: un quad d'1 m estirat a d m, amb el pivot a
     la vora, de manera que va de l'origen al destí. Gira sobre el seu eix per mirar la càmera.
   - [I] Si l'`Orientation 0 1 0` es gira amb l'efecte perquè coincideixi amb −Z, o si el motor alinea el Y del
     quad amb la velocitat/eix del raig (`Align To Velocity` true, amb `Emit Velocity Axis 0 0 -1`): en tots dos
     casos el quad queda al llarg de la línia origen→destí. **Proposta:** quad amb l'eix llarg = direcció del
     raig.
   - `Sparkling`: Cylinder, `Up Axis` per defecte, amb `Height Modifier = d`. Proposta [I]: el cilindre al llarg
     del raig, amb `Emit Velocity Axis 0 0 -1`.
5. **La plantilla de projectil** (`RootTemplates` `projectile`; 495 plantilles, 42 amb `BeamFX`) [V els camps]:
   - ray_of_frost: `BeamFX VFX_Beams_Cold_RayOfFrost_Beam_01`, `ImpactFX …_Impact_01`, `CastBone Dummy_CastFX`,
     `InitialSpeed 200`, `VelocityMode 0`, `DetachBeam true`, `LifeTime 20`.
   - Fireball també té `BeamFX` (`VFX_Projectiles_Fireball_Beam_01`, amb `Distance To Target`) i `InitialSpeed`
     45.
   - Lectura [I fort]:
     - Es llança un projectil invisible des de `CastBone` a `InitialSpeed`.
     - El `BeamFX` s'estén de l'os de llançament **fins al projectil** (la distància creix a 200 m/s, és a dir,
       el raig «surt» en ~0,05 s per a 10 m). Quan arriba, salta l'`ImpactFX` al destí.
     - `DetachBeam` = el raig no segueix l'os quan el personatge es mou [I]. L'app ho fa així des de la v6.98 (`spell.ts`: el
       punt de sortida es fixa en llançar; sense, segueix la mà).
     - `TrailFX` és l'efecte que viatja amb el projectil.
   - Trajectòria: `ProjectilePath`/`TrajectoryType`, `ShiftB*_Bezier4` (0,25 en 183 casos) i
     `Offset*_Bezier3` (alçada de l'arc: 0,5–3 m) defineixen una corba de Bézier entre origen i destí [I]. Ray of
     Frost no en té (recte).

---

## Per al reproductor (fórmules proposades)

Notació: `t_c` = (ara − StartTime)/(EndTime − StartTime); `t_p` = edat/vida de la partícula; `r` = aleatori
uniforme 0..1 per partícula, fixat en néixer; `R(a,b)` = `lerp(a, b, r)` si b no és tota 0, si no `a`
(excepte els angles).

**Corbes**
1. Corba lineal: interpolació lineal entre claus; t de 0 a 1. [V format / I interp.]
2. Corba cúbica: la clau k cobreix [t_{k−1}, t_k] (t_{−1} = 0); `v = A·dt³+B·dt²+C·dt+D`, amb `dt = t − t_{k−1}`. [V]
3. Propietat amb 2 corbes: `R(a(t), b(t))`; si b ≡ 0 → a. A `Emit Velocity Angles` → `lerp(b, a, r)` sempre. [I fort]
4. Color: RGBA, interpolació lineal, sense HDR; `emissiu = rgb × Brightness_p(t_p) × Brightness_s(t_c)`; alfa =
   `a × Alpha_p(t_p) × alfa de System.Color(t_c)`. Després tonemapping + bloom. [V LDR / I combinació]

**Emissió**
5. Ràfega inicial en començar el component: `randint(Initial.Min, Initial.Max)` partícules. [I fort]
6. Emissió contínua: `acumulador += EmitRate(t_c) × EmitRateModifier × dt`, i es treu una partícula per cada
   unitat, sense passar de `MaximumParticleCount` vives. [I fort]
7. Vida = `R(Lifespan_a(t_c), Lifespan_b(t_c))` segons; si `Infinite Lifespan` → fins a `EndTime`. [I fort]
8. Posició de naixement segons `Emitter.Type`: 0 Box, 1 Sphere, 2 Cylinder, 3 Point, 4 Fixed Line, 5 Random
   Line, 6 Fixed Circle, 7 Mesh, 8 Cone; al volum, o a la superfície si `Emit On Surface`; + `Offset`. [V número / I mesura]
9. Direcció: `θ = lerp(Angles_b, Angles_a, r)` graus des d'`Emit Velocity Axis` (girat per `Axis Rotation`),
   φ uniforme 0..360°. Velocitat: `|v| = R(InitialVelocity_a, _b)(t_c)` m/s. [I fort]
10. Moviment: `v_total = v + dir(v) × VelocityOffset(t_p)` (quieta: la direcció d'emissió), amb `v` moguda per les forces del mateix `Track` (§4, valors a `t_p`); si
    `Inherit Velocity` → `+ v_emissor × InheritPercent`. [I]
11. `Coordinate Space` 1 → simular en l'espai de l'emissor (segueix l'os); 0 i 2 → món (néixer al transform
    actual de l'emissor i quedar-s'hi). [V 1 local / 0,2 món; I 0 vs 2]
12. `Warm Up Time` > 0 → avançar la simulació aquests segons abans de mostrar-la. [I fort]

**Aspecte**
13. Mida = `R(US_a, US_b)(t_p) × SystemUniformScale(t_c) × AxisScale_p(t_p) × AxisScale_s(t_c) × ScaleModifier`,
    en m. [I fort]
14. Render Style: 0 sprite de cara a la càmera (gir 2D = InitialRotation + integral de RotationSpeed); 1 alineat
    a `Orientation` (a la velocitat si `Align To Velocity`; gira sobre l'eix cap a la càmera si
    `Align To Camera`; malles: orientació fixa + `Pivot Rotation`); 2 sprite vertical que només gira sobre Y; 3
    quad pla amb normal = `Orientation`. [I fort]
15. `Local Origin` (−0,5..0,5): desplaça el pivot en fraccions de la mida. [I fort]
16. Flipbook: imatge = `floor(t × FrameRate)` (o `ImageController(t_p) × N` si `Use Image Controller`), +
    inici aleatori si `Use Random Start Frame`. [V camps / I]
17. `Spawn Fx` en morir, amb probabilitat `Spawn Chance` %. [I fort]

**Altres components**
18. Billboard: un quad de `Size_a(t_c) × Size_b(t_c)` m (amplada × alçada), per `UniformScale`; Facing 0 → càmera; 1 → Euler
    `Behavior.Orientation` (graus). [I fort]
19. Model: malla del VisualBank × `UniformScale(t_c)` × `AxisScale(t_c)` × `ScaleModifier`; gir
    `InitialRotation` + `Rotation/Life`; color/alfa/brillantor sobre `t_c`; animació només si n'hi ha
    (`Loop Animation`). [I]
20. Light: `PointLight(color = Color(t_c), distance = Radius(t_c) m, intensity = Intensity(t_c) × k, decay 2)`,
    amb k a ajustar (plantilla 1000); flicker si n'hi ha. [I fort radi / I intensitat]
21. Ribbon: un punt cada `Emit Rate` s (Behavior 0) o cada `Emit Distance` m (1); vida `Particle Life`; amplada
    `Scale.Value(t_punt) × Modifier`; color sobre la vida del punt; enganxada a l'emissor; món. [I]
22. Forces: només sobre els ParticleSystem del mateix `Track` (§4, fórmules [I]). [V àmbit]

**Temps**
23. Fases: −1 = bucle. Mentre l'estat dura, el temps salta del final al començament de la fase de bucle; en
    acabar, segueix fins a `Duration`. [V que −1 és bucle / I la mecànica]
24. Raig: efecte a l'os d'origen amb −Z cap al destí (o cap al cap del projectil, que avança a `InitialSpeed`);
    tota propietat amb `Input: Distance To Target` pren el valor `d` (m). La malla del raig fa ≈1 m a −Z i
    s'estira amb `ScaleZ = d` (× System Axis Scale Z); els sprites del raig, amb `ScaleY = d` i Local Origin −0,5.
    [V eix i malla / I substitució]
