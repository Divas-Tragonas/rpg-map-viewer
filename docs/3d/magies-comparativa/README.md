# Màgies 3D: comparativa amb el joc (22-12-2026)

Captures de l'app: `costat/<màgia>.jpg` (a dalt, el joc en 8 fotogrames del vídeo de bg3.wiki quan n'hi ha; a baix, l'app en 6 fotogrames). Les que no tenen vídeo porten a sota les textures que fa servir el joc.

## Per què no s'assemblen (5 causes, totes de com es tria i es pinta l'efecte)

1. **Textures de soroll pintades com a imatge (45 de 122 peces).** El joc fa servir textures de soroll (núvols, cèl·lules, càustiques) com a màscara o per deformar una altra textura, mai soles. L'app les pinta com un quadrat gris o de color: és el quadrat del núvol, curar ferides, flama sagrada, fletxa radiant, agafada electritzant, llamp, beneir, taumatúrgia, llum, mà màgica, desaparèixer i prestidigitació.
2. **Animacions de fotogrames sense partir (8 peces).** Textures com «06x06 Fire Burst» són 36 fotogrames en una graella; l'app no en sap la graella i les pinta senceres: la graella vermella del projectil màgic, els punts de la fletxa àcida i de la fletxa radiant.
3. **Rampes de color no aplicades (20 peces).** El joc pinta moltes flames en gris i els dona color amb una rampa (negre → vermell → groc → blanc). L'app no la fa servir: la bola de foc surt groc pàl·lid en lloc de taronja.
4. **Malles 3D (14 peces) que l'app no carrega**: rajos (raig de gebre, raig necròtic, raig ocular, raig màgic, encantar persona) surten com un tub blanc gruixut o una línia, i la bola de foc no té cua.
5. **Una sola peça per fase.** Un efecte del joc són de 10 a 40 peces alhora (espurnes, flamarades, fum, ona, llum). L'app en pinta una, i sovint la que pesa més però no la que es veu més (a la bola de foc tria el soroll de 7,8 m en lloc de les 8 explosions de foc).

## Màgia per màgia

| Màgia | Joc (bg3.wiki) | Què falla a l'app |
|---|---|---|
| Bola de foc | Bola taronja amb cua, explosió gran de flames i brases | Impacte = quadrat de soroll groc pàl·lid de 8 m; sense rampa; sense cua |
| Llamp | Raig blanc-blau dentat i llarg | Quadrat de càustiques gris en preparar; raig massa net i llarg |
| Projectil màgic | 3 dards rosa-violeta amb estela | Graella 4×4 sense partir: rectangle vermell enorme a l'impacte |
| Mans ardents | Con de flames ample des de les mans | Només unes espurnes; falta el con (és una malla) |
| Raig de gebre | Raig cian amb espiral i esclat de gel | Tub blanc; impacte quadrat fosc |
| Dard de foc | Bola petita, explosió taronja | Bastant semblant; l'impacte és una anella buida |
| Raig necròtic | Raig vermell fosc i esclat vermell | Tub blanc gruixut; impacte quadrat |
| Immobilitzar | Columna lila des de dalt i arcs lila que lliguen la víctima | Raig rosa recte |
| Núvol | Esclat groc-verd i núvol baix que s'escampa | Quadrat gris gegant que tapa tot |
| Desaparèixer | Esfera lila brillant i el personatge queda en contorn | Quadrat blau de soroll |
| Ona de tro | Dos esclats blancs a les mans i ona que empeny | Halo marró; sense ona |
| Fletxa àcida | Esquitx groc-verd a terra | Quadrat groc; graella de fum sense partir |
| Curar ferides | Esfera cian brillant amb anelles al voltant del ferit | Quadrats grisos de càustiques |
| Greix | Bola lila que cau i deixa un toll a terra | Només un flaix rosat |
| Detectar màgia | Columna de llum blava i anelles rosa | Quadrat blau de soroll |
| Beneir | (sense vídeo) llum daurada | Quadrat taronja de soroll |
| Flama sagrada | (sense vídeo) columna de foc blanc-daurat | Quadrat gris gegant |
| Agafada electritzant | (sense vídeo) espurnes blaves a la mà | Quadrats de càustiques |
| Taumatúrgia, llum, mà màgica, prestidigitació, escut, armadura de mag, encantar, dormir, riure, terror, enredar, raig ocular, raig màgic, fletxa radiant, alès | (sense vídeo) | Mateixes causes 1–5: soroll com a quadrat, malla no carregada o una sola peça |

## Com ho arreglaré

1. **Pipeline (al PC)**: per a cada fase, exportar fins a 8 peces de debò en lloc d'una: textura amb la graella de fotogrames, rampa de color, mode (sumar llum o tapar), vida, quantitat i ritme de partícules, corbes de mida, opacitat i color, forma i velocitat de l'emissor. Les textures de soroll i les de dades (VAT) s'apliquen com a màscara o es descarten, mai com a imatge. Les malles dels rajos i cons, com a GLB amb la seva textura.
2. **App**: un emissor de partícules nou que llegeix aquestes peces i les pinta juntes, amb fotogrames, rampa i corbes, com fa el joc.
3. **Tornar a capturar** al PC i posar-ho al costat dels vídeos del joc fins que s'assemblin.
