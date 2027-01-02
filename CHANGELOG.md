# Changelog

Historial de versions de l'RPG Map Viewer (format `vMAJOR.MM`, sempre dos dígits a la part petita).
La versió actual també surt a la pantalla de benvinguda (`APP_VERSION` a `src/constants/index.ts`).

### v7.76 — Neteja: fora el que no es feia servir
- Tretes les 5 icones de la plantilla de Next (`public/*.svg`) i `src/app/page.module.css`, que no feia servir cap pàgina
- Codi mort fora: `sceneTokens` (diàlegs), `conditionPaths` (estats), la icona `User`, un `TSCALE` repetit a `constants` (el bo és a `lib/textures/fields.ts`) i dues reexportacions sense ús (`ENEMY_TEMPLATES` a `constants`, `CinematicTimeline` a `lib/cinematic`)

### v7.75 — App 3D: preparar les màgies sense fer tremolar la imatge
- Els dibuixos de prova de la v7.74 es fan d'un en un i espaiats (com a molt un cada 0,2 s), i només dels personatges i el mapa: seguits, mentre s'apuntava una màgia, la imatge anava a salts

### v7.74 — App 3D: els gràfics de les màgies, provats abans
- Cada peça que es prepara es dibuixa un cop d'amagat, en petit, abans que surti la màgia: la targeta gràfica acabava la feina en aquell primer dibuix de debò, i la primera màgia encara feia una parada d'uns 0,4 s

### v7.73 — App 3D: la primera màgia, encara més fina
- Els gràfics que es preparen abans ara s'acaben del tot (la targeta gràfica encara hi dedicava uns 27 ms per peça el primer cop que es pintaven, i amb els personatges i el mapa sumaven mig segon a la primera màgia)

### v7.72 — App 3D: la primera màgia ja no encalla la imatge
- La primera vegada que sortia cada màgia, la imatge es quedava quieta una estona (la Bola de foc, fins a 1,5 s a l'RTX 3060): la targeta gràfica acabava de preparar-ne els gràfics just quan es pintaven. Ara es preparen abans sense aturar res, i la màgia espera que estiguin a punt (com a molt 1,5 s) en lloc de congelar la pantalla
- Els gràfics de l'escena per als efectes es preparen en obrir-la, no quan s'apunta la primera màgia

### v7.71 — App 3D: resplendors al seu lloc
- Projectil guia, taumatúrgia, raig màgic, escut, raig ull i por: els resplendors queden a la distància del joc, just davant o just darrere del cos

### v7.70 — Banc del 3D: apuntar abans de llançar
- `--aim <ms>`: el banc apunta cada màgia aquesta estona abans de llançar-la, com el DM (el 3D la prepara mentre s'apunta). Sense apuntar, la primera Bola de foc encallava la imatge 1,5 s a l'RTX 3060

### v7.69 — App 3D: els esclats de les màgies ja no surten tallats
- Desaparèixer: l'esclat blanc sortia com un mig disc al costat de la mà. Ara és una bola sencera que tapa el cos, com al joc
- Altres màgies amb resplendors tallats en recte pel terra: la mateixa correcció

### v7.68 — L'app gasta menys: decorat a demanda i menys repintat
- Les dues imatges grosses de peces de decorat (3,3 MB, uns 90 MB de memòria) només es carreguen quan hi ha un mapa de caselles o s'obre la paleta. Amb un mapa d'imatge, en Clàssica o en 3D, ja no es baixen
- Cada fotograma es pintava dues vegades la pantalla sencera només per als noms dels tokens: ara només el tros on hi ha noms. El dibuix a ploma buit tampoc es torna a pintar. Amb la demo quieta, el DM pinta un 70 % menys de píxels i la pantalla dels jugadors un 80 % menys
- Banc del 3D: `--spells` hi llança màgies del joc i en mesura el cost

### v7.67 — App 3D: la Invisibilitat ja no fa pampallugues
- Desaparèixer: el contorn blanc del token s'apagava i s'encenia 10 cops per segon. Ara es queda fix mentre dura, com al joc
- Ona de tro: fora el llençol blanc que tapava qui la llança al primer instant; la cortina de fum surt quan ja és al davant, com al joc
- Resplendors de colors: sortien massa foscos i blaus; ara van amb el color del joc

### v7.66 — App 3D: les màgies, més a prop del joc
- Color: les partícules sortien massa fosques i saturades. Ara els seus colors van com al joc (raig de gel, projectil màgic, raig necròtic, curar ferides…)
- Domini («Hold»): el cos queda platejat amb el contorn lila clar, com al joc. Una capa en tapava una altra i n'hi havia una d'antiga que substituïa la bona
- Ona de tro: la boira és més fina, amb la fórmula del joc
- Les textures animades (bombolles del greix, fums, espurnes) ja no comencen sempre igual: a cada llançament són diferents, com al joc

### v7.65 — App 3D: la rata es mou i té el pèl bé
- La rata té animacions: quieta, caminar, córrer, rebre cops i caure (abans només mossegava)
- El pèl i el cos són d'un sol color gris bru (abans el cos sortia blanc i el pèl a taques)

### v7.64 — App 3D: el token també s'agafa pel cercle de terra
- Clicar el centre del cercle de terra d'un token (fins al 60 % del radi) també l'agafa, a més del cos. Amb models petits com el ratpenat calia encertar el cos. La vora del cercle continua sent buit, per poder girar la càmera al costat d'un token

### v7.63 — App 3D: el botó del mig va segons el zoom
- El desplaçament amb el botó del mig va a la velocitat del punt que mira la càmera, com a Houdini: com més zoom, més fi. Abans anava a la velocitat del punt clicat i, amb la càmera baixa, clicar cap al fons el feia anar unes 5 vegades més de pressa

### v7.62 — App 3D: personatges Oryx amb models propis i Sildar amb la cara del Gale
- Joglar amb armadura de bard; Monjo 1 diferent del Monk (monjo de la caputxa vermella); nigromant amb l'armadura de Myrkul en negre; sacerdot d'Ilmater
- Els tres presoners són diferents: un home gran esparracat, el de les cel·les de Cazador i un amb la roba estripada
- Templer amb armadura de paladí de Devoció (ja no és igual que el Paladin); valquíria b pèl-roja i amb cota d'escates
- El senyor vampir és en Cazador; el Warden és la Guardiana de la presó de Moonrise Towers de BG3
- Sildar té la cara d'en Gale amb els cabells i la barba blancs
- Pipeline: les expressions dels caps de companys (shape keys) es treuen en importar: sortien amb la boca oberta

### v7.61 — App 3D: cabells que no travessen caputxes, capa del sectari sencera i goblins amb colors
- El vilatà i la Lady A ja no treuen el cabell per la caputxa o la toca: es fa com al joc, amb el cabell retallat que porta cada casc o barret per a cada tipus de cabell
- La capa del sectari ja no té forats: les peces de roba de dues capes perdien triangles en passar-les a Blender
- L'armadura i els complements del goblin arquer i del xaman ja no són blancs: colors del material del joc i plomes amb textura
- El Rei Jalil (bugbear) és el model del joc: pell rogenca, cabell i barba del seu color, i pitet i faldilla de cuir

### v7.60 — App 3D: bestiari amb colors naturals i models nous
- Dracs blau, verd i shadow del seu color, fet a partir de les escates del joc (sense pintar-los a sobre)
- Gòlem de gel de debò (gòlem d'adamantina glaçat), de pedra (mirmidó de terra) i de foc amb flames que brillen
- El lich és en Withers; el Grick és l'horror de ganxo (BG3 no té gricks); la rata i les aranyes bruna i negra ja tenen model 3D
- Slimes, gripaus i zombis diferents entre ells; el llop vermell és vermell
- Drow mag (túnica morada i bastó) i drow arquer (cuir fosc i arc) es distingeixen a primer cop d'ull; l'elf porta espasa i l'elf arquer, arc i cuir tatxonat
- Lady B, Lord B i els mercaders A i B amb models nous

### v7.59 — App 3D: orelles menys encara a contrallum
- Les orelles vistes amb la llum al darrere ja no s'encenen de taronja

### v7.58 — App 3D: canviar de forma, ratpenat petit més amunt i Mà de mag que es mou
- El Vyerith i qualsevol que canviï de forma (Doppelgänger…) té «Canviar de forma» al menú del token (Fitxa i dades): tries un model 3D com tries la figureta a l'app Píxel, i el veuen el DM i els jugadors. «Forma real» el torna al seu
- El ratpenat petit vola a la mateixa alçada que el gran (abans anava arran de terra)
- La Mà de mag es mou: surt amb l'animació d'aparèixer del joc i després es queda surant amb la seva animació d'estar quieta. Fora la mà 2D que es pintava a sota

### v7.57 — App 3D: pell més natural als humanoides
- Menys llum que travessa la pell (SSS): orelles i nas ja no queden tan taronja
- Fora les taques de to que hi afegíem: semblaven una malaltia i no quadraven a la unió del cap amb el cos. Queden les pigues i un parell de lunars, més suaus
- El druida té la pell més fosca

### v7.56 — App 3D: el gir tampoc es centra si ja has mogut la vista abans
- Si selecciones un token i mous la vista (botó del mig o roda) abans de girar per primer cop, el gir es fa al voltant del que enquadres i no es centra al cos del token

### v7.55 — App 3D: el gir respecta la vista que has mogut
- Amb un token seleccionat, la càmera es centra al seu cos només el primer cop que hi gires. Si després mous la vista (amunt fins al cap, per exemple), el gir següent és al voltant del que enquadres i no torna al centre del cos. Hi torna si selecciones un altre token o si el token s'ha mogut

### v7.54 — Neteja: fora el codi que ja no es feia servir
- Esborrats un component (`ui/Chip`), 10 icones i una vintena de funcions, constants i tipus que no cridava ningú (cap canvi visible a l'app)
- Fora els `import React` sobrers i camps de classe que no es llegien; documentació al dia

### v7.53 — App 3D: números de vida en vermell (perdre) i verd blanquinós (curar)
- Els números flotants del 3D surten en vermell quan es perd vida i en verd blanquinós quan es cura, al DM i als jugadors

### v7.52 — App 3D: el token seleccionat es queda al centre en girar
- Girar amb un token seleccionat: la càmera hi llisca un moment i el centre del seu cos queda al centre de la pantalla durant tot el gir, arran de terra o des de dalt (abans quedava a sota del centre)

### v7.51 — App 3D: la barra de vida torna a ser la senzilla
- La barra de vida del DM torna a ser la d'abans (simple, sota el nom); es queden només els números flotants quan es perd o es guanya vida

### v7.50 — App 3D: barra de vida i números del cop amb l'estil del Baldur's Gate 3
- Els números del cop i de la curació surten damunt del cap dels models, al DM i als jugadors, com a l'app Píxel: el número és el que ha demanat el DM, i un enemic amagat no es delata
- La barra de vida del DM (sota el nom) és la de l'objectiu del BG3: vermella amb les puntes en angle i vora daurada; en perdre vida, el tros perdut queda blanc un moment i després s'escurça; en curar, el vermell omple el tros nou
- Els jugadors continuen sense veure la vida dels enemics, com al Píxel

### v7.49 — App 3D: botó del mig que puja la càmera i gir al voltant del token seleccionat
- Botó del mig: la càmera es mou en el pla de la pantalla. Amb la càmera arran de terra, arrossegar amunt o avall la puja o la baixa (abans avançava); des de dalt, es mou pel terra com sempre
- Gir amb el botó esquerre: amb un token seleccionat, gira al voltant del token; sense cap token seleccionat, al voltant del centre de la vista, sense moure el mapa (com abans de la v7.48)

### v7.48 — App 3D: càmera com Houdini (gir al punt clicat, roda i desplaçament exactes)
- Gir amb el botó esquerre: al voltant del que hi ha sota el ratolí en començar (el terra o el token clicat), que es queda quiet a la pantalla, com fa Houdini per defecte. Si el clic no toca res, el punt anterior
- Roda: s'apropa cap al ratolí i el punt de sota no es mou (abans es desviava 20-25 px cada 3 osques)
- Botó del mig: el punt agafat segueix el ratolí exactament (abans es quedava 9-16 px enrere). Els dos dits del trackpad desplacen segons cap on mira la càmera

### v7.47 — App 3D: el cercle del destí sempre va a la casella
- El cercle que marca on anirà el token en 3D s'ajusta sempre a la graella (centre de casella, o vèrtex per a les criatures que n'ocupen un nombre parell), encara que «Ajustar a la graella» estigui apagat

### v7.46 — App 3D: un cercle a terra marca on anirà el token
- En 3D, mentre arrossegues un token (DM i pantalla de jugador), a la casella on anirà surt un cercle simple a terra, ajustat a la graella i de la mida del token. Sense silueta ni model transparent

### v7.45 — App 3D: el gul ja no surt trencat
- El cos del gul venia del joc girat 90° (Y amunt) i, en lligar-lo a l'esquelet, braços i cames quedaven retorçats. `assemble.py` ara detecta les peces girades (`fix_up_axis`) i les posa dretes abans de lligar-les; el gul refet és com el del joc, amb ombres de contacte

### v7.44 — App 3D: càmera fins arran de terra i clic de token ajustat al model
- La càmera es pot inclinar fins gairebé arran de terra (3°). El límit ja no és un angle fix de 20°: és el terra, i depèn del zoom i d'on és la càmera (no hi baixa a menys de 0,6 m; apropant-se, s'aixeca sola)
- Clicar per girar la càmera a prop d'un token ja no l'agafa: el clic només agafa un token si toca el model tal com es veu (la malla amb la posa del moment), no el terra del voltant

### v7.43 — App 3D: els models ja no desapareixen mentre es refan
- `build_model.py` amb `DIVAS_KEEP_OLD=1` no esborra el GLB vell: el catàleg hi apunta fins que es regenera (en refer molts models alhora, els ja refets desapareixien de l'app fins al final; li va passar al grup de Divas)

### v7.42 — App 3D: el drac, l'imp i l'owlbear recuperen les ombres de contacte
- El filtre de la v7.41 deixava fora qualsevol peça amb tall d'alfa, i alguns monstres (drac, imp, owlbear, gòlem, elemental de lava) en tenen al cos sencer: es quedaven sense ombra. Ara només es deixen fora les peces que l'alfa buida en més d'un 25 % (cabells, barbes, pelatge i plomes)

### v7.41 — App 3D: ombres de contacte a tots els models
- Tots els models del catàleg porten ara les ombres de contacte cuites (l'ós, de moment només a la qualitat alta: Blender peta en importar-ne una peça per a la baixa, i no és per l'ombra)
- Cabells, barbes, pestanyes i pelatge ja no fan ombra a la pell de sota: el càlcul els tractava com si fossin sòlids i enfosquia tota la cara sota la barba (el mag elf la tenia marró fosc)

### v7.40 — App 3D: barba i celles d'un altre color que el cabell
- El mag elf ja no té la barba verdosa: la barba i les celles poden tenir un color propi (castany clar amb el cabell ros)

### v7.39 — App 3D: boca menys negra i dents sense talls a les ombres de contacte
- Les dents de l'ull gegant sortien partides en dues meitats, una clara i una fosca: en coure l'ombra, una malla de dents trepitjava el tros de textura de l'altra. Ara cada tros té prou marge
- L'interior de la boca ja no queda negre: l'ombra és més local (raigs més curts) i, com fan els jocs grans, mai arriba al negre del tot i els colors clars hi reben una mica de llum de rebot
- `?aoMin` (0,2) i `?aoMB=0` per comparar

### v7.38 — App 3D: els ulls ja no reben les ombres de contacte
- A l'ull gegant sortia una ombra negra a la vora de l'ull: el globus és dins la conca i la part que tapen les parpelles quedava fosca
- Ara els ulls només fan ombra als altres (a la parpella on toca l'ull), però no en reben; a l'app es fa igual per si algun model encara porta l'ombra a l'ull

### v7.37 — App 3D: ombres de contacte als models
- Les peces que es toquen (dents a la geniva, roba sobre el cos, tentacles) ja fan ombra on s'ajunten: abans semblaven enganxades a sobre. El joc ho fa en pantalla i les seves textures no ho porten
- El pipeline cou l'oclusió de cada model amb Blender (una textura més, mateixos vèrtexs) i l'app l'aplica a la llum de l'entorn i a una part de la directa. Cost en temps real: gairebé res (sense passades en pantalla)
- De moment només l'ull gegant (espectador) en porta; la resta de models en tindran quan es refacin. `?ao=0` per comparar, `?aoDirect` per graduar-la

### v7.36 — App 3D: menys llum per sota als models
- L'entorn que dona reflexos i llum suau als models (la sala de three.js) tenia el terra blanc i tornava ~1/3 de la llum de dalt cap amunt: barbetes, sota els braços i el metall quedaven massa il·luminats per sota
- Ara l'entorn té un terra fosc i càlid als peus: la llum de sota baixa a ~1/9 de la de dalt i fa de rebot de color de terra; el metall reflecteix terra en lloc de blanc
- Cap cost en temps real (l'entorn es genera una sola vegada); `?envGround=0` torna a l'entorn d'abans per comparar

### v7.35 — App 3D: SSS on toca, ulls amb ombra i Jaume més semblant
- La llum que travessa la pell (SSS) ja només surt a orelles, nas, llavis i parpella de dalt, com a les màscares de gruix dels artistes; abans també sortia als solcs i les bosses dels ulls
- Els ulls ja no semblen brillar sols: tenen l'ombra de les parpelles i pestanyes que hi posa el joc i reflecteixen menys l'entorn
- En Jaume (l'Eudald) té una cara més jove, cabell curt despentinat, ulls castanys i ulleres de metall fosc

### v7.34 — App 3D: fora la silueta translúcida en arrossegar un token
- En 3D ja no surt el model mig transparent (ni la fitxa) a la casella on va el token mentre l'arrossegues, ni al DM ni a la pantalla de jugador. En 2D no canvia res

### v7.33 — App 3D: dispersió de la pell més suau
- La llum que travessa la pell (SSS) és més suau: menys to taronja a les ombres, al nas i a les orelles

### v7.32 — App 3D: pell amb un toc de coat i especular, i Jaume amb barba plena
- La pell dels personatges té una capa fina de greix/humitat (coat) i una mica més d'especular: brilla suaument al nas, als pòmuls i al front
- En Jaume porta cabell llis curt i una barba curta i plena

### v7.31 — App 3D: les figures miren cap al mateix costat a totes les pantalles
- A la pantalla de jugador, cada model quiet mira cap on mira a la del DM (abans cada pantalla el deixava mirant cap on l'havia vist caminar, i el mateix personatge podia sortir de cara en una i d'esquena a l'altra)
- Val també per a una pantalla que s'obre a mitja partida: els models hi surten ja girats com al DM

### v7.30 — App 3D: la boira del núvol pudent i les lianes, amb la densitat del joc
- Núvol pudent: la boira cobreix tot el cercle des del primer moment (83 flocs en lloc de 21, i ja en moviment)
- Enredar: més lianes i fulles, i el pol·len amb el material del joc
- Pipeline: la graella de les superfícies es compta en caselles de 0,5 m (cal tornar a exportar les superfícies)

### v7.29 — App 3D: màgies més fidels al joc (cúpules, flames, invisible, Mà de mag)
- Les textures damunt les malles dels efectes sortien cap per avall (els GLB porten la V del joc): cúpules, anells, flames i cintes ara van en el sentit bo
- Invisibilitat: la capa interior de la roba ja no surt com una làmina blanca, només els contorns, com al joc
- Mà de mag: ja es veu la mà blava translúcida, amb el material del joc; les invocacions sense fitxa duren 10 s
- Retenir persona: el contorn del cos segueix el relleu de la roba
- Núvol pudent: cada tros de boira té el seu propi moviment (la boira encara és més fluixa que al joc)
- Les capes de llum damunt d'un personatge segueixen la roba que es mou

### v7.28 — App 3D: pell sota la barba més suau
- La pell de sota la barba s'enfosqueix menys (0,16 en lloc de 0,3)

### v7.27 — App 3D: pell més fosca sota la barba
- La pell de sota la barba s'enfosqueix amb el color de la barba, com al joc, i la barba ja no sembla enganxada

### v7.26 — App 3D: decoracions i objectes amb volum
- Als mapes de caselles, les caixes, barrils, taules, llits, trons, estàtues, cofres, gerros, arbres, roques i la resta d'objectes ja no estan plans a terra: són figures de cubets fetes amb els colors del mateix dibuix. El 2D no canvia
- Val per a tots els mapes de caselles, també els que ja tens: la forma és de cada peça de la paleta, no del mapa. Catifes, cercles, escales, parets, camins i brutícia es queden pintats
- Els objectes s'aparten sols de les parets i entre ells, giren amb la peça, i el que hi ha dibuixat damunt d'una taula o una caixa hi queda a sobre
- A la pantalla de jugador, un objecte que encara no s'ha vist no es veu ni fa ombra. Si un moble tapa algú, es fa translúcid al davant, com les parets

### v7.25 — App 3D: perilla a la barba del Cigarramic
- El tall de la barba sense bigoti deixa una perilla sota el llavi i baixa per les galtes seguint la mandíbula

### v7.24 — App 3D: barba del Cigarramic retallada en arc
- El tall de la barba sense bigoti pot seguir un arc des de l'orella fins a sota la boca: el Cigarramic ja no té les bandes de les galtes que pujaven cap al bigoti

### v7.23 — App 3D: barba sense bigoti i pell amb més varietat
- Es pot treure el bigoti d'una barba del joc (el Cigarramic porta barba de collar sense bigoti)
- Les taques de to, pigues i lunars de la pell es noten més (sense deixar de ser subtils)
- En Yunquerin és més moreno

### v7.22 — App 3D: pell fina, ulls humits i varietat
- La llum travessa més la pell on és fina (orelles, nas, parpelles, llavis) i passa vermellosa a contrallum
- Ulls amb dues capes: el punt de llum de la còrnia i una pel·lícula humida estesa i suau
- Cabell amb varietat per fil (tons, clars i foscos, i opcionalment canes i reflexos)
- Pell amb variacions de to molt subtils, pigues i algun lunar, diferents per a cada personatge
- Bigotis i barbes més naturals per a en Jaume, l'Espardeny i en Liriandor

### v7.21 — App 3D: cuir cabellut, pell i ulls
- Sota els cabells es pinta el cuir cabellut del color del cabell, com fa el joc: s'acaben les clapes de pell entre els fils
- La pell rep la llum més suau i càlida a les vores de l'ombra (dispersió sota la pell aproximada)
- Els ulls tenen una capa brillant i humida, amb el punt de llum
- L'Espardeny es treu la caputxa i porta el cabell rinxolat

### v7.20 — App 3D: cabells i barbes com al joc
- Els cabells i les barbes dels models es pinten en dues passades: el gruix del cabell i, a sobre, les puntes dels fils semitransparents. S'acaben els gargots negres de vores dures
- Reflex allargat al llarg dels fils (anisotropia) i una mica de brillantor a contrallum, com fa el shader de cabell de BG3
- L'Espardeny ja no treu el cabell per la caputxa

### v7.19 — App 3D: avatars dels jugadors com les seves imatges
- Els cinc personatges dels jugadors (Jaume, Espardeny, Liriandor, Yunquerin i Cigarramic) es tornen a muntar amb peces del BG3 triades perquè s'assemblin a les imatges que ha triat cada jugador: cap, pentinat, barba, roba i colors
- Ulleres rodones fetes a mà (el joc no en té) per a en Jaume: muntura fina enganxada a l'os del cap (compose `ulleres`)

### v7.18 — App 3D: el diagnòstic mostra la baixada dels models
- Amb `?diag3d=1`, cada fitxer 3D diu quan comença a baixar-se, el percentatge (per quarts) i quants segons triga a carregar-se o a fallar

### v7.17 — App 3D: diagnòstic a la pantalla (`?diag3d=1`)
- Amb `?diag3d=1` a l'URL, la pantalla del DM o de jugador mostra a baix de tot l'estat del catàleg 3D, el model que surt per a cada token (o per què surt la miniatura) i els errors en carregar models
- Pensat per a l'iPhone i la tablet, que no tenen consola

### v7.16 — App 3D a la web: models des del repositori públic
- La branca `models-mobil` (models, animacions i màgies comprimits) ja és a GitHub
- Sense `DIVAS_ASSETS_DIR` (Vercel), els assets 3D es redirigeixen directament a `raw.githubusercontent.com`: ja no cal cap token de GitHub
- El token (`DIVAS_ASSETS_GITHUB_TOKEN`) només serveix si els models es mouen a un repositori privat

### v7.15 — App 3D a la web: models d'un repositori de GitHub
- Si la web no té la carpeta d'assets 3D però sí un token de GitHub (`DIVAS_ASSETS_GITHUB_TOKEN`), llegeix els models, les animacions i les màgies d'una branca del repositori (per defecte `models-mobil`)
- El fitxer es baixa directament de GitHub amb un enllaç que caduca als pocs minuts: el token no surt mai del servidor

### v7.14 — Miniatures: estirades damunt de la base
- A 0 de vida (o derrotada, inconscient o tombada) la figureta s'estira centrada damunt de la base, en lloc de penjar-ne per darrere

### v7.13 — App 3D a qualsevol ordinador: miniatures sense models
- El mode 3D es pot fer servir sempre (amb WebGL), sigui quin sigui l'ordinador. L'app busca els models i les animacions a la carpeta d'assets 3D; si no els troba, avisa un cop i els tokens surten com a miniatures
- Miniatura: una base rodona de pedra fosca (com la d'una figureta de D&D) amb la figureta de l'app Píxel dreta a sobre, girada sempre cap a la càmera, amb el seu cicle d'espera i en mirall quan camina cap a l'esquerra. Fa uns saltirons quan es mou
- Els halos (color del token, estats, torn, selecció) van a la cara de dalt de la base. A 0 de vida, derrotat, inconscient o tombat, la figureta s'estira sobre la base
- Un token sense figureta de Píxel porta la seva imatge pintada a la base. Un token amb model que encara carrega o no es pot llegir també surt com a miniatura
- Sense assets, l'app no torna a demanar el catàleg a cada missatge (un cop cada 20 s, per si el servidor arrenca tard)

### v7.12 — App 3D: la graella, només al terra
- En 3D, les línies de la graella ja no surten a les parets, a les portes ni al buit de fora del castell
- A la pantalla de jugador tampoc no surten sobre el negre de les sales no vistes, on semblaven línies soltes darrere de les parets

### v7.11 — App 3D: parets i portes amb relleu
- En 3D, les parets dels mapes de caselles tenen mitja casella d'alt, amb la seva textura, i les portes són fetes de cubets amb la forma del pixel art: s'obren i es tanquen girant. Al DM i a la pantalla de jugador
- Si una paret o una porta tapa un terç del cos d'algú, es torna tramada només al davant d'aquell cos. Si no tapa ningú, es queda sencera
- Una paret que els jugadors encara no han vist no té relleu: es veu plana i negra, com abans
- Clicar una porta en 3D (la porta, no el terra de darrere) l'obre o la tanca
- Corregit: en 3D, la pantalla de jugador podia no pintar les portes ni les torxes del mapa de caselles (no carregava els dibuixos)

### v7.10 — Tirades de salvació contra la mort
- Un jugador a 0 de vida queda «Morint», no mort: conserva el torn i la visió, i al seu torn surt la targeta «Salvació contra la mort» (columna de combat, moll del mòbil i menú del token). El dau es tira a taula i el DM hi apunta èxit, fallada, 20 o 1 natural
- Sota la barra de vida del token es veuen els èxits (verd) i les fallades (vermell), al DM i a la pantalla de jugador
- Un atac o màgia contra algú a 0 hi apunta la fallada sol (dues si és crític). Els botons − i + de vida no n'apunten mai cap
- Amb tres èxits queda estable (inconscient, i el combat li salta el torn). Amb tres fallades, o si el dany que sobra arriba a la seva vida màxima, l'app demana al DM que confirmi la mort: només llavors surt la X i perd la visió. Curar-lo ho esborra tot. Tot es pot desfer amb Ctrl+Z
- Les partides desades amb jugadors a 0 i amb la X es carreguen com a «Morint»

### v7.09 — App 3D: previsualització del model en arrossegar; visió a 0 PV; tramat de les sales al DM
- En 3D, en arrossegar un token (pantalla del DM i de jugador), a la casella on anirà surt el seu model translúcid en lloc de la fitxa rodona. Al DM el model hi camina darrere i la còpia desapareix quan hi arriba
- Un jugador a 0 de vida conserva la visió i encén les torxes de la seva sala: encara no és mort (tirades de salvació, de moment a mà)
- Amb mapa de caselles, el DM veu la foscor de les sales amb la mateixa trama per caselles que la pantalla de jugador, semitransparent com sempre

### v7.08 — App 3D: el terra ja no falla en carregar una partida i el pixel art es veu net
- **Fons negre en carregar una partida (a vegades)**: el terra es pujava a la targeta gràfica directament de la imatge del fons, que està amagada, i el navegador la pot tenir «carregada» sense els píxels a punt. Ara se'n fa primer una còpia (`createImageBitmap`), que sempre porta els píxels, i el terra es puja d'aquí. Si la còpia falla, es torna a provar sola
- **Nitidesa del pixel art**: als mapes de caselles del DivasRPG (48 px per casella) el terra ja no s'interpola de prop: cada píxel és un quadrat net, com al mode Píxel. De lluny continua suau perquè no espurnegi. Els mapes d'imatge normals no canvien

### v7.07 — App 3D: els tokens de jugador que mou el DM caminen a la pantalla de jugador
- A la pantalla de jugador, quan el DM movia un token de jugador, el model 3D s'esvaïa i apareixia al destí (el salt de la v6.23, pensat perquè la visió del 2D no destapi les sales del mig). Ara el model hi camina o hi corre; la visió continua anant directa al destí com abans

### v7.06 — App 3D: el terra ja no surt negre en obrir l'app
- En obrir l'app amb la partida desada, el mateix `<img>` del fons canvia d'adreça (primer una, després la del mapa recuperat). L'app només mirava si aquell element ja estava descodificat, no si ho estava l'adreça nova, i pujava a la targeta gràfica una imatge encara buida: el terra quedava negre per sempre. Ara s'espera que l'adreça nova estigui descodificada

### v7.05 — App 3D: la faldilla de malla d'en Jaume torna a sortir
- La roba simulada modificava dues vegades el shader d'un material que comparteixen dues peces (la cota de malla d'en Jaume): no compilava i la faldilla no es pintava. Ara cada material es prepara un sol cop
- Comprovat el mapa negre del DM amb les màgies del joc: era el tremolor de càmera (la càmera saltava desenes de metres), ja arreglat a la v7.04. Amb el raig de gebre ja no surt cap fotograma negre

### v7.04 — App 3D: màgies amb les dades noves del joc sense que la càmera surti disparada
- **Tremolor de càmera**: les dades noves del joc porten la força del tremolor (15–122), que no és en metres. Llegida com a metres, la càmera sortia desenes de metres i quedaven fotogrames buits. Ara és 0,0015 m per unitat (ajustat amb la bola de foc, 0,18 m al vídeo del joc; suposat) i mai més de 0,2 m
- **Llum de Light**: la seva plantilla del joc (6000, radi 11 m) deixava tot el terra blanc amb l'escala de llums de la v6.98. L'exportador ja no l'escriu i la màgia torna a fer servir la llum normal, com abans. Queda pendent mesurar-la
- **Invocacions**: Mage Hand i la il·lusió de Minor Illusion (el gat) surten com a criatura amb el seu material i els efectes d'aparèixer; els estats del Summon van a la criatura
- Petits arreglaments de la ronda 3: el cilindre d'espurnes dels rajos surt de la mà cap al destí, la capa de Hold Person traduïda del shader del joc, els llamps de Bolts amb el canal correcte, i a la pàgina de proves el raig de l'espectador el llança l'espectador
- Màgies tornades a exportar i gravades les 36: cap surt buida, blanca o tapant la pantalla. Errors que ja hi eren: el material de Mage Hand sense traduir i dues invocacions que no s'acaben

### v7.03 — App 3D: els models ja no es teletransporten quan el DM els mou
- Amb la velocitat del joc el model va més a poc a poc que el ratolí, i quan el DM l'arrossegava lluny quedava més de 16 m enrere i saltava fins al punt. Ara hi camina o hi corre, i si queda més de 4 m enrere l'atrapa una mica més de pressa
- Només salta si el model ha perdut del tot el token (més de 40 m, com en canviar de mapa) o si el token fa un salt de debò

### v7.02 — App 3D: velocitats del joc per a tothom, sense refiar-se de les animacions
- Al joc, gairebé cap criatura porta escrita la velocitat de caminar i córrer: la posa el motor (la d'un humà, 2 i 3,75 m/s). Ara és la que fan servir totes, i on el joc en dona una de pròpia (córrer dels gòlems, el llot) mana la del joc
- La velocitat mesurada a les animacions ja no la decideix: en Yunkerin i els nans, els elfs i els halflings (en Cigarramic hauria anat lentíssim), el ratpenat, l'imp, l'espectador i la granota sortien amb velocitats impossibles. Només serveix per ajustar el ritme de l'animació quan és creïble

### v7.01 — App 3D: els models es mouen a la velocitat del joc
- La velocitat ja no surt dels peus del token (×1,75 quedava entre caminar i córrer): cada criatura camina i corre a la velocitat que li dona Baldur's Gate 3 (un humà, uns 2 m/s caminant i 3,75 corrent). Els peus del token només marquen fins on arriba
- Camina en desplaçaments curts (menys de 3 caselles en combat, 5 fora) i corre en els llargs. L'animació va al ritme per al qual està feta
- Cap criatura queda encallada: sense dada del joc es fa servir la velocitat mesurada a l'animació si és creïble, i si no (el ratpenat vola i no mou els peus) la d'un humà a la seva mida
- Les velocitats del joc arriben al catàleg amb `build_speeds.py` (cal tornar a generar el catàleg al PC)

### v7.00 — App 3D: els tokens es mouen a la seva velocitat (peus per torn) i la càmera gira com a Houdini
- En 3D, el model tarda a arribar el que tocaria per la seva velocitat: recorre els seus peus en un torn de 6 s, accelerat ×1,75 (30 ft → 6 caselles en ~3,4 s; 60 ft → el doble de ràpid). Abans anava sempre a la velocitat màxima de l'animació, igual per a tothom
- Jugadors: la velocitat de la seva fitxa del visor. Enemics: la del seu bloc de 5e (sense dada, 30 ft)
- Amb parets pel mig, el model segueix el camí sencer al seu pas encara que el token 2D ja hagi arribat (no talla per les parets)
- Un moviment llarg rebut d'un cop (pantalla de jugador sense parets) ja no fa saltar el model a partir de 8 m: hi camina
- Les empentes i els salts del DM continuen igual
- **Càmera com a Houdini**: el botó esquerre arrossegant en buit torna a girar la càmera al voltant del centre de la vista, sense desplaçar el mapa (des de la v6.81 girava al voltant del punt clicat i semblava que el mapa es desplacés). L'escena segueix el ratolí. Espai + botó esquerre també gira, encara que es comenci damunt d'un token; el desplaçament queda al botó del mig

### v6.99 — El mode 3D ja no es queda bloquejat en local
- Si el primer cop que es demanava la llista de models 3D el servidor local no responia (encara arrencava, s'havia reiniciat o la pestanya era d'abans), l'app deia «Els assets 3D només estan disponibles al PC del DM» i el 3D quedava bloquejat fins a recarregar la pàgina. Ara l'error no es desa: ho torna a provar sol al cap d'un moment i cada cop que es tria el 3D
- L'avís diu què passa: en local, que es comprovi la finestra «Divas - servidor»; fora del PC, que cal obrir l'app des de DivasRPG

### v6.98 — App 3D: les màgies amb el color, la llum, els temps i els moviments mesurats al joc
- **Color i llum**: gairebé tot sortia massa blanc. Els colors dels efectes i l'exposició són els del joc, i les llums de cada màgia il·luminen el terra, el mapa i els personatges. El fum i la pols agafen la llum de l'escena
- **Moviment**: les espurnes s'obren, es paren i tornen com al joc (abans pujaven rectes) i les flames omplen el cercle en lloc de fer una corona
- **Mida i gir**: cada peça té l'amplada i l'alçada del joc, i els raigs i anells miren cap on toca
- **Temps**: el projectil surt una dècima després del flaix de la mà i el dany arriba quan la màgia toca. Els efectes llargs ja no es tallen als 8 s
- **Qui la rep**: cada efecte va a qui toca (la diana, qui llança, la seva arma o la criatura invocada), també quan el DM fa la màgia sobre un mateix
- **Terra**: el Greix, el Núvol i les Lianes creixen fins a la mida de l'àrea i s'esvaeixen quan el DM els esborra
- La càmera tremola amb les màgies que ho fan al joc (gens si l'ordinador té activat «reduir el moviment»)
- El primer cop que es llança una màgia ja no s'encalla la pantalla: es prepara mentre el DM l'apunta
- Pipeline: `export_fx.py` i `build_spells.py` treuen camps nous (sacseig, ordre de pintat, qui porta l'estat, plantilles de llum, textures virtuals): cal tornar a exportar els efectes al PC per tenir-ho tot. `capture_fx.mjs` grava les 36 màgies i `compare_fx.py` les compara amb els vídeos del joc
- **Encara no s'ha mirat amb els fitxers del joc**: està provat amb dades incompletes i mesurat contra els vídeos. Se sap que les peces amb malla (cúpules, anells i cintes) encara surten massa grosses (`docs/3d-bg3-lsfx.md` §7.3, punt 16)

### v6.97 — App 3D: sota les màgies del joc ja no es pinta el dibuix antic a terra
- En 3D, el dibuix 2D de cada màgia encara es projectava a terra sota l'efecte del joc, i més d'hora: l'explosió plana i la cremada de la Bola de foc sortien quan la bola encara era a la mà. Ara la màgia que ja pinta l'escena no es dibuixa a terra, ni sacseja la pantalla amb els temps del 2D. Es queda el dibuix a les que el DM fa sobre un mateix (Invisibilitat, Armadura de mag, Beneir, Escut), que en 3D encara gairebé no ensenyen res, a la Mà de mag, que en 3D encara no té la mà, a les àrees que es queden al mapa (Son, Greix) i als tokens sense model
- Els jugadors ja no veuen en 3D la màgia ni l'atac d'un enemic que és dins d'una sala fosca: els efectes 3D no els tapava la foscor i delataven on era

### v6.96 — App 3D: les màgies del joc surten des del primer llançament
- El primer cop que es llançava cada màgia després d'obrir la pàgina encara sortia la versió antiga (el tub del Raig de gel, la bola dibuixada…), perquè els fitxers del joc es començaven a carregar en aquell moment. Ara es carreguen mentre el DM l'apunta, o quan passa el ratolí per damunt al menú del token, també a la pantalla de jugador
- Si es llança abans que estigui a punt, el personatge ja fa el gest i els efectes s'hi afegeixen quan arriben. La versió antiga només surt si al PC no hi ha els fitxers del joc

### v6.95 — App 3D: les màgies amb els efectes, materials i shaders del joc
- Motor d'efectes nou (`src/lib/three/bg3fx/`): reprodueix els efectes del joc sencers (partícules, billboards, malles, rajos, projectils, cintes, decals, capes sobre el personatge, llums, forces, postprocés i superfícies com el greix o el núvol pudent) en lloc de les imitacions de la v6.89
- Cada peça surt quan i on la posa el joc: claus de text de l'animació, ossos `Dummy_*` reals, condicions (etiquetes, esquelet) i orientació de l'EffectInfo
- Unes 100 famílies de shader del joc traduïdes a GLSL des del codi compilat; els efectes es pinten en una passada HDR única (profunditat de l'escena, partícules toves, una sola exposició, ACES + sRGB). El que és suposició està marcat a `docs/3d-bg3-lsfx.md` §7
- Exportador `tools/divas3d/export_fx.py` (+ `dae_glb.py`, `tex_index.py`): efectes, materials, textures de tots els bancs del joc, malles i superfícies de les 36 màgies a `WORK/assets3d/fx/`
- Estat honest: cap màgia encara «com al joc». De les 15 amb vídeo del joc, 7 s'hi acosten i 8 encara no; de les altres 21, 3 fallen i 18 estan per revisar. Es continua millorant
- La màgia s'activa sola si el WORK té `fx/`; si no, es fa servir l'efecte d'abans. Pàgina de proves: `/dev/models3d?view=magia&magia=<tipus>&diana=<model>`

### v6.94 — Verificació 3D: «terra» sense falsos «acaba flotant»
- «Acaba flotant» torna a comptar la roba i el pèl (estirat, el que toca el terra és la roba) i un model fet només de pèl o plomes ja no surt «flotant a 1.000.000.000 m»

### v6.93 — Verificació 3D: «terra» no compta el pèl ni la roba que frega el terra
- El pèl, les plomes i la roba simulada que freguen el terra en ajupir-se ja no compten com a «travessa el terra». Els altres casos (espectador que es llança avall, cua de l'ós-mussol, peces del gòlem de carn) són com al joc

### v6.92 — Verificació 3D: «estirament» només marca el que es veu
- Marcava 42 models com a esquinçats i a l'app no se'n veia cap. Ara no compta el pèl i les plomes (tall d'alfa), les llengües que s'allarguen a propòsit, la roba que l'app ja simula ni les arestes que s'allarguen menys d'1 cm
- Al PC: 28 personatges tornen a tenir el cos sota la roba i l'ós-mussol fa servir el seu atac múltiple (abans un clip de l'ós que li enfonsava la cua)

### v6.91 — App 3D: màgies sense quadrats foscos ni resplendors que ho tapen tot
- Les textures del joc sense transparència (fum i flames de dos canals) fan servir el vermell com a opacitat: ja no surten com a quadrats foscos
- Les resplendors molt grans (de més d'1,5 m) s'apaguen en proporció i els billboards no passen de 3 m: abans tapaven tota la pantalla
- Els rajos de textura no passen de 15 cm d'amplada i prenen el color de la màgia (abans eren tubs blancs gruixuts)

### v6.90 — Documentació: captures de les màgies amb les peces del joc
- `docs/3d/magies-comparativa/app2/`: les 36 màgies a l'app amb el codi de la v6.89 (totes les peces dels efectes del joc), vista `magia` (de costat, es veu el destí), 6 fotogrames de 0,05 s a l'impacte + 0,6 s. Fetes amb un catàleg refet en un WORK de proves (640 peces); el WORK real no canvia
- Només documentació

### v6.89 — App 3D: les màgies amb totes les partícules del joc
- El pipeline treu de cada fase d'un efecte fins a 8 peces del joc (partícules i billboards) amb la graella de fotogrames, la rampa de color, les corbes de mida, color i opacitat, i com i on neixen
- L'app les pinta totes juntes amb un motor de partícules nou; les textures de soroll ja no es pinten com a quadrats
- No canvia res fins que el PC torni a exportar els efectes (`build_spells.py` + `pipeline.py catalog`)
- Pàgina de proves: `view=magia` (de costat, es veu el destí) i el mateix flaix de llançar que l'app

### v6.88 — Documentació: comparativa de les màgies 3D amb el joc
- `docs/3d/magies-comparativa/`: per a cada un dels 36 tipus de màgia amb efectes del joc, una tira de 6 fotogrames de l'app (`app/`), tots els components visuals dels efectes del joc per fase amb la Part que passa el catàleg marcada (`components/`) i una làmina amb les textures principals tenyides (`textures/`). Format a `_llegenda.json`
- Només documentació: no canvia cap model, efecte ni el catàleg

### v6.87 — App 3D: ulls castanys per al Gota i en Dror
- Ulls castanys i menys saturats (abans taronja i groc), amb la clau de compose `ulls`; la resta de models no canvia

### v6.86 — App 3D: el polze del goblin tanca sobre el puny
- Als clips de guàrdia, atac i moviment amb la cimitarra, el polze dels goblins ja no penja per sota de l'empunyadura. És un retoc propi (`retoc_ossos` al full del rig): al joc el clip ja el porta així. Traient la clau i refent el rig torna al del joc

### v6.85 — App 3D: en Dror torna a tenir el cabell gris i la corda beix
- Cabell gris com a la captura del joc de l'usuari (el negre de la v6.84 no era el que volia) i la corda de la cintura i del pit beix en lloc de salmó
- L'os penjat a la cintura no és a cap banc del joc indexat

### v6.84 — App 3D: el Gota és un goblin nen del joc; ulls i cabell d'en Dror
- El Gota (aliat) és ara un goblin nen de BG3: cap amb orelles grans, roba dels nens de les gàbies dels llops, boina d'en Volo més petita i pell verd oliva. Els atacs i cops són els del goblin adult adaptats a les proporcions del nen (`escala_estrangers` al full del rig)
- Els ulls de tots els models que es refacin surten amb iris, pupil·la i escleròtica (abans, d'un color pla)
- En Dror Ragzlin té el cabell negre del seu visual del joc (abans gris posat a mà)
- Pipeline: l'esquelet es refà quan un model en canvia; claus de compose `escala_peces` i `subdivisio`

### v6.83 — App 3D: l'arma no torna a l'esquena a mig atac
- Quan l'animació de l'arma no té un atac propi i fa servir el de sempre (goblin amb cimitarra), l'arma es queda a la mà durant tot l'atac; abans tornava a la funda

### v6.82 — Biblioteca: goblin arquer, diablet, gul i gòlem de carn
- Plantilles noves per a les criatures que tenen model 3D però no figureta Oryx pròpia: Goblin arquer, Diablet, Gul i Gòlem de carn. Fins ara no sortien mai a la Biblioteca

### v6.81 — App 3D: la càmera gira al voltant del punt clicat
- Botó esquerre + arrossegar en buit: la càmera gira al voltant del punt del terra on s'ha clicat, que no es mou de la pantalla (com als programes 3D). Abans girava al voltant del centre de la vista
- El gir esquerra-dreta va al revés que abans: arrossegar cap a la dreta gira l'escena cap a la dreta

### v6.80 — Biblioteca: les criatures amb model 3D surten també fora del píxel
- Les criatures del bestiari que ja tenen model 3D (minotaure, mòmia…) només sortien a la Biblioteca de l'App Píxel. Ara també surten fora del píxel, per poder-les posar al mapa 3D

### v6.79 — Tot el projecte a una sola carpeta (D:\DIVAS)
- El repositori i la carpeta de treball 3D viuen junts a `D:\DIVAS` (`rpg-map-viewer` i `DIVASRPG3D`); la carpeta ja no porta «&»
- El pipeline (`tools/divas3d`) agafa `D:\DIVAS\DIVASRPG3D` per defecte (`DIVAS_WORK` el continua podent canviar)

### v6.78 — App 3D: la faldilla del hobgoblin es mou com al joc (simulació de roba)
- La roba amb simulació del joc (`ClothProxyMapping`) es simula a l'app: es balanceja en caminar i no travessa les cames (càpsules)
- Pipeline: `build_cloth.mjs` exporta les dades de roba de cada model (`models/<id>.<hash>.cloth.json`, al catàleg `roba`)
- Només a qualitat alta i a prop de la càmera; `?cloth=0` l'apaga. Verificació amb `verify_cloth.mjs` i captures amb `capture_cloth.mjs`
- Miniatura del bestiari del hobgoblin refeta (Dror Ragzlin)

### v6.77 — App 3D: recuperar després dels conjurs i flaix de la mà
- Després de llançar una màgia, el personatge fa el clip de recuperar del joc abans de tornar a la postura
- El flaix de la mà del joc (`vfx.llancar`) surt quan el conjur es llança

### v6.76 — App 3D: conjurs i efectes del joc (pipeline)
- Cada màgia de l'app té el seu encanteri del joc: les llibreries d'animacions porten els clips de preparar, llançar i recuperar (9 humanoides i 5 criatures), amb l'instant de l'impacte del joc. Al catàleg: `rigs[].conjurs`
- Efectes de 35 màgies extrets dels `.lsfx` del joc (textures, rampes de color i malles) a `assets3d/vfx`. Al catàleg: `vfx`
- Les parts d'efecte amb malla ja no porten una «mida» que l'app llegia com a metres (el raig de gebre sortia enorme)
- Els mapes d'animacions ja no apunten a clips que no s'han pogut construir (goblin, humà gran, hobgoblin)
- Com són els `.lsfx` i com se n'extreuen els efectes: `docs/3d-bg3-lsfx.md`

### v6.75 — App 3D: armes i escuts de l'equip del joc
- Els conjurs es llancen amb l'arma a la mà quan el joc ho fa així (els conjurs genèrics no la guarden)
- Cada criatura fa servir el seu equip del joc: l'arma a distància per als atacs a distància i l'escut a l'altra mà (amb les animacions d'arma i escut)
- L'instant del cop de cada animació d'arma surt del joc

### v6.74 — App 3D: animacions segons l'arma i armes del joc per a tothom (pipeline)
- Les llibreries d'animacions dels humanoides porten els clips de cada arma tal com els tria el joc (`WeaponAnimationSetData`: el tipus d'arma de cada mà → subconjunt): espasa a dues mans, destral gran, llança, bastó, arc, ballesta, escut… El catàleg en diu `rigs[].subconjunts` i cada arma el seu `subconjunt`
- L'impacte dels clips nous surt de l'event «Cast» de l'animació del joc
- Totes les armes de l'app tenen model del joc (també la fona) i 33 criatures i personatges porten la seva (bugbear amb el seu estel del matí, ogre i minotaure amb la maça gran, arquer goblin, esquelet…)
- Cada arma diu on es penja enfundada i, les versàtils, com s'agafen a dues mans, calculat com el joc (os de la funda + node `Dummy_Sheath` de l'arma)
- Recerca: quan guarda l'arma el joc (entrar i sortir de combat, conjurs, morts) i la mida de les armes (la del joc, sense escala), a `docs/3d-bg3-motor.md` §6

### v6.73 — `Obrir Divas.bat` ja engega l'app
- El servidor no arrencava: el «&» de la carpeta `d&d` trencava `npm run dev` a cmd. Ara el script crida Next directament amb node

### v6.72 — App 3D: el hobgoblin és en Dror Ragzlin, vermell com al joc
- La pell del hobgoblin es calcula amb la fórmula del shader del joc (màscares de pigment, no color): surt vermella ataronjada amb les ratlles fosques, i no verda
- Els colors del personatge manen sobre els del material a la roba del hobgoblin: corda beix i cuir marró fosc
- El hobgoblin passa a ser en Dror Ragzlin (el de la captura): cap propi, pentinat recollit i cabell gris
- Els goblins i la resta de criatures no canvien (textures idèntiques)

### v6.71 — App 3D: la falda del hobgoblin ja no s'estira
- `resolve.py` llegeix la roba simulada de cada peça del joc (`ClothParams` i `ClothProxyMapping`: malla de simulació, malles visibles i vèrtexs propers) i la desa al pla
- `assemble.py` té un pas «roba»: a les malles amb roba, els vèrtexs simulats de la franja del mig on s'uneixen les meitats esquerra i dreta reparteixen el pes entre les dues cames i en donen una part a l'arrel. Abans cada meitat anava al seu genoll i, en obrir les cames, la falda s'obria com una cortina
- Falda del hobgoblin: estirament p99 ×25,3 → ×4,3 i màxim ×215 → ×11,9. Vestit de la mòmia: màxim ×17,2 → ×8,2. Els altres models amb roba (minotaure, cavallers, barda, mag, cultista, goblin) no tenen aquestes costures i queden igual
- `DIVAS_NO_CLOTH=1` desactiva el pas; l'informe d'`assemble.py` diu què ha canviat a cada malla
- Documentat a `docs/3d.md` i `docs/3d-bg3-motor.md` §4 (com fa servir el joc la roba simulada)

### v6.70 — App 3D: la humana torna a caminar i córrer amb els clips del joc
- Els walk/run 1HS de la humana porten la pista d'un os d'efectes (Dummy_HornFX) que el seu esquelet no té, i no es podien adaptar. Ara `gr2info --strip` treu aquella pista d'una còpia del clip i l'adaptació es fa sobre la còpia; la resta de corbes queden idèntiques
- Treta la conversió sense adaptar de la v6.63, que no funcionava

### v6.69 — App 3D: els cercles tornen a dir els estats, el color del grup i el ressaltat
- Els cercles dels models 3D són els mateixos que els del 2D: l'anell de colors dels estats (Tombat, Agafat, Enverinat…), el color de cada jugador del grup i de cada enemic, el resplendor del torn i el blau de la selecció. Abans eren d'un sol color per bàndol (blau, vermell o verd)
- «Ressaltar enemics» torna a funcionar en 3D: els cercles dels enemics resplendeixen
- Els estats també es veuen al model: estrelles a l'Atordit, cors a l'Encisat, espurnes al Paralitzat, bombolles verdes i pell verdosa a l'Enverinat, fulles als peus al Retingut, zetes a l'Inconscient, espurnes daurades al Beneït, gotes liles a l'Espantat, color de pedra al Petrificat i vermellós al Morint

### v6.68 — App 3D: l'arma es queda a la mà com al joc
- L'arma d'un atac es desenfunda i es queda a la mà fins a un atac que no la fa servir (un conjur, una mossegada, un cop de puny) o fins que s'acaba el combat; mentre camina, cau o mor, va a la funda (si el joc en dona una) o s'amaga, i torna a la mà quan es queda quiet
- Tots els atacs amb arma en porten: si el nom no diu quina, es tria pel tipus de dany (tallant, perforant, contundent); sense arma dita, ataca amb la que ja porta o amb la seva del joc
- Preparat per a les dades del joc que treu el pipeline: animacions segons l'arma (subconjunts 1HS, 2H, BOW…), arma enfundada, clip de cada conjur i textures i colors dels efectes de les màgies

### v6.67 — App 3D: el token arrossegat es queda sota el ratolí
- En agafar un model 3D, queda agafat pel punt on s'ha clicat (el cap, el pit…) i el segueix exactament. Abans, amb la càmera baixa, agafar-lo pel cap el deixava molt lluny del ratolí (76 px a 20° d'inclinació; ara 0). També a la pantalla de jugador
- La zona de clic d'un token és el seu cos i no una esfera d'un metre: a prop d'un token, el clic i la fletxa d'atac ja no salten al seu centre

### v6.66 — App 3D: Blender no canvia l'esquelet (mesurat)
- Mesurat al PC amb goblin, hobgoblin i Liriandor: Blender deixa igual el repòs de tots els ossos i el bind, i conserva normals, UV, colors de vèrtex i pesos. Els dits girats o les posses enfonsades no vénen d'aquí
- La comprovació «bind» ja no dona un fals error als models quantitzats (comparava amb la identitat i la quantització hi plega una matriu)
- `blender_loss.mjs` reconeix les peces de Divine, que no posen nom als nodes de malla

### v6.65 — App 3D: controls de càmera nous i el ratolí sense desfasament
- Botó del mig + arrossegar: desplaça la càmera. Botó esquerre + arrossegar en buit: la fa girar. En deixar anar el botó, la càmera s'atura (abans el gir del botó del mig continuava seguint el ratolí)
- Ctrl, Alt i Maj ja no fan res amb la càmera en 3D (fora els controls d'Alt + botons de la v6.40, i el toc de Ctrl o Maj no commuta la vista)
- Amb un escenari 3D, el token arrossegat i la fletxa d'un atac anaven molt lluny del ratolí: el ratolí tocava la teulada o el pis de dalt, que no es veuen pel tall de sostre. Ara només compta el que es veu

### v6.64 — App 3D: comprovar si Blender canvia l'esquelet o perd dades
- Dues comprovacions noves a la verificació: «esquelet» (cada os del model té el mateix repòs que a les animacions del joc) i «bind» (el repòs de les animacions encaixa amb la pell del model). Si Blender gira l'eix d'un os, el clip el mou malament: un dit mal orientat, una faldilla estirada, una posa sota terra
- `verify/blender_loss.mjs`: compara malla a malla i os a os el que dona LSLib amb el que surt de Blender (vèrtexs, normals, UV, colors de vèrtex, dades de LSLib)

### v6.63 — App 3D: clips amb ossos d'efectes que l'esquelet no té
- `build_rig.py`: si un clip només falla per un os d'efectes o un Dummy que l'esquelet no té (els walk/run de la humana porten `Dummy_HornFX`), es converteix sense conform i aquella pista es descarta. Abans la humana es quedava sense caminar ni córrer
- Al PC s'han refet amb la tria de clips del joc l'elf (ja no s'enfonsa 0,93 m en morir), l'os mussol i el hobgoblin. Abans se'n va fer còpia

### v6.62 — Obrir l'app d'un clic
- `Obrir Divas.bat` (doble clic): comprova que la carpeta té l'última versió de GitHub, actualitza si pot, engega l'app en local i obre el navegador a `http://localhost:3001`
- Mai descarta canvis locals: si n'hi ha que impedeixen actualitzar, ho avisa i obre l'app igualment
- Instal·la les llibreries si falten o han canviat; si l'app ja està engegada, només obre el navegador

### v6.61 — App 3D: el grup amb mans, braços i cames
- Els 5 personatges del grup es tornen a fer amb el cos nu a sota de l'equip (abans `nude_body:false`): en Liriandor no tenia mans i l'Espardeny i en Cigarramic no tenien la part de dalt dels braços
- `build_model.py`: només l'equip amaga zones del cos; el cos nu del mitjà s'amagava a si mateix els braços
- El cos del mitjà sortia blanc: ara surt bé gràcies a l'arreglament de les textures virtuals de la v6.60
- `verify_model.mjs`: comprovació nova de continuïtat de braços, mans i cames; `capture_grid.mjs` per a captures abans/després

### v6.60 — App 3D: textures virtuals repartides en diverses pàgines
- Quan una textura virtual té trossos en un altre fitxer de pàgines, el pipeline l'extreu del joc i torna a provar. És el cas de l'espasa gran, que sortia de color pla
- `build_weapons.py` avisa de les armes amb textures que han fallat; abans les comptava com a bones
- `auto_rig.py`: un zombi o un gul ja no agafa l'arc d'un humà com a atac a distància

### v6.59 — App 3D: armes del joc exportades i tria de clips més fina
- Primera exportació al PC: 16 armes del joc (una per tipus: espasa, cimitarra, arc, escut…) i la cimitarra pròpia del goblin, totes verificades
- `build_weapons.py` diu si l'arma és a dues mans (propietats de Weapon.txt)
- Una textura virtual que no es pot extreure ara és un error que s'apunta. Abans l'espasa gran sortia de color pla sense cap avís
- `auto_rig.py`: l'arc va abans que les habilitats de llançar, els clips d'un personatge de la història (Astarion, Ketheric, Myrnath…) no entren als slots genèrics, i els clips de zombi només són per als zombis

### v6.58 — App 3D: animacions amb la corba de BG3 (adéu al moviment a cops)
- Els idles (el del llop sobretot) i totes les animacions es movien a cops: LSLib exporta els punts de control de les B-splines de Granny (grau 2, un cada ~0,33 s) com si fossin claus, i l'app els unia amb rectes. La velocitat saltava a cada clau (canell del llop: 140 °/s de salt entre fotogrames; ara 4, com la corba real), l'amplitud era un 20–30 % més gran i hi havia un cop a cada inici de cicle
- Pipeline: eina `gr2info` (C#, LSLib) que llegeix de cada GR2 la durada i les corbes; `build_anims.mjs` refà la corba de cada canal amb `grannyCurve.mjs` i la mostreja a 60 Hz (tots els clips, no només els bucles)
- Els bucles duren el que diu BG3 a tots els rigs (abans, sense `periodes`, el llop feia 2,84 s en lloc de 2,67 i es quedava quiet els darrers 0,17 s; l'ós i l'ós-mussol, +12 %)
- Refetes les llibreries dels 29 rigs; el catàleg porta `corbes: 'mostres'` i `periodes` a tots. L'app avisa a la consola si una llibreria és d'abans

### v6.57 — App 3D: tria de clips i catàleg més segurs
- `auto_rig.py`: primer els clips propis de la criatura i només després els d'altres esquelets de la cascada del joc. Abans l'elf moria amb el clip del zombi. Els prefixos ja no distingeixen majúscules (os mussol, llim), els atacs fets amb habilitats compten (drac), els gestos personalitzats no entren al combat, i un slot que la proposta deixa buit conserva el que ja tenia
- `pipeline.py catalog` posa per defecte tots els models construïts i avisa dels que tenen errors. Abans en treia 41 de 59 perquè estaven a «fet»
- `build_weapons.py`: noms d'arma sense «wpn_» repetit

### v6.56 — App 3D: plomes i pelatge de l'ós-mussol com al joc
- Les plomes agafen el color del cos al punt on neixen, com fa el joc: les dels flancs de l'ós-mussol (les «ales») surten marró fosc i les del pit, clares (abans totes beix clar, el to mitjà del cos)
- El pelatge fa servir la màscara de fils del shader encara que el material no la declari: s'acaben les targetes opaques amb taques blanquinoses als flancs de l'ós-mussol
- La cobertura dels fils es calcula com el joc (arrel sòlida, punta esvaïda): llop, ós i minotaure surten més peluts; el ratpenat, menys dens
- Per aplicar-ho cal tornar a construir els models amb pelatge o plomes (`pipeline.py model`)

### v6.55 — App 3D: les armes del joc a la mà
- Si el catàleg porta armes del joc (`armes`, `armesModel`, de `build_weapons.py`), l'app les fa servir en lloc de les de geometria: el GLB es penja tal qual de l'os d'`EquipmentTypes` (`Dummy_R_Hand`…), perquè ja té l'origen al puny
- Cada criatura ataca amb la seva arma del joc (p. ex. la cimitarra del goblin) quan el DM no en diu cap, o quan en diu una del mateix tipus
- Si l'esquelet no té aquell os o l'arma no carrega, es torna a l'arma de geometria (i la consola ho diu)
- Pàgina de proves: `&arma=propia` ensenya l'arma de l'equip de la criatura

### v6.54 — App 3D: clips triats com el joc i armes de l'equip
- `auto_rig.py` tria cada animació entre les que el joc assigna a la criatura (la cascada d'AnimationSets del seu visual), sense plans de cinemàtica ni d'escenes. Així no torna a passar la «mort» del drac que era una escena del tutorial
- Nou `build_weapons.py`: exporta l'arma de l'equip de cada criatura (p. ex. la cimitarra del goblin) i una arma del joc per a cada tipus de l'app, amb l'os de la mà que diu el joc. El catàleg les dona com a `armes` i `armesModel`

### v6.53 — App 3D: verificació dels models afinada amb les dades reals
- Primera passada al PC del DM (58 models): s'han corregit les falses alarmes. L'alçada es compara amb la de tot el personatge, les mans es busquen pels dits (els punys d'una túnica no compten) i l'estirament només és error quan una peça s'esquinça
- Un pla que treu el cos nu (la causa de les mans i els braços que falten als personatges) i una llibreria d'animacions que no existeix ara són errors
- La guia del motor afegeix com tria el joc els clips de cada criatura (AnimationWaterfall) i d'on surten les armes de l'equip

### v6.52 — App 3D: Sildar nou, sense peus que travessen ni falda estranya
- Sildar Flocdeneu té model propi (`npc_sildar`): home gran amb cabells grisos pentinats enrere i lligats i barba curta, gambesó acolxat de color cru i tabard partit en vermell i groc (abans era el cavaller de plaques genèric)
- Els peus i el cos ja no travessen l'armadura: com fa BG3, cada peça d'equip amaga les zones del cos nu que tapa (`VertexColorMaskSlots`, pel color de vèrtex del cos). Serveix per a tots els humanoides
- Les puntes de les faldilles ja no surten amb textures estranyes: no es pinta la malla de simulació de roba, que el joc no mostra i quedava per sota de la de debò
- Colors per peça al muntatge (`tints_peca`) i la verificació automàtica coneix les malles de simulació i el cos tapat sencer

### v6.50 — App 3D: personatges i enemics a la mateixa escala
- Els models surten a la mida real de BG3 (un humà ~1,95 m amb els cabells, un goblin ~1,5, un nan ~1,55). Abans l'escala sortia del radi del token en px: els jugadors (radi 22) quedaven a ×0,70 i els enemics de plantilla (radi 35) a ×1,11, i el grup semblava un 37 % més petit que els bandits
- Només s'escala si la mida de 5e del token (la del bloc d'estadístiques o la que hi posa el DM) és d'una altra categoria que la del model (un drac Huge com a drac jove Large: ×2/3)
- Comprovació automàtica `tools/divas3d/check_proportions.mjs`: mesura tots els models a three.js, avisa si un humanoide surt de la seva franja d'alçada, fa les captures abans/després i dona l'alçada real al catàleg
- Pàgina de proves: filera de proporcions `/dev/models3d?lineup=…`

### v6.49 — App 3D: el zombi és un zombi
- El zombi (i el zombi de cendra i els zombis d'Oryx) ja no és el gul: fa servir el zombi humà de BG3, amb les seves animacions (caminar arrossegat, cop, embestida, crit, vòmit…)
- Causa: el banc de recursos del pipeline no llegia els CharacterVisual de `Content/[PAK]_CharacterVisuals` (fora d'`Assets`), on hi ha la majoria de criatures; ara sí (de 2.209 a 6.477)

### v6.48 — App 3D: la verificació llegeix els models optimitzats
- `verify_model.mjs` desfà la quantització dels GLB d'`assets3d` (posicions, pesos, colors i claus d'animació): abans el drac sortia de 47 milions de metres i amb tots els pesos malament

### v6.47 — App 3D: el drac mor a terra
- El drac ja no queda flotant ni travessa el mapa quan mor: la seva «mort» era un pla de la cinemàtica del tutorial de BG3 (acabava 6,35 m a l'aire i 10 m endavant). Ara fa la mort de terra que el joc fa servir per a aquest esquelet (del drac esquelet) i es queda estirat damunt del seu token
- Cop, esquiva, derribat, aixecar-se, victòria i el rugit (abans era l'enlairament, que acabava a 45 m) també surten del conjunt d'animacions del joc
- Quan es desplaça, vola baix (el joc no té caminar per al drac)
- Els assets es reconstrueixen al PC del DM (fora del repo); docs/3d.md «Drac» amb les mesures

### v6.46 — App 3D: el pelatge del trol, com el pinta el joc
- El trol (model d'ogre) duia a l'espatlla una cinta grisa opaca: el pelatge (shader CHAR_Fur) sortia sense cap textura perquè el pipeline se saltava els paràmetres de textura amb `Enabled = false`, i el joc els mostreja igual (valor per defecte del shader)
- Pelatge CHAR_Fur llegit del shader compilat del joc (DXBC desassemblat): fils = alfa del `basecolor` (UV 0), color = `Body_color_texture` a l'UV 1 × el `Color` que imposa el CharacterVisual
- La resta de models no canvien (mateixes textures activades al llop, ós, ós-goblin, ós mussol, minotaure i ratpenat)
- Pàgina de proves: `view=back|back34` (l'esquena del model)
- Docs: `docs/3d-bg3-motor.md` §5 (paràmetres desactivats, com desassemblar un shader de BG3, pelatge CHAR_Fur i pendents del pelatge IDmsk)

### v6.45 — App 3D: arma a la mà i màgia visible als atacs
- Els models ataquen amb l'arma de l'atac triat al menú (espasa, cimitarra, daga, destral, maça, martell, llança, alabarda, bastó, garrot, arc, ballesta, fona…): surt a la mà i segueix l'animació; es queda desenfundada mentre dura el combat. Mossegades, urpes i cops de puny no porten res
- El puny es troba per l'esquelet (base de l'índex i del dit petit), sense dependre dels noms dels ossos
- Fletxes, virots, pedres i armes llançades volen fins a la víctima, i el cop arriba quan hi toquen
- Màgies en 3D: llum a la mà mentre es llança i, segons la màgia, projectil (bola de foc, projectil màgic ×3), raig (gebre, llamp, necròtic), toc (curar, electritzant), alè (foc, gel, verí, àcid; mans ardents) o aura (escut, armadura de mag, beneir)
- Les armes encara són fetes amb geometria, no les del joc (vegeu docs/3d.md)
- Pàgina de proves: `&arma=<tipus>` i `&magia=<tipus>` a /dev/models3d

### v6.44 — App 3D: verificació automàtica dels models
- Nova eina `tools/divas3d/verify/`: comprova cada model amb números en lloc de mirar captures (malles del joc que s'han perdut, mans/braços/peus sense malla, alçada contra la del joc, textures, cos visible sota l'armadura, pesos, roba que s'estira en animar, models que travessen el terra o acaben flotant en morir, bucles)
- Un model ja no es pot marcar com a verificat si la verificació automàtica hi troba errors
- Nova guia `docs/3d-bg3-motor.md`: com munta BG3 els personatges (màscares del cos, malles, roba amb simulació, materials, animacions, mida), amb les fonts

### v6.43 — App 3D: bucles d'animació nets
- Els idles (i tots els bucles: caminar, córrer, esprint, estirat, atordit) ja no fan un petit cop a cada volta: es fa servir la durada del clip del joc i el tram de l'última posa a la primera que l'exportació perdia
- Els clips que no tanquen del tot (el caminar del llop, 15°) es corregeixen repartint la diferència al llarg del cicle
- Funciona amb els models que ja hi ha (es tanquen en carregar) i les llibreries noves surten tancades del pipeline
- Comprovació automàtica de la costura de cada bucle (`tools/divas3d/check_loops.mjs`, també dins de `build_rig.py`) i tests

### v6.42 — App 3D: cares suaus
- Les cares i les orelles es subdivideixen en alta qualitat: el perfil (mandíbula, nas, galtes) ja no es veu poligonal

### v6.41 — App 3D: personatges i bestiari amb models
- Els 5 personatges dels jugadors tenen model 3D propi (raça, cabells, barba i l'armadura de la seva fitxa); es troben pel primer nom
- La majoria de criatures del bestiari tenen model; les que el joc no té fan servir la més semblant o es queden amb el token 2D
- Cares refetes: pell amb porus, celles i llavis, ulls amb iris i pupil·la, i normals correctes (abans sortien tacades i a facetes)
- Cabells i barbes: color propi, de la raça del personatge i ben col·locats; vores suaus

### v6.40 — App 3D: controls de càmera com Autodesk Maya
- Alt + botó esquerre orbita, Alt + botó del mig desplaça, Alt + botó dret fa dolly
- F enquadra la selecció (sense selecció, tots els tokens), amb una transició curta
- La inclinació arriba de 20° fins a la vista cenital (abans 35°–70°)
- Alt sol ja no activa el menú del navegador en 3D

### v6.39 — App 3D: arrossegar i cops seguits sense salts
- Arrossegar un token en 3D segueix el terra sota el cursor: el model ja no va a salts (esprint i parada a cada salt) ni salta en començar
- Treure vida clic a clic ja no encadena un atac i un cop per clic: els cops seguits es fusionen en un, i la mort arriba al primer impacte
- Curacions seguides: un sol gest

### v6.38 — App 3D: textures dels models corregides
- El llop és el gris genèric del joc (abans el blanc de Shar) i el pelatge pren el color del cos (abans sortia molt més clar)
- Colors de pelatge i pell per màscara de pesos, amb els colors del visual del joc
- Pell dels goblins verd sàlvia, amb més detall (abans verd llimona)
- Reflexos suaus d'entorn als models: el metall ja no queda negre

### v6.37 — App 3D: tots els esdeveniments animats
- Atacs a distància (arc, o cos a cos lluny), conjurs (curts i llargs), gest d'inici de torn, empentes, cinemàtica de boss (provocació), diàleg i victòria
- Qui ataca és qui ha fet el cop al menú d'atacs o de màgies, no només el token del torn
- La mort arriba quan impacta el cop, no abans; un atac interromp el gest de torn

### v6.36 — App 3D: capes, boira i tall de sostre als escenaris
- Les zones, traços, regla, màgies i la foscor es pinten damunt del terra de l'escenari 3D (també sobre la tarima i els graons)
- Boira correcta per als jugadors: les parets, columnes i torxes d'una sala fosca queden negres, igual que el seu terra
- Tall de sostre a 2,6 m (o el de l'escenari); tecla H per treure'l i tornar-lo a posar, també a les pantalles de jugador
- Les llums de Preparar il·luminen l'escenari en 3D (les 8 més properes)

### v6.35 — App 3D: escenaris 3D
- Nou: menú Partida → «Obrir escenari 3D». La imatge cenital de l'escenari entra com a mapa 2D amb la graella calibrada i les parets, portes, llums i sales ja preparades; a Jugar es veu l'escenari 3D (parets, columnes, torxes enceses)
- Els tokens s'alcen a l'alçada del terra (una tarima, un graó) i el clic troba el terra de l'escenari
- L'escenari viatja a les pantalles de jugador i es desa amb la partida
- Eines (`tools/divas3d/maps`): importador d'escenaris (GLB, glTF, FBX, OBJ, DAE, BLEND) i masmorra de prova amb textures CC0 de Poly Haven

### v6.34 — App 3D: goblin (humanoide de peces amb tints)
- Els goblins del bestiari (Goblin, Goblin Bocapeñasco, Yegg, Gota i el goblin d'Oryx) surten com a model 3D: cos, cap i armadura de BG3 amb la pell verda oliva i l'armadura tenyida amb els colors del joc
- Arreglat: un drap blanc que no hi havia de ser (malla interna de la simulació de roba)
- Les velocitats de caminar i córrer del goblin eren massa baixes (els seus clips porten més d'un pas): ara no rellisca ni es queda enrere
- Eines (`tools/divas3d`): tints de pell i de màscara de roba, `--creature` al banc de proves

### v6.33 — App 3D: animacions fluides
- Les animacions ja no van a salts: els clips es reprodueixen interpolats (abans saltaven de clau en clau; l'idle del llop canviava 7,5 cops per segon)
- DM + pantalla de la TV alhora a 60 fps (abans 47): la capa 2D del 3D es pujava a la GPU pel camí lent; amb mapes grans, de 8 a 60 fps
- Els models arrenquen, corren i s'aturen amb acceleració i frenada curtes, sense lliscar els peus; corren amb esprint si el token va de pressa, sense saltar entre caminar i córrer
- Amb els models quiets el 3D continua a 60 fps (abans baixava a ~30 i la respiració es veia a salts)
- El nom i la vida segueixen el model; el DM recol·locant un token fa que el model hi aparegui (no hi corre)
- Banc de proves de fluïdesa a `tools/divas3d/` (`bench3d.mjs`, `summ.mjs`, `bench_plot.py`, `anim_stats.mjs`); mesures a `docs/3d.md`

### v6.32 — App 3D (primera fase): models animats sobre el mapa
- Nova app «3D» al menú ☰ (Clàssica · Píxel · 3D). Els tokens són models 3D animats amb una càmera inclinada; tota la resta de l'app és la de sempre. Només funciona al PC del DM amb la carpeta d'assets 3D (`DIVAS_ASSETS_DIR` a `.env.local`); sense, avisa i torna a Clàssica
- Els models caminen quan es mouen, ataquen quan baixa la vida d'un altre durant el seu torn, encaixen el cop i cauen a 0 PV. També derribat, atordit, invisible i reviscut
- Càmera: Q · E giren, botó central gira i inclina, T vista cenital; els jugadors la segueixen (`cam3d` dins del `STATE`)
- Les pantalles de jugador també mostren el 3D (la pantalla de figures es queda en 2D)
- Arreglat: el terra 3D sortia negre en recuperar una partida
- Assets fora del repo; servidor d'assets `/api/a3d/…`; pipeline i preflight a `tools/divas3d/`; documentació a `docs/3d.md`
- Cap canvi a la API

### v6.31 — Música: pausa i cançó següent sense error
- En pausar o passar de cançó sortia «Unexpected token… is not valid JSON»: Spotify hi contesta amb un text que no és JSON. Ara no es tracta com un error

### v6.30 — Música amb Spotify: combat, localització i moments
- Botó «Música» a la barra de dalt: connectes el teu Spotify (cal Premium) i el visor fa d'altaveu a l'ordinador. Al mòbil controla l'aparell on tinguis Spotify obert
- La música canvia sola: en començar el combat baixa, entra la de combat i torna a pujar; en acabar, torna a la del lloc pel punt on anava
- Fora de combat sona la de la sala on és el grup (clic dret a la sala → «Música de la sala»), si no la del mapa, i si no la de per defecte. Canviar de sala espera un moment que el grup s'hi quedi
- Moments: botons (Tensió, Divertit, Èpic, Misteri, Trist, Calma; editables) que hi salten a l'instant, i «Tornar» recupera la música d'abans
- La música es tria cercant o enganxant un enllaç de Spotify. Pausa, següent, volum i què sona (i per què) al mateix menú
- Cap canvi a la API ni a la pantalla de jugador

### v6.29 — Fora el terreny fantasma de dalt de les parets
- Mapes de caselles: a la vora de l'edifici, on un mur de dues files toca el buit, sortia mitja casella de terreny (marró al castell de la Fumarola) damunt de la paret i no es podia esborrar. Era el terra pintat sota la paret, que es veia per la meitat buida de la peça de «vora de dalt». Ara aquesta peça només hi va amb terra a sobre; contra el buit hi va la paret sencera, com les del costat
- En carregar una partida el mapa es torna a cuinar amb les peces d'ara, perquè l'arreglo surti també a les partides desades abans

### v6.28 — Menú del token més còmode: fora «Moure a la força», camps sense Enter i finestra que no salta
- El menú del clic dret d'un token ja no té «Moure a la força» (5/10/15/20 ft). El DM ja pot arrossegar qualsevol token on vulgui i no calia un botó a part
- Els conjurs que empenyen o estiren (Ona atronadora, Fuet d'espines) continuen igual: fletxes on acabarà cadascú i el moviment en aplicar-los
- Fitxa i dades del token (vida màxima, mida, velocitat, llum, visió a les fosques, XP): ja no cal prémer Enter. Les fletxes del camp (o ↑/↓) s'apliquen a cada clic i el que s'escriu a mà s'aplica sol al cap d'un instant
- Esborrar el número per escriure'n un altre continua sense deixar el token a 0; Esc torna al valor que hi havia en entrar al camp
- En desplegar «Fitxa i dades», la finestra del token ja no es torna a centrar (saltava amunt): es queda on és i creix cap avall. Només si no hi cap per sota puja el just, lliscant mentre s'obre, i en plegar-la torna on era. També la finestra que el DM ha mogut a mà
- Tots els desplegables s'obren i es pleguen amb una animació suau en lloc de fer-ho de cop: «Fitxa i dades» (també a la columna de combat), la «Fitxa 5e» de dins, «Més opcions» del menú principal, el «Més» de l'editor de mòduls i els plegables del back office. La llista de «+ Estat» apareix suau des del botó
- Cap canvi a la API

### v6.27 — Tokens al llindar d'una porta, amb la foscor de la resta
- Pantalla de jugador: un token plantat en una porta (per exemple un enemic al llindar) ja no surt amb tots els colors quan només s'hi veu amb visió a les fosques. Agafa el mateix gris i la mateixa foscor que el terra on és, i el seu nom també
- Cap canvi a la API

### v6.26 — Visió a les fosques amb detall
- Pantalla de jugador, mapa de caselles: on només s'hi veu amb visió a les fosques, el terra i les parets ja no són d'un gris pla. Es veuen en gris però amb tot el detall (juntes, esquerdes, decoració), amb una mica més de contrast i com en penombra. El gris llis venia de la capa que treia el color, que no tenia el mapa a sota
- Les portes que només es veuen amb visió a les fosques també surten en gris (abans es veien amb els seus colors)
- Cap canvi a la API

### v6.25 — L'abast d'un atac, tal com el veu el DM, també a la pantalla de jugador
- Es treu la v6.24 (tocar el token, arrossegar-lo i el torn ja no pinten l'abast a la pantalla de jugador)
- Quan el DM tria un atac d'un jugador al panell d'accions (p. ex. Javalina), la pantalla de jugador veu el mateix anell d'abast (i l'abast llarg amb guions) i el nom de l'atac damunt del token. No veu la línia cap on apunta, ni el token assenyalat ni els peus
- Els atacs dels enemics no surten a la pantalla de jugador. Cap canvi a la API

### v6.24 — Els jugadors veuen l'abast dels seus atacs
- Pantalla de jugador: tocar (o clicar) un token de jugador ensenya l'abast dels seus atacs, de la fitxa: un anell per abast amb el nom i els peus a dalt («⚔ Gran hacha · 5 ft») i, amb guions, l'abast llarg (desavantatge). S'esvaeix sol al cap de 6 s, o tornant-lo a tocar
- Arrossegant el teu token, l'abast es pinta des d'on el deixaries (sense l'abast llarg, per no tapar el groc del moviment)
- En combat, el jugador que té el torn el veu sempre, més tènue (per a la TV, on ningú toca res). Les etiquetes no queden sota el rètol del torn i, al mòbil, s'escurcen si no hi caben
- Sense fitxa, un «Cos a cos» de 5 ft. Sense graella no es pinta res. Cap canvi a la API: l'abast viatja dins del STATE (`playerReach`)

### v6.23 — Els tokens que mou el DM salten i no revelen les sales de pas
- Pantalla de jugador: quan el DM arrossega un token de jugador (un o un grup, o el desfà amb Ctrl+Z), el token ja no hi llisca en línia recta: s'esvaeix on era i apareix al destí. La visió va directa al destí, o sigui que les sales per on passaria no es destapen ni queden explorades. La sala on el deixa es destapa com sempre
- Els moviments que fan els jugadors des de la seva pantalla i les empentes no canvien: caminen i exploren el que travessen
- Cap canvi a la API

### v6.22 — Càmera del jugador acotada, torn compacte al mòbil i sales només amb clic dret
- Pantalla de jugador al mòbil: arrossegar el mapa només el desplaça com a molt una casella per banda respecte de la càmera del DM, i el desplaçament es manté quan el DM mou la càmera (ja no es perd el seguiment). No es pot allunyar més que el DM. Fora el botó «Seguir el DM»
- Mosques dels decorats: a la pantalla de jugador s'aturen quan són a la foscor o a la memòria, i ja no mantenen el bucle despert. Al DM, ara també animen el mapa encara que no hi hagi aigua ni torxes
- Mòbil i tauleta (pantalla de jugador): el rètol de torn és una píndola petita a dalt a l'esquerra (cara, nom i peus que queden). La TV no canvia
- DM: revelar o tapar una sala fosca només amb el clic dret dins la sala (al mòbil, mantenir premut). El clic esquerre i l'ull de sobre la sala s'han tret
- Cap canvi a la API

### v6.21 — La fosa de la trama acaba sola, sense salt
- Foscor per caselles: quan una sala deixa de veure's (o comença a veure's), uns quants punts de la trama (~4%) es quedaven encallats mig encesos gairebé un segon i després desapareixien de cop. Ara cada punt es fon en el seu tram: a 0 tots apagats i a 1 tots encesos, i la fosa arriba sola al final
- Cap canvi a la API

### v6.20 — La trama es fon fins al gris
- Foscor per caselles: a la vora del que es veu, la trama ja no s'acaba a mitges al límit de la casella fosca per saltar en sec al gris de la memòria (o al negre). Ara continua dins de la casella del costat fins que s'hi fon. Es notava sobretot quan el token s'aturava i acabava l'animació
- La vora només entra a caselles de la mateixa sala: per una porta no s'hi escola res
- Cap canvi a la API

### v6.19 — La cara de les parets torna a ser de la sala
- Foscor per caselles: la meitat de baix d'una paret (la cara que mira a una sala, amb el que hi ha penjat: torxes, estendards, estàtues) torna a anar amb la sala de sota. No es veu fins que s'explora la sala, i explorada es veu atenuada com la resta. La v6.16 la tractava com la paret de fora i es veia sempre
- Les animacions del mapa (flames de torxa…) que són a la foscor o a la memòria s'aturen; només es mouen les que es veuen ara
- Cap canvi a la API

### v6.18 — Foscor que es fon més suau i tokens una mica més lents
- Foscor per caselles: els punts de la trama ja no salten de fosc a clar, s'hi fonen, i una casella que s'encén ja no destapa de cop la meitat dels punts (era el salt de mig tramat a gris ple)
- La fosa de cada casella dura una mica més (uns 0,7 s)
- Els tokens es mouen un 5% més a poc a poc
- Cap canvi a la API

### v6.17 — Trama més fina i fosa més suau
- Foscor per caselles: els punts de la trama són la meitat de grans
- Cada casella s'encén i s'apaga més a poc a poc (uns 0,6 s en lloc de 0,3 s)
- Cap canvi a la API

### v6.16 — Foscor per caselles amb trama de píxels
- Pantalla de jugador amb mapa de caselles: el que es veu i el que s'ha explorat ara va per caselles, com a Age of Empires. La visió es compta des del centre de la casella on és el token, així que només canvia quan el token canvia de casella (el rastre d'explorat ja no queda ple de falques i mossegades)
- La vora de la foscor es pinta amb una trama Bayer 8×8 enganxada al mapa, a la mida del píxel de l'art, i es talla en diagonal on dues caselles es toquen per la cantonada
- Cada casella s'encén i s'apaga en uns 0,3 s; les parets surten senceres
- Es respecta el rang de cada token i la visió a les fosques (en gris)
- Molt més lleuger: al navegador de proves, la pantalla de jugador passa de 19 a 60 fotogrames per segon en repòs i de 16 a 55 movent un token
- Els mapes d'imatge i la vista del DM no canvien
- Cap canvi a la API

### v6.15 — Parets senceres i contorn de l'edifici
- Pantalla de jugador: una paret es destapa sencera (dalt i cara) en quan se'n veu un tros. Abans (des de la v5.67) només sortia el tros que el token veia i les parets quedaven a trossos
- Torna el contorn de l'edifici: les parets que donen a fora (al buit sense pintar o a la vora del mapa) es veuen sempre, i així es veu la mida de l'edifici sense veure'n les sales. S'havia perdut en deixar l'exterior sense pintar (v5.69)
- Cap canvi a la API

### v6.14 — Els botons del moll de combat no es mouen
- Al mòbil, la fila de baix del moll de combat (ronda, ordenar, historial, saltar ronda, acabar i «Següent») es queda sempre al mateix lloc: en lliscar amunt o avall només es mou la part de dalt (cua d'avatars i detall)
- L'alçada mínima també porta aquesta mateixa fila (abans era una altra, amb «Següent» en un altre lloc); a sobre hi ha qui té el torn

### v6.13 — L'abast dels atacs es veu al mòbil
- En triar un atac, l'anell d'abast surt de seguida al mapa (abans només apareixia en moure el ratolí, i amb el dit no sortia mai)
- Al mòbil, la franja «Toca l'objectiu» diu què s'apunta i fins on arriba («Javalina · 30/120 ft»; també els conjurs)

### v6.12 — Una sola targeta per resoldre atacs i conjurs
- Atacs, poders i conjurs es resolen amb la mateixa targeta: a dalt, les xifres clau en gran («toca amb 10+», «CD 13 DES · meitat», «1d6+3 perforant»); a sota, el dany, una fila per objectiu amb el resultat i els botons de sempre. Abans eren dues finestres diferents
- En un atac ja es pot triar l'estat que queda («Si toca, queda: + Estat», p. ex. Tombat): s'aplica amb el dany i surt a l'historial, sense passar pel menú del token
- La guia de tirada continua plegada; caselles i camps més grans al dit

### v6.11 — Cinemàtica com a pestanya de Mostrar
- El panell «Mostrar als jugadors» té una quarta pestanya, **Cinemàtica**: es tria el boss entre els enemics del mapa, l'estil, qui entra amb ell i la imatge, i es llança (o «Veure-la» només al DM). També a l'ordinador i al mòbil, i a Ctrl+K
- El botó «Cinemàtica» del menú d'un token obre aquesta pestanya amb el token ja triat, en lloc de la finestreta flotant d'abans

### v6.10 — Narració més gran al mòbil
- Amb el mòbil dret, el text de la Narració a pantalla completa passa de 17 a 23 px i els subtítols sobre una imatge de 13 a 19 px. Ajagut, a la TV i a la previsualització del DM es veu igual que abans

### v6.09 — Aventura i Biblioteca deixen veure el mapa al mòbil
- Aventura al mòbil: full a baix (mitja pantalla) que es llisca avall per plegar-lo (només les pestanyes) i un altre cop per tancar-lo; tocar el mapa també el plega, i tocar una pestanya el torna a obrir
- En col·locar enemics, començar un diàleg o tornar a posar un moment des de l'Aventura, el full es plega sol per veure el que ha passat al mapa
- Escena de l'Aventura més compacta al mòbil (títol i espais més petits)
- Biblioteca al mòbil: en tocar una criatura el calaix es tanca i es veu al mapa; a baix surt «Goblin · ＋1 · 📖» uns segons per afegir-ne una altra igual o tornar a la Biblioteca (amb la mateixa cerca)
- `Sheet` accepta `bottom` (deixar lloc al moll del combat)

### v6.08 — Mostrar i la fitxa del jugador ocupen menys al mòbil
- Panell Mostrar (Narració, Diàleg, Fitxa) al mòbil dret: full a baix, amb el mapa visible a dalt (abans tapava la meitat de dalt i les eines)
- Lliscar la capçalera el plega i només queden les pestanyes; un toc o lliscar enfora el torna a obrir; tocar el mapa també el plega
- Al mòbil, «Mostrar» la Narració o la Fitxa tanca el panell sol: queda «A LA TV» amb ▶ (frase següent) i ✕
- Pantalla del jugador al mòbil: tocar o lliscar la fitxa la plega en una píndola amb el nom; tocar-la la torna a obrir
### v6.07 — Menús de dalt més lleugers i barra amagable al mòbil
- Els menús ☰, Pantalles i Partida es tanquen lliscant-los cap amunt (o per la nansa de baix) i són més baixos: l'opacitat del mapa en una sola fila, «Desar ara» al costat del desat automàtic i la versió al costat d'«App»
- La barra de dalt s'amaga lliscant-la cap amunt (o amb «Més mapa» del ☰) i torna amb la pestanya de dalt, tocant-la o lliscant cap avall

### v6.06 — Moll de combat més petit i amb lliscament al mòbil
- El moll de combat té tres alçades i es canvia lliscant amunt o avall (o tocant la nansa): mínim (qui té el torn i «Següent», una sola fila), la cua amb els controls, i el detall del token
- Tocar el mapa amb el dit plega el detall: el mapa recupera la pantalla sense haver de lliscar
- Més compacte: retrats, capçalera i controls més baixos; el detall ocupa com a molt un terç de la pantalla
- Menú del token, pop-up de dany i pop-up de conjur: lliscar la capçalera avall els tanca; el menú del token ocupa menys alçada

### v6.05 — Back office més compacte al mòbil
- La barra de pestanyes de baix s'amaga en lliscar cap avall i torna en lliscar cap amunt; és més baixa i translúcida
- Enemics: capçalera en una línia i targetes més baixes (caben unes 10 a la pantalla)
- Personatges: targetes més curtes (l'XP va a la línia de les dades) i botons petits: Editar · + XP · Historial
- Formularis: al mòbil, «Bloc de 5e» i «Defenses» (enemics) i «Característiques», «Atacs», «Munició» i «Seccions» (personatges) es pleguen amb un resum; la previsualització a la graella només surt a l'ordinador

### v6.04 — Panells de construir amb el lliscament comú
- Al mòbil, els panells de Preparar (paleta, Graella, Llums, Parets, Terreny) es pleguen lliscant la nansa avall i s'obren amunt, com la resta de menús
- Tocar el mapa no plega aquests panells (s'hi pinta, s'hi posen llums i s'hi calibra la graella): així no s'amaga Pintar · Goma ni el radi de la llum; la paleta continua plegant-se sola

### v6.03 — Lliscar per amagar menús al mòbil
- Calaix lateral: lliscar-lo cap a l'esquerra el tanca i lliscar des de la vora esquerra de la pantalla l'obre
- Finestres: lliscar la capçalera avall les tanca
- Full inferior comú (`Sheet`) amb dos estats: obert (45 % de la pantalla) i plegat (només la nansa i la capçalera). Lliscar avall el plega, amunt o un toc l'obre, i tocar el mapa el plega. Es pot controlar des de fora i portar una capçalera pròpia (pestanyes)
- Gestos comuns per a qualsevol panell: `useSwipe` i `useSwipeDismiss` (`hooks/useSwipe.ts`)
- Capçaleres de finestra més baixes i files de menú a 40 px al mòbil

### v6.02 — Paleta de Construir més petita i amb lliscament al mòbil
- Paleta de Construir al mòbil: llisca la fila de dalt avall per plegar-la i amunt per obrir-la; tocar el mapa també la plega
- La cerca és una lupa a la fila de pestanyes, i «Terreny difícil» i «Paret invisible» van al final d'aquesta fila: dues files menys
- Menys alçada: la graella de peces ocupa com a molt el 24 % de la pantalla (abans el 30 %)
- Llums al mòbil: només el control del radi, sense el paràgraf (el full queda d'una fila); Graella sense títol i amb les files més juntes

### v6.01 — Pantalla del jugador adaptada al mòbil
- Al mòbil, el jugador pot **pessigar** per fer zoom i **arrossegar** el mapa amb un dit (fora dels tokens); «Seguir el DM» torna a la vista del DM. Abans, amb el mòbil dret, el mapa quedava petit entre dues franges negres. A la TV no canvia res (només amb el dit)
- Pessigar començant sobre un token ja no el mou: el segon dit converteix el gest en zoom
- Fitxa de personatge al mòbil: full a baix a tota l'amplada (dret) o més gran (ajagut); abans la lletra feia 7 px
- Diàleg en estil Píxel al mòbil dret: la caixa ja no surt tallada i les opcions de resposta es parteixen en línies
- Cinemàtiques de Píxel al mòbil dret: el doble d'ample, els noms i els menús hi caben
- Pantalla d'espera al mòbil: sense «Arrossega aquesta finestra a la TV» ni el botó de pantalla completa on no funciona (iPhone)
- Rètol de torn per sota de l'osca (app afegida a la pantalla d'inici)
- «A LA TV» del DM al telèfon: més compacte (punt vermell i ✕) i ja no tapa els botons de la dreta

### v6.00 — Combat adaptat al mòbil
- Al mòbil, el combat és un sol moll a baix, a l'abast del polze: la cua sencera com a fila d'avatars (amb la vida), el token del torn amb vida, estats («+ Estat»), atacs i conjurs, i «Següent» gran. Abans la barra només ensenyava el xip del torn i el panell d'accions tapava mig mapa per dalt
- Tocar un avatar mostra les seves accions; mantenir-lo premut obre el seu menú. Ajagut, el moll va a la dreta
- En triar un atac o un conjur, el moll es plega i queda «Toca l'objectiu al mapa · Cancel·lar»: el mapa queda lliure per apuntar
- Menú del token, pop-up de dany, pop-up de conjur i «Iniciar combat» surten com a full a baix a tota l'amplada
- Botons més grans al dit: atacs i conjurs (36 px), vida ± (36 px), xips d'estat i ▲▼ de l'ordre; «+ Estat» ja no obre el teclat sol
- Treta la barra de torns i el panell flotant d'accions antics (el mòbil fa servir les peces de la columna de l'escriptori)

### v5.99 — Eines i construcció adaptades al mòbil
- Al mòbil, els panells de Preparar (paleta de Construir, Graella, Llums) surten al full inferior, a tota l'amplada: abans la paleta tapava tot el mapa d'un iPhone dret i no s'hi podia pintar
- La paleta de Construir es plega sola en triar una peça: queda la fila Pintar · Goma · Moure · Girar i la peça triada (tocar-la la torna a obrir); peces de 44 px, pestanyes en una fila que llisca
- Parets amb el dit: botons «Acabar el traç» i «Treure l'última» (eren Esc i retrocés); terreny difícil amb «Pintar · Esborrar» (era el clic dret); i «Paleta» per tornar a Construir
- Graella: botons −/+ de 36 px al mòbil; els botons de la barra d'eines diuen el seu nom als lectors de pantalla

### v5.98 — Aventura, Narració i criatures adaptades al mòbil
- Al mòbil només hi ha un panell obert alhora: obrir Mostrar (també des de «Llegir» d'un moment) tanca l'Aventura i les accions, i a l'inrevés (abans quedaven l'un sobre l'altre)
- L'Aventura ja no queda per sota del botó «Iniciar combat»; pestanyes i ✕ més grans, i les icones d'editar, eliminar i esborrar del diari, de les escenes i dels moments es poden tocar amb el dit
- Narració al mòbil: «Mostrar» en lloc de «Mostrar als jugadors» (no es partia en dues línies), botons de 40 px, la ✕ per treure una imatge surt a la que es veu ara (no hi ha «hover») i el text de l'escenari buit ja no diu «Arrossega»
- Biblioteca al dit: botons de criatura de 40 px amb la figureta més gran, cerca de 40 px i una sola llista que fa scroll amb el calaix (abans una caixa amb scroll propi a dins); tocar-la l'afegeix (arrossegar només amb el ratolí)
- «En joc» al dit: files de 44 px, vida amb botons més grans i un botó ⋯ a cada jugador i enemic que obre el seu menú (a l'iPhone mantenir premuda una fila no l'obria i la paperera només sortia amb el ratolí a sobre)

### v5.97 — Entrada i menús adaptats al mòbil
- A un telèfon de 360–375 px el menú ☰ quedava fora de la pantalla: «Importar» passa a dins de «Partida» al mòbil i la barra hi cap
- Sense mapa, al mòbil la barra només porta el lateral, Pantalles, Partida i ☰ (sense mode ni desfer, que no feien res)
- Al ☰ del mòbil, «Cercar una ordre o criatura» és la primera fila (és la paleta de Ctrl+K, que al dit no tenia accés) i no hi surten les dreceres de teclat
- La paleta al mòbil surt a dalt, amb files grans, sense les tecles i sense quedar sota el teclat
- Els menús de la barra, amb el mòbil ajagut, ja no s'estiren de punta a punta
- Benvinguda: botons de 46 px i enllaços que es poden tocar amb el dit

### v5.96 — Base visual per al mòbil
- Al dit (mòbil, tauleta), els botons, les files de menú, les capçaleres plegables i la ✕ de les finestres arriben a la mida tàctil (36–44 px). A l'escriptori no canvia res
- Al mòbil dret, les finestres (dreceres, diàlegs…) surten com a full a baix a tota l'amplada, amb nansa i la vora de l'iPhone
- Nou full inferior comú (`Sheet`) per als panells que al mòbil han d'anar a baix; punts de tall i mides tàctils compartides (`BP`, `TOUCH`, `useMediaQuery`, `useCoarsePointer`)
- Sense finestretes de hover ni pistes de tecla al dit; camps de text a 16 px (l'iPhone ja no fa zoom en tocar-los); el DM respecta l'osca i la barra d'inici
- L'app instal·lada al mòbil ja no té la barra de color blanc

### v5.95 — Back office adaptat al mòbil
- Al mòbil, el lateral passa a una barra de pestanyes a baix (Enemics · Personatges · Vista DM · Sortir) i respecta l'osca i la barra de l'iPhone
- Enemics: una targeta per enemic (imatge, nom, PV, XP, mida i grup); tocar-la l'obre. La barra d'edició en bloc només surt quan n'hi ha de marcats
- Els formularis d'enemic i de personatge ocupen tota la pantalla, amb Desar i Cancel·lar sempre visibles a baix; les graelles de camps i els atacs es reparteixen en menys columnes
- Els camps fan 16 px al mòbil, perquè l'iPhone no faci zoom en tocar-los. A l'ordinador no canvia res

### v5.94 — Tracker de figuretes amb menys text
- Cada pas de l'assistent (Connexió, Càmera, Tauler, Figuretes, Jugar) passa d'un paràgraf a una línia curta. Els avisos per fer coses al DM només surten quan falta alguna cosa
- L'explicació de «Gravar» passa a la pista del botó

### v5.93 — «Afegir el grup» a partir de les fitxes
- El botó «Grup» (i «Afegir el grup» de Primers passos i Ctrl+K) posa un token per cada fitxa de personatge que encara no és al mapa, ja lligat a la fitxa, amb la seva vida i velocitat. Sense fitxes, el grup de sempre
- La figureta i el retrat que es trien per a un jugador es desen a la seva fitxa (`sheet.look`) i la propera partida ja surten així. Cap canvi a la API

### v5.92 — Construir, una sola eina al mapa de caselles
- Amb un mapa de caselles, la barra de Preparar queda en Selecció · **Construir** · Llums · Graella: les parets de segment («Paret invisible») i el terreny difícil són a baix de la paleta. Les tecles 5 i 8 continuen funcionant
- «Caselles» passa a dir-se «Construir» a tot arreu (barra, lateral, dreceres, Ctrl+K)

### v5.91 — Menú del token curt i inspector a la dreta
- El menú del clic dret d'un token és la meitat de llarg: vida, estats amb nom («+ Estat»), Accions, Afegir al combat, Moure a la força i Parlar. La fitxa, els camps i el bloc de 5e van plegats a «Fitxa i dades» (es recorda si el deixes obert)
- La columna de la dreta ensenya també la fitxa i els camps del token seleccionat o del que té el torn

### v5.90 — Aventura → Escenes → Moments
- El panell Història passa a dir-se **Aventura**; els mòduls hi són **Escenes** («+ Nova escena»), i el camp «Escena» del mòdul és la **Descripció**
- Els textos per llegir, els enemics i els diàlegs van junts a **Moments**, cadascun amb la seva icona i un botó ▶. Les càpsules són **Moments desats** («+ Desar aquest moment», «Reproduir»)
- Els avisos, el diari i el cercador Ctrl+K fan servir les paraules noves. Els fitxers i les dades no canvien

### v5.89 — Back office amb el llenguatge del DM
- Enemics: la mida es tria com a 5e (Petita, Mitjana, Gran…) en lloc de «Radi (R) px» i «Escala (sm)»; es desa igual que abans, la API no canvia
- Fora l'adreça de l'API, els avisos tècnics (ara una línia: «Sense connexió amb el servidor»), els emojis i les entrades «aviat» que no feien res
- Mateixa lletra, títols i botons que el DM, també a l'entrada del back office

### v5.88 — Màgies: els tipus a la vista
- L'eina Màgies ensenya els tipus al costat: Auto (el gest decideix, com abans), Trajectòria, Direccional, Zona i Àrea. Ja no cal saber que Alt+clic és Àrea o Maj és Direccional
- La barra de la dreta té sempre les tres icones (les que no toquen, apagades): Història ja no salta de lloc
- Inclou el retoc de la documentació de boira

### v5.87 — Paleta de construcció més clara
- Fila fixa a dalt de la paleta: **Pintar · Goma · Moure · Girar** (la goma ja és un botó, no només el clic dret)
- Cerca per nom a totes les peces («cofre», «torxa», «aigua»)
- De 8 pestanyes a 5: Sales (Sala · Paret · Porta), Terra i aigua, Objectes (amb el botí), Decorat i Món
- Fora el peu amb instruccions

### v5.86 — Boira: un sol menú de sala
- Es parla de **boira** en lloc de «sala fosca»: «Revelar», «Tornar a tapar», «Tapar el que s'ha explorat», «Posar boira» i «Treure la boira»
- El menú de la sala és una llista d'icona + verb, com els altres; el desplegable de Sales del lateral fa servir les mateixes files
- Fila de menú comuna (`MenuItem`) per al menú ☰, Pantalles i els menús curts del clic dret

### v5.85 — Totes les finestres iguals
- Component comú `Dialog`: mateixa capçalera (icona, títol, ✕), Esc i clic fora per tancar
- Ara el fan servir Dreceres de teclat, Experiència del combat (que no tenia ✕), Partides al servidor, la tria de figureta i retrat, i Iniciar combat

### v5.84 — Arrossegar criatures de la Biblioteca al mapa
- Les criatures de la Biblioteca (plantilles, bestiari, base de dades i Forja) es poden arrossegar al mapa i cauen on es deixen anar, a la casella lliure més propera. El clic continua afegint-les al centre
- Text d'ajuda de cada plantilla més curt

### v5.83 — Iniciar el combat en un sol pas
- El diàleg d'iniciar ja no té dos passos: una llista amb casella, nom i iniciativa a cada fila. S'escriuen els números amb Enter i, quan no en falta cap, comença
- Els amagats i derrotats surten a baix, «Fora del combat», i es poden marcar amb un clic
- ✕ per tancar a la capçalera, com la resta de finestres

### v5.82 — Afegir al combat amb el combat començat
- Menú del token, en combat: «+ Afegir al combat» (va al final de la cua, el torn no canvia) o «Treure del combat». Ja no cal acabar el combat i tornar-lo a començar quan arriben reforços
- Tests nous de la cua d'iniciativa

### v5.81 — Estats amb nom a la fila del torn
- A la columna de combat, els estats del token del torn surten com a xips amb el nom («Tombat ✕») i hi ha un botó «+ Estat» amb una llista curta i cerca (escriure «tom» i Enter). Ja no cal el clic dret ni endevinar isotips
- Els sis més usats (Tombat, Agafat, Enverinat, Espantat, Inconscient, Encisat) van a dalt

### v5.80 — Ctrl+K: cercar qualsevol ordre
- Ctrl+K (o ☰ → «Cercar ordres») obre una paleta: s'escriu el que es vol fer i Enter. Hi ha les eines, els modes, la TV (obrir, mostrar, treure), afegir el grup, la història, importar/exportar, la graella, la vista i totes les criatures del bestiari («Afegir Goblin»)
- Cerca sense accents ni majúscules, per paraules; ↑↓ per triar, Esc per tancar
- Fila nova a la finestra de dreceres

### v5.79 — El clic dret ja no esborra sense preguntar
- Amb Parets o Llums, el clic dret sobre una paret, una porta o una llum obre un menú curt (Obrir/Tancar la porta, Eliminar). Abans s'esborrava al moment
- Per esborrar de pressa: **Alt + clic dret**
- Cap canvi a la API ni a les partides desades

### v5.78 — Saber sempre què veu la TV
- Quan els jugadors veuen una Narració o una Fitxa, a dalt del mapa surt «A LA TV» amb què s'hi veu, un botó per passar a la frase o la imatge següent i «Treure». Ja no cal obrir el panell per saber-ho
- Mentre hi ha alguna cosa davant del mapa (també un diàleg), el mapa del DM porta un marc vermell
- Cap canvi a la API ni a les partides desades

### v5.77 — Primers passos: mapa, jugadors i TV
- Amb el mapa obert surt una targeta petita a baix amb els tres passos (Mapa · Jugadors · Pantalla de la TV). Cada pas es marca sol i el següent porta el seu botó («Afegir el grup», «Obrir-la»). Quan estan fets, o la tanques, no torna a sortir
- La demo ja porta el grup de jugadors
- La benvinguda diu els tres passos i una sola frase. Sense mapa, la barra d'eines no surt
- Cap canvi a la API ni a les partides desades

### v5.76 — Dreceres al dia
- La finestra de dreceres (tecla ?) ja no parla dels conjurs al clic dret (són a Accions des de la v5.42) ni del menú ⋯ (ara ☰). Ctrl+clic i Ctrl+arrossegar passen a «Combat i edició», que és on serveixen. Afegida la B
- Cap canvi a la API ni a les partides desades

### v5.75 — Menys passos a la Biblioteca, al combat i a la Història
- Un enemic nou de la Biblioteca va a la casella lliure més propera, no a sobre de l'anterior ni dels jugadors
- La guia de tirada dels pop-ups d'atac i de conjur surt plegada en una línia; un clic la desplega i se'n recorda
- Narració: l'estil (velocitat, posició, ajust…) queda plegat a «Estil» i les dreceres, a la icona ⌨ de la capçalera
- Història sense cap mòdul: un sol botó «+ Nou mòdul». El formulari té a dalt només el que cal (títol, disparador, descripció, text per llegir i enemics) i la resta a «Més». En desar un mòdul nou, queda obert
- Cap canvi a la API ni a les partides desades

### v5.74 — Construir sense sorpreses
- «Afegir porta» (menú de la sala o lateral) en un mapa de caselles posa la porta pintada de la paleta, no una porta daurada que no hi casava
- El terreny difícil entra al Desfer: cada arrossegament es desfà d'un cop
- «Esborrar tot el dibuix» es pot desfer
- Graella amb paraules clares: «Mostrar la graella», «Enganxar als quadres», «Tokens de la mida del quadre» i «Ajustar a la imatge». La finestreta del botó ja no tapa el panell
- Cap canvi a la API ni a les partides desades

### v5.73 — Noms més clars i menys textos d'ajuda
- Noms que s'entenen sense explicació: la pestanya del lateral és **En joc**, la de Mostrar és **Narració**, el diàleg amb franges és **Amb càmera**, «NPC» és **PNJ** i treure un enemic és **Eliminar**
- El botó DIVAS ara diu **Grup** i ja no duplica els jugadors que ja hi són
- El combat s'inicia amb «Iniciar combat» a tot arreu i s'acaba amb un botó que diu **Acabar** (abans era una ✕)
- Les finestretes d'ajuda llargues (21) ara són d'una línia
- Si el desat automàtic falla, surt un avís vermell sota la barra amb «Exportar la partida»
- La versió de la benvinguda és més discreta
- Cap canvi a la API ni a les partides desades

### v5.72 — La TV, més fàcil
- «Mostrar als jugadors» de l'Escena ja posa el text en marxa: abans la TV quedava en negre fins que premies «Comença»
- Nova tecla **B**: treu el que es mostra (Escena, Diàleg o Fitxa) i la TV torna al mapa
- Un sol verb per treure: **Treure** (abans Ocultar, Amagar o Acabar segons el panell)
- Menú Pantalles: primer «Obrir la pantalla de la TV»; Mode Fòsfor, figuretes i tauler de missions, plegats a «Més opcions». Textos d'ajuda més curts
- Pantalla de jugador en espera: diu «Esperant el mapa del DM», té un botó de pantalla completa (també doble clic a qualsevol moment) i el diagnòstic de connexió queda plegat
- Cap canvi a la API ni a les partides desades

### v5.71 — Sales amb forats i parets obertes
- Un forat de fins a 2 caselles entre dues parets ara tanca la sala, com una arcada sense porta: la sala surt i es pot enfosquir. Amb l'eina Parets el forat es veu amb punts. La llum i els jugadors hi passen
- Esc ja no esborra les parets que estàs dibuixant: acaba la línia i les deixa. Així es pot fer una paret oberta (per desfer, Ctrl+Z o Backspace)
- Ja no surten sales minúscules a les escletxes de les parets (menys de mitja casella), ni dibuixant ni en importar un Universal VTT
- Cap canvi a la API ni a les partides desades

### v5.70 — Un sol botó per importar
- Nou botó **Importar** a la barra de dalt: obre qualsevol fitxer que l'app accepta i el carrega on toca. També es poden deixar anar a sobre del mapa
- Accepta: imatge o vídeo (mapa), partida (.json), mapa de Tiled (.tmx), mòduls de la història i, nou, **Universal VTT** (.dd2vtt, .uvtt, .df2vtt)
- Universal VTT és el format que exporten Dungeondraft, Dungeon Alchemist, DungeonFog i companyia: el mapa arriba amb la graella, les parets, les portes i les llums ja posades, i les sales hi surten soles (fosques)
- Fora els botons d'abans: «Obrir mapa», «Carregar una partida», «Importar de Tiled», «Obrir un fitxer de partida…», la caixa d'importar del lateral i «Importar fitxer…» dels mòduls (enganxar el text d'un mòdul encara hi és)
- Cap canvi a la API ni a les partides desades

### v5.69 — El mapa sura sobre el buit
- On no hi ha res pintat, el fons ja no és negre sinó gris fosc, i el castell hi fa ombra, com si surés. Fora del mapa també és gris: ja no es veu la caixa negra
- Treu l'apagat de l'exterior pintat de la v5.68: el terreny que pintes es queda com és. Si vols l'efecte, deixa l'exterior sense pintar
- Ho veuen el DM i els jugadors. A la pantalla de jugador, la foscor de les sales ja no taca el buit
- Cap canvi a la API ni a les partides desades

### v5.68 — El castell pesa: l'exterior s'apaga
- En un mapa de caselles que és un castell, el que hi ha fora (gespa, terra, camins) es veu apagat i amb l'ombra dels murs. Dins no canvia res, i així ja no es confon l'interior amb l'exterior
- Ho veuen els jugadors i el DM en mode Jugar. A Preparar el DM veu el mapa tal qual
- Només s'aplica si el mapa és un edifici gran; un poble o un bosc amb alguna caseta queden igual
- Cap canvi a la API ni a les partides desades

### v5.67 — El revelat segueix el que el jugador veu
- Fora l'onada de la v5.66: anava lenta i descoordinada amb el moviment
- La llum d'un jugador ja no encén la sala sencera on és: només el que veu en línia recta. En travessar una porta, la sala es va descobrint al pas del token, sense salt
- Les parets ja no es destapen per caselles senceres: només el tros que el jugador veu (des de dins d'una sala, la cara i el damunt de la paret del fons; des de dalt, només el damunt)
- L'esvaïment de la foscor és més curt (abans anava endarrerit respecte del token)
- Ara els pilars i parets de dins d'una sala fan ombra
- Cap canvi a la API

### v5.66 — Entrar a una sala fosca sense salt
- Pantalla de jugador: en entrar a una sala fosca, la llum ja no s'encén tota de cop. Neix al token i s'estén cap a fora en mig segon (onada), i la sala d'on surts s'apaga igual cap a tu. Els enemics i les portes surten quan l'onada hi arriba
- Des de la porta, les parets del fons ja no surten a trossos (la part de dalt surant sobre una franja negra): quan el con de la porta en destapa una, surt sencera, dalt i cara
- Provisional: la durada és una sola constant (`WAVE_MS` a `darkrooms.ts`, 0 = com abans)
- Cap canvi a la API

### v5.65 — Mapa més net en mode Jugar
- Jugant, el DM ja no veu el cercle del radi de les llums (el solet de la llum es queda, per saber on és). A Preparar surt com sempre
- Jugant, les sales normals ja no porten el contorn de punts, l'ombrejat ni el nom. Les sales fosques sí, perquè s'hi revela amb l'ull
- Cap canvi a la pantalla dels jugadors ni a la API

### v5.64 — Codi i documentació més ordenats
- `DMView` passa de 2.462 a ~2.100 línies: el sistema per torns (començar, passar torn i ronda, moviment que arriba del jugador o de la figureta) va a `useTurnSystem`, i empènyer/estirar a `useForcedMove`. El codi és el mateix, només canvia de lloc
- `TrackerView` passa de 2.254 a ~1.850 línies: ajustos i llindars a `lib/tracker/view.ts` i les peces de la interfície a `components/tracker/TrackerParts.tsx`
- Documentació: els lots de millores acabats (A, B, C i la neteja) passen a `docs/arxiu/millores-fetes.md`; a `millores.md` només queda el que està pendent. El CHANGELOG guarda la v5 i la resta va a `docs/arxiu/changelog-v4-i-abans.md`
- Prompt preparat per a la API: escriure al bestiari (`/enemies`) només amb login (pendent d'aplicar-lo al servidor)
- Cap canvi a la API

### v5.63 — Lint net, tests i comprovació automàtica
- Gravacions del tracker: el nom de la gravació ja no pot començar per punt. Abans `id=..` feia escriure a l'arrel del projecte (es podia sobreescriure `next.config.ts` des de la LAN amb el servidor del PC)
- Lint a 0 errors (eren 339): fora tres regles del React Compiler que no encaixen amb la bossa de refs `R` (falsos positius) i arreglats els errors de debò (`prefer-const`, nom del component de les icones, apòstrof sense escapar, variables que no es feien servir)
- Tests amb Vitest (`npm test`): regles de moviment i de dany, geometria, càmera compartida, contrasenya de la web i noms de les gravacions
- GitHub comprova sol a cada push el lint, els tipus, els tests i el build (`.github/workflows/ci.yml`)
- Fora els avisos de llicència dels paquets d'art (`assets/*/INDEX.md`)
- Cap canvi a la API

### v5.62 — Contorn de l'edifici continu i cap sala on no toca
- Pantalla de jugador: dues parets del contorn de fora que es toquen en diagonal sempre queden unides per la casella de la cantonada, que ara també es veu sempre. Abans quedava a la foscor i, a la vora de la llum, mig descoberta entre dues parets que es veien senceres
- Mapa de caselles: les parets dibuixades a mà que no parteixen cap sala es treuen. Unes repetien una paret de les caselles i les altres passaven per dins del mur (al costat de la Torre Oso Lechuza i a dalt de la Sala 24), on tancaven blocs de paret. Amb una casella pintada a prop, un d'aquests blocs passava a ser una «sala» sense cap sentit, i en eliminar-la en sortia una altra. Al castell queden 34 de les 373 parets a mà, les que parteixen sales, i les sales no canvien
- Cap canvi a la API

### v5.61 — Sales fosques més fines: revelat suau, portes que s'enfosqueixen i sales que s'eliminen
- Pantalla de jugador: el que es descobreix ja no salta d'un fotograma a l'altre. Les parets, la sala on entres i la llum que passa per una porta apareixen amb un esvaïment curt (mig segon), i el que torna a la memòria s'hi apaga igual. No ensenya mai res que el fotograma d'ara no ensenyi, i mentre la càmera es mou no s'aplica
- Les portes ja no semblen il·luminades tota l'estona: una porta vista que torna a quedar a la foscor s'enfosqueix com el terra de la memòria, i també el muntant de dalt (abans surava ple de llum damunt de la paret tapada). Les portes també s'esvaeixen en sortir i en tornar a la foscor
- Mapa de caselles: ara es pot eliminar qualsevol sala. Abans, si la sala tenia parets dibuixades a mà, s'esborraven aquestes parets però les de les caselles hi tornaven a fer la mateixa sala i no desapareixia (la «Sala 99» del castell, i de fet totes). Una sala detectada nova pren el número següent al més alt («Sala 98» → «Sala 99»)
- Parets dibuixades a mà gairebé a la graella (a menys de 3 px): s'hi enganxen. Un extrem a 1847,8 en lloc de 1848 feia que la sala no s'emportés la cara de la paret de dalt i quedés mal resseguida (Sala 84 i Sala 89 del castell: es veien els arcs de la paret des de fora)
- Murs gruixuts que donen a fora: només se'n veu la capa de fora. Abans la casella del mig d'un mur de tres anava a parar a la banda que tocava per ordre de lectura i quedaven dents de mur ficades a la foscor
- Cap canvi a la API

### v5.60 — Parets per descobrir: el plànol de la masmorra ja no es veu sencer
- Pantalla de jugador amb mapa de caselles: les parets que toquen una sala fosca també queden a la foscor. Abans la sala era negra però les parets es veien sempre, i el plànol sencer quedava dibuixat
- Una paret surt quan es veu el terra que té just al davant: s'il·lumina amb la mateixa llum (casella a casella, amb la vora suau de la torxa) i després queda a la memòria, atenuada com el terra explorat. Mai no surt un tros de paret sol enmig del negre
- La llum que passa per una porta oberta deixa veure el terra de l'altra banda i la paret on arriba, no més
- La cara de la paret (la meitat de baix) continua sent de la sala de sota: des de dalt només se'n veu el cim
- Les parets que toquen terra fora de sales (un pati, un passadís sense sala) es veuen sempre. Revelar una sala fa sortir les seves parets amb ella, i «Resetejar explorat» també les oblida
- Una porta encara no vista ja no es pinta com a paret (es quedaria surant al negre): queda fosca com la paret del costat
- Només mapes de caselles: amb un mapa d'imatge no se sap on són les parets i res no canvia. El DM ho continua veient tot
- Cap canvi a la API

### v5.59 — Tracker: menys salts i menys parpelleig (anàlisi de la gravació de partida)
- Un token només es mou si algú ha tocat la seva figureta: una mà a sobre, la figureta tapada o aixecada i deixada en un altre lloc. Abans una taca del mapa del mateix color podia fer saltar el token sense que ningú toqués res
- Una figureta aixecada a la mà ja no fa tornar a sortir la rodona al lloc vell. Continua amagada fins que la figureta es torna a posar, i ja no surt i s'amaga en un sol fotograma: un amagat per moviment, no quatre
- Cada figureta fa servir la seva pròpia mida de base: una figureta de base petita ja no tarda segons a quedar-se quieta
- Per colors, una figureta ja no es pot enganxar a un tros d'una altra figureta (l'Espardeny anava a parar a la casella del Jaume)
- Avís quan el color d'una figureta també surt al mapa (p. ex. una base taronja amb terra taronja): cal posar-li un altre color
- Amb dues pantalles de figures obertes al mateix navegador, només una fa de pont amb l'iPhone: el DM ja no rep cada moviment dos cops
- Cap canvi a la API

### v5.58 — Tracker a l'iPhone: es pot baixar i gravar
- La pàgina del tracker ja es pot desplaçar a l'iPhone (abans no es movia). Al mòbil la capçalera puja en baixar i el vídeo queda fix a dalt, més petit, amb el temps de gravació i «⚑» a sobre
- Els avisos ja no ocupen la part fixa del vídeo: van a sobre dels passos
- Gravar des de Vercel (o sense el servidor del PC) ara funciona: la gravació es desa al mateix mòbil i, en aturar-la, «Enviar o desar» la passa al menú de compartir (vídeo + fitxer de dades). Al pas «Jugar» hi ha la llista de gravacions del mòbil per enviar-les o esborrar-les
- Cap canvi a la API

### v5.57 — Tracker per passos, gravació i iPhone de càmera
- La pàgina del tracker (`/tracker`) ara va per 5 passos: Connexió, Càmera, Tauler, Figuretes i Jugar. Mostra sempre el primer que falta, i el que és de detall queda plegat a «Avançat»
- «Preparar el tauler» ho fa tot d'un cop, sense figuretes: la pantalla de figures es posa negra, blanca i amb un quadrat a dues cantonades, i el tracker troba sol el monitor i quina cantonada és la de dalt (també amb la càmera girada). Després fixa l'exposició i aprèn el tauler buit. Ja no cal clicar les 4 cantonades ni girar l'orientació
- Si la graella no quadra del tot, «Ajustar les cantonades» les deixa arrossegar amb el dit, a mitja velocitat i amb lupa
- «Ja hi són»: amb cada figureta a sobre de la rodona del seu personatge, cada una passa a ser d'aquell jugador, tant amb bases de colors com amb fitxes. Diu quines no es veuen
- Nou «● Gravar»: desa al PC (`recordings/`) el vídeo de la càmera, un registre de tot el que fa el programa a cada fotograma (estat de cada figureta, taques, moviments enviats, respostes del DM, calibratge…) i imatges del que veu. «⚑ Ha fallat ara» marca el moment per trobar-lo després
- El tracker es pot fer servir des d'un iPhone que fa de càmera: `npm run dev:iphone` dona `https` (port 3443) i la pantalla de figures del PC fa de pont amb el mòbil a través del servidor. Disseny per a mòbil, càmera del darrere per defecte i pantalla sempre encesa
- La recol·locació automàtica ja no salta mentre encara no hi ha cap figureta assignada
- Cap canvi a la API (el pont i la gravació són del servidor de Next)

### v5.56 — Figuretes: el tauler segueix el grup
- El DM ja pot moure la seva càmera tant com vulgui: amb el mode tauler encès, la pantalla de figures no se'n mou i no cal recalibrar ni recapturar res. El mode tauler ara es recorda al navegador, i «Obrir la pantalla de figures» l'encén
- Nou «Seguir el grup» (Pantalles → Tauler de figuretes, encès per defecte): fora de combat, quan el grup arriba a la vora del tauler i s'atura, la pantalla de figures llisca sola, a pàgines grans i caselles senceres, deixant el grup a la banda d'on ve i espai endavant
- En començar un combat, si algú no hi cap, el tauler llisca un sol cop per encabir-los. Durant el combat no llisca mai sol
- Quan el tauler llisca, cada figureta té una fletxa cap a on ha d'anar. Fins que no hi són totes, el tracker no mou cap token
- Nou botó «Centrar al grup»
- El tracker avisa en color quan el mode tauler està apagat
- Cap canvi a la API

### v5.55 — Pantalla de figures sense rètol del torn
- La pantalla de figures (`?tauler=1`) ja no mostra el rètol del torn amb els peus: en començar un combat, la càmera del tracker el veia aparèixer i canviar i es confonia
- Les altres pantalles de jugador el continuen mostrant
- Cap canvi a la API

### v5.54 — Figuretes: rodones blanques, mida provisional i exposició
- El model de la pantalla corregeix la resposta de la càmera per brillantor: la rodona blanca d'un token ja no surt com una fitxa (en mode Mixta, cada rodona buida passava per una fitxa i les fitxes petites sortien amb l'anella blanca enganxada)
- Mode Mixta: la mida provisional (de la rodona) ja no es desa com si fos l'apresa; ara és 0,6× la rodona i les fitxes de paper n'aprenen l'aspecte
- «Exposició: Fixa» es guia pel 95 % més fosc del tauler i no per les rodones blanques: el tauler queda més clar i una fitxa fosca sobre el mapa destaca més (cal tornar a fixar-la i capturar el tauler buit)
- Provat amb papers: les tres fitxes aprenen l'aspecte i el creuament de Jaume III es reconeix; un paper blau verdós sobre terra fosc encara es perd
- Cap canvi a la API

### v5.53 — Figuretes: la rodona no s'amaga sota la seva pròpia fitxa
- Una fitxa posada sobre la rodona del seu token ja no la fa amagar: amb fitxes de paper (que deixen veure el que tenen a sota), treure-li la rodona li canviava l'aspecte, semblava que es movia i la rodona anava i venia sense parar, i la fitxa no arribava mai a «quieta»
- Provat amb la càmera: els tres papers sobre les seves rodones queden «quieta» i se n'aprèn l'aspecte en uns segons
- Cap canvi a la API

### v5.52 — Figuretes: detecció mixta (aspecte de cada fitxa)
- «Per forma» passa a dir-se «Mixta»: mentre una fitxa és quieta, el tracker n'aprèn l'aspecte (brillantor, tint, el dibuix en anells i la textura, i la mida), i quan reapareix tria de qui és combinant aspecte, distància a on era, color, la rodona del token i, en combat, el torn
- Dues o tres fitxes aixecades alhora i deixades creuades ja no s'intercanvien
- Una cosa nova que no s'assembla gens a la fitxa que falta (un got, una altra cosa) ja no se li assigna
- A cada fila, ◆ vol dir que ja se'n coneix l'aspecte i ◇ que encara l'està aprenent
- Cap canvi a la API

### v5.51 — Figuretes: detecció per forma (fitxes de paper)
- Opció nova al tracker «Detecció: Per forma»: qualsevol cosa nova de la mida d'una base és una fitxa, del color que sigui (fitxes de paper o colors apagats, que el color no distingia del mapa)
- De qui és cada fitxa: la que es posa sobre la rodona d'un token és d'aquell jugador, i després se la segueix; si se n'aixeca una i es deixa en un altre lloc, és la que falta, i en combat, la del jugador que té el torn
- El tracker rep el torn de combat del DM
- «Per color» continua igual i és l'opció per defecte
- Cap canvi a la API

### v5.50 — Figuretes: el mapa ja no passa per figureta
- «Exposició: Fixa» busca sola un temps d'exposició que no cremi la pantalla (abans la càmera la feia gairebé blanca i la fusta del mapa semblava una base groga), fixa el balanç de blancs i ho recorda en tornar a engegar la càmera
- El tracker sap quant fa una base (l'aprèn de les figuretes quietes, en clicar una base o amb «Detectar els colors»): una taca de menys de mitja base ja no pot ser una figureta, i un color enganxat a un tros de mapa salta a la base de debò
- Un tros de mapa pres per figureta ja no queda protegit per sempre: el tauler buit l'aprèn en uns 10 s
- «Detectar els colors» només mira el que és nou respecte del tauler buit, troba bases més pàl·lides, separa dues bases que es toquen, no es queda buscant un sol color si abans n'havia desactivat i dona preferència als colors que mouen un jugador
- Cap canvi a la API

### v5.49 — Prova de moviment amb figuretes
- Provat amb la càmera i el monitor reals: moure una figureta una o dues caselles mou el seu token al DM
- Corregit el text «2 tacaques més» del tracker (ara «2 taques més»)
- Documentat que, si la càmera o el monitor es mouen, cal tornar a calibrar i tornar a capturar el tauler buit
- Cap canvi a la API

### v5.48 — Figuretes amb càmera sense filtre
- El tracker ja no necessita cap polaritzador davant de la càmera (no n'hi haurà): la càmera veu el mapa sencer i el tracker el treu sol
- La pantalla de figures envia al tracker una foto petita del que mostra quan canvia; el tauler buit es refà sol amb un pan, un zoom o un altre mapa (abans calia tornar-lo a capturar, i mentrestant trossos del mapa passaven per figuretes)
- Només es busquen bases dins del monitor calibrat (abans, la taula de fusta podia passar per una base groga)
- Les figuretes noves que encara no tenen el seu color configurat ja no les «es menja» el fons al cap de mig minut
- Les taques del mapa que s'assemblen a una base però són la pantalla mateixa (aigua turquesa amb una base blava) ja no es prenen per figuretes, i les línies i vores del mapa tampoc (filtre de forma)
- Un zoom o un pan del DM ja no fa sortir «mà a sobre» a les figuretes
- Color per defecte «Rosa» (338°) en lloc de «Magenta» (322°), que no agafava les bases roses
- Cap canvi a la API

### v5.47 — Columna de combat fixa a la dreta (fusiona la barra de torns i el panell d'accions)
- A l'escriptori, el combat és en una columna fixa a la dreta, com el lateral de l'esquerra: el mapa s'encongeix en lloc de quedar tapat. Substitueix la barra de torns de baix i el panell flotant d'accions
- A dalt: ronda, «Següent» gran i botons per ordenar, historial, saltar ronda i acabar el combat
- La cua d'iniciativa en vertical, amb barra de vida i estats de cadascú; la fila del torn es desplega amb la vida, la CA, els peus i els seus atacs, poders i conjurs
- Clic a una altra fila: veure les seves accions (per a una reacció) i «Tornar-li el torn». Clic dret: menú del token
- Fora de combat: «Iniciar combat» i les accions del token seleccionat. El botó ⚔ de la dreta plega o desplega la columna
- Al mòbil no canvia res (barra de baix i panell flotant)
- Cap canvi a la API ni a les partides desades

### v5.46 — Llum i visió a les fosques, separades
- Al menú del token d'un jugador, «Llum · ft» (la que porta: torxa 40, llanterna 60, el conjur Llum 40) i «Fosc · ft» (visió a les fosques)
- La visió a les fosques deixa veure dins de les sales fosques **en gris i fosc**, sense il·luminar: els enemics que hi ha es veuen, però sense color. On arriba la llum d'una torxa, color
- Els jugadors sense valor agafen el de la raça de la seva fitxa (elf, nan… 60; drow 120; humans i mitjans, 0). Cegat, no hi veu
- Les partides desades no canvien: la «Visió» d'abans continua sent la llum
- Cap canvi a la API

### v5.45 — Invisibilitat amb efecte
- Un jugador invisible ja no desapareix de la pantalla de jugador: es veu com un rastre tènue (sense nom) i es pot continuar movent
- Quan un invisible ataca, llança un conjur o rep un cop, surt una ona on és (saben on és, però no el veuen). Al menú del token invisible, «Fer soroll» fa el mateix quan el DM vulgui
- Els pop-ups d'atac i de conjur pregunten si s'acaba la invisibilitat (marcat per defecte; desmarcat per a la Invisibilitat superior i els invisibles de natura, com el caçador invisible)
- La guia de tirada diu l'avantatge (atacant invisible, objectiu contornejat) i el desavantatge (objectiu invisible)
- Estats nous: **Contornejat** (el posa el *Foc feèric*, que ara té efecte: es veuen encara que siguin invisibles) i **Veu l'invisible** (si algú de la party el té, els invisibles es veuen com un rastre)
- El rètol de torn ja no delata un enemic invisible o amagat: surt «???»
- Cap canvi a la API ni a les partides desades

### v5.44 — Empènyer i estirar
- Menú del token → «Moure a la força» 5/10/15/20 ft: el ratolí tria cap on surt (es veu la fletxa i on acabarà) i el clic el mou. Per a l'Empenta, envestides o el que s'improvisi; no gasta peus del seu torn
- L'*Ona atronadora* empeny 10 ft qui no supera la salvació i el *Fuet d'espines* estira 10 ft (criatures Grans o més petites). Al pop-up, un xip per afectat i, mentre és obert, el mapa mostra on acabarà cadascú
- S'atura abans d'una paret, d'una porta tancada, d'un objecte sòlid del mapa de caselles o d'una altra criatura (estirant, al costat de qui estira); en vermell a la previsualització. Avís si entra a una zona màgica
- Surt disparat amb una animació ràpida, també a les pantalles de jugador; un sol pas de desfer
- Regla de la casa opcional (desactivada): estampar-se fa 1d6 contundent per cada 10 ft que no ha pogut fer, amb el pop-up de dany
- Cap canvi a la API ni a les partides desades

### v5.43 — Danys de diversos tipus i guia de què cal tirar
- Els atacs poden fer danys de més d'un tipus: la mossegada del drac verd fa perforant **i** verí, i cada part passa per les defenses de l'objectiu (abans el verí s'havia de calcular a mà)
- Els 14 atacs del bestiari que portaven el dany extra al nom («Mossegada (+2d6 verí)») ara el tenen separat. Els enemics de la BD continuen escrivint-lo al nom i l'app el separa sola (cap canvi a la API)
- Danys opcionals que el DM marca a la taula: la línia «Atac furtiu: +1d6» de la fitxa de la pícara s'afegeix a tots els seus atacs, desmarcada. Al back office de personatges, camps «Dany extra» i «Dany opcional» per atac
- Pop-up de dany: una fila per tipus, casella «Crític» i un total; s'aplica com un sol pas de desfer i l'historial ho detalla
- **Guia de tirada** a dalt dels pop-ups d'atac, conjur i poder: què has de treure al d20 per tocar («toca amb 10 o més, +5 contra CA 15»), avantatge o desavantatge, quins daus de dany tirar, el crític, i a les salvacions el número que cal treure a cada objectiu
- Els conjurs dels jugadors porten els seus daus (Bola de foc 8d6, Raig de gebre 1d8 que creix amb el nivell…) i el bonus i la CD surten de la fitxa
- Cap canvi a la API ni a les partides desades

### v5.42 — Combat més simple: diàleg d'iniciar gran i panell d'accions
- «Iniciar torns» obre un diàleg gran en dos passos: primer, qui hi entra (rajoles de tots els tokens de l'escena; jugadors i enemics visibles ja marcats, grups com una sola rajola; Enter = següent); després, l'ordre: escrius la iniciativa que ha tret cadascú, Enter i la fila va al seu lloc (▲▼ per desempatar). Quan totes tenen número, Enter comença el combat. L'app no tira cap dau
- Els jugadors ja no s'afegeixen sempre al davant: l'ordre és el del diàleg (i es pot deixar algun jugador fora)
- Panell d'accions nou a la dreta: en combat mostra sol el token que té el torn (vida, CA, peus, estats) i els seus atacs, poders i conjurs. Clic a l'atac i clic a la criatura = pop-up de dany; l'acció armada surt ressaltada i es desarma en aplicar
- Fora de combat s'obre amb el botó ⚔ de la dreta o amb «Accions» del menú d'un token
- El menú del clic dret ja no porta atacs, poders ni conjurs (és més curt) i és més ample
- Cap canvi a la API ni a les partides desades

### v5.41 — Figuretes: detecció més estable, tauler buit i orientació del calibratge
- La detecció ja no varia tant: un píxel que ja era d'una base hi continua amb llindars més fluixos (abans cada fotograma es tornava a classificar de zero i les vores de la base s'encenien i s'apagaven)
- «Capturar el tauler buit»: sense figuretes al tauler, la càmera aprèn com és el tauler buit durant un segon; després el que ja hi era (un tros de mapa del mateix color que una base, un reflex) no compta mai. S'adapta sol a poc a poc, menys on hi ha figuretes
- Calibratge: botó «Girar l'orientació» per passar per les 8 orientacions possibles fins que quadra, amb el costat de dalt marcat «DALT» al vídeo
- «Moure tokens» comença encès
- Arreglat: si el tracker s'havia quedat amb una taca equivocada molt grossa, la base de debò ja no quedava fora per sempre
- Cap canvi a la API ni a les partides desades

### v5.40 — Figuretes: colors automàtics, llum, recol·locació i ajudes a la pantalla de figures
- Tracker → «Detectar els colors de les figuretes»: amb totes les figuretes al tauler, troba els colors de les bases i n'ajusta els marges d'un sol clic, mantenint cada jugador al seu color
- «Adaptar-se a la llum» (per defecte, sí): els llindars de cada color segueixen a poc a poc com es veu la base quan la llum canvia (es veuen a la llista com «Llum: …»)
- Pantalla de figures, tot en blanc perquè la càmera no ho confongui: el rang de moviment del jugador que té el torn, «Torna-la aquí» quan el DM no permet un moviment, i una ona quan un moviment es confirma
- Recol·locació: quan el tauler canvia de lloc (o amb el botó «Recol·locar les figuretes»), no es mou cap token; la pantalla de figures diu «Posa-la aquí» a les que falten i marca les que ja hi són, i quan totes hi són s'acaba sola
- Apuntats per a més endavant (docs/millores.md): tracker en un altre PC i proves amb vídeos reals
- Cap canvi a la API ni a les partides desades

### v5.39 — Figuretes: seguiment estable i rodones grises
- El tracker ja no fa parpellejar les rodones de la pantalla de figures: si perd una figureta uns instants però no s'ha mogut, es manté quieta (abans comptava com a moviment)
- La rodona només s'amaga quan la figureta es mou de debò (s'allunya d'on era) o quan hi ha una mà a sobre (molts canvis de cop al voltant); al vídeo del tracker la mà es veu amb un cercle taronja i a la llista com «mà a sobre»
- Si hi ha diverses taques del mateix color, el tracker es queda amb la més propera a on era la figureta i de mida semblant
- Les rodones de la pantalla de figures són grises: la càmera no les pot confondre mai amb una base de color
- Opció «Amagar la rodona en moure-la» al tracker (per defecte, sí)
- Cap canvi a la API ni a les partides desades

### v5.38 — Pantalla de figures i indicador de pantalles de jugadors
- Tres pantalles: DM, jugadors i **figures** (la del monitor del tauler, «Obrir la pantalla de figures» al menú Pantalles). La de figures pinta els tokens sempre com a rodones clàssiques, encara que l'app sigui Píxel
- Quan el tracker veu que una figureta es mou, la seva rodona desapareix de la pantalla de figures fins que el DM confirma el moviment (així la càmera no la confon amb la base); la pantalla de jugadors ho reflecteix com sempre
- El tracker continua funcionant amb la seva finestra darrere de la del DM o minimitzada
- Botó Pantalles: punt amb el nombre de pantalles de jugadors obertes, verd si n'hi ha una i vermell si n'hi ha més d'una; la de figures no hi compta. Una pantalla que es tanca al mateix PC desapareix de seguida
- Cap canvi a la API ni a les partides desades

### v5.37 — Figuretes amb càmera: mode tauler i moviments pendents al DM
- Menú Pantalles → «Tauler de figuretes»: la pantalla oberta amb «Obrir la pantalla del tauler» (`/player?tauler=1`) mostra el mapa a 1 casella = 1 polzada real i ja no segueix el pan ni el zoom del DM; el DM n'escriu l'amplada en cm i la centra amb «Centrar on mires». Al mapa del DM es veu el rectangle del tauler
- Si el DM no permet el moviment d'una figureta (no és el seu torn, sense peus, paret…), el token no es mou però el DM veu una silueta i el panell «Figuretes fora de lloc» amb el motiu: «Acceptar» hi porta el token (sense gastar peus) i «Ignorar» el deixa; si el jugador torna la figureta, l'avís marxa sol
- El tracker fa servir l'enquadrament del tauler, reconeix sol la pantalla del tauler i en sap la mida de seguida
- Cap canvi obligat a la API (camps opcionals `tauler` i `src`; veure `api-spec.txt`) ni a les partides desades

### v5.36 — Figuretes amb càmera: les figuretes mouen els tokens (fase 1)
- `/tracker` es connecta amb el DM (mateix PC) i, quan una figureta queda quieta en una altra casella, mou el token del jugador assignat al seu color, encaixat a la casella com si l'hagués arrossegat
- Calibratge del tauler clicant les 4 cantonades del monitor al vídeo, i tria de la pantalla de jugador del tauler; damunt del vídeo es veuen la graella del mapa i on són els tokens, per comprovar-ho
- El DM ho valida com sempre (torn, parets, peus): si no ho permet, el tracker diu de tornar la figureta on era
- «Posar els tokens on són les figuretes» per començar; avís quan el DM fa pan o zoom i les figuretes ja no coincideixen
- «Moure tokens» comença sempre apagat. Cap canvi a la API ni a les partides desades

### v5.35 — Figuretes amb càmera: prova de detecció (fase 0)
- Pàgina nova `/tracker`: obre una càmera (p. ex. l'iPhone com a webcam del PC) i detecta les bases pintades de 5 colors, amb l'estat de cada figureta (quieta, es mou, no es veu)
- Clicar una base al vídeo n'agafa el color; cada color s'ajusta amb lliscadors (to, marge, saturació, brillantor) i es desa al navegador
- Vistes Càmera / Barrejat / Màscara per comprovar que el polaritzador fa desaparèixer el mapa del monitor; fps i temps de procés; fixar l'exposició si la càmera ho permet
- Encara no mou cap token. Cap canvi a la API ni a les partides desades

### v5.34 — Moure des del clic dret i objectes darrere de la paret
- Editor de caselles → el menú del clic dret sobre un objecte o un decorat té «Moure»: la peça queda enganxada al cursor (amb qualsevol pinzell triat) i un clic la deixa, al píxel; Maj l'enganxa a la casella, Esc o clic dret ho cancel·len
- La paret entra al sistema de capes: un objecte que toca una paret es pot enviar **darrere de la paret** amb «Envia enrere» / «Envia al fons» (i tornar-lo a treure amb «Porta endavant» / «Porta al davant»), per exemple el moble acostat al mur de baix d'una sala. Ho tria el DM peça a peça; no es calcula res de la sala
- El menú diu quan una ordre travessa la paret i si la peça ja hi és darrere
- Cap canvi a la API ni a les partides desades (camp opcional `under` dels objectes)

### v5.33 — Criatures i fulls de tessel·les de CraftPix a l'app
- 16 figuretes noves al bestiari i al selector de figureta (animals, plantes depredadores, monjos, sacerdot, ciutadans, lluitador), amb la mateixa animació d'espera, mirall, grisos i aros que les d'Oryx; en català («Senglar», «Monjo 1»…)
- Objectes → ~2.500 peces noves retallades dels fulls de tessel·les (masmorra, gremi, taller de vidre, casa, capella, granja, ponts, camins, terrenys maleït i de morts vivents), que es mouen, giren i ordenen com la resta; segon full `decor_sheets.png` (els codis de casella no canvien)
- La paleta plega els grups grans i només els dibuixa en obrir-los
- Arreglat: `packs.ts` ja no peta a TypeScript («union type too complex») amb tantes peces: es genera amb un constructor
- Cap canvi a la API ni a les partides desades

### v5.32 — 24 paquets de textures de CraftPix al repositori i a la paleta
- `assets/texture-packs/`: només els PNG dels 24 paquets (2.319 fitxers, 19 MB); fora `.psd`, `.aseprite`, `.tmx`, `.pdf`, `.url`, readmes, llicències, publicitat i PNG repetits
- Objectes → Arbres i troncs, Arbusts i plantes, Cristalls, Ruïnes, Bosc màgic, Roques i pedres, Zona rocosa, Coves, Terra maleïda i Morts vivents (820 peces) i Botí → Icones de fantasia (135): es posen, mouen, giren i ordenen per capes com la resta d'objectes
- `decor-packs.py` les afegeix al final (el full passa a 960×12960; els mapes desats no canvien). Cap canvi a la API. Els fulls de tessel·les i d'animació queden al repositori, encara sense paleta

### v5.31 — Mosques que voleten i decorat que es pot moure
- Les mosques de la femta, les cagarades, les restes de menjar, el peix podrit i el munt d'escombraries ja no són un dibuix quiet: l'art en surt net i el joc hi pinta mosques que giren i s'esmunyen al voltant de cada punt, batent les ales (DM i jugador, sota la foscor de les sales, giren amb la peça). Sense dependre del bestiari: es dibuixen amb píxels, a l'estil de l'art d'abans
- El pinzell «Moure» també mou els decorats (pestanya Decorat inclosa), **al píxel i fora de la graella** com els objectes (Maj l'enganxa a la casella): en agafar-lo es converteix en un objecte d'una peça (`raw:<peça>`) amb la mateixa rotació; un clic sense moure'l el deixa com era. Un decorat mogut es pinta per sobre dels decorats (com tots els objectes) i es pot girar i ordenar amb el menú de capes
- Cap canvi a la API ni a les partides desades (les mosques surten dels codis de casella ja desats)

### v5.30 — Runa, brutícia i el cau de goblins
- Decorat → «Runa i brutícia» (31 peces de terra, que s'apilen): runa i pedres, maons trencats, munt de terra, bassals de fang i llefiscós, taca de greix, sang seca, femta, ossos rosegats, espines, crani banyut, parracs, fustes trencades, cendres, restes de menjar, peix podrit, palla, vidres trencats, gerra bolcada, bolets, rata morta, cadenes, ferralla rovellada, petjades i un gargot de goblin
- Objectes → «Cau de goblins» (16 peces): munt de runa, munt d'escombraries, pila de cranis, munt d'ossos, tòtem de cranis, estendards esparracats, olla de brou, foguera encesa i apagada, jaç de palla, caixa esbotzada, bóta rebentada, gàbia (buida i amb ossos) i barricada d'estaques
- Mateix estil que la resta (48 px natius, tons plans, ombra d'1 px sota les restes com els ossos de l'autor). La foguera és només dibuix: no fa llum. Cap canvi a la API ni a les partides desades

### v5.29 — Objectes a l'estil Oryx: tercera versió, a la mida de píxel de l'autor
- Estudi del full de l'autor píxel a píxel: l'art és a 48 px natius amb detall d'1 px (no 24 px ampliats), les cares són d'un sol to i el detall és dibuix (cantell clar, claus, desgast a les vores, esquerdes), no degradats
- Les 103 peces es tornen a dibuixar amb aquestes regles: el píxel ja és de la mateixa mida que el de la taula, la caixa i la bóta originals, amb els mateixos colors, proporcions i ombra
- Taules, cadires, llits, prestatgeries i armari segueixen la taula de l'autor (tauler, cantell, potes i ombra entre les potes); caixes i bótes, la caixa i la bóta; cofres i munts d'or, el cofre del full d'objectes; monedes, la moneda
- Mateixos noms i mateix lloc al full: els objectes ja posats als mapes canvien de dibuix sols. Cap canvi a la API
### v5.28 — Eliminar sales del mapa de caselles ja no les trenca totes
- Eliminar una sala d'un mapa de caselles esborrava trossos de les parets generades per les caselles (que són trams llargs compartits entre sales) i tornava a detectar les sales sense el filtre del mapa de caselles: apareixien sales fantasma damunt de les altres, els blocs de paret es tornaven «sales» i les sales perdien les cares de paret
- Ara només s'esborren les parets dibuixades a mà; una sala feta només de caselles queda marcada com a eliminada al mapa (`TileMap.noRoom`) i ja no torna en pintar més caselles. Es desfà amb Ctrl+Z (sense tornar a enviar el fons) i es desa amb la partida
- Totes les re-deteccions amb mapa de caselles (afegir o esborrar una paret a mà, Backspace, moure un vèrtex) passen pel mateix camí que en pintar
- Les sales noves ja no repeteixen noms de les que hi havia després de recarregar la pàgina («Sala 50» dues vegades)
- Cap canvi a la API

### v5.27 — Objectes a l'estil Oryx refets: volum i una sola perspectiva
- Les 103 peces de la v5.26 es tornen a dibuixar (eren planes i algunes en vista frontal): ara totes es veuen de dalt i de davant, amb la cara de dalt clara i la del davant fosca, i una sola llum de dalt a l'esquerra
- Bótes, gerros, olles, urnes, sacs, copes i tamborets es modelen com a sòlids de revolució: es veu la boca o la tapa en el·lipse, l'interior fosc, i les sanefes i els cèrcols segueixen la corba
- Mobles amb veta, juntes, cantells i potes del darrere; cadires amb el respatller calat; llits amb coixí i plecs; cofres amb la tapa bombada, ferramenta i folre; munts de monedes amb ombrejat per alçada
- Mateixos noms i mateix lloc al full: els objectes ja posats als mapes es veuen amb el dibuix nou. Cap canvi a la API

### v5.26 — Objectes nous a l'estil Oryx: mobles, caixes, gerros, cofres i tresor
- 103 peces noves dibuixades expressament amb les regles de l'Oryx (píxel a 2×, la seva rampa de fusta i de pedra, l'ombra de tres franges): omplen la casella com la caixa i la taula de l'autor
- Objectes → «Mobles» (cadires, tamboret, banc, tauleta, taula rodona, taules llargues de 3 caselles nues, amb estovalles o parades, llits de 1×2, prestatgeries, armari, tron), «Caixes, bótes i sacs», «Gerros i àmfores» (4 formes × 4 colors, trencats, amb planta o flors) i «Cofres grans» (fusta, fusta fosca i ferro; tancats, oberts i amb or)
- Botí → «Monedes i tresor»: piles, monedes escampades i munts d'or, plata i coure, lingots, corona, copes, gemmes, bossa i joies
- Art propi generat amb `scripts/oryx-style-props.py` (a `assets/decor-packs/oryx-style/`); es mouen, es giren i s'ordenen com la resta. Cap canvi a la API ni a les partides desades

### v5.25 — Sales fosques: res no se'n veu fins que es descobreix
- Pantalla de jugador: un token amb el centre a la foscor d'una sala fosca s'amaga sencer (abans en sobresortia el cap de la figureta); els enemics apareixen i desapareixen amb un fos suau en entrar i sortir de la llum
- Mapa de caselles: les torxes, objectes (també els desplaçats o girats) i decorats que són majoritàriament dins d'una sala però en sobresurten, i les decoracions de la paret de dalt (estendards, gàrgoles), no es veuen fins que la zona es descobreix: s'hi repinta la paret o el terra que hi hauria sense la peça
- Portes del mapa de caselles: una porta amb les dues bandes a la foscor i que encara no s'ha vist es veu com un tros de paret; quan algú la il·lumina queda descoberta i es continua veient. «Resetejar explorat» també les torna a amagar
- Cap canvi a la API ni a les partides desades (es recalcula en carregar-les)

### v5.24 — Paquets de decorat a la paleta de Caselles
- Objectes: seccions noves «Cofres» (5 models en 3 colors, tancats i oberts), «Gerres» (3 mides en 4 colors) i «Bosc» (soca, roca, mata, falguera i dos arbres grans, en tres paletes)
- Botí: secció «Objectes petits» (31 objectes: pocions, claus, monedes, armes, calavera, torxa…); Decorat: «Gerres trencades»
- La mida del píxel és la de l'autor: les peces més petites que la casella queden al mig amb aire al voltant; els arbres ocupen 3×2 caselles amb el tronc a la casella on es clica
- Es mouen, es giren i s'ordenen per capes com la resta d'objectes; les partides d'abans no canvien

### v5.23 — Paquets nous de decorat al repositori
- Nou `assets/decor-packs/` amb quatre paquets sencers: Gentle Forest (bosc, tres paletes), Treasure Chests, Breakable Pots i Tiny Dungeon Items (32 objectes de 16 px)
- Catàleg `assets/decor-packs/INDEX.md` amb què hi ha a cada paquet, les mides i l'avís de llicències; encara no surten a la paleta de Caselles

### v5.22 — Mapa de caselles: ordre de les capes i eina Girar
- Clic dret (sense arrossegar) sobre un objecte o un decorat: menú amb Porta al davant · Porta endavant · Envia enrere · Envia al fons, Girar 90° i Esborrar (a la pantalla tàctil, mantenir premut). Clic dret arrossegant continua esborrant
- Els decorats i els objectes s'apilen a la mateixa casella (fins a 4): el nou va a sobre i l'esborrador en treu un cada vegada
- «Girar» ara és una eina: es tria i cada clic gira 90° l'objecte o el decorat de sota; la R gira el que hi ha sota el cursor. Els pinzells de la paleta ja no es giren

### v5.21 — Sales fosques: només la paret vertical, no la vista des de dalt
- De la paret de dalt d'una sala fosca, només es fa fosca la meitat de baix (la cara vertical, on hi ha els maons i el que hi penja); la meitat de dalt és la paret vista des de dalt i es veu sempre, com les parets laterals
- Les partides desades amb la v5.20 es corregeixen soles en carregar-les

### v5.20 — Sales fosques: la paret de dalt també es fa fosca
- Al mapa de caselles, la cara de paret que mira cap a una sala (amb els estendards, teranyines, mobles o decorat que hi hagi a sobre) forma part de la sala: queda fosca amb ella i s'il·lumina quan hi ha algú a dins
- Les partides desades abans s'actualitzen soles en carregar-les; parets, portes i moviment no canvien

### v5.19 — Mapa de caselles: girar el decorat i els objectes i moure objectes fora de la graella
- Tecla R (o «Girar» a la paleta): el decorat i els objectes es pinten girats de 90 en 90°; la miniatura i la previsualització sota el cursor ja surten girades
- Pinzell «Moure» (pestanyes Objectes i Botí): arrossega un objecte ja posat on vulguis, al píxel (Maj l'enganxa a la casella); clicat queda triat i la R el gira
- Les torxes mogudes o girades també mouen la llum; tot es pot desfer i es desa a la partida sense canvis a la API

### v5.18 — Fòsfor: parpelleig com a capa de CSS (GPU a zero en repòs) i figuretes més àgils en espera
- El parpelleig del mode Fòsfor és una capa negra d'opacitat animada (compositor); el shader ja no es repeteix en repòs: amb l'escena quieta no es toca la GPU
- L'animació d'espera de les figuretes va un ~30 % més ràpida (230 ms per fotograma, abans 300)

### v5.17 — Mode Fòsfor molt més àgil a les tauletes
- La conversió a la paleta es fa amb una taula de colors calculada una sola vegada (una lectura per píxel en lloc d'OKLab + 32 comparacions)
- Amb l'escena quieta ja no es repeteix la passada de paleta: només el parpelleig (a ~30 fps)
- Els vídeos de fons només es tornen a pujar a la GPU quan canvia el fotograma; el halo passa de 8 a 4 mostres
- Mesura (WebGL per programari): fotograma amb mapa repintat −31 %, escena quieta −76 %

### v5.16 — Escena (imatge + text) molt més àgil a la pantalla de jugador
- El text ja no repinta cada caràcter a cada fotograma: només s'escriu al DOM el que canvia, el desenfocament queda als últims caràcters (i s'apaga a l'iPad i quan va lent) i el seguiment del scroll no força el layout a cada frame
- Ombres de text més lleugeres i fons desenfocat de la imatge pintat una sola vegada en un llenç petit
- Mentre l'escena tapa tot el mapa, la pantalla de jugador deixa de pintar el mapa de sota
- Mesura: temps de ràster del text −70 % (subtítols) i −89 % (pantalla completa)

### v5.15 — Càmera més àgil amb llums: reprojecció, terra explorat en coordenades de mapa i qualitat adaptativa
- En moure o fer zoom a la càmera, les llums ja no es refan a cada fotograma: es reprojecta el rasteritzat anterior i, en aturar-se, es fa una passada final a resolució plena
- El terra explorat es guarda en coordenades de mapa: moure la càmera no el refà
- Qualitat adaptativa de les llums: si el dispositiu no arriba a ~33 fps mentre canvien, baixa la resolució i espaia els rasteritzats; quan va sobrat, torna a pujar
- Mesura (rasteritzador per programari): càmera sola ~31 → ~15 ms/frame; càmera + tokens ~34 → ~26 ms

### v5.14 — Llums a baixa resolució mentre es mouen, sense capa intermèdia i terra explorat dins la foscor
- La llum d'un token en moviment es rasteritza a la meitat de resolució (¼ dels píxels) i, quan s'atura, es refà una vegada a resolució plena
- Les llums esborren la foscor directament (menys blits de pantalla per frame)
- Pantalla de jugador: el terra explorat es pinta dins de la capa de foscor (un sol blit en lloc de tres)
- Mesura: ~77 → ~29 ms/frame movent tokens (rasteritzador per programari, 5 jugadors)

### v5.13 — Llums més àgils: límit de ritme, explorat més espaiat i terra explorat en memòria cau
- La llum i el seu polígon de visió es refan com a molt cada ~24 ms mentre un token es mou (el darrer fotograma sempre és exacte)
- La memòria d'explorat s'acumula com a molt cada 150 ms (i sempre acaba d'acumular-se en aturar-se)
- El terra explorat («mapa ∩ explorat») es guarda en una memòria cau i ja no es repinta el mapa sencer a cada fotograma

### v5.12 — Pantalla de jugador a l'iPad: sense selecció falsa en mantenir premut
- Mantenir premut un token (p. ex. apilats) a la pantalla de jugador ja no activa la selecció de text ni la lupa/menú d'Apple (`user-select`/`-webkit-touch-callout: none` amb pantalla tàctil, i `contextmenu` bloquejat al canvas)

### v5.11 — Ordre de tokens per alçada, token actiu fix, portes sota els tokens i noms ajustats
- **Ordre de pintat**: el token més avall al mapa tapa el de darrere (abans, el de més amunt anava per sobre); el clic segueix el mateix ordre
- **Token de l'última acció** (agressor i víctima/afectats) es queda per sobre de tots **fins que un altre en faci o en rebi una**, sense límit de 3,5 s; igual a la pantalla de jugador
- **Portes laterals**: el token que passa per una porta queda **per sobre de la porta però per sota de la paret** (la vora del tram de baix), al DM i a la pantalla de jugador igual
- **Noms**: pengen de l'aro dels peus (no de la vora de la casella) i el DM fa servir la mateixa col·locació que la pantalla de jugador; es pinten després de tots els tokens (cap figureta els tapa) i, si a sota taparien el token del costat, van **al costat dels peus** (filera de tokens). A la pantalla de jugador tampoc queden sota les portes
- **Noms i vida esvaïts sobre les figuretes**: allà on el nom o la vida d'un token passen per damunt de la figureta d'un altre, s'esvaeixen perquè se'n llegeixi la silueta (DM i jugador)
- **Barra de vida del DM** enganxada sota el nom: puja amb ell i el segueix allà on vagi (ja no la tapa el token de sota)

### v5.10 — Desfer del diari i dels morts, V només selecció, token actiu al davant
- **Ctrl+Z** recupera una anotació del diari esborrada (✕ d'una anotació o d'un combat); Ctrl+Y la torna a esborrar
- **Desfer un atac o conjur** treu també el missatge de l'historial del combat i, si havia tirat un jugador a terra, la seva anotació «cau» del diari (Ctrl+Y els torna)
- **V** és només l'eina de selecció: apaga també la selecció múltiple (àrea) i qualsevol altra eina
- **Token actiu al davant**: el que rep o fa una acció (cop, conjur, estat) es pinta uns segons per sobre dels altres, amb nom, figureta i animacions, al DM i a la pantalla de jugador (també al hit-test)

### v5.09 — Selecció només amb Ctrl, grups amb nom i un sol torn, halo que pulsa, mapes de caselles sense límit
- **Diari**: fora l'estrella i el botó «Anteriorment…» (i el seu recap); cada anotació és un requadre amb la vora i l'etiqueta del color del seu tipus, com l'historial de combat
- **Halo del torn** més visible: línia més gruixuda i dos vels que **pulsen** lentament (intensitat i mida)
- **Grups al combat**: un grup triat en iniciar els torns juga **alhora** (un sol torn per a tots els seus membres: halo, moviment, estats i recàrregues); a la barra **un grup és un sol xip** (avatar + recompte, «N / total drets» quan té el torn) i el rètol de jugador diu el nom del grup
- **Crear un grup** obre una finestreta flotant al lloc del clic per posar-li nom (Enter l'accepta); per defecte «Grup N+1» amb un comptador intern que només puja
- **Selecció**: un clic a un token substitueix la selecció; per afegir-ne, **Ctrl/⌘ + clic** (també el rectangle `A`). Surt a l'ajuda de dreceres
- **Llenç del mapa de caselles ajustat**: sempre la zona pintada + 10 caselles de marge a cada banda (una sala 5×5 → llenç 25×25), tot el contingut es desplaça amb ell i el desfer ho recorda
- **Mapa de caselles** sense el límit de 120: ara el sostre és de seguretat (300 per costat, 40.000 caselles). El botó de centrar vista centra el que hi ha pintat, no el llenç sencer
- Sense canvis a la API (`together`/`groupNames` van dins de `turn`, que el servidor reenvia tal qual)

### v5.08 — Historial de combat més llegible, fitxa dels jugadors i diari amb combats plegats
- **Historial de combat** (botó de la barra de torns): cada missatge va en un petit requadre amb una vora del color del seu tipus (atac, conjur, efecte, cura, informació); les rondes en un títol a part
- **Fitxa 5e als tokens dels jugadors de DIVAS**: el menú del token porta la mateixa «Fitxa 5e» plegable que els enemics (CA · nivell · velocitat; característiques, salvacions amb competència, atacs i trets), feta a partir de la seva fitxa de personatge
- **Logotip del mode Píxel fora de tot arreu** (l'espasa no es deia què era): barra superior, pantalla de benvinguda, selector Clàssica/Píxel del menú principal (ara només text) i avís de «Carregant els sprites…»; la icona s'ha esborrat d'`icons.tsx`
- **Diari de la sessió**: cada combat (de «Comença» a «Combat acabat») és una sola fila desplegable amb el detall, ronda per ronda; en acabar, el combat desa el seu historial al diari (també al bloc JSON del resum). Els combats d'abans es desplegaran amb el que s'havia anotat
- Sense canvis a la API

### v5.07 — Alè de foc del drac i raig necròtic, refets
- **Alè de foc** (poder de criatura, app Clàssica): la gola s'encén, un front de flames escombra el con i el raig es manté amb flames que es refreden i s'inflen a mesura que s'obre; guspires, tremolor suau de la càmera, i el terra queda socarrimat amb flametes i brases que s'apaguen sota les figures. Abans eren tres falques planes
- **Raig necròtic** (Dit de la mort, Danyar, Marcir…): un fuet negre amb la vora verda que es retorça; a l'objectiu no esclata sinó que implosiona, i les espurnes de vida viatgen de la víctima cap a qui l'ha llançat. Abans era una boleta grisa i tres anells
- A l'app Píxel no canvia res; mateixa durada fins al dany. Sense canvis a la API

### v5.06 — Rendiment: el bucle descansa quan no passa res
- **Ritme del bucle de render** (`lib/render/wake.ts`, DM i jugador): ple mentre hi ha canvis o una animació en marxa, **~30 fps** amb només animacions lentes (figuretes en espera, aigua, zones, pols del torn) i **cap repintat** amb l'escena quieta. Abans es repintava tot a 60 fps sempre. Si alguna cosa es quedés congelada, `IDLE_PACING = false` torna al comportament d'abans
- **Sostre de fotogrames**: a pantalles de 100 Hz o més es pinta un fotograma de cada dos (les animacions van per fotograma i anaven al doble de velocitat fent el doble de feina)
- **Mode Fòsfor**: el canvas del mapa només es torna a pujar a la GPU quan s'ha repintat
- **Fons reduït per als jugadors** (`lib/bg-reduce.ts`, només estil Clàssic): les imatges PNG/JPEG de més d'1,5 MB s'envien reduïdes a 4096 px de costat i en WebP; el DM i els desats segueixen amb l'original. El STRUCT porta `bgSize` (mida real del mapa)
- **Vida dels enemics**: el STATE ja no repeteix la imatge (base64) dels enemics que el jugador ja té
- **Tokens**: retrat dels enemics retallat un sol cop (sense `clip` per fotograma), amplada dels noms sense `measureText` per fotograma i punts de vida amb contorn en lloc de `shadowBlur`
- **Pantalla de jugador**: els fulls de sprites (~720 KB) només es carreguen si la partida és en estil Píxel (o arriba una fitxa, un diàleg o una cinemàtica)
- Portes del mapa de caselles: índex per id en lloc d'un `find` per porta i fotograma
- Sense canvis a la API (`bgSize` és un camp més del `STRUCT`, que el servidor reenvia tal qual)

### v5.05 — Càpsules: capturar un moment i disparar-lo des de la Història
- **Història → Mòdul → «+ Capturar el moment»**: desa el que hi ha ara en una càpsula del mòdul: els **enemics de l'escena amb la seva posició** (també els amagats) i/o l'**Escena** de «Mostrar als jugadors» (imatges, text i ajustos)
- Opcions en capturar: treure els enemics del mapa (per preparar-los sense que es vegin) i mostrar l'Escena als jugadors en disparar
- **«Disparar»** torna a posar els enemics on eren (vida sencera, numerats) i carrega l'Escena; amb l'opció, la mostra als jugadors i el text comença sol. Queda al diari
- Les càpsules es desen al navegador (IndexedDB, amb les imatges) i sobreviuen a recarregar la pàgina; es poden reanomenar i eliminar. Eliminar un mòdul n'elimina les càpsules
- Corregit: un mòdul «En joc» tornava a «Preparat» en recarregar la pàgina
- Sense canvis a la API

### v5.04 — Editor de mòduls dins l'app
- **Història → Mòduls → «+ Nou mòdul»**: formulari per crear un mòdul sense JSON ni Claude (títol, disparador, escena, textos per llegir, enemics amb suggeriments del bestiari, diàlegs en format teatre, sortides cap a altres mòduls, NPCs i notes del DM)
- **Llapis a cada mòdul** de la biblioteca per editar-lo (l'`id` i l'estat de joc es conserven, així les sortides dels altres mòduls segueixen funcionant)
- `saveModule` a `lib/modules.ts`; sense canvis a la API

### v5.03 — Habilitats de la fitxa al menú del token, amb descans
- **Habilitats a punt per usar**: `sheet.powers` (mateix format que els poders de les criatures) surt al menú del token dels jugadors com a «Habilitats». Yunquerin: **Expulsar Muertos Vivientes** (aura 30 ft, salvació SAB CD 13, espantats 1 min) i **Preservar Vida** (cura en aura 30 ft), que comparteixen l'ús de Canalizar Divinidad; Jaume: **Oleada de Acción** i **Segundo Aire**; Espardeny: **Segundo Aire**. Les armes noves ja surten a «Atacs»
- **Es gasten com l'alè d'un drac**: en fer-les servir (en confirmar l'efecte) el botó s'apaga i marca ⟳, però es pot prémer igualment. Mateixa mecànica que els poders amb recàrrega, però amb `rest` ('short' | 'long') en lloc d'un d6; `uses` fa que dos poders comparteixin l'ús. Es queden gastades fora i dins de combat fins al descans
- **Descans curt / llarg a tots els jugadors** (menú del token): el curt torna les habilitats de descans curt; el **llarg torna tota la vida** i totes les habilitats
- Corregit el text de les habilitats al menú (es veia en vertical)
- Sense canvis a la API

### v5.02 — Munició a mà i seccions només per al DM
- **Munició a mà**: al menú del token d'un jugador surt «Munició» amb − / + per pila (Maj = 5 en 5), per quan recuperen o perden fletxes a banda del tret. Es desa a la fitxa (API)
- **Seccions «Només DM»**: una secció de la fitxa amb el títol començat per «Només DM» no viatja mai a les pantalles de jugador (ni encara que es demani) i no surt al panell «Fitxa» per triar què s'ensenya. Cigarramic hi té la ranura màgica del bastó, encara no pública
- Sense canvis a la API

### v5.01 — Fitxes d'Espardeny i Cigarramic, i munició que es gasta
- **Espardeny**: 21 PV màxims, ballesta (1d8 amb Destresa, 80/320 ft), 20 fletxes i 25 fletxes de ballesta, 702 d'XP (a la còpia local; a la API, des del back office)
- **Cigarramic**: 17 PV màxims, **Bastó pelegrí** (arma especial amb una ranura màgica: bastó 1d4 o espasa 1d6, amb Destresa) i ballesta (1d8)
- **Munició que es gasta**: un atac pot gastar una pila de `sheet.ammo` (`SheetAttack.ammo`). En apuntar-lo a un objectiu en baixa una peça de la fitxa; el menú «Atacs» mostra el que queda i s'apaga a 0. Sense pila = il·limitada. Editable al back office («Munició» a cada atac i apartat «Munició»)
- Sense canvis a la API (`sheet` és opac)

### v5.00 — Versió 5
- Publicació de la **versió 5**: tot el que s'ha fet de la v5 snapshot 1 a la 19. Resum de les novetats al [README](README.md#novetats-de-la-v5)
- Combat amb regles de 5e (dany amb defenses, conjurs amb salvacions, estats i durades), bestiari de 5e complet amb poders i historial del combat, animacions de pixel art noves i l'Escena (imatges en diapositives amb subtítols) en lloc de l'Expositor i el Revelador de text
- Necessita la API amb els camps de 5e als enemics (v5 snapshots 1 i 7, veure `api-spec.txt`)

### v5 snapshot 19 — L'Escena substitueix l'Expositor i el Revelador de text
- **Fora les pestanyes «Imatge o vídeo» i «Text»** del panell «Mostrar als jugadors» (Expositor i Revelador de text), també a les pantalles de jugador: l'**Escena** en fa les dues coses. El panell queda amb Escena · Diàleg · Fitxa. El text que deixen els mòduls de la Història («llegir en veu alta», «Anteriorment…») va a la caixa de text de l'Escena
- **Configuració de l'Escena reorganitzada**: dos grups (Text · Imatge) en una graella de tres columnes iguals, amb el nom de cada ajust a sobre. Els botons fan sempre la mateixa mida: canviar a L/R (sense imatge) ja no mou res. «Buida» passa al grup Imatge
- **Carrusel centrat a la finestra**: ocupa tota l'amplada i la imatge que es veu queda al centre del panell. Sense números. El **«+»** és una diapositiva amb contorn de ratlles al final, que es mou amb el carrusel
- **Moviment de les imatges el doble de lent**
- La caixa de text s'encongeix una mica si no hi cap, en lloc de fer scroll
- Sense canvis a la API

### v5 snapshot 18 — Escena: panell compacte i alineació sense imatge
- **Tot el panell de l'Escena cap a la pantalla sense scroll** (1920×1080 a escala 125 %): configuració en files compactes, el progrés del text com una línia a sota de la previsualització i l'estat al costat dels botons
- **Text i subtítols en un sol grup** de la configuració; el d'Imatge en una sola fila
- **Subtítols sempre frase a frase**: fora l'opció «Continu»
- **Sense imatge, la posició passa a ser l'alineació** del text a pantalla completa: els botons diuen L · Centre · R (dalt = esquerra, baix = dreta). La mida S/M/L també hi compta
- **Miniatures més petites**, amb la que es veu sempre al centre del carrusel
- Sense canvis a la API

### v5 snapshot 17 — Escena: diapositives, dos blocs i configuració endreçada
- **Diverses imatges o vídeos** a l'Escena, que es passen com a diapositives (amb un fos suau als jugadors). Tots es preparen a les pantalles en mostrar l'escena, així el canvi és immediat
- **Dos blocs a la previsualització**: clic al bloc de la imatge = imatge següent; clic al bloc del text (la franja dels subtítols) = avançar el text. Una pista diu què farà cada clic
- **Carrusel de miniatures** entre la previsualització i el text: la d'ara, la següent i les que vénen; clic per anar-hi, arrossegar per canviar l'ordre, × per treure-la, «+» per afegir-ne. Tecles ↓/↑ per passar d'imatge. Opció «Bucle»
- **Configuració endreçada** en tres grups (Text · Subtítols · Imatge), plegable amb un resum d'una línia
- Sense canvis a la API

### v5 snapshot 16 — Escena: imatge o vídeo amb subtítols
- **Pestanya nova «Escena»** al panell «Mostrar als jugadors»: una imatge o un vídeo de fons i el text a sobre, com uns subtítols. Sense imatge, el text surt a pantalla completa (com el Revelador)
- **Previsualització 16:9** que és el que veuen els jugadors: la imatge omple tot l'escenari i el text hi va a sobre. S'hi pot arrossegar el fitxer, fer zoom amb la roda i moure la imatge
- Opcions compactes a dalt (velocitat, pauses, suavitat, manual) i opcions noves: posició dels subtítols (baix, centre, dalt), mida, franja fosca, **frase a frase** o text continu, encaixar/omplir la imatge, moviment de càmera i recentrar. El text s'escriu a sota de tot
- Els canvis de text, opcions o imatge mentre es mostra arriben als jugadors en directe; funciona a la tablet (també si es connecta tard)
- L'Expositor i el Revelador de text no canvien: l'Escena n'aprofita el motor. Mostrar-ne un amaga els altres
- Sense canvis a la API

### v5 snapshot 15 — Animacions d'atac i conjurs un 15 % més lentes
- Totes les animacions d'atacs, conjurs i poders de criatures van un 15 % més lentes (`FX_SLOW`), a totes les pantalles
- El dany i els estats dels conjurs en combat s'apliquen quan l'efecte arriba, amb el nou ritme
- Sense canvis a la API

### v5 snapshot 14 — Màgies d'un objectiu centrades al token
- Clicant sobre un token (també sobre el cap de la figureta o un costat), les màgies d'un sol objectiu (Flama sagrada, Curar ferides, Riure histèric, Raig de gebre…) i les d'àrea petita van al centre del token: les animacions que esclaten al terra queden a la seva base
- Raigs i cons, igual que abans, cap al centre del token. Les àrees grans (Bola de foc, Son…) continuen anant on es clica
- La previsualització en apuntar mostra el mateix punt on caurà
- Sense canvis a la API

### v5 snapshot 13 — Efectes centrats a la figureta
- **Creu de derrotat** centrada al cos de la figureta (abans, al centre de la casella, que cau a les cames)
- **Conjurs de l'app Píxel**: els efectes al cos i els segells (exclamació, estrelles, zzz…) fan servir la geometria dels tokens; els segells que suren queden damunt del cap, sense tapar-lo
- **Globus de diàleg** ancorat al cap de la figureta
- Sense canvis a la API

### v5 snapshot 12 — Icones de pixel art i estats sense bombolles
- **Paquet d'icones «UPSCALE» separat i net**: les quatre captures borroses (armes, equipament, objectes i conjurs) convertides en **1.686 icones soltes de 16×16 amb el fons transparent**, a `assets/icon-packs/` amb un catàleg i fulls numerats. En lloc d'ampliar-les més, se n'ha recuperat la resolució original (estaven ampliades ×1,9 amb suavitzat) i es pinten ampliades sense suavitzar: nítides a qualsevol mida
- **Icones noves a la interfície** en lloc dels emojis: roda de màgies, roda de zones, grimori dels jugadors, poders de les criatures, pop-up dels conjurs i l'icona de les zones del DM. Els **atacs** tenen la icona de la seva arma (espasa, arc, ballesta, daga, destral, maça, llança, bastó, mossegada, urpa…)
- **Estats sense bombolles**: fora les bombolles amb l'isotip sobre el cap dels tokens, que tapaven les animacions (marejat, enverinat…). L'estat es veu a l'anell de colors dels peus i a l'animació. El nom ja no puja sobre el cap si hi ha una animació
- Sense canvis a la API

### v5 snapshot 11 — L'animació d'atac la fa qui ataca
- **Arreglat**: l'envestida de l'atac (app Píxel) la feia sempre el token que tenia el torn. Ara la fa el token des del qual s'ha triat l'atac: si al torn de Liriandor el guerrer ataca una rata, s'hi llança el guerrer
- **Fora de combat també hi ha animació d'atac** (abans no en sortia cap perquè no hi havia torn)
- Els conjurs i els poders de les criatures fan l'impacte des del llançador (sense envestida)
- Sense canvis a la API

### v5 snapshot 10 — Animacions noves d'atacs, màgies, estats i zones (app Píxel)
- **Paquets de pixel art nous al repositori**, sencers, a `assets/fx-packs/` (foc i elements, Magic Pack 9, Magic VFX, i els SoggySocks de combat, terra, estats, llamp, natura, aigua i icones), amb un catàleg de cada textura a `assets/fx-packs/INDEX.md` per poder-ne fer servir més endavant
- **La tria que encaixa** (31 animacions) va a un sol full, `public/sprites/fx_anims.png` (69 KB), generat amb `scripts/fx-atlas.py`
- **Màgies**: la bola de foc fa un esclat gran amb esclats petits fins a la vora i deixa brases a terra; el llamp i el raig màgic són un arc elèctric que va del llançador al destí; les mans ardents i els alès són onades d'esclats que s'obren en con (foc, gel i neu, núvols de verí); l'alè d'àcid, esquitxos en línia. Impactes nous per al projectil màgic, el raig de gel (esclat i punxes de gel), l'agafada electritzant, la flama sagrada (llamp de llum del cel), curar ferides (gotes vermelles que pugen), encisar persona (cors), beneir, prestidigitació, taumatúrgia, el raig de foc, el raig necròtic, el terror, el núvol, desaparèixer (remolí), l'ona de tro, enredar (lianes) i la fletxa àcida
- **Cops**: el cop fort esquitxa sang, el que deixa a 0 aixeca pols, l'atac a distància fa un impacte propi (no un tall d'espasa) i la curació són gotes vermelles que pugen. Arreglat: el número dels cops lleus es tallava abans d'hora
- **Estats a la figureta**: Atordit (estrelles), Encisat (cors), Paralitzat (espurnes), Enverinat (núvol de verí), Retingut (lianes als peus), Inconscient (zetes) i Beneït (espurnes daurades)
- **Zones màgiques a la pantalla de jugador**: detalls de pixel art escampats per dins (flametes, cristalls de gel, bassals d'àcid, espurnes…), lluny de la vora i quiets al seu lloc. El camp de sempre no canvia
- Tot a l'app Píxel; la Clàssica no canvia. Sense canvis a la API ni a la sincronització

### v5 snapshot 9 — Poders i conjurs de les criatures, recàrrega i mides de 5e
- **Poders i conjurs al menú dels enemics i aliats**: tots els encanteris i accions especials del seu bloc (dades de 5e.tools), com el grimori de Liriandor: alès dels dracs, el Rostre horrorós i el Lament de la banshee, les mirades de les mòmies, els raigs oculars de l'espectador i el contemplador, el Xiscle i les Espores del vrock, i els encanteris del Mag malvat, Nezznar, el Sacerdot, el Druida, el Lich… amb la seva CD i el seu bonus d'atac
- **Cada poder té animació i efecte**: les màgies que ja existien i 15 animacions noves (alès de foc, fred, verí i àcid, rajos necròtics, raigs oculars, immobilitzar, terror, núvols, ones de tro, desaparèixer…). El pop-up de sempre amb els afectats, la salvació, els estats i el dany, amb «CD 14 · 12d6» a la capçalera. Els que no tenen efecte de joc (Druidisme, Passa boirosa…) només fan l'animació
- **Alès**: el con o la línia surten de la criatura amb la seva llargada; mentre apuntes es veuen les caselles que cobreixen
- **Recàrrega automàtica en combat**: un poder com l'alè de drac queda gastat en usar-lo; a l'inici del torn de la criatura es tira el d6 sol i ho diu l'historial (i un avís si es recarrega). Fora de combat no es gasta mai
- **Mides de 5e**: en col·locar una criatura gran (drac jove, trol, ós, gòlems, elementals…) surt de 2×2, les enormes de 3×3 i les gegantines de 4×4; les diminutes, més petites. Les de 2×2 s'encaixen a la graella pel vèrtex
- Sense canvis a la API

### v5 snapshot 8 — Bestiari revisat amb les dades de 5e.tools
- **Tots els blocs del bestiari de l'app tornats a generar a partir de 5e.tools** (Manual de monstres, La mina perduda de Phandelver i Volo): CA, vida, velocitat, característiques, salvacions, resistències, immunitats, immunitats a estats, **tots els atacs** amb abast i dany extra, accions especials (alès, teranyina…), trets, encanteris per nivell i reaccions
- Correccions respecte d'abans: el **Mag malvat** (bastó 1d8−1 i els seus encanteris reals: light, mage hand, shocking grasp, charm person, magic missile, hold person, misty step), **Mormesk** (VD 3, 45 PV, Drenar vida +5 3d8+3), el **Rei Grol** (CA 17, estrella del matí +5 2d8+3 i javelina), **Nezznar** (DES 13, SAV 14), el **Druida** (bastó +2 1d6; +4 1d8 amb shillelagh), el **Cuc porpra** (+14), el **Sacerdot** (30 ft), l'**Explorador** (arc llarg 150/600) i el **Foc follet** (pot quedar petrificat)
- **Sildar Flocdeneu** ara té el seu bloc de Phandelver (VD 1, 27 PV, CA 16) en lloc del de Cavaller
- Plantilles noves de Phandelver al Bestiari: **Rufià dels Mantells Vermells** i **Zombi de cendra**
- L'atac múltiple i els noms dels encanteris es mostren en anglès, com a la font
- Sense canvis a la API

### v5 snapshot 7 — Historial del combat, avisos a baix i bloc de 5e als enemics de la BD
- **Historial del combat**: botó petit a la dreta de la barra de torns amb el que ha passat, per rondes: inici i fi, cada atac (qui, a qui, amb què, el dany final i el perquè, si era fora d'abast i si cau), cada conjur amb els afectats (dany, salvació, resistències, estats) i els efectes que s'acaben. No hi surten els torns ni els ± de vida a mà
- **Avisos a baix**, just a sobre de la barra de combat (o arran de baix si no n'hi ha), i duren més (10 s). Només surten com a avís les coses del moment (Escut aplicat, un efecte que s'acaba); el dany i els estats van a l'historial
- **Enemics de la BD amb bloc de 5e**: al back office, VD, CA, velocitat, característiques i salvacions, immunitats a estats i a armes no màgiques, atacs i trets, amb «Omplir des del bestiari» per copiar el bloc d'un monstre de l'app i retocar-lo
- Al joc, els enemics de la BD fan servir el seu bloc com els del bestiari: atacs al menú, fitxa 5e, immunitats als pop-ups i salvació de l'objectiu. Els que ja són al mapa agafen els canvis del back office en recarregar
- **Canvis a la API**: bloc de 5e als enemics (`cr`, `ac`, `speedFt`, `move`, `abilities`, `saves`, `nonMagicImmunities`, `conditionImmunities`, `attacks`, `traits`). Veure `api-spec.txt`

### v5 snapshot 6 — Bestiari de 5e complet i Mans ardents fora d'abast
- **Arreglat: Mans ardents fora d'abast**. En clicar la figureta d'un token (a l'app Píxel és per sobre de la seva casella), el con apuntava massa curt i no el tocava. Ara una màgia direccional clicada sobre un token apunta al seu centre
- **Bestiari de l'app amb tots els blocs de 5e** (Manual de monstres, Phandelver, Volo): CA, característiques, salvacions, velocitat, resistències, immunitats, vulnerabilitats, immunitats a estats, atacs i trets de cada monstre. Abans només hi havia VD, vida i XP
- **El dany ho té en compte**: l'Elemental de foc és immune al foc (Mans ardents: 0), l'esquelet és vulnerable al contundent, els gòlems són immunes a les armes no màgiques, etc. També els enemics que ja eren al mapa
- **Immunitats a estats**: al pop-up d'un conjur, un estat al qual l'objectiu és immune surt ratllat i no s'aplica (l'Elemental de foc no es pot adormir)
- **Salvació de l'objectiu** al pop-up dels conjurs (enemics del bestiari i jugadors amb fitxa): «supera (+3)»
- **Atacs dels enemics** del bestiari al menú del token, amb el seu abast (urpes, mossegades, arcs…)
- **Fitxa 5e** plegable al menú del token dels enemics: el bloc sencer per consultar-lo en partida
- Sense canvis a la API (els enemics de la BD continuen tenint només defenses i abast)

### v5 snapshot 5 — Durades de 5e en combat, beneficis al token i Supr
- **Mà de mag, Llum, Prestidigitació, Taumatúrgia i Detectar màgia** ja no obren el pop-up de dany: no en fan. Només hi surten les màgies que fan dany, curen, posen estats o donen un benefici
- **Durades en combat** (regles de 5e, comptant els torns de qui l'ha llançat): Escut fins al principi del seu proper torn; Dormir, Riure horrible i Beneir 1 minut (10 rondes). En acabar-se, l'estat es treu sol i surt un avís. **Dormir s'acaba si l'adormit rep dany**. Encisar (1 hora), Greix (fins que s'aixequi) i Armadura de mag (8 hores) no caduquen dins del combat
- **Beneficis marcats al token**: Escut, Beneït i Armadura de mag són estats nous (amb icona) que es veuen a l'anell del token i al selector d'estats. En acabar el combat, Escut i Beneït es treuen
- **Supr** elimina el token seleccionat sense confirmació; **Ctrl+Z** el torna (també al seu lloc a la barra de torns)
- Sense canvis a la API

### v5 snapshot 4 — Graella subtil i només al terra, conjurs fora de combat i Escut
- **Graella més subtil**. Als mapes de caselles només es veu al **terra de les sales** (ni al buit negre ni a les parets); als mapes d'imatge o vídeo, per tot el fons
- **Al DM la graella torna a sortir només mentre mous un token** (la v5 snapshot 2 la deixava sempre encesa als mapes de caselles)
- **Pop-up del conjur també fora de combat**: es pot fer el dany sense iniciar els torns
- **Tots els conjurs que toquen un token obren el pop-up** (Mà de mag, Llum…: dany a mà si cal). Amb el dany buit, Enter només llança l'efecte
- **Fora d'abast**: el con de Mans ardents s'allarga fins on cliques, i toca el que hi ha fins allà
- **Escut** mostra el benefici («CA 12 → 17 fins al principi del seu proper torn», amb la CA de la fitxa) i en deixa un avís en aplicar-lo. També Armadura de mag (13 + DES) i Beneir (+1d4)
- Sense canvis a la API

### v5 snapshot 3 — Primer el dany, després l'animació; abasts per caselles; app Píxel per defecte
- **App Píxel per defecte**: l'app arrenca a la Píxel (també qui tenia triada la Clàssica, una vegada); a partir d'aquí es recorda el que triïs
- **Conjurs en combat: primer es decideix i després es veu**. En clicar el destí surt el pop-up i el conjur encara no es llança; en aplicar, surt l'animació i el dany i els estats arriben quan l'efecte toca. «Només l'efecte» la llança sense aplicar res; Cancel·lar/Esc no llança res
- **Sense cop cos a cos fals**: el dany d'un conjur o d'un atac a distància ja no fa que el token del torn faci l'envestida (abans, un Raig de gebre feia que Liriandor «pegués» cos a cos en aplicar-lo)
- **Abasts i àrees per caselles**: amb graella, l'abast dels atacs i els conjurs es pinta com les caselles a l'abast (com el rang de moviment) i les àrees com les caselles que cobreixen; la distància i qui queda afectat també es calculen per caselles. Sense graella, cercles com abans
- L'etiqueta de la línia d'un conjur i la del token assenyalat donen la mateixa distància
- Sense canvis a la API

### v5 snapshot 2 — Els conjurs fan dany i posen estats en combat; graella dels mapes de caselles
- **Conjurs en combat**: amb els torns actius, en llançar una màgia que toca tokens surt un pop-up al costat dels afectats. Poses el dany tirat un cop, marques qui **supera** la salvació (meitat o res, segons la màgia) i s'aplica a cadascun amb les seves resistències. **Enter** aplica, **Esc** cancel·la
- **Estats proposats**: Dormir → Inconscient, Riure horrible → Tombat i Incapacitat, Greix → Tombat, Encisar persona → Encisat. Surten marcats a qui no supera la salvació; els pots desmarcar abans d'aplicar
- Formes: Bola de foc i Dormir (àrea), Raig elèctric i Raig màgic (línia), Mans ardents (con de 15 ft), la resta a un sol objectiu. Curar ferides cura
- **Mapa de caselles**: en crear-lo o importar-lo, la graella s'encén sola amb la mida de les caselles i es veu també a la pantalla del DM (abans només hi havia l'imant, sense línies)
- La graella també surt mentre pintes terreny difícil
- Sense canvis a la API

### v5 snapshot 1 — Dany amb resistències (combat amb regles de 5e, versió no definitiva)
- **Pop-up de dany**: atacant des del menú del token, clicar l'objectiu obre un pop-up al seu costat (sense tapar-lo). Hi escrius el dany que han tret els daus i veus el **dany final** segons les defenses de l'enemic, amb el perquè («Resistent a tallant (arma no màgica): la meitat») i els PV que li quedaran. **Enter** aplica (es pot desfer), **Esc** cancel·la
- **Defenses dels enemics** al back office: abast cos a cos en peus, resistències, resistències a armes no màgiques, vulnerabilitats i immunitats (botons per tipus de dany). Immune → 0, resistent → la meitat, vulnerable → el doble; resistent i vulnerable alhora es compensen
- L'atac dels enemics al mapa fa servir el seu abast de la BD
- Les defenses no s'envien a les pantalles de jugador
- Els enemics que ja eren al mapa abans d'aquesta versió no tenen defenses: cal tornar-los a afegir de la biblioteca
- **Canvis a la API**: camps nous a `/enemies` (`reachFt`, `resistances`, `vulnerabilities`, `immunities`, `nonMagicResistances`). Veure `api-spec.txt`

---

Les versions v4.99 i anteriors són a [`docs/arxiu/changelog-v4-i-abans.md`](docs/arxiu/changelog-v4-i-abans.md).
