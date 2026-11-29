# V11 · Lot 6 · Qualité (ajouté au doc V11 le 29 novembre)

### Q01 · Sécurité de l’appli et des comptes

**Pourquoi :** un compte, un objet et des réglages doivent n’être lisibles et modifiables que par leur propriétaire.

**Ce que je fais :** un audit d’abord, rapport avant toute correction sensible : connexion Google et e-mail, durée et renouvellement des sessions, déconnexion partout, suppression du compte et de ses données ; code PIN (essais, blocage) ; ce qui est rangé dans le coffre sécurisé du téléphone ; chaque route du serveur vérifie à qui appartient l’objet ; limites d’appels et contrôle de ce qui est envoyé ; en-têtes HTTPS de Caddy, ports ouverts, mises à jour de Debian, sauvegarde de la base ; aucune clé dans le code ni dans l’historique Git (elles restent dans les fichiers d’environnement, jamais envoyées ici) ; signature des mises à jour à distance. Puis les corrections urgentes.

**On vérifie :** lire ou changer l’objet d’un autre compte avec son propre jeton : refusé ; session expirée ; compte supprimé : plus rien sur le serveur.

### Q02 · Passer d’un accueil à l’autre

**Pourquoi :** quand on glisse vers « Mon écran » ou « Mes transports », la page monte au lieu de changer d’accueil dès que le geste part un peu en biais.

**Ce que je fais :** cause trouvée : le glissement est fait à la main en JavaScript et ne se déclenche que si le geste est 1,6 fois plus large que haut ; le défilement vertical prend alors le geste et ne le rend plus, et les zones qui défilent de côté (aperçu des trois écrans, pastilles « Où allez-vous ? ») l’attrapent aussi. Je le remplace par la gestion des gestes native (déjà dans l’appli) : la direction est choisie dans les premiers millimètres et ne change plus ; un petit coup rapide suffit ; la page suit le doigt sans retard ; au bout de l’aperçu des écrans, le geste passe à l’accueil voisin.

**On vérifie :** gestes à 10°, 20°, 30°, lents et rapides, sur les deux accueils, en captures automatiques ; sur ton téléphone ensuite.

### Q03 · Chasse au bug

**Pourquoi :** des bugs se voient seulement dans des cas rares.

**Ce que je fais :** le registre (B01…) complété, chaque bug avec étapes, attendu, obtenu et capture ; chaque page passée en captures automatiques dans les cas difficiles (hors ligne, premier lancement, sans objet, mode sombre, très grand texte, anglais, réseau lent) ; l’appli touchée partout au hasard pour trouver ce qui plante ; les erreurs du serveur relues ; un test pour chaque bug corrigé.

### Q04 · L’icône et la couleur partout

**Pourquoi :** l’icône choisie (Apparence › Icône) ne change pas tout : la notification reste bleue, les raccourcis de l’icône gardent « Quai » noir, pas d’icône à thème Android (HyperOS, Android 13+), écran d’ouverture et fond d’icône noirs, widgets sans couleur, quelques bleus écrits en dur dans l’appli.

**Ce que je fais :** un inventaire de chaque endroit avec capture avant/après pour chaque couleur ; tout ce qui est dans l’appli suit la couleur choisie ; icônes monochromes, raccourcis par icône, couleur des notifications, écran d’ouverture.

**Mon avis :** les parties Android (notification, raccourcis, icône à thème, écran d’ouverture) ne se voient qu’avec le nouvel APK, après le 1er décembre.

### Q05 · Stabilité, fluidité, animations de l’appli

**Pourquoi :** l’appli doit répondre comme une appli iOS.

**Ce que je fais :** mesurer d’abord : temps d’ouverture de chaque page, images par seconde, rendus inutiles, requêtes en double ; puis animations sur le fil natif (feuilles, onglets, raccourcis, interrupteurs), listes légères, données du cache affichées tout de suite puis mises à jour, mêmes courbes et durées partout. Un tableau avant/après par page.

### Q06 · La carte, aussi fluide qu’iOS ou Google Maps

**Pourquoi :** la carte tourne dans une page web à l’intérieur de l’appli : c’est la principale limite (retard au toucher, saccades au zoom).

**Ce que je fais :** étape 1, tout de suite : données plus légères, tracés simplifiés par zoom, aucun échange appli-carte pendant le geste, stations dessinées par la carte elle-même, toucher d’une station plus rapide, ouverture au dernier endroit sans recharger. Étape 2 : la carte en natif (même carte MapLibre, sans page web), la vraie fluidité de Google Maps.

**Mon avis :** l’étape 2 demande un nouvel APK et un gros chantier : je te la présente comme une décision à prendre avant de la lancer.

### Q07 · Code optimisé

**Pourquoi :** du code ne sert plus, des fichiers sont trop gros.

**Ce que je fais :** retirer le code mort (pages et composants d’avant, traductions et images inutilisées) ; découper les très gros fichiers (serveur, itinéraire, carte, accueil) sans changer ce qu’ils font, tests à l’appui ; alléger l’appli et les mises à jour ; un seul endroit pour un même calcul. En continu, sous chaque point.

## État au 29 novembre

| Point | État | Preuve |
|---|---|---|
| Q01 Sécurité | Fait (serveur, comptes, en-têtes, sauvegarde de la base). SSH du serveur et clé de l'objet : à décider ensemble. | docs/securite-v11.md, tests test_q01_security.py et test_guard_q01.py, relevé « etat » |
| Q02 Accueils | Fait. Web : 28 gestes sur 28 comme attendu (avant : 16). Téléphone : gestion des gestes native, à essayer sur le téléphone (le banc ne la simule pas). | captures q02 |
| Q03 Chasse au bug | Fait : 68 pages × normal, sombre, anglais ; réseau lent ; premier lancement. 2 bugs corrigés (B09, B10). | captures q03, docs/bugs-v11.md |
| Q04 Icône et couleur | Fait dans l'appli (vérifié en « Rose ») ; notifications et raccourcis de l'icône : avec l'APK. | captures q04 |
| Q05 Fluidité | Mesuré (≈ 60 images/s partout sauf la carte) ; tuiles en fondu natif ; traductions chargées seulement hors français. | captures q05 |
| Q06 Carte | Étape 1 faite (rien pendant le geste, réseau entier, stations sur leurs lignes, pas de copies du monde). Étape 2 (carte native) : à décider. | captures v11g |
| Q07 Code | Code mort retiré (3 composants, 260 Ko d'images). Découpage du serveur (8 500 lignes) : après la publication, pour ne rien casser juste avant. | |
