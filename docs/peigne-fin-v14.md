# Peigne fin (V14, point 5) — 15 décembre

## Fait dans le code (bêta 13.1.17)

**L'inventaire du style (5 suite), d'après les maquettes v14-inventaire-02 à 08 :**
- Envoyer à l'écran : plus de phrases d'aide sous l'aperçu (Message et Dessin). L'explication du dessin est dans Aide › « Un dessin sur l'écran ».
- Installer le programme : plus de phrase sous Navigateur · Arduino.
- Compte : « Se déconnecter » et « Supprimer le compte » dans un même bloc blanc, centrés (retouche du 15/12). La ligne de l'e-mail sous les réglages n'est plus là.
- Réveils et son : « Réveils » est un petit titre gris avec « Ajouter » à droite. Plus de phrase « même sans Wi-Fi ».
- La maison : « Ajouter quelqu'un » en rond bleu avec un + et en texte bleu. Plus de phrase sous le bloc.
- Nouveau moment : feuille sur fond gris, pilule avec les icônes, les moments sous « Quand » dans un bloc blanc, Début, Fin et Durée en lignes.
- Me prévenir : feuille sur fond gris, blocs blancs, phrases raccourcies, « Comment » en petit titre.

**Une seule façon de bouger :** les durées encore écrites à la main passent par la grammaire de l'appli (src/motion.ts). Elles suivent donc la Vitesse des animations.
- Glisser d'un accueil à l'autre : le ressort de l'appli à la place du sien.
- Fondu des feuilles : 0,2 s.
- Raccourcis soulevés et grille qui change de hauteur : 0,2 s et 0,25 s.
- Panneau de recherche et feuilles de la carte : 0,25 s et 0,2 s.
- Bouton Actualiser : 0,3 s.

**Gardés exprès** (ce ne sont pas des gestes, ils ont leur propre rythme) :
- le train de l'intro et de la secousse ;
- le chargement ;
- la pulsation « en direct » ;
- le tremblement du code faux ;
- les mouvements de caméra de la carte.

## Déjà en place

- L'espace entre la pilule et la liste de l'accueil vaut 16 points depuis la V12.1 (il était de 30).

## Liste à cocher sur le téléphone (Malo)

| Page | À regarder |
|---|---|
| Accueil | glisser d'un accueil à l'autre (le nouveau ressort), l'espace au-dessus de la pilule, les gestes des pastilles |
| Raccourcis | glisser-déposer, changement de taille |
| Trajet | Me prévenir (nouvelle feuille), le tracé sur la carte |
| Programme | Nouveau moment (nouvelle feuille), les roues Début et Fin |
| Réveils et son | « Ajouter » à droite du titre |
| La maison | « Ajouter quelqu'un » |
| Compte | le bloc centré, Se déconnecter (confirmation) |
| Envoyer à l'écran | Message et Dessin sans phrases |
| Vue admin, Mes écrans | les essais restants de la revue du 12/12 |

Pour les gestes, le plus utile est une courte vidéo d'écran, que je décompose image par image. Le compteur d'images par seconde est dans Réglages › Développeur.
