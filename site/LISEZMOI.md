# Le site web

V14 (lot 8) : une page d'accueil qui présente OptiGo, puis l'appli (`/app/`). Des pages HTML simples, sans outil de
construction : `index.html` (accueil), `objet.html`, `aide.html`, `chez.html` (lien `/chez/<code>`), `chez-moi.html` (créer
cette page), `plein.html` (une station en grand), `mentions.html`, `confidentialite.html`, `404.html`.
Les passages, le trafic et le compte se font dans l'appli : `station.html`, `trafic.html`, `compte.html` ne font plus
qu'y mener (`assets/ancien.js`), pour que les anciens liens marchent.
Le style est dans `assets/site.css`, le code commun dans `assets/site.js`.
La photo de l'objet : la poser dans `assets/img/objet.jpg`, puis relancer `_outils/pages.py` ; elle apparaît toute seule.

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

## L'appli dans le navigateur (iPhone, ordinateur)

Caddy sert `/app/` depuis `app-web/`. Elle est construite et rangée sur la branche `web-dist` par
`.github/workflows/web-publish.yml`, lancé avec chaque mise à jour Android « pour tous », sous le même numéro (ou à la main).
`deploy/web-version` dit quoi servir : `web-dist` (la dernière) ou le numéro complet d'un commit de cette branche (revenir en
arrière). Essai complet sans rien publier : `.github/workflows/site-essai.yml` (branche `site-lot8`).

Les alertes : `frontend/src/webPush.ts` et `frontend/public/sw.js` côté navigateur, `backend/push.py` et
`backend/push_routes.py` côté serveur. Sur iPhone, il faut iOS 16.4 et OptiGo gardé sur l'écran d'accueil.
