# Temps réel 10.0 — les 30 plus grandes villes

Objectif (plan 10.0, partie 9) : **80 % des 30 plus grandes agglomérations de France** avec les minutes en direct,
soit **24 villes sur 30**. État au 15 novembre 2026.

## En bref

| | Villes sur 30 |
|---|---|
| Avant 10.0 (v25 avant la fusion du chantier) | **24** avaient un flux configuré (aucune page ne le montrait, aucune sonde ne le vérifiait) |
| Après 10.0, comptées en direct dès le démarrage | **25** (+ Rouen) |
| « En cours » : à l'essai, comptées dès qu'un passage en direct est vu | **4** (Marseille-Aix, Grenoble, Valenciennes, Mulhouse) |
| « En cours » : clé gratuite à créer | **1** (Strasbourg, `CTS_API_TOKEN`) |
| Horaires prévus seulement | **0** |

Objectif atteint (25 ≥ 24). Avec les essais confirmés et la clé CTS : 30 sur 30.

Ce qui compte « en direct » est décidé par le serveur (`backend/realtime.py`, `network_state`), jamais à la main :

- **en direct** : un flux sans clé, ou dont la clé est présente dans Render ; il redevient « en cours · flux coupé »
  s'il échoue à chaque essai pendant plus de 20 minutes ;
- **à l'essai** (`rt_trial` dans `networks.json`) : compté en direct seulement après qu'un passage servi par l'appli
  est venu du temps réel (preuve gardée 14 jours, enregistrée dans MongoDB, collection `rt_probe`) ;
- **clé à créer** : la variable d'environnement manque, le flux est ignoré sans erreur ;
- Île-de-France : si PRIM refuse la clé (401/403), Paris passe « en cours » au lieu de mentir.

## Ville par ville

Classement : INSEE, unités urbaines 2020, population 2019 (Reims est 31e, Caen 32e). « Vérifié » : fiche
transport.data.gouv.fr relue le 15 nov. 2026 (adresse, format, disponibilité).

| # | Ville | Réseau | Flux | Format | Clé | Licence | État |
|---|---|---|---|---|---|---|---|
| 1 | Paris et Île-de-France | IDFM | prim.iledefrance-mobilites.fr (prochains passages) | SIRI-Lite | `PRIM_API_KEY` (déjà là) | conditions PRIM | en direct |
| 2 | Lyon | TCL | data.grandlyon.com (tclpassagearret) | API JSON | `GRANDLYON_LOGIN` + `GRANDLYON_PASSWORD` (déjà là) | licence Grand Lyon (compte) | en direct |
| 3 | Marseille et Aix | RTM, Aixenbus | siri.lametropolemobilite.fr/RTM et /KPA | SIRI 2.0 SOAP, requestor `open-data`, 10 appels/min | non | LO 2.0 / ODbL | à l'essai (adresse et requestor vérifiés) |
| 4 | Lille | Ilévia | proxy.transport.data.gouv.fr (ilevia-lille-gtfs-rt) | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 5 | Toulouse | Tisséo | api.tisseo.fr/opendata/gtfsrt | GTFS-RT | non | ODbL | en direct |
| 6 | Bordeaux | TBM | bdx.mecatran.com (realtime/bordeaux) | GTFS-RT | clé publique dans l'URL | LO 2.0 / ODbL | en direct |
| 7 | Nice | Lignes d'Azur | ara-api.enroute.mobi/rla | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 8 | Nantes | Naolib | proxy.transport.data.gouv.fr (naolib-nantes) | GTFS-RT | non | ODbL | en direct |
| 9 | Toulon | Mistral | feed-rdtpm-toulon.ratpdev.com | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 10 | Douai et Lens | Tadao (Évéole : pas de flux, vérifié) | ara-api.enroute.mobi/tadao_production | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 11 | Strasbourg | CTS | api.cts-strasbourg.eu/v1/siri/2.0 | SIRI-Lite, jeton en HTTP Basic (nom d'utilisateur, mot de passe vide) | **`CTS_API_TOKEN` à créer** | LO 2.0 (vérifié) | clé à créer |
| 12 | Rouen | Astuce (TCAR, TAE, TNI) | api.mrn.cityway.fr (3 flux réunis) | GTFS-RT | non | LO 2.0 / ODbL | en direct (nouveau) |
| 13 | Avignon | Orizo | api.maas-fr.cityway.fr | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 14 | Montpellier | TaM | gtfsproxy.e-tam.fr | GTFS-RT | non | ODbL | en direct |
| 15 | Grenoble | M réso (Tag) | data.metromobilite.fr/api/gtfs-rt/GAM/trip-update | GTFS-RT, en-tête `Origin` demandé | non | ODbL | à l'essai (le validateur national n'arrive pas à le lire sans l'en-tête) |
| 16 | Saint-Étienne | STAS | bus-prod.saint-etienne-metropole.fr | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 17 | Rennes | STAR | proxy.transport.data.gouv.fr (star-rennes) | GTFS-RT | non | ODbL | en direct |
| 18 | Tours | Fil Bleu | data.filbleu.fr/ws-tr/gtfs-rt | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 19 | Béthune | Tadao | ara-api.enroute.mobi/tadao_production | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 20 | Valenciennes | Transvilles | ara-api.enroute.mobi/transvilles/gtfs | GTFS-RT (100 % de disponibilité) | non | LO 2.0 (vérifié) | à l'essai |
| 21 | Metz | Le Met' | proxy.transport.data.gouv.fr (lemet-metz) | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 22 | Nancy | Stan | proxy.transport.data.gouv.fr (fluo-stan-nancy) | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 23 | Orléans | TAO | ara-api.enroute.mobi/tao | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 24 | Clermont-Ferrand | T2C | proxy.transport.data.gouv.fr (t2c-clermont) | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 25 | Bayonne | Txik Txak | app.mecatran.com (realtime/txiktxak) | GTFS-RT | clé publique dans l'URL | LO 2.0 / ODbL | en direct |
| 26 | Mulhouse | Soléa | proxy.transport.data.gouv.fr (solea-mulhouse-gtfs-rt) | GTFS-RT (99,5 %, sans erreur) | non | LO 2.0 (vérifié) | à l'essai |
| 27 | Dijon | Divia | proxy.transport.data.gouv.fr (divia-dijon) | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 28 | Angers | Irigo | ara-api.enroute.mobi/irigo | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 29 | Le Havre | LiA | opendata.transports-lia.fr/gtfs-rt | GTFS-RT | non | LO 2.0 / ODbL | en direct |
| 30 | Le Mans | Setram | eur.mecatran.com (realtime/lemans) | GTFS-RT | clé publique dans l'URL | LO 2.0 / ODbL | en direct |

« LO 2.0 / ODbL » : Licence Ouverte 2.0 ou ODbL selon le réseau (voir sa fiche sur transport.data.gouv.fr) ; les deux
demandent de citer la source, ce que fait le bas de la page Temps réel. Les « clés publiques dans l'URL » (Mecatran)
sont publiées telles quelles par les réseaux sur transport.data.gouv.fr : ce ne sont pas des secrets.

### Hors des 30

Les autres réseaux de `networks.json` (France, Suisse, Milan, Monaco) sont comptés à part sur la page (« Ailleurs »).
Ajouté en 10.0 : **Caen** (Twisto, 32e) à l'essai, par le flux GTFS-RT communautaire de Bus Tracker
(`gtfs.bus-tracker.fr/gtfs-rt/caen/`, fait à partir du SIRI officiel), et la nouvelle adresse officielle de son GTFS
(data.twisto.fr) en premier, l'ancienne en secours. Reims (31e) avait déjà son flux.

## Clés gratuites à créer (variables d'environnement Render)

Les valeurs ne sont jamais écrites dans le code ni ici : Malo les saisit lui-même dans Render › Environment.

| Variable Render | Pour | Où la demander | État |
|---|---|---|---|
| `CTS_API_TOKEN` | Strasbourg (CTS) | https://www.cts-strasbourg.eu/fr/portail-open-data/ (demande de jeton, gratuite) | **à créer** |
| `PRIM_API_KEY` | Île-de-France | https://prim.iledefrance-mobilites.fr (Mon espace › jetons) | déjà en place |
| `GRANDLYON_LOGIN`, `GRANDLYON_PASSWORD` | Lyon (TCL) | https://data.grandlyon.com (compte + accès au jeu TCL) | déjà en place |

La page renvoie seulement si chaque variable est présente (`keys: [{env, set}]`), jamais sa valeur.

## Comment ça marche (backend/realtime.py)

- **GTFS-RT** (`rt` dans networks.json) : un lien, une liste (Rouen : 3 flux réunis), ou `{url, key_env, key_param |
  key_header, headers}`. Décodé sans paquet protobuf, gardé **30 s** ; délai **6 s** (connexion 3 s). Si le flux
  tombe : la dernière réponse 5 min au plus, puis les horaires prévus, sans erreur pour l'appli.
- **SIRI** (`siri`) : SIRI 2.0 SOAP (Marseille, Aix) ou SIRI-Lite (Strasbourg). Les arrêts du flux sont retrouvés par
  leur nom et leur position (liste relue une fois par jour), passages gardés 45 s, débit limité par réseau.
- **Chaque minute dit d'où elle vient** : champ `realtime` (vrai : en direct ; faux : horaire prévu ; absent : inconnu,
  démo ou ancien serveur) sur les départs, les entrées `transit` de la vue, `next_realtime` et la case « next ». Ajouté,
  jamais renommé : l'objet n° 23 et les anciennes appli l'ignorent. Dans l'appli, « Départs suivis » montre un petit
  signal vert « en direct » ou la mention « prévu ».
- **Sonde** : `GET /api/realtime/coverage` relance en arrière-plan la lecture de tous les flux (15 min au plus), et
  chaque départ servi note s'il venait du temps réel.
- Tests hors ligne : `backend/tests/test_realtime.py` (flux .pb fabriqués, SIRI-Lite JSON, SIRI SOAP XML, couverture).

## Limites connues

- Les flux n'ont pas pu être appelés depuis l'atelier (réseau fermé) : leur état réel est celui que la sonde verra sur
  Render. La page Temps réel le montre honnêtement (« flux coupé » après 20 min d'échecs).
- Un flux qui répond mais dont les courses ne correspondent pas au GTFS donne des horaires prévus ; seuls les réseaux
  « à l'essai » attendent une preuve avant d'être comptés. À surveiller sur la page après le déploiement.
- L'écran de l'objet ne distingue pas encore « en direct » et « prévu » (à faire côté programme, champ déjà envoyé).
