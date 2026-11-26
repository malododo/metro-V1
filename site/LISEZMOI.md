# Le site web

Des pages HTML simples, sans outil de construction : `index.html` (accueil), `station.html`, `plein.html`,
`chez.html` (lien `/chez/<code>`), `objet.html`, `compte.html`, `aide.html`, `mentions.html`, `404.html`.
Le style est dans `assets/site.css`, le code commun dans `assets/site.js`, et chaque page a son petit fichier JS.

Sur le serveur, Caddy sert ce dossier (voir `deploy/Caddyfile`) et envoie `/api/…` au serveur Python.
Le serveur a des routes faites pour le site : `/api/site/station`, `/api/site/line`, `/api/site/last`,
`/api/site/chez…` (dans `backend/site_routes.py`). Une station est relue au plus toutes les 30 s, quel que soit
le nombre de visiteurs : les quotas PRIM ne dépendent pas du trafic du site.

## Changer le nom
L'en-tête, le pied et les titres sont générés par `_outils/pages.py` (variable `BRAND` en haut) :

    python3 site/_outils/pages.py

Le nom du Wi-Fi de l'écran (« OptiGo ») est écrit dans l'aide : à changer aussi dans le programme de l'écran.

## Tester sur son ordinateur
Ouvrir une page avec `?api=https://adresse-du-serveur` : le site parle alors à ce serveur (gardé dans le navigateur).

## Application web sur iPhone

L’accueil et l’aide ouvrent `/app/`. Caddy sert à cette adresse l’export Expo, avec le même serveur API que le site.
Depuis la racine, `node frontend/scripts/export-site.mjs` construit `app-web/` après installation des dépendances de `frontend/`.
Tester cet export, publier son contenu à la racine de la branche `web-dist`, puis inscrire le SHA complet de ce commit dans `deploy/web-version` sur `main`.
Le serveur installe cette version au prochain contrôle. Le fichier HTML est activé en dernier pour que ses scripts et ses icônes soient déjà servis.
