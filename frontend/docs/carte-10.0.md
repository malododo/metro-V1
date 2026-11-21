# Carte 10.0 — plus fluide, style « Plans », tracés des lignes et calques

La carte reste une page MapLibre GL JS (libre, sans clé) dans une WebView (`app/carte.tsx` → `src/components/VectorMap.tsx`
→ `src/map/mapHtml.ts`). En 10.0, elle reçoit son style de l'appli (`src/map/style.ts`), demande elle-même les tracés des
lignes au serveur (`/api/map/lines`, `backend/lines.py`) et ne se recharge plus jamais : changer de thème, de type de carte
ou d'interrupteur ne fait que comparer le style et changer ce qui diffère.

## Ce qui ralentissait (9.0) et ce qui est corrigé (10.0)

| # | Ce qui se passait | Correction |
|---|-------------------|------------|
| 1 | **Changer de thème rechargeait toute la carte** : nouvelle WebView (`key` clair/sombre), MapLibre rechargé, toutes les tuiles redemandées. | La page est écrite une seule fois. Le thème et les calques arrivent par message ; la page compare chaque couche (couleurs, filtres, visibilités, zooms) et ne change que ce qui diffère (`apply()` dans `mapHtml.ts`). Vérifié au banc : passer en sombre par message donne exactement la même image qu'une carte ouverte en sombre. |
| 2 | Le style venait d'OpenFreeMap (`positron` / `dark`) : un aller-retour réseau de plus au démarrage, puis ~100 couches **retouchées une à une** (`localize`, `tint`), chacune recalculant le style. | Le style complet est calculé dans l'appli et posé dans la page dès le départ ; `validateStyle: false` (le style est vérifié au banc, voir plus bas). |
| 3 | Les arrêts passaient tous par le pont à chaque déplacement, et la page recalculait **les repères de l'ancienne carte en images** (des centaines de petites vues) même quand elle ne servait pas. | Les tracés et les stations des lignes lourdes sont demandés **par la page elle-même** (rien ne transite par le pont). Les repères de la carte en images ne sont calculés que si elle est affichée. |
| 4 | Arrêts de bus en cercles un par un, même de loin. | Couche GeoJSON **regroupée** quand on dézoome (`cluster`, un rond avec le nombre ; un toucher zoome dessus). Aucun marqueur DOM pour les arrêts. |
| 5 | Pas de cache pour les lignes. | Tracés demandés par **carreaux fixes** (grille de tuiles : 51 km de loin, 13 km, 6,4 km de près), donc toujours les mêmes adresses : cache du serveur (6 h), cache HTTP de la WebView (`Cache-Control`), mémoire de la page (120 carreaux). Au plus 4 demandes à la fois ; pendant un changement de finesse, l'ancienne reste affichée (pas de clignotement). |
| 6 | Densité de pixels laissée par défaut. | `pixelRatio` = celle de l'écran, plafonnée à 3 (net sur Xiaomi, sans toile démesurée). `refreshExpiredTiles: false`, `maxTileCacheSize: 256`, noms chinois/japonais/coréens dessinés par le téléphone (`localIdeographFontFamily`, pas de grosses polices à télécharger). |
| 7 | Une erreur de style possible : `["zoom"]` imbriqué dans `+` ou `match` (refusé par MapLibre), pointillés calculés par objet (non permis en 4.x). | Corrigé dans `style.ts` ; le banc vérifie ces règles sur les 24 styles possibles (4 types × 3 détails × clair/sombre). |

### Ajouts du 16 novembre : lignes coupées, dézoom, serveur, préchargement

| # | Ce qui se passait | Cause | Correction |
|---|-------------------|-------|------------|
| 8 | **Lignes pas affichées en entier**, morceaux qui apparaissent et disparaissent en glissant. | Les tracés venaient par carreaux **découpés** au bord de chaque carreau, en trois finesses ; chaque carreau arrivé refaisait `setData` sur toute la source. | Le **réseau lourd entier** (métro, RER, train, tram, lignes jamais découpées) vient en une fois de `/api/map/network` (`Traces.whole()` dans `lines.py`), gardé 6 h au serveur et 1 h dans le téléphone ; la page ne repose la source que si son contenu a changé (signature). Les bus restent par carreaux, dans leur propre source (`qh-netbus`). |
| 9 | **Dézoom saccadé**, plus aucune ligne en dessous du zoom 9,5. | Changer de finesse demandait d'autres carreaux et vidait la source pendant l'attente. | Plus de finesse par zoom pour les lignes lourdes ; elles s'estompent doucement entre 6,5 et 7,5. Test au banc (50 pas de zoom, 200 ms) : avant, jusqu'à 0 ligne affichée et 50 remplacements de source ; après, 10 lignes en permanence et 0 remplacement. |
| 10 | **Serveur lent au réveil** (Render endort l'instance gratuite). | La première carte attendait la lecture des tracés d'IDFM. | `keep_awake()` + `keepalive.yml` le gardent éveillé de 6 h à minuit ; en plus, `warm_map()` prépare le réseau d'Île-de-France **au démarrage et après chaque déploiement**, puis toutes les 6 h. |
| 11 | **Pas de carte sans réseau** (métro, parking souterrain). | Le cache HTTP de la WebView ne garde que ce qui a déjà été vu, et peut tout effacer. | **Réglages du téléphone › Carte › Précharger ma région** (`app/reglages/carte.tsx`, `src/map/preload.ts`) : une page cachée télécharge dans le Cache Storage (`qh-carte-1`) les tuiles de la zone du réseau (zoom 6 à 13), le zoom 14 à 12 km de chez soi, les polices et le réseau ; 150 Mo au plus, en Wi-Fi seulement par défaut, rafraîchi chaque semaine. La carte lit ce cache par un protocole `qhc://` (`maplibregl.addProtocol`) : réseau d'abord pour le TileJSON, cache d'abord pour les tuiles et les polices. Choisi plutôt que les packs hors ligne de MapLibre natif, qui demandent de quitter la WebView (voir l'évaluation plus bas). |

Ce qui reste coûteux dans l'architecture WebView : la bibliothèque MapLibre (≈ 800 Ko) est chargée depuis un CDN
(mise en cache par la WebView) et analysée à chaque ouverture de la carte ; les gestes passent par le moteur web. Voir
l'évaluation de la version native plus bas.

## Le style (`src/map/style.ts`)

**Depuis le 21 novembre, « Plans » devient « Cartoon » en clair et « Nuit douce » en sombre** (choisis sur croquis) :
terre sable `#FBF4E4`, parcs vert franc `#A8DB8E` cernés de `#6FA85A`, eau turquoise `#7FD0E6` cernée, bâtiments
pastel, grands axes jaunes, routes 25 % plus larges, lignes plus épaisses (×1,75) avec liseré blanc, et des **arbres
ronds** semés dans les parcs et les bois à partir du zoom 13 (motif dessiné par la page, `treeImg()` ; son nom porte
ses couleurs, `treeImage()` dans `style.ts`). Nuit douce : bleu nuit `#1E2633`, parcs vert sapin, eau bleu profond,
arbres sombres. Transports et Satellite n'ont ni contours ni arbres. Ce qui suit décrit les autres couches, inchangées.

- **Plans** : terre ivoire `#F5F2EA`, eau bleu clair `#AED3F2`, parcs vert sauge `#D5E7C6`, bâtiments à plat puis en
  **3D de près** (zoom de l'appli ≥ 15,6, hauteurs d'OpenStreetMap), routes blanches hiérarchisées (autoroute, grands
  axes, rues, chemins ; liseré plus visible de loin), noms nets (Noto Sans, halo) dans la langue de l'appli.
- **Sombre** : mêmes couches, couleurs sombres (« Plans » devient sombre aussi quand l'appli l'est).
- **Transports** : fond effacé, lignes 35 % plus larges, moins de lieux.
- **Satellite** : photos de l'IGN, en France seulement (la vignette est grisée ailleurs).
- **Lignes** : métro, RER (avec Transilien et TER), tram à leurs vraies couleurs, liseré clair dessous ; les **grandes
  correspondances** (au moins deux lignes lourdes) en **gros ronds blancs cerclés de noir**, les autres stations en
  petits ronds cerclés de la couleur de leur ligne ; de loin, seulement les grandes correspondances.
- **Détail** : Simple (lignes et grandes stations, pas de lieux ni de 3D), Normal, Tout (lieux, numéros, lignes de bus).
- **Interrupteurs** : Métro, RER, Tram, Bus, Vélib' (Vélib' : stations de près, vert s'il reste des vélos).

## Le bouton Calques (`src/map/LayersSheet.tsx`)

En haut à droite, au-dessus du bouton de position. Il remplace les pastilles « Tout / Métro / RER / Train / Tram / Bus »
(le filtre existe toujours, dans les interrupteurs ; « Train » est rangé avec le RER). Les choix sont gardés dans le
téléphone (clé `map_look`) et s'appliquent sans recharger la carte.

## Rame en mouvement (Labo, pas encore activé)

Le pont est prêt : `VectorMap` accepte `trains={[{ id, line: "line:IDFM:C01382", color, p: { lat, lon } | frac, ms }]}`.
La page charge le tracé de la ligne (`/api/map/line/{id}`), colle le point au tracé (au plus près de `p`, ou à la
fraction `frac` du parcours) et le fait **glisser le long du tracé** en `ms` millisecondes quand sa place change. Personne
ne l'utilise encore : le Labo n'aura qu'à fournir les positions estimées.

## Évaluation de `@maplibre/maplibre-react-native` (sans l'installer)

- **État** : version 11 publiée (11.5.0, octobre 2026), **nouvelle architecture seulement** (Expo SDK 58 / React Native
  0.88 y sont), correctif de compatibilité React Native ≥ 0.87 en 11.3.4. Moteur MapLibre Native (Android 12.x).
- **Expo** : pas d'Expo Go, il faut un build natif (déjà le cas : l'APK est construit) et le plugin
  `@maplibre/maplibre-react-native` dans `app.json`.
- **Ce qu'on gagne** : rendu et gestes natifs (la vraie fluidité « Google Maps »), pas de bibliothèque à charger à
  chaque ouverture, tuiles hors ligne possibles.
- **Ce que ça coûte** : un APK plus lourd (le moteur natif pour chaque architecture de processeur), une API à réécrire
  dans `VectorMap` (`MapView`, `GeoJSONSource`, `CircleLayer`…, renommés en v11), un risque de bug natif plus dur à
  corriger qu'une page web, et l'appli web garde la page MapLibre GL JS.
- **Préparé** : `style.ts` produit un style MapLibre standard que `MapView mapStyle={…}` accepte tel quel ; les
  sources `qh-*` deviennent des `GeoJSONSource` alimentées par les mêmes adresses du serveur.
- **Avis** : faire le passage dans une version à part, derrière un interrupteur du Labo (« Carte native »), avec la
  page actuelle en secours ; mesurer sur le Xiaomi de Malo (fluidité, poids de l'APK) avant de l'allumer pour tous.

Sources : [notes de version](https://github.com/maplibre/maplibre-react-native/releases),
[installation avec Expo](https://maplibre.org/maplibre-react-native/docs/setup/expo),
[v11.0.0-beta.1](https://newreleases.io/project/github/maplibre/maplibre-react-native/release/v11.0.0-beta.1).

## Sources des tuiles et conditions d'utilisation

| Source | Sert à | Conditions | Ce que fait l'appli |
|--------|--------|-----------|----------------------|
| **OpenFreeMap** (`tiles.openfreemap.org`, tuiles vectorielles au schéma OpenMapTiles, polices) | Fond Plans / Sombre / Transports | Gratuit, **sans inscription ni clé**, pas de limite de vues ni de demandes ; **attribution obligatoire** (OpenStreetMap, OpenMapTiles ; « OpenFreeMap » facultatif mais apprécié) ; service « tel quel », **sans garantie** ni engagement de disponibilité ; téléchargement hors ligne limité (3 000 tuiles ou 50 Mo, 4 demandes à la fois, User-Agent propre à l'appli). Financé par des dons. | Attribution en bas à gauche ; pas de téléchargement en masse. Si le service tombe, secours ci-dessous. |
| **OpenStreetMap** (les données) | Tout le fond | Licence ODbL : citer « © OpenStreetMap ». | Fait. |
| **IGN, Géoplateforme** (`data.geopf.fr/wmts`, BD ORTHO) | Satellite (France) | Accès ouvert sans clé ; données sous Licence Ouverte 2.0 ; citer « IGN ». | « © IGN » affiché en Satellite ; type proposé seulement en France. |
| **Esri** (gris clair / sombre, en images) | Secours si les tuiles vectorielles ne viennent pas (9 s) | Service prévu pour les outils Esri (compte ArcGIS) ; attribution exigée. | Gardé comme secours de la 9.0 ; à retirer si OpenFreeMap reste fiable. |
| **MapLibre GL JS** (unpkg, jsDelivr, cdnjs) | Le moteur de la page | Licence BSD-3. | Version figée (4.7.1), trois CDN de secours. |

Sources : [OpenFreeMap](https://openfreemap.org/), [conditions d'OpenFreeMap](https://openfreemap.org/tos/),
[API WMTS de la Géoplateforme](https://www.data.gouv.fr/dataservices/api-geoplateforme-diffusion-dimages-tuilees-wmts/reuses),
[BD ORTHO](https://data.gouv.fr/en/datasets/bd-ortho-r).

## Vérifié, et ce qui ne l'a pas été

- Vérifié hors ligne : la vraie page (`mapHtml.ts`) dans Chromium avec un moteur de remplacement qui dessine le vrai
  style (mêmes expressions) sur des données d'exemple autour d'Abbesses / Pigalle, les tracés servis par `lines.py` sur
  la fixture IDFM ; messages, comparaison du style, carreaux de tracés, Vélib', rame en mouvement, secours Esri ; règles
  de MapLibre sur les 24 styles (banc de captures gardé hors du dépôt, dans le dossier de travail des agents).
- Pas vérifié ici (pas de réseau) : le rendu par MapLibre lui-même (WebGL) et les vraies tuiles d'OpenFreeMap. À
  regarder sur le téléphone : la fluidité, les bâtiments 3D, les noms en chinois, japonais, coréen.
