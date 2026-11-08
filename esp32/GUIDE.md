# Metro — guide de montage de l'objet (FireBeetle ESP32 + écran e-ink 7,5")

## 1. Câblage

Les noms ci-dessous sont ceux **écrits sur la carte FireBeetle**.

| Écran e-Paper (connecteur 8 broches) | FireBeetle |
|---|---|
| VCC | 3V3 |
| GND | GND |
| DIN | MOSI |
| CLK | SCK |
| CS | D7 |
| DC | D2 |
| RST | D3 |
| BUSY | A1 |

| Option | Branchement |
|---|---|
| Bouton (change l'affichage, répète / arrête le réveil) | entre **D4** et **GND** (certaines FireBeetle, comme la 2 ESP32-E, ont déjà un bouton sur D4) |
| Buzzer **passif** (sonnerie du réveil) | broche + sur **MISO**, broche − sur **GND** |
| Batterie Li-Po | sur le connecteur JST de la carte. **Vérifiez la polarité +/− avant de brancher** : elle varie d'un fabricant à l'autre. |

Sans bouton, l'affichage se change depuis l'appli. Sans buzzer, le réveil s'affiche mais ne sonne pas.

> BUSY est branché sur A1 (GPIO 39). Si votre carte n'a pas cette broche, utilisez une autre entrée libre et changez `EPD_BUSY`.
>
> Si votre carte n'est pas une FireBeetle, changez `#define BOARD` en haut de `metro_display.ino`
> (`BOARD_WAVESHARE_DRIVER` ou `BOARD_GENERIC`) et adaptez les numéros de broches de cette section.

**Capteur de lumière (facultatif)** : une photorésistance (LDR) entre le 3,3 V et la broche **A2** (GPIO 34),
et une résistance de 10 kΩ entre A2 et GND. Puis Réglages › Affichage › Capteur de lumière : l'écran passe en fond
noir quand la pièce est sombre (et revient en clair quand elle s'éclaire).

## 2. Installation

1. Arduino IDE → gestionnaire de cartes : installer **esp32** (Espressif). Carte : « FireBeetle-ESP32 » (ou « ESP32 Dev Module »).
2. Gestionnaire de bibliothèques : **GxEPD2**, **U8g2_for_Adafruit_GFX** (installe Adafruit GFX), **ArduinoJson** (version 7), **WiFiManager** (tzapu).
3. Outils → **Partition Scheme → « Minimal SPIFFS (1.9MB APP with OTA/190KB SPIFFS) »**. Indispensable une fois :
   c'est ce qui permet ensuite les mises à jour par le Wi-Fi.
4. Dans l'appli : Réglages → « Programme de l'objet » (il contient déjà votre code d'appairage). Ouvrez-le, téléversez-le.
5. Au premier démarrage, rejoignez le réseau Wi-Fi **Quai-dheure** avec votre téléphone et choisissez votre Wi-Fi.
   Pour changer de Wi-Fi plus tard : maintenez le bouton BOOT de la carte 3 s en la branchant.

**Mises à jour par le Wi-Fi** : à chaque changement du programme, GitHub le compile (Actions → « Programme de l'objet »).
L'appli affiche alors une pastille rouge dans Réglages → « Mise à jour, QR code, bouton ». Un toucher sur « Mettre à jour
l'objet » : à sa prochaine connexion, l'objet télécharge la nouvelle version, l'installe et redémarre (environ 1 minute).
Si la mise à jour échoue (coupure, place insuffisante), l'ancienne version reste en place.

## 3. Utilisation

**Deux modes** (choisis dans l'appli, ou avec le bouton de l'objet) :

**Transport** — vos métros, RER et bus, dans votre ordre. Vous choisissez dans l'appli combien en afficher :

| Nombre | Mise en page |
|---|---|
| 1 (par défaut) | La maquette Figma : ligne et station, direction, les minutes en très grand, « Prochain métro 6:12 » à droite, « Partir dans 1 min », « Puis 6:15 · 6:18 » |
| 2 | Deux colonnes, chacune dans le même ordre |
| 3 | Trois rangées : station et « Partir dans … » à gauche, les minutes à droite |

En bas, sous un trait : l'heure à gauche, la météo à droite (désactivables). Option **fond noir**.
Une perturbation sur vos lignes transforme le trait en **bandeau noir** ; un message du téléphone s'écrit **au milieu du trait**.
Si de la pluie est annoncée dans les 12 h, « Pluie vers 17h » s'affiche à côté de la météo (réglable).

**Plusieurs lignes** : jusqu'à 8 (trajet principal + 7), autant de métros, de RER ou de bus que vous voulez.
L'appli propose les lignes proches de chez vous, à ajouter d'un geste (Transport › À proximité).

**Modèles** (Sur mesure) : Minimal, Transport, Info trafic, Voyage, Week-end, Agenda, Ma journée, Calendrier, Douceur,
Météo, Mosaïque, Vélo — un écran complet en un geste.

**Style de l'écran Transport** (Transport › Style), inspiré des afficheurs d'autres réseaux :

| Style | Ce qu'il affiche |
|---|---|
| Paris épuré (par défaut) | La mise en page ci-dessus, grandes minutes |
| Tableau des départs | Une ligne par départ : pastille de ligne, destination, minutes alignées en colonne, comme un quai de gare |
| Londres | La matrice lumineuse du métro de Londres : fond noir, « 1  La Défense      3 min », l'heure en grand dessous |

**Affichage** : police de l'écran (Helvetica, Moderne, Classique, Tableau à chasse fixe, Lucida, Journal, Dactylo,
Élégante, Pixel — les grands chiffres gardent leur dessin), coins arrondis dessinés sur l'écran (droits, ~5 mm ou ~9 mm), mise à jour toutes les 1, 2 ou 5 min.

4e choix, **Sur mesure** : l'écran est une grille de **4 × 4 cases**. Chaque case se règle à la taille voulue
(1 × 1, 2 × 1, 1 × 2, 2 × 2, 3 × 2, 2 × 3, 4 × 1… jusqu'à l'écran entier), se déplace avec des flèches, et son texte
s'adapte : dans une case étroite, les minutes rapetissent puis perdent leur unité plutôt que de déborder.
Les anciennes dispositions (grille 2 colonnes) sont converties automatiquement. Dispositions prêtes :

| Disposition | Cases |
|---|---|
| Grand + 2 infos (par défaut) | une grande case, deux petites en bas |
| Grand + bandeau | une grande case, une ligne en bas |
| Plein écran | une seule case |
| Deux moitiés | haut / bas |
| Grand + 2 cases | une demi-case en haut, deux en bas |
| Deux colonnes | gauche / droite |
| Colonnes + bandeau | deux colonnes, une ligne en bas |
| Quatre cases | 2 × 2 |

Chaque case suit la même anatomie : **une légende** (la station, « Vélib' »…), **la valeur en grand** juste dessous, **un détail**.
Les cases d'une même rangée ont donc leurs légendes et leurs valeurs alignées. Chaque widget s'adapte à sa case :
pied de page (une ligne), petite, large, haute ou grande. L'aperçu de l'appli est dessiné avec les mêmes positions que l'objet.

**Horloge** — 9 cadrans au choix :

| Cadran | Ce qu'il affiche |
|---|---|
| Numérique | L'heure en chiffres de réveil à segments (épais ou fins), avec ou sans zéro devant l'heure |
| Classique | L'heure en vrais chiffres, très grands (la police de 92 px agrandie deux fois, bords lissés) |
| Palettes | Les volets d'un tableau d'aéroport : chaque chiffre sur sa plaque noire fendue en son milieu |
| Aiguilles | Un cadran centré ; chiffres (aucun, 12-3-6-9, tous) et graduations au choix |
| Gare | L'horloge des quais : bâtons épais, aiguilles droites, aucun chiffre |
| En lettres | « il est / sept heures / et quart », arrondi aux 5 minutes |
| Grille | Une grille de lettres où les mots de l'heure s'allument (« IL EST SIX HEURES CINQ ») |
| Calendrier | Le jour du mois en très grand, le mois et l'heure dessous |
| Chevet | La grande heure et la date ; sous le trait, le réveil à gauche et la météo du jour à droite |

Options de l'horloge : **fond noir**, **date**, **météo**, **prochain réveil** (selon le cadran). Sans aucune info à côté,
le cadran à aiguilles se place au centre de l'écran.

- **Bouton, appui court** : Transport ⇄ Horloge. L'appli suit.
- **Bouton, appui long** (en mode Horloge) : cadran suivant (Numérique → Classique → Palettes → Aiguilles → Gare → En lettres → Grille → Calendrier → Chevet).
- **Deux appuis** : Domicile ⇄ Travail. **Trois appuis** : le QR code d'appairage (3 min), qu'un proche scanne avec l'appli.
  **Appui de 4 s** : tout recharger et redessiner.
- **Réveil qui sonne** : appui court = répéter (durée réglable), appui long = arrêter. Sans appui, il s'arrête seul après 2 min.
- **Son** (Réglages › Son) : 10 sonneries (Bips, Carillon, Oiseaux, Montée, Quai, Pulsation, et quatre airs classiques
  du domaine public : « Au matin » de Grieg, « Lettre à Élise » et « Ode à la joie » de Beethoven, « Gran Vals » de Tárrega),
  volume en 5 crans, « Écouter sur l'objet » pour l'essayer, petit clic à chaque appui du bouton (option),
  **carillon** discret à chaque heure pleine sur une plage choisie (9 h – 21 h par défaut).
- **Réveil progressif** (activé par défaut) : il commence au volume le plus bas et monte d'un cran toutes les 15 s,
  jusqu'au volume choisi.
- Le réveil est enregistré dans l'objet : il sonne même sans Wi-Fi, et pendant une pause ou les heures calmes.
- **Jusqu'à 4 réveils** (semaine, week-end…), chacun avec ses jours, sa répétition et son réveil progressif.
- **Réveil plus tôt si le trafic est perturbé** (option par réveil : 10, 15, 20 ou 30 min). Si une de vos lignes affichées
  est perturbée dans les 12 h avant la sonnerie, l'objet sonne plus tôt et écrit pourquoi (« Plus tôt : Trafic perturbé · RER A »).
  Il faut que l'objet ait pu se connecter au moins une fois dans la nuit (toutes les 15 min en mode horloge).
- **Écran selon l'heure** : par exemple Transports de 7 h à 9 h en semaine, votre horloge le reste du temps. Un appui sur
  le bouton reste prioritaire jusqu'au prochain changement prévu.
- **Message** (Accueil › Messages, le seul endroit pour en écrire) : écrit au milieu du trait du pied de page (pastille
  centrée en haut des horloges). Durée au choix (30 min à « sans fin »), signature, derniers messages en un geste,
  **message de chaque jour** (ex. « Pense à tes clés » de 7 h à 9 h en semaine) et **pensée du jour** quand il n'y a rien d'autre.
- **Widgets** (« Sur mesure ») : le widget « Un transport » suit le métro, le RER ou le bus de votre choix ;
  **Vélib'** donne vélos, vélos électriques et places libres de la station la plus proche (ou celle choisie).
- **Pause** (dans l'appli : 30 min, 1 h, 3 h) : l'écran se met en veille puis reprend tout seul.
- **Absence** (Veille → « Je pars en voyage ») : « Bon voyage · De retour le mardi 10 novembre ». Écran figé, réveils
  coupés (sauf si on les garde), une connexion par heure seulement ; tout reprend le matin du retour.
- **Bande du jour** : un mot discret posé sur le trait (en haut des horloges) quand il n'y a pas de message :
  « Anniversaire de Léa · 30 ans » pendant l'heure qui suit votre premier réveil (ou toute la journée),
  sinon le prochain rendez-vous du jour (« 14:30 · Dentiste »), lu dans l'agenda du téléphone.
- **Widget Agenda** (Sur mesure, ou modèle « Agenda ») : l'heure du prochain rendez-vous en grand, son titre, puis les suivants.
- **Fond noir la nuit** : du coucher au lever du soleil chez vous (calculé chaque jour). **Netteté de l'encre** : un
  rafraîchissement complet toutes les 15 min, 1 h ou 4 h efface les traces. **Lune** sur le cadran Calendrier,
  **lever et coucher du soleil** sous l'heure (Numérique, Classique, En lettres).
- **Minutes recalculées par l'objet** : il reçoit l'heure exacte des passages et décompte lui-même chaque minute. Sans
  Wi-Fi, l'écran reste juste jusqu'à 20 minutes.
- **Batterie** (Écran › Batterie) : la courbe heure par heure sur les deux dernières charges, 4 formes comme sur
  iPhone — barres, jauge, chiffres, anneau —, pourcentage à côté en option ; affichée toujours, si faible, ou jamais.
- **Photo de la semaine** (Écran › Photo de la semaine) : une photo du téléphone, convertie par le serveur en noir et blanc
  pointillé (800 × 480, 48 000 octets), gardée dans la carte ; affichée la nuit (heures calmes), le week-end ou toujours.
- **Dessin** (Écran › Dessin, ou Messages) : un dessin fait du doigt, affiché à la place de l'écran pendant 30 min
  à 24 h. Il passe avant la photo.
- **Les cases « Sur mesure »** ont toutes la même allure : un petit pictogramme et leur NOM en capitales, un trait fin
  dans les cases hautes, puis une valeur en grand ou une liste. Chacune s'adapte à sa taille : l'agenda devient une
  liste jour par jour (« DEMAIN », « VEN. 6 »), les anniversaires une liste (le jour J en grand), la météo une colonne
  heure par heure, le Vélib' le détail mécaniques / électriques / places.
- **Transport › À côté** : les départs à gauche, l'agenda ou les anniversaires (ou les deux) à droite, l'heure
  et la météo en bas, en un geste. Le mot du jour sur le trait ne répète pas une case déjà à l'écran.
- **En-têtes des cases** (Affichage › En-têtes) : discrets (le nom puis un trait fin) ou **bandeau noir** (le nom en
  blanc sur un bandeau arrondi).
- **Trois cases de plus** : **compte à rebours** (« Vacances · dans 12 jours », une date choisie, chaque année en option),
  **calendrier du mois** (aujourd'hui en noir, vos rendez-vous et anniversaires soulignés), **soleil et lune** (lever,
  coucher, durée du jour, gagnée ou perdue depuis la veille, phase de la lune).
- **Info trafic sans « … »** : le serveur prépare un résumé court du message (« Travaux : du 3 au 7 nov., 22h-6h,
  trafic interrompu entre Auber et Nation ») ; le bandeau noir passe sur deux lignes s'il y a la place, sinon le texte
  est raccourci au mot près, jamais coupé au milieu.
- **En écoute** (Écran › Musique) : le morceau lancé sur le téléphone s'écrit sur le trait (« ♪ Titre · Artiste »)
  pendant 30 s à 4 min (1 min par défaut), puis s'efface ; un nouveau morceau le remet. Il marche avec toutes les applis
  de musique d'Android (Spotify, Deezer, YouTube Music, Apple Music…) : l'appli lit le lecteur affiché dans les
  notifications. Il faut lui donner « l'accès aux notifications » (un bouton y mène) ; sur Android 13 et plus, pour une
  appli installée depuis un APK, il faut d'abord toucher ⋮ › « Autoriser les paramètres restreints » dans la fiche de
  l'appli. Seuls le titre et l'artiste sont envoyés, et seulement si l'option est activée. L'objet l'affiche à sa
  prochaine connexion (en général moins d'une minute).
- **Taille du texte** (Affichage) : « Grande » donne à chaque texte la taille au-dessus (les grands chiffres ne
  changent pas). L'écran à encre n'a pas de rétroéclairage : il n'y a pas de luminosité à régler.

- **Version 3.0 — styles de l'écran Transport** : *Tableau des départs* et *Londres* de 1 à 4 transports (un seul : il
  prend tout l'écran avec les passages suivants ; deux : deux grandes rangées ; quatre : rangées serrées). *Londres* existe
  sur fond noir ou blanc. Nouveau style **Gare** : les 8 prochains trains d'une grande gare (heure, train, destination, voie,
  retard, « Supprimé »).
- **Réseaux** : Île-de-France (métro, RER, **tous les trams et bus**), **Nancy** (Stan), **Nice** (Lignes d'Azur),
  **Lausanne** (tl) et toute la Suisse. Le réseau se choisit tout seul d'après l'adresse. Pastilles : rond (métro), carré
  arrondi (RER), **rectangle (bus)**, numéro entre deux barres (tram).
- **Cases « Sur mesure »** : on les fait glisser et on les agrandit directement sur l'aperçu. Nouvelles cases : *Pensée du
  jour*, *Qualité de l'air* (indice européen et pollens), *Fériés et vacances* (zone A, B ou C), *À faire* (liste cochable).
- **Réveil** : un son du téléphone (MP3, WAV, FLAC, OGG ; 12 s au plus) peut servir de sonnerie, et l'objet peut suivre le
  prochain réveil de l'appli Horloge du téléphone.
- **Dessin** : en plein écran (le téléphone en paysage) et avec du texte qu'on place du doigt.
- **Version 3.5 — un écran plus juste** :
  - **Une seule chose en bas de l'écran** : le message envoyé depuis le téléphone passe avant tout, puis une perturbation
    de vos lignes, puis la musique ou le mot du jour. Plus de bandeaux qui se chevauchent.
  - **Fond noir sans traces** : quand l'écran passe du blanc au noir (ou l'inverse, y compris la nuit), il se rafraîchit
    entièrement une fois, pour ne pas laisser d'image fantôme.
  - **Horaires** : si PRIM ne répond pas une fois, le serveur réessaie puis garde les derniers horaires reçus au lieu
    d'afficher des minutes de démonstration. **Météo** : si Open-Meteo ne répond pas, le serveur prend MET Norway (institut
    météo norvégien, gratuit, sans clé), puis la dernière météo connue — l'heure et la météo restent en bas de l'écran.
  - **Gare** : colonnes recalées (rien n'est coupé) et « · démo » dans le titre tant que la clé SNCF manque.
  - **Vérifier le serveur depuis GitHub** : onglet *Actions* › *Diagnostic* › *Run workflow* : il affiche l'état de PRIM,
    de la météo et des clés facultatives du serveur en ligne.

### Nouveautés de la 4.0 (programme de l'objet n°16)

  - **Le message en bas, partout** : dans tous les styles (épuré, tableau, Londres, gare, sur mesure) et sur toutes les
    horloges sauf la grille, le message du téléphone s'écrit en grand sur un trait en bas de l'écran. S'il y a aussi une
    perturbation, les deux s'affichent : le message au-dessus, le bandeau noir dessous.
  - **Horloges qui tiennent tout** : heure, date, météo, réveil et lever/coucher du soleil se rangent sur deux lignes
    sous l'heure (le soleil passe à côté du réveil), le message en bas ; rien ne se chevauche.
  - **Cases de toutes tailles** (Sur mesure) : de 1 × 1 à 4 × 4, chaque case adapte son contenu.
  - **Double appui sur le bouton = pause** ; avec une photo réglée sur « Pendant une pause », la photo s'affiche pendant
    la pause au lieu de l'écran blanc. La photo peut aussi s'afficher de telle à telle heure.
  - **Lieux** : les lignes de tous vos lieux (Domicile, Travail, Maison de vacances…) sont sur le même écran ; il n'y a
    plus de profil « Travail » qui remplaçait l'écran.
  - **Nancy et Nice** en temps réel sans clé ; **Lausanne** : les retards annoncés sont ajoutés à l'heure prévue.

### Clés à ajouter dans Render (facultatives)

| Variable | À quoi elle sert | Où l'obtenir |
|---|---|---|
| `RESEND_API_KEY` (+ `MAIL_FROM`) | E-mails du compte : code de confirmation, mot de passe oublié, alerte de connexion | resend.com, offre gratuite (100 e-mails/jour) ; `MAIL_FROM` = « Quai d'heure <bonjour@votre-domaine> » une fois le domaine vérifié |
| `SNCF_API_KEY` | Style **Gare** en France (trains en temps réel) ; sans elle, horaires de démonstration | numerique.sncf.com › API SNCF, gratuite |
| `PRIM_API_KEY` (déjà là) | Île-de-France : départs, **recherche** de stations et de lignes, **itinéraire**. Même clé, rien à ajouter. Quota de la partie « Navitia » : 1 000 appels/jour pour un nouveau jeton (le serveur garde ses réponses en cache) ; pour plus, demande une hausse dans « Ma consommation » sur prim.iledefrance-mobilites.fr | prim.iledefrance-mobilites.fr › Mon espace › jeton |
| `KEEP_AWAKE` | `0` pour couper le réveil automatique du serveur (voir ci-dessous) | — |

**Nancy** (Stan) et **Nice** (Lignes d'Azur) n'ont plus besoin de clé : depuis la 4.0, le serveur lit leurs horaires
ouverts (GTFS) et leur temps réel (GTFS-RT) publiés sur transport.data.gouv.fr. `NAVITIA_API_KEY` ne sert plus
(navitia.io ne donne d'ailleurs plus de clé gratuite). La Suisse (Lausanne, gares suisses, retards compris), la qualité
de l'air et les vacances scolaires n'ont besoin d'aucune clé non plus.

**Serveur toujours éveillé** : sur l'offre gratuite, Render endort le serveur après 15 min sans visite (≈ 50 s pour repartir).
Le serveur se rend désormais visite lui-même toutes les 10 min (adresse publique `RENDER_EXTERNAL_URL`, donnée par Render) :
une seule instance gratuite tient dans les 750 h offertes par mois. Si Render le refuse un jour, l'offre « Starter »
(≈ 7 $/mois) supprime la mise en veille.

## 4. Vélib'

Les disponibilités viennent de l'open data Vélib' Métropole (format GBFS, sans clé). L'adresse utilisée par le serveur est
`https://velib-metropole-opendata.smovengo.cloud/opendata/Velib_Metropole` : je n'ai pas pu la vérifier d'ici. Si elle ne
répond pas, le serveur affiche des données de démonstration (marquées « démo » dans l'appli) ; corrigez-la alors avec la
variable d'environnement `VELIB_GBFS_BASE` du serveur.

## 5. Sur batterie

- Les horloges n'utilisent le Wi-Fi que toutes les 15 min. Elles consomment bien moins que l'écran Transports.
- À chaque mise à jour, l'objet ne fait plus qu'**une seule requête** au serveur (au lieu de trois), et ne redessine l'écran
  que si quelque chose a vraiment changé.
- **Mode économie automatique** : sous 15 % de batterie, l'écran Transports se met à jour toutes les 3 min au lieu de chaque minute
  (`LOW_POWER_LEVEL`, `LOW_POWER_REFRESH`).
- Pour aller plus loin, passez `USE_DEEP_SLEEP` à `true` dans `metro_display.ino` : la carte dort entre deux mises à jour et le
  bouton la réveille. L'écran est alors rafraîchi entièrement à chaque réveil ; Waveshare conseille de ne pas descendre sous
  ~3 minutes entre deux rafraîchissements complets (`REFRESH_SECONDS` à 180).

Le pourcentage est estimé depuis la tension de la batterie (courbe Li-Po approchée) : il peut varier de quelques points.
Sans Wi-Fi pendant plusieurs jours, l'heure interne peut dériver de quelques minutes par nuit en veille profonde.
Avec le Wi-Fi, elle est recalée à chaque synchronisation.

## 6. Option : haut-parleur et chargeur à induction (étude)

**Haut-parleur (pour les sons du téléphone)**. Le buzzer passif joue les sons envoyés (8 000 échantillons/s par modulation
de largeur d'impulsion) mais le rendu reste grêle. Pour un vrai son : un petit ampli I2S **MAX98357A** (≈ 4 €) et un
haut-parleur 4 Ω 3 W de 28–40 mm (≈ 3 €), branchés sur BCLK, LRC, DIN (3 broches libres de l'ESP32) et 5 V. Le programme
devra alors envoyer le son par I2S plutôt que par PWM (quelques dizaines de lignes, non faites tant que le montage n'existe pas).

**Chargeur à induction sur le dessus**. Faisable, avec trois précautions :

| Point | Choix conseillé |
|---|---|
| Module | **Émetteur Qi 15 W** en carte nue (≈ 10–15 €, bobine de 45–50 mm) |
| Alimentation | **Séparée**, USB-C PD 20 W ou 9 V/2 A : ni l'ESP32 ni sa batterie ne peuvent fournir 15 W |
| Chaleur | Bobine à au moins 15 mm de l'écran e-ink (il n'aime pas dépasser 40 °C), plaque d'alu ou fentes d'aération |
| Épaisseur | +8 à 10 mm de boîtier ; dessus plat de 2–3 mm de plastique (pas de métal au-dessus de la bobine) |
| Interférences | Écart d'au moins 5 cm entre la bobine et l'antenne Wi-Fi de l'ESP32, câble d'alimentation torsadé |

Coût total : ≈ 25–30 € (module, chargeur secteur, câble). Le plus simple : un seul câble USB-C qui entre dans l'objet, un
petit séparateur qui alimente d'un côté le chargeur Qi, de l'autre le chargeur de batterie de l'ESP32.

## 7. Ce qui a été vérifié

Le programme a été compilé et exécuté **sur un ordinateur** avec des bibliothèques simulées et de vraies réponses du serveur :
le mode Transport à 1, 2 et 3 transports, les cadrans et leurs options, le fond noir, la batterie, le bouton (1, 2, 3 appuis,
appui long et très long), la sonnerie progressive, la répétition, plusieurs réveils, le réveil avancé, l'écran selon
l'heure, le message, la bande du jour, le widget Agenda, la lune, le soleil, l'absence, le QR code (relu par un lecteur
de QR codes), les minutes recalculées sans Wi-Fi, la demande de mise à jour, le widget Vélib', la pause, la veille.
GitHub le compile désormais avec la vraie chaîne ESP32 (Actions → « Programme de l'objet ») : si cette étape est rouge,
le message d'erreur s'y trouve. Il n'a pas encore tourné sur votre carte réelle. Si Arduino signale une erreur de compilation ou si un branchement ne donne
rien, envoyez-moi le message exact.
