# 100 % des grandes villes en temps réel (V14, point 12) — 14 décembre

État lu dans le code (`backend/networks.json`, `realtime.py`). L'état réel se lit sur le serveur (Réglages › À propos ›
Temps réel, ou `/api/realtime/coverage`) ; le serveur n'était pas joignable depuis l'atelier : rien ici n'a été vérifié
en ligne.

## Pourquoi des villes restaient « bientôt »

Un flux « à l'essai » ne passe en direct que s'il a été **vu donner des minutes en direct** ces 14 derniers jours. Or ce
passage n'arrivait que si quelqu'un, dans cette ville, ouvrait des horaires dans l'appli. À Mulhouse ou Valenciennes,
personne : le flux pouvait marcher sans jamais être compté.

**Changé :** pour les grandes villes encore à l'essai, le serveur fait lui-même ce passage toutes les 6 h, de 7 h à
21 h (quelques arrêts près du centre, leurs prochains passages, comme `/realtime/live-check`). Un flux qui répond passe
en direct tout seul ; un flux qui ne répond plus repasse « bientôt » au bout de 14 jours, tout seul. Le dernier passage
se lit sur `/api/realtime/trial-sweep` (rien de secret). `TRIAL_SWEEP=0` le coupe.

**Grenoble :** les données de Mobilités M ont changé d'adresse (`data.metromobilite.fr` → `data.mobilites-m.fr`, les
horaires prévus y sont déjà lus, réseau SEM). Le temps réel est maintenant cherché aux deux adresses (la nouvelle d'abord) ;
celle qui répond suffit.

## Les 30 villes

| Rang | Ville | Avant (code) | Après, si le flux répond |
|---|---|---|---|
| 1 | Paris et Île-de-France | direct (PRIM) | direct |
| 2 | Lyon | direct (Grand Lyon, identifiants) | direct |
| 3 | Marseille et Aix | **à l'essai** (SIRI, RTM et Aix en bus) | direct quand la sonde voit des minutes |
| 4–9 | Lille, Toulouse, Bordeaux, Nice, Nantes, Toulon | direct | direct |
| 10 | Douai et Lens | direct (par Lens ; Douai n'a que les horaires prévus) | direct |
| 11 | Strasbourg | **à l'essai** (SIRI CTS, clé `CTS_API_TOKEN`) | direct si la clé est sur le serveur et acceptée |
| 12–14, 16–19, 21–25, 27–30 | Rouen, Avignon, Montpellier, Saint-Étienne, Rennes, Tours, Béthune, Metz, Nancy, Orléans, Clermont-Ferrand, Bayonne, Dijon, Angers, Le Havre, Le Mans | direct | direct |
| 15 | Grenoble | **à l'essai** (ancienne adresse) | direct si la nouvelle adresse répond |
| 20 | Valenciennes | **à l'essai** (GTFS-RT enRoute : il est vide, 15 octets) | SIRI d'enRoute branché (RequestorRef `open-data`) : direct quand la sonde voit des minutes |
| 26 | Mulhouse | **à l'essai** | direct : le flux est en ligne à 100 % ces 30 derniers jours d'après le Point d'accès national (proxy transport.data.gouv.fr, courses en direct) |

Avant : 25 sur 30 en direct d'après le code. Après : jusqu'à 30 sur 30, **seulement quand la sonde le voit** — la page
ne l'affirmera pas avant.

## Ce que Malo doit faire (clés, comptes)

| Ville | À faire | Où |
|---|---|---|
| Strasbourg | Rien : `CTS_API_TOKEN` est déjà sur le serveur (Malo, 14/12). | — |
| Lyon | Rien si `GRANDLYON_LOGIN` / `GRANDLYON_PASSWORD` sont déjà sur le serveur (la page Temps réel le dit). | — |
| Marseille, Aix | Rien : SIRI ouvert (RequestorRef `open-data`), limité à 10–20 requêtes par minute. | — |
| Grenoble, Mulhouse | Rien : sans clé. | — |
| Valenciennes | Rien : SIRI ouvert (`open-data`). | — |

## À vérifier après la mise en ligne

1. Le lendemain, la page Temps réel (ou `/api/realtime/trial-sweep`) : pour chaque ville, `live` > 0 ?
2. Une ville toujours à 0 : `/api/realtime/live-check?net=<réseau>` donne l'erreur (adresse, format, clé).

## Les plus petites villes (recherche du 14/12 au soir)

| Réseau | Trouvé | Fait |
|---|---|---|
| Niort · Tanlib | SIRI de Nouvelle-Aquitaine Mobilités (Okina), RequestorRef `opendata`, disponible ~96 % | Branché, à l'essai |
| Valenciennes | voir plus haut | Branché, à l'essai |
| Les autres villes à l'essai (Caen, Perpignan, La Rochelle, Chambéry, Lorient, Arras, Blois, Carcassonne, Tarbes, Auxerre) | flux déjà déclarés | La sonde y passe maintenant une fois par jour (9 h–18 h) : elles passent en direct toutes seules si le flux marche |
| Pau · Idelis | SIRI (SOAP), ouvert à tous **après création d'un compte** sur api.idelis.fr | À faire par Malo : créer le compte, me donner le type d'accès ; je le branche ensuite |
| Montbéliard · évolitY | SIRI, **inscription obligatoire** par e-mail (contact.evolity@moventia.net) | À faire par Malo |
| Besançon · Ginko | un SIRI annoncé, mais son adresse n'est pas publiée (fichier de 116 octets) | À demander à Grand Besançon Métropole |
| Bourg-en-Bresse · Rubis | seulement la position des bus (pas de minutes) | Rien à brancher pour l'instant |
| Limoges, Annecy, Belfort, Colmar, Douai, Nevers, Saint-Quentin, Monaco, Ajaccio, Bastia, Périgueux, Brive, Montauban, Mâcon, Chalon | aucun flux temps réel publié | Horaires prévus seulement |
