# Nantes 1:1 — Journal de Réalisme Visuel (AAA Open World)

## Sources & Licences Vérifiées (100% Légales, Zéro Google Street View/Earth)

### Données SIG & Orthophotos Officielles
- **IGN BD TOPO® V3** (`data.geopf.fr`) — Licence Ouverte Etalab 2.0 (usage commercial autorisé avec attribution) : bâtiments (`hauteur`, `nombre_d_etages`, `materiaux_des_murs`, `materiaux_de_la_toiture`, `altitude_minimale_toit`, `altitude_maximale_toit`, `usage_1`, `date_d_apparition`), voirie + noms de rues BAN/BD TOPO (`nom_voie_ban_gauche`, `nom_collaboratif_gauche`), hydrographie, végétation, voies ferrées / tramway.
- **IGN RGE ALTI®** (`data.geopf.fr`) — Licence Ouverte Etalab 2.0 : MNT altimétrique `57×57` (`3 249` points NGF).
- **IGN BD ORTHO®** (`data.geopf.fr/wms-r/wms?LAYERS=ORTHOIMAGERY.ORTHOPHOTOS`, `512×512` EPSG:2154 `353850,6687700..356650,6690500`) — Licence Ouverte Etalab 2.0 : utilisé offline pour échantillonner la colorimétrie réelle des toitures nantaises par secteur.
- **Nantes Métropole Open Data** (`data.nantesmetropole.fr`) — Licence Ouverte-LO (usage commercial autorisé avec attribution) :
  - `244400404_patrimoine-arbore-nantes-metropole` (`5 000` arbres avec `lib_genre`, `lib_espece`, `lib_hauteur_totale`, `diametre_estime_couronne` ; dominantes : `Platanus` 883, `Tilia` 686, `Magnolia` 349, `Quercus` 347).
  - `244400404_luminaires-eclairage-public-nantes-metropole` (`2 753` luminaires géolocalisés).
  - `244400404_ilot-fraicheur-nantes-metropole` (`26` places / îlots).

### Références Photographiques Wikimedia Commons (Stockées hors Git dans `raw_data/nantes_refs/`)
| Point de Contrôle | Fichier Commons | Auteur | Licence | Observations Clés |
|---|---|---|---|---|
| `01_place_royale` | `File:Nantes - fontaine de la Place Royale.jpg` | Eusebius | **CC BY 3.0** | Fontaine granite + statues bronze + allégorie sommitale ; façades tuffeau blond, garde-corps fer forgé individuels + balcon filant R+1, ardoises + lucarnes blanches |
| `02_graslin_pommeraye` | `File:Théâtre Graslin (retouch).jpg` | Eusebius (crop Albertus teolog) | **CC BY 3.0** | Péristyle néoclassique 8 colonnes corinthiennes sur emmarchement, péristyle ombragé, attique à statues des Muses |
| `02b_pommeraye` | `File:Statue passage Pommeraye.jpg` | Eusebius (arch. Buron & Durand-Gasselin) | **CC BY 3.0** | Verrière intérieure dorée, galeries sculptées 1843, éclairage chaud |
| `03_cours_50_otages` | `File:Flickr - IngolfBLN - Nantes - Tramway - Centre-Ville (1).jpg` | IngolfBLN | **CC BY-SA 2.0** | Large axe piéton/tramway, plateforme rail centrale, immeubles pierre blanche & béton 50s, arbres d'alignement |
| `04_bouffay` | `File:Immeuble 2 rue de la Paix - Nantes.jpg` | Selbymay | **CC BY-SA 3.0** | Souches de cheminées en brique sur toits d'ardoise, arcades commerçantes en pierre, colombages médiévaux et immeubles XVIIIe/XIXe |
| `05_cathedrale` | `File:Cathédrale Saint-Pierre de Nantes - façade.jpg` | Eusebius | **Public domain** | Triple portail gothique flamboyant (portes rouges), lancettes élancées, gâbles ajourés, clochetons et tours blanches de `63 m` |
| `06_chateau_ducs` | `File:Château des ducs de Bretagne - armoiries Louis XIV.jpg` | Eusebius | **CC BY 3.0** | Tourelles à mâchicoulis granite & tuffeau, chemin de ronde, Grand Logis Renaissance, douves en eau |
| `07_quai_fosse_feydeau` | `File:Feydeau Nantes 2.JPG` | Wikimedia Commons contributor | **CC BY-SA 3.0** | Façades XVIIIe d'armateurs en tuffeau blond et pierre patinée grisâtre, balcons fer forgé filants, haute toiture à lucarnes serrées + cheminées brique |
| `08_ile_nantes_machines` | `File:Machines de l'Île de Nantes elephant detail2.jpg` | Adam Bishop | **CC BY-SA 3.0** | Bois sculpté chaud, rivets laiton/acier, verrières métalliques des Nefs des Chantiers |
| `09_tour_bretagne` | `File:Nantes - Erdre.jpg` | Eusebius | **CC BY 3.0** | Silhouette Tour Bretagne dominant la skyline, quais maçonnés, reflets dans l'Erdre, bateaux amarrés, platanes |
| `10_jardin_plantes` | `File:P1040794 Jardin des plantes Nantes.JPG` | stefi123 | **CC BY-SA 3.0** | Pelouses denses, massifs fleuris, jet d'eau, magnolias/essences variées |

---

## Itération 0 — Captures Baseline (`nantes_shots/before/`, 48 captures `1280×800`)

### État technique initial
- `48/48` captures POV œil humain (`matin` 09:30, `soir` 18:30, `nuit` 22:30, `pluie` 18:30) générées sans erreur JS (`830 019` triangles, `123` textures).

### Écarts majeurs relevés face aux références Wikimedia Commons
1. **Absence totale d'ombres & post-processing (Priorité A)** : Aucune ombre portée du soleil (`CSM`), aucune occlusion ambiante entre bâtiments et trottoir (immeubles semblant posés sans ancrage), aucun effet de pluie réelle (sol identique sec/pluie) et cônes lumineux de lampadaires anguleux la nuit.
2. **Rues & mobilier trop uniformes / grossiers (Priorité B)** : Grilles de dalles de sol trop grandes (`~1.5 m`) masquant visuellement la hiérarchie trottoir/caniveau/route sur les places, stations Bicloo représentées par de gros blocs rouges, aucun passage piéton ni plaque de rue BD TOPO.
3. **Architecture répétitive & monuments simplistes (Priorité C)** :
   - Fenêtres à cadres noirs massifs et identiques sur tous les étages ; aucune patine, salissure sous appui, volet, lucarne ou cheminée ; bâtiments en pente parfois coupés à leur base.
   - **Cathédrale St-Pierre** : bug visuel de toiture pyramidale débordant latéralement en deux triangles noirs + façade lisse unie.
   - **Place Royale / Graslin / Passage Pommeraye / Palais de la Bourse** absents en tant que repères architecturaux dédiés ; **Château des Ducs** et **Grand Éléphant** trop géométriques/lisses.

---

## Itération 1 — Lumières CSM + GTAO + Bloom, Sol, Façades & Pluie (`nantes_shots/iter1/`, 52 captures `1280×800`)

### Améliorations vérifiées visuellement (`iter1/` vs `before/`)
- **Ombres CSM + GTAO + Bloom** : Ombres portées nettes dans tout le centre (`01_place_royale`, `03_cours_50_otages`), ancrage au sol renforcé par GTAO, étoiles nocturnes fines/circulaires et halos de lampadaires doux avec bloom modéré la nuit (`09_tour_bretagne_nuit`).
- **Pluie & Surfaces mouillées** : Reflets spéculaires réalistes sur les trottoirs/flaques et rideau de pluie dynamique (`08_ile_nantes_machines_pluie`).
- **Façades & Mobilier** : Dalles de granit nantais plus fines (`~0.4 m`), teintes de pierre différenciées (`COLOR_0` + AO), volets bois, balcons fer forgé, enseignes fictives (`BRASSERIE GRASLIN`, `LIBRAIRIE DU BOUFFAY`, etc.), fenêtres de nuit variées (tungstène, ambre, TV bleutée, rideaux) et stations Bicloo tubulaires à deux roues.

### Top 3 Écarts restants détectés à l'inspection visuelle d'Itération 1
1. **Couture verticale dans les nuages du ciel GLSL (`04_bouffay_soir`, `08_ile_nantes_machines_pluie`)** : `atan(d.z, d.x) * 2.2` créait un saut net d'azimut à `±π`. -> *Correctif* : projection UV planaire continue `(d.x, d.z) * radialScale` + `starAz` périodique.
2. **Routes/Passages piétons enfouis par le maillage MNT (`03_cours_50_otages`, `04_bouffay`, `07_quai_fosse`) + eau Loire trop claire le soir + caméra `10_olivettes` collée à un bâtiment/panneau** : Le terrain MNT à `-0.08 m` interpolé tous les 50 m dépassait ponctuellement les chaussées à `+0.14 m`, et l'eau métallique (`metalness: 0.72`) reflétait le PMREM neutre. -> *Correctif* : terrain à `-0.24 m`, eau calée à `metalness: 0.26, roughness: 0.24`, herbe des parcs texturée/allées, panneau double face, cadrage `10_olivettes_jardin` dégagé.
3. **Monuments & Vie urbaine (Étape suivante)** : Bug du toit de la Cathédrale toujours présent (`05_cathedrale`), Château et Grand Éléphant encore lisses (`06_chateau_ducs`, `08_ile_nantes`), Place Royale / Graslin / Pommeraye / Palais de la Bourse à modéliser avec détail, panneaux routiers noirs au dos (`04_bouffay_soir`) et vie sur la Loire (bateaux, Navibus, mouettes) + Chronobus/cyclistes/piétons densifiés à ajouter.

---

## Itération 2 / Final — Architecture Nantaise, Monuments & Vie Urbaine (`nantes_shots/after/`, 52 captures `1280×800`)

### Améliorations finales implémentées
- **Ciel GLSL sans couture (`js/studio/room-bedroom.js`)** : Projection nuageuse sphérique continue supprimant toute coupure azimutale au crépuscule/pluie + étoiles nocturnes circulaires.
- **Monuments fidèles & 4 nouveaux repères (`js/city/nantes-monuments.js`)** :
  - **Cathédrale Saint-Pierre** : toiture triangulaire alignée en `ExtrudeGeometry` (bug de pyramide débordante résolu), parvis maçonné, contreforts à pinacles, triple portail gothique flamboyant rouge et rosace émissive.
  - **Château des Ducs** : pierre coursive texturée (granite/tuffeau), mâchicoulis sur les 5 tours, Grand Logis à lucarnes, douves en eau contenues par un parapet en granite.
  - **Nouveaux repères** : **Fontaine de la Place Royale** (vasques & statues), **Opéra / Théâtre Graslin** (8 colonnes corinthiennes, 3 portes foyer, balustrade aux Muses et lanternes), **Palais de la Bourse** (portique ionique), **Passage Pommeraye** (verrière voûtée éclairée le soir) et **parapets des quais de la Loire**.
  - **Machines de l'Île & Grue Titan** : Grand Éléphant à corps cylindrique bois sculpté, défenses/trompe articulée, pistons laiton, howdah ; Nefs à charpentes métalliques apparentes ; Tour Bretagne nervurée ; Tour LU bleu-or.
- **Vie Urbaine & Fluviale (`js/city/city-npcs.js`)** : Panneaux double-face éclairés des deux côtés, `160` piétons articulés (bras/jambes, densité jour/nuit), `26` voitures respectant les phases de feux, `6` bus **Naolib Chronobus**, `12` cyclistes, `7` péniches/bateaux amarrés en zone hydrographique vérifiée, `2` navettes **Navibus** et `24` mouettes animées sur la Loire.
- **Correctifs d'inspection (`parkC`, cadrages)** : Cadrages corrigés sur `02b_pommeraye`, `07_quai_fosse`, `10_olivettes_jardin` et `10b_jardin_plantes` ; pelouse des parcs (`mat_park`) passée en dispersion pseudo-aléatoire organique sans grille visible.

### Métriques & Vérifications Non-Régression
- **Tuiles GLB Meshopt (`assets/nantes/tiles/`)** : `49` tuiles (`18.20 MB`), `tile_3_3_lod0.glb` vérifié (`POSITION`, `NORMAL`, `TEXCOORD_0`, `COLOR_0`, `EXT_meshopt_compression`, `KHR_mesh_quantization`), `nantes_manifest.json` = `1.28 MB` (`130` plaques de rue BD TOPO, `87` passages piétons, `420` potelets, `180` corbeilles, `30` feux tricolores, `180` regards, `140` flaques dynamiques, `2 191` arbres multi-essences).
- **Captures headless Brave ANGLE Metal** : `52/52` PNG dans `nantes_shots/after/` (`jsErrors: []`, `failedNonOptionalRequests: []`).
- **Test non-régression complet** (`pro_studio` → `enterCityWorld` → touche `[P]` averse → `exitCityToInterior`) : restauration propre de `camera.far` (`1600 → 280`), `scene.fog.density` (`0.008`), `skyDomeMesh.scale` (`9.5 → 1`), `dirLight.visible` (`false → true`) et HUD sans erreur JS/réseau.
- **Données brutes (`raw_data/nantes`, `raw_data/nantes_refs`)** : confirmées ignorées via `.gitignore` (`raw_data/`).

---

## Itération 3 — Grandes Places, Mobilier, Arbres & Tramways Animés (`nantes_shots/after_v2/`, 56 captures `1280×800`)

### Améliorations implémentées
- **Déblocage & animation des 8 tramways TAN (`js/city/city-npcs.js`)** :
  - *Cause identifiée* : des arrêts parallèles espacés de `~8,9 m` sur double voie déclenchaient en boucle le seuil de station (`< 7,5 m`), bloquant les trams avec `stopTimer = 2.6`.
  - *Correctif* : remplacement de `lastStopIdx` par un `stopCooldown` (`8.0 s`) combiné à une distance minimale `lastStopDist >= 45 m` et un rayon d'arrêt de `6.0 m`, activation des ombres CSM sur les modules de tram et exposition de `window._debugTrams`.
- **Nouvelles Grandes Places nantaises (`js/city/nantes-plazas.js`)** :
  - Sols calés sur le MNT sans Z-fighting ni collision manquante : **Place Royale**, **Place Graslin**, **Place du Bouffay** (pavés médiévaux, terrasses, guirlandes guinguette le soir), **Place Saint-Pierre**, **Miroir d'Eau** (`17,6 × 33,6 m` en granit noir avec jets de brume animés et pelouse), **Place du Commerce** (+ kiosque octogonal vert/verre), **Square Feydeau** et **Jardin des Plantes** (allées sablées, bassin animé, serre vitrée blanche et massifs fleuris).
- **Enrichissement des Monuments (`js/city/nantes-monuments.js`)** :
  - **Fontaine Place Royale** recentrée sur la place avec figures sculptées en bronze patiné, jets d'eau et allégorie sommitale ; **Opéra Graslin** enrichi (8 marches réelles, péristyle ombragé, foyers éclairés, frise inscrite `THÉÂTRE GRASLIN`, 8 colonnes corinthiennes et Muses) ; **Cathédrale Saint-Pierre** (4 contreforts à gradins, triple portail, rosace vitrail texturée et lancettes) ; **Château des Ducs** (talus herbeux et douves encaissées) ; **Grand Éléphant** (yeux, oreilles et trompe articulée en 3 segments).
- **Arbres proportionnels & Mobilier urbain (`js/city/city-world.js`, `js/city/city-npcs.js`)** :
  - Hauteur réelle calée à l'échelle architecturale (`10–18 m`, tronc `5,4 m`, 5 branches divergentes, 16 amas foliaires denses, écorce de platane, cartes de feuillage et magnolias) et alignements complétés avec vérification des colliders ; suppression des blocs d'herbe pixellisés sur `mat_park` (brins fins et répétition `3.6 × 3.6`).
  - Lanternes patrimoniales dans le centre historique vs mâts contemporains en périphérie, bancs nantais à lattes avec pieds fins, colonnes Morris à affiches culturelles, abris Naolib et remplacement des panneaux géants du centre par des totems MUPI double-face (`1,75 × 2,25 m`), plus piétons affinés (`hairInst`).
- **Ajustements finaux de cadrage (`js/city/city-bridge.js`)** :
  - Ajout de `01b_place_commerce`, recentrage de `01_place_royale` et dégagement de `06_chateau_ducs` (`[546.0, -330.0]`) hors du surplomb d'abri tram.

### Vérifications Finales (après dernière édition)
- **Validation syntaxique (`node --check`)** : `nantes-plazas.js`, `city-world.js`, `nantes-monuments.js`, `city-npcs.js`, `city-bridge.js`, `city-postfx.js` → code de sortie `0`.
- **Captures headless Brave ANGLE Metal (`node scripts/capture_nantes_cdp.mjs after_v2`)** : `56/56` PNG générés (`14` points de contrôle × `4` ambiances) sur `4974` géométries / `172` textures, `jsErrors: []`, `failedNonOptionalRequests: []`.
- **Test interactif non-régression & trams** (`pro_studio` → `enterCityWorld` → touche `[P]` pluie → mesure 3,5 s → `exitCityToInterior`) :
  - Mouvement des **8/8 trams** mesuré via `window._debugTrams()` sur `3,5 s` : `[32.5, 32.5, 32.4, 32.4, 32.5, 32.5, 32.4, 32.4]` mètres.
  - Restauration propre dans `pro_studio` (`loc: "pro_studio"`, `hudHidden: true`, `fog: 0.008`, `far: 280`, `skyScale: 1`, `dirVis: true`, `jsErrors: []`, `failedReq: []`).

---

## Itération 4 — Façades 1024, Lucarnes GLB, Arbres 3D, Monuments & Places PBR (`nantes_shots/after_v3/`, 56 captures `1280×800`)

### Améliorations implémentées
- **Tuiles GLB enrichies & régénérées (`scripts/build_nantes_tiles.mjs`)** :
  - Corniches saillantes sur les bâtiments historiques (`mat_tuffeau`, `mat_feydeau`, `mat_haussmann`), **lucarnes** (`detailBuckets.dormer`) le long des façades mansardées/en pente, cheminées en brique à mitrons, et échelle UV affinée (`uvU = 22.0, uvV = 4.2` sur `mat_shopfront`, `uvU = 11.2, uvV = 10.2` sur les façades d'étages).
  - Régénération complète des **`49` tuiles GLB Meshopt** (`24.76 MB` au total, `9 346` bâtiments, `4 306` routes, `418` parcs, `16` lignes tramway).
- **Façades PBR `1024×1024`, toits d'ardoise, arbres 3D & caténaires (`js/city/city-world.js`)** :
  - Ratio pierre/fenêtre corrigé (~55–60 % de pierre blonde de tuffeau/brique visible), grain minéral calcaire, meneaux fins à 6 carreaux, garde-corps fer forgé ouvragés, et `shopfront` (`1024×512`) à **8 travées** alternant **2 portes cochères cintrées** et **6 commerces variés**.
  - Ardoises d'Angers `512×512`, écorce de platane adoucie sans effet camouflage, feuillage à contour lobé monté en **clusters 3D croisés** (`buildCrossedFoliageGeo`), grilles d'arbres texturées et profondément ancrées (`-0.23 m` sous le sol), et atténuation nocturne des câbles caténaires (`_catenaryWireMat`).
- **Grandes Places PBR & Mobilier fin (`js/city/nantes-plazas.js`)** :
  - Textures multi-maps `1024×1024` (`map`, `bumpMap`, `roughnessMap`) avec grain de granit et patine d'usure sur Place Royale, Graslin, Bouffay et Place Saint-Pierre/Commerce.
  - Chaises bistrot composées + lambrequins sous les parasols, **Kiosque Place du Commerce** octogonal vitré à 8 colonnettes + comptoir éclairé le soir, **Miroir d'Eau** en granit noir moucheté + nappes de brume douces, et massifs organiques multi-couches au Jardin des Plantes.
- **Monuments détaillés (`js/city/nantes-monuments.js`)** :
  - `getMonumentStonePair` (`512×512`, 16 assises fines + `bumpMap`), **Tour Bretagne** vitrée `512×1024` avec étages de bureaux illuminés la nuit (`_tourBretagneGlassMat`), **Château des Ducs** (mâchicoulis en console, meurtrières, fenêtres Renaissance), **Cathédrale Saint-Pierre** (3 archivoltes en retrait, trumeau, galerie ajourée, rosace cerclée), **Fontaine Place Royale** (granit texturé, tore de margelle, bras/attributs bronze), **Palais de la Bourse** habillé sur ses 4 façades (colonnade et fronton côté Place du Commerce), **Grand Éléphant** bois riveté + garde-corps howdah et **Nefs** à pannes acier.
- **Piétons & Éclairage PBR (`js/city/city-npcs.js`, `js/city/city-postfx.js`)** :
  - Disques d'ombre de contact (`shadowInst`) ancrant les `160` piétons au sol et palette vestimentaire urbaine ; contraste soleil chaud / ciel bleu renforcé dans `city-postfx.js`.

### Vérifications Finales (après dernière édition)
- **Syntaxe JS (`node --check`)** : `city-world.js`, `city-postfx.js`, `nantes-plazas.js`, `nantes-monuments.js`, `city-npcs.js`, `city-bridge.js` → code de sortie `0`.
- **Captures headless Brave ANGLE Metal (`node scripts/capture_nantes_cdp.mjs after_v3`)** : `56/56` PNG générés (`5 361` géométries, `194` textures), `jsErrors: []`, `failedNonOptionalRequests: []`.
- **Test interactif non-régression & trams** (`pro_studio` → `enterCityWorld` → pluie `[P]` → `3,5 s` → `exitCityToInterior`) :
  - **8/8 trams en mouvement** mesurés via `window._debugTrams()` : `[30.6, 30.7, 30.6, 30.6, 30.7, 30.7, 30.6, 30.6]` mètres.
  - Restauration propre dans `pro_studio` (`loc: "pro_studio"`, `hudHidden: true`, `fog: 0.008`, `far: 280`, `skyScale: 1`, `dirVis: true`, `jsErrors: []`, `failedReq: []`).

### Crédits & Attributions
- **IGN BD TOPO® V3**, **IGN RGE ALTI®**, **IGN BD ORTHO®** — *Licence Ouverte Etalab 2.0*.
- **Nantes Métropole Open Data** (Patrimoine arboré, Luminaires, Îlots de fraîcheur) — *Licence Ouverte-LO*.
- **Wikimedia Commons** — *CC BY 3.0 / CC BY-SA 2.0 / CC BY-SA 3.0 / Public Domain* (détails et auteurs en tête de ce journal).
