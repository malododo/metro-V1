# Registre des bugs (V11, D09)

On corrige d'abord ce qui **plante**, **bloque** ou **perd un réglage**. Chaque bug a une fiche : sans étapes ni capture,
pas de cause inventée. Chaque correction est rejouée sur Android et sur le web, avant et après.

| N° | Écran | Version | Téléphone | Étapes | Attendu | Obtenu | Fréquence | Gravité | État |
|----|-------|---------|-----------|--------|---------|--------|-----------|---------|------|
| B01 | Accueil (tout écran) | 10.x | Xiaomi (Android) | Ouvrir l'appli souvent, ou plusieurs téléphones sur la même 4G | Pas de code demandé si aucun code n'est posé | L'écran du code PIN réapparaît | Souvent | Bloque | **Corrigé en V10** : l'appli prenait un « trop d'essais » général du serveur (429 « Slow down ») pour un mauvais code ; seul « Too many attempts » ouvre maintenant le code (src/pinStatus.ts, testé dans scripts/test-bugs.mjs) |
| B02 | Carte | 10.5 | Xiaomi (Android) | Déplacer la carte de quelques centaines de mètres, revenir | Les arrêts déjà chargés restent, pas de chargement | La carte recharge les arrêts à chaque déplacement | À chaque déplacement | Gêne | **Corrigé en V11** : les zones déjà demandées restent connues 5 minutes ; une vue qui tient dedans ne redemande rien (app/carte.tsx) |
| B03 | Carte | 10.5 | Xiaomi (Android) | Afficher une ligne (ex. RER) sur la carte | Le tracé complet de la ligne | Le tracé s'arrête en route | Certaines lignes | Gêne | **À reproduire** : il faut le nom de la ligne et une capture |
| B04 | Gare de Lyon (style Gare) | 10.5 | Xiaomi (Android) | Style Gare, Paris Gare de Lyon | Destination, train, voie, état chacun dans sa colonne | Numéros de train dans Destination, codes dans Train, état sous Voie | Toujours | Faux | **Corrigé en 10.5.1 / V11** : le numéro de train lu à part (backend/gtfs.py), type TGV/TER…, « ? » quand la voie manque, colonne État |
| B05 | Bois-Colombes (aperçu) | 10.5 | Xiaomi (Android) | Ligne J, sens Saint-Lazare | Les trains et l'heure | « — min », « Heure indisponible », « Aucun départ » | Toujours | Faux | **Corrigé en 10.5.1** : l'heure s'affiche toujours ; « Gare Saint-Lazare » = « Paris Saint-Lazare » pour le sens |
| B06 | Personnaliser cette page | 10.5 | Xiaomi (Android) | Ouvrir, descendre | Atteindre la dernière ligne | Le bas reste coupé | Toujours | Bloque | **Corrigé en V11** : la feuille suit la hauteur de l'écran (src/components/Sheet.tsx) |
| B07 | Réveil | 10.5 | Xiaomi (Android) | Suivre le réveil du téléphone | Le réveil de l'Horloge | Un autre « réveil » (rappel, appli de sommeil) | Souvent | Faux | **Corrigé dans v11, attend l'APK** (après le 1er décembre) : seules les applis d'horloge comptent ; « La suivre quand même » sinon |
| B08 | Réveils | 10.5 | Xiaomi (Android) | Éteindre le réveil « Téléphone » | Il reste éteint | Il se rallume à la synchro | Toujours | Perd un réglage | **Corrigé en V11** : un réveil éteint à la main le reste (user_off, backend/alarms.py, 3 tests) |
| B09 | Mode tableau | 10.5 | Web, téléphone | Ouvrir le mode tableau sur un téléphone | Les boutons tiennent dans l'écran | La rangée dépasse (412 px pour 393) ; la roue ramène à l'accueil | Toujours | Gêne | **Corrigé en V11 (Q03)** : roue retirée (sa page n'existe plus depuis D01), la rangée tient |
| B10 | Écran d'erreur | 10.5 | Tous | Un plantage de page | Tout en français | « Show details » / « Hide details » en anglais | Rare | Gêne | **Corrigé en V11 (Q03)** : « Voir le détail » / « Masquer le détail » |
| B11 | Compte, code PIN | 10.5 | Serveur | Voir docs/securite-v11.md | — | Partage ouvert à une adresse non confirmée ; jeton fermé encore accepté | — | Sécurité | **Corrigé en V11 (Q01)**, avec tests |
| B12 | Accueil | 10.5 | Xiaomi (Android) | Glisser vers l'autre accueil, le doigt un peu en biais | L'autre accueil | La page défile au lieu de changer | Souvent | Gêne | **Corrigé en V11 (Q02)** : gestion des gestes native, direction choisie dès les premiers millimètres ; à confirmer sur le téléphone avec l'APK ou la mise à jour |

Chasse au bug (Q03, 29/11) : les 68 pages ouvertes une à une en mode normal, sombre, anglais, réseau lent et premier
lancement (captures « q03 ») : aucun plantage, aucun texte cassé ; une page trop large (B09).

## Comment remplir une fiche

1. L'écran où ça se passe, la version (Réglages › Aide › À propos), le téléphone.
2. Les étapes, une par ligne, depuis l'ouverture de l'appli.
3. Ce qu'on attendait, ce qu'on a eu, et une capture.
4. Combien de fois : toujours, souvent, une fois.
