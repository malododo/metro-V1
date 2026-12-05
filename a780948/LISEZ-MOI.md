## Gestes sur Android (émulateur)

| Essai | Résultat |
|---|---|
| L'accueil s'ouvre | ✅ |
| Les raccourcis sont là | ✅ |
| Un appui court ne déplace pas le raccourci | ✅ |
| Appui long → le menu apparaît | ✅ |
| Appui long → l'arc de taille apparaît | ✅ |
| L'arc change la taille (« − » apparaît) | ✅ |
| Toucher à côté ferme le menu | ✅ |
| Appui très long → le menu apparaît | ✅ |
| Glisser déplace le raccourci | ✅ |
| Carte : les images ratées ne montent pas | ❌ surface de la carte introuvable (SurfaceView[com.emergent.metroeink.cero7c/com.emergent.metroeink.cero7c.MainActivity]#202) |
| La carte demande ses tuiles au serveur | ✅ |
| Carte : l'élan est réglé (lancé et zoom qui continuent) | ❌ aucun réglage lu |
| La page Transport s'ouvre | ✅ |
| Transport : la ligne glissée change de place | ✅ |
| Transport : après le lâché, les lignes sont bien rangées | ✅ |
| Raccourci « Carte » en grand : les lignes sont dessinées | ✅ |
| Icône : la Signature est posée sur le téléphone | ✅ |

Photos : `a0-accueil`, `a1-raccourcis`, `b1-appui-court`, `c1-menu`, `c2-arc`, `c3-moins`, `c4-ferme`, `d1-tres-long`, `e1-deplace`, `f1-carte`, `f2-carte-deplacee`, `g1-transport`, `g2-transport-glisse`, `h1-carte-raccourci`, `i1-icone-classique`, `i2-icone-signature`, `i3-icone-liste-applis`

- a0-accueil.png : L'accueil au démarrage
- a1-raccourcis.png : « Mes transports » : les raccourcis au repos
- b1-appui-court.png : Un appui court : il s'ouvre, il ne bouge pas
- c1-menu.png : Appui long (0,9 s) puis lâché : le menu en verre et l'arc
- c2-arc.png : L'arc tiré à droite : le raccourci devient large
- c3-moins.png : « − » : il revient à sa taille
- c4-ferme.png : Toucher à côté : tout se ferme
- d1-tres-long.png : Appui très long (2,5 s) puis lâché : le menu quand même
- e1-deplace.png : Appui long puis glissé sur « Carte » : posé à sa nouvelle place
- f1-carte.png : La carte à Châtelet (zoom 16) : les lignes en tuiles
- f2-carte-deplacee.png : On fait glisser, on lance et on zoome la carte : les lignes suivent
- g1-transport.png : Réglages › Transport
- g2-transport-glisse.png : Une ligne glissée de « En réserve » vers le haut, puis lâchée
- h1-carte-raccourci.png : Le raccourci « Carte » en grand : les lignes et les stations comme sur la grande carte
- i1-icone-classique.png : Apparence › Icône : le style Classique
- i2-icone-signature.png : Apparence › Icône : le style Signature, Quai jaune
- i3-icone-liste-applis.png : La liste des applis du téléphone : OptiGo avec l'icône Signature
