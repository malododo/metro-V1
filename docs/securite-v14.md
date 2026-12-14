# Sécurité de l'appli (V14, point 11) — revue du 14 décembre

Revue demandée par Malo le 13 décembre au soir, après la faille de la « Vue admin » (un autre compte connecté sur son
téléphone la voyait ; corrigée le 13/12, `tests/test_beta_securite.py`). La revue précédente date du 29 novembre
(`docs/securite-v11.md`). Ce qui a été relu : chaque page réservée à l'organisateur et la route du serveur derrière,
la déconnexion et le changement de compte sur un même téléphone, « Déconnecter les autres appareils », la suppression
du compte, les données personnelles (lieux, trajets récents, messages, anniversaires), le code PIN et le code de l'objet.
Aucune clé n'a été lue ni affichée.

## Trouvé et corrigé (14/12, pas encore en ligne)

| Gravité | Problème | Correction |
|---|---|---|
| **Haute** | Se déconnecter puis se connecter avec un autre compte sur le même téléphone : les écrans du premier compte restaient dans l'appli, et l'appli les reliait aussitôt au nouveau compte (leur code PIN était encore gardé sur le téléphone). Le second compte gardait donc l'accès aux écrans du premier, sur tous ses téléphones. Restaient aussi les trajets récents et suivis, l'agenda relayé, les données du widget, les rappels programmés. | « Se déconnecter » efface du téléphone tout ce qui vient du compte : ses écrans et leurs codes PIN, les copies en mémoire, les trajets récents et suivis, l'agenda, le widget, les rappels programmés. Restent les réglages de l'appli elle-même (langue, police, couleurs, carte, notifications, bêta). Une confirmation le dit avant ; tout revient en se reconnectant. (`src/api.ts` forgetAccountData, `src/account.ts` logout et askLogout) |
| **Moyenne** | Un compte créé avec un code par e-mail (depuis la 8.0, le cas de presque tout le monde) a un mot de passe tiré au hasard, que personne ne connaît : il ne pouvait pas être supprimé (« Mot de passe incorrect »). | Supprimer le compte accepte aussi un code reçu par e-mail (« Pas de mot de passe ? Recevoir un code »). Mêmes limites que la connexion par code (5 essais par code, 20 codes faux par jour). |
| Moyenne | Un compte supprimé laissait son anniversaire sur ses écrans et sur ceux qu'on lui avait partagés, et restait rattaché aux écrans partagés. | Son anniversaire et son rattachement quittent tous les écrans. |
| Moyenne | Les erreurs de code PIN n'étaient gardées que dans la mémoire du serveur : chaque redémarrage (chaque mise à jour du serveur, presque tous les jours) remettait à zéro la limite de 30 erreurs par jour. | Elles sont aussi écrites en base (24 h) et relues au démarrage. |
| Basse | « Tout effacer » (messages récents) laissait en base le dernier message s'il était déjà passé. | Il est effacé aussi. |

Tests : `backend/tests/test_securite_v14.py` (suppression par code, anniversaire retiré, erreurs PIN après redémarrage).
Ces tests ont besoin de FastAPI, absent de l'atelier où ils ont été écrits : ils tournent dans « Tests » sur GitHub au
prochain envoi, et **n'ont pas encore été exécutés**. La partie téléphone (déconnexion, suppression) n'a pas été essayée
sur un appareil.

## Relu, déjà bon

- **Qui voit quoi.** Les pages de l'organisateur (Horaires, Développeur, la bêta, Vue admin) ne lisent que des routes sans
  donnée privée (`/status`, `/labo/serveur`, `/perf` avec les codes masqués, `/mail/status` sans secret, `/realtime/*`).
  Tout ce qui est réservé — code de la bêta, testeurs, « Donner à tout le monde », retirer un testeur, le compte Gmail
  expéditeur — passe par `_beta_admin`, qui refuse côté serveur tout autre compte que celui de l'organisateur (13/12).
- **Déconnecter les autres appareils** : le numéro de version du compte change, tous les autres jetons tombent tout de
  suite (relu au plus une fois par minute) ; ce téléphone reçoit un jeton neuf.
- **Messages envoyés à l'écran** : les 8 derniers au plus, jamais dans les sauvegardes ; « Supprimer » et « Tout effacer »
  les retirent du serveur (13.1.14).
- **Lieux et réglages** : ils appartiennent à l'écran, pas au compte ; on les lit avec le code de l'écran (et son code
  PIN s'il en a un) ou depuis un compte relié. Les sauvegardes automatiques (3 par écran) partent avec le compte.
- **Trajets récents** : seulement sur le téléphone (jamais envoyés au serveur) ; effacés à la déconnexion désormais.
- **Code PIN** : 10 erreurs en 10 min → 10 min de pause, 30 en 24 h → jusqu'au lendemain, comparaison en temps constant.
- **Codes d'écran au hasard** : au-delà de 30 codes inconnus différents en 10 min, on patiente.

## Reste ouvert

| Gravité | Point | Proposition |
|---|---|---|
| Moyenne | L'objet n'a pas de secret à lui : pour un écran **sans code PIN**, son code à 6 caractères suffit pour lire ses réglages (dont l'adresse de la maison). Le code est imprimé sur l'objet et se partage avec la famille. | **À décider avec Malo.** Une clé propre à l'objet, donnée à l'installation (programme de l'objet n° 64 et serveur), puis le code seul ne donnerait plus que l'affichage. Ou plus simple : proposer le code PIN dès la mise en route. |
| Moyenne | L'accès au serveur netcup (SSH par clé seulement, fail2ban, pare-feu). | **À décider ensemble** (point resté ouvert en V11). |
| Basse | Le jeton du compte est aussi gardé hors du coffre du téléphone (contournement Xiaomi, V11). | Inchangé : à revoir si le coffre redevient fiable sur ces téléphones. |
| Basse | `/crash/summary` (plantages regroupés) est lisible sans compte ; les messages d'erreur ne contiennent pas de donnée personnelle connue, mais rien ne l'interdit. | À réserver à l'organisateur si un message en contenait un jour. |
