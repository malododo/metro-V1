# Réglages 10.0 — inventaire

Deux endroits, jamais mélangés. Un réglage n'existe que d'un côté ; ailleurs, une ligne « Régler dans… »
(composant `ElsewhereRow`, testID `elsewhere-…`), jamais une copie.

- **Réglages de l'écran** (`app/mon-ecran.tsx`, ouvert depuis la partie Écran de l'accueil) : ce que fait l'objet.
  Gardé sur le serveur, par objet (`patchDevice`, `patchProfile`, réveils, programme des écrans).
- **Réglages du téléphone** (`app/settings.tsx`, roue crantée de l'accueil) : l'appli et ce téléphone.
  Gardé sur le téléphone (`src/utils/storage`), sauf le compte (serveur).

La recherche (`src/settingsIndex.ts`) couvre les deux côtés et dit sous chaque résultat où le réglage est rangé
(« Réglages de l'écran › Veille et nuit »). Les mots-clés couvrent les synonymes (« alarme » trouve Réveils).

Vérification : `node frontend/scripts/check-settings.js` (sans dépendance, lancé aussi par la CI « tests ») échoue si
une page est listée des deux côtés, si une entrée de la recherche est rangée du mauvais côté, ou si un lien mène à une
page qui n'existe pas.

## Réglages de l'écran

| Famille | Page | Réglages | Gardé |
|---|---|---|---|
| L'objet | Affichage `/reglages/ecran` | police, séparation des cases, gros texte sur l'objet, rafraîchissement ; lien vers Veille et nuit (fond noir, capteur) | objet |
| L'objet | Horloge `/reglages/horloge` | cadrans et leur personnalisation | objet |
| L'objet | Réveils `/reglages/reveils` | réveils, suivre le réveil du téléphone | objet |
| L'objet | Veille et nuit `/reglages/veille` | frise de la journée, heures calmes, horloge la nuit, fond noir la nuit, capteur de lumière, écran allumé, pause, absence et voyage, garder les réveils (`/reglages/nuit` mène ici) | objet |
| L'objet | Son `/reglages/son` | sonnerie, volume | objet |
| L'objet | Batterie `/reglages/batterie` | affichage de la batterie | objet |
| L'objet | Wi‑Fi et mise à jour `/reglages/objet` | Wi‑Fi, programme de l'objet | objet |
| Sur l'écran | Message, Dessin, Photo, Agenda, Anniversaires, Tâches, Messages reçus, Mails, Musique | ce que l'objet affiche | objet |
| Écrans | Transport, Écran Maison, Programme des écrans | les écrans et leurs horaires | objet |
| Mes trajets | Lieux et départs `/departs`, Temps de marche | stations, lieux, marge | objet |
| Partage | Famille et partage, Code PIN | accès à l'objet | objet |

Liens vers l'autre côté : « Réglages du téléphone » (en bas de page) ; Agenda et Anniversaires → Notifications.

## Réglages du téléphone

| Groupe | Page | Réglages | Gardé |
|---|---|---|---|
| Compte | Compte `/reglages/compte`, Mes écrans `/reglages/objets` | connexion, écrans reliés | serveur (compte) |
| Téléphone | Notifications `/reglages/notifications` | préréglages Calme / Normal / Tout, rappels de l'agenda, journées entières, dernier métro, alerte trafic du matin, week-end, grèves et travaux, anniversaires, heures de silence, « Tester une notification » | téléphone |
| Téléphone | Widgets `/widgets`, Mode tableau `/reglages/tableau` | widgets d'accueil, tablette plein écran | téléphone |
| Appli | Apparence `/reglages/apparence`, Icône `/reglages/icone`, Langue `/reglages/langue` | thème, couleur, police de l'appli, icône, langue | téléphone |
| Appli | Accessibilité `/reglages/accessibilite` | gros texte dans l'appli, contraste renforcé, réduire les animations, vibrations, lire les départs en phrases ; lien vers « Gros texte sur l'objet » (Affichage) | téléphone (`src/a11y.ts`) |
| Données | Horaires `/reglages/serveur`, Confidentialité `/reglages/confidentialite` | temps réel, position | téléphone |
| Labo | Labo `/reglages/labo` | 9 fonctions en test, un interrupteur chacune, badge BÊTA, « Signaler un souci » | téléphone (`src/labo.ts`) |
| — | Nouveautés, Revoir la présentation, Aide `/reglages/aide`, À propos | Aide : « Signaler un souci », appeler, écrire | — |

Liens vers l'autre côté : « Réglages de l'écran » (en bas de page) ; Accessibilité → Affichage ;
Notifications → Agenda (si l'agenda n'est pas relié). Notifications › Trajet en direct → Labo (même côté).

## « bientôt »

Un interrupteur dont l'appli ne se sert pas encore porte la pastille « bientôt » (composant `Soon`) :
- Accessibilité : réduire les animations, vibrations, lire les départs en phrases (`A11Y_WIRED` dans `src/a11y.ts`) ;
- Labo : les 9 fonctions (`ready` dans `src/labo.ts`).
Le chantier qui branche une fonction passe sa valeur à `true`.

## Signaler un souci

`src/components/ReportSheet.tsx`, ouvert depuis l'Aide (journal et diagnostic cochés ; `/reglages/aide?report=1`
l'ouvre tout de suite) et le Labo (journal coché). Le message, et au choix le journal de l'appli, le diagnostic du
réveil, une capture d'écran. « Voir ce qui sera envoyé » montre le texte exact. Envoi par la feuille de partage ou
par e-mail. Jamais joints : mot de passe, jeton, code de l'objet, adresse e-mail ; `scrub()` efface en plus ce qui
ressemble à une clé, une adresse ou un lien avec paramètres.

## Pas fait dans ce chantier

- Icône de saison automatique (Apparence) : le module d'icônes ne connaît que 6 dessins × 8 couleurs (et l'or) ; il
  faut d'abord des dessins de saison et leurs alias Android.
- Ligne « Temps réel » dans À propos : la page `/reglages/temps-reel` n'existe pas encore (chantier « temps réel »).
