// Tous les réglages, pour la recherche (10.0 : elle couvre les DEUX endroits et dit de quel côté est chaque réglage).
// « Réglages de l'écran » = ce que fait l'objet (app/mon-ecran.tsx) ; « Réglages du téléphone » = l'appli et le
// téléphone (app/settings.tsx). Un mot suffit (« alarme », « police », « nuit », « wifi »…) : les mots-clés couvrent
// les synonymes, la recherche ignore accents et majuscules. Le test frontend/scripts/check-settings.js vérifie que
// chaque entrée est rangée du côté où sa page est listée.
export type Side = "ecran" | "telephone";
export const SIDE_LABEL: Record<Side, string> = { ecran: "Réglages de l’écran", telephone: "Réglages du téléphone" };

// family : la rubrique (« L’objet ») ou la page (« Notifications ») où le réglage se trouve
export type SettingEntry = { label: string; side: Side; family: string; icon: string; tint: string; go: string; keys: string };

const C = { red: "#FF3B30", orange: "#FF9500", yellow: "#FFCC00", green: "#34C759", teal: "#30B0C7", blue: "#0A84FF", indigo: "#5856D6", purple: "#AF52DE", pink: "#FF2D55", gray: "#8E8E93" };

const E = (side: Side, family: string, label: string, icon: string, tint: string, go: string, keys: string): SettingEntry => ({ label, side, family, icon, tint, go, keys });

export const SETTINGS_INDEX: SettingEntry[] = [
  // ---- Réglages de l'écran › L'objet
  E("ecran", "L’objet", "Aspect de l’écran", "rectangle-horizontal", C.gray, "/reglages/ecran", "ecran affichage aspect police caracteres typo coins taille du texte gros texte objet encre rafraichissement nettete nettoyage"),
  E("ecran", "Aspect de l’écran", "Police de l’écran", "type", C.gray, "/reglages/police", "police font typo caracteres ecriture helvetica lettres taille du texte gros texte grand curseur chiffres plus gras epais lisible"),
  E("ecran", "Transport", "Informations", "info", C.blue, "/reglages/informations", "informations temps de marche passages suivants direct prevu temps reel pluie annoncee sous les minutes"),
  E("ecran", "Transport", "Séparation", "layout-grid", C.teal, "/reglages/separations", "separation des cases filets fins cases arrondies espace seul titres inverses cadres traits bandeaux relief pointilles etiquettes aere maison"),
  E("ecran", "Aspect de l’écran", "Barre d’info", "panel-bottom", C.orange, "/reglages/barre-info", "barre info bandeau perturbation grave alerte trafic rendez-vous agenda partir priorites alternance"),
  E("ecran", "Écrans", "Horloge", "clock", C.orange, "/reglages/horloge", "cadran montre heure soleil analogique numerique aiguilles"),
  E("ecran", "L’objet", "Réveils et son", "alarm-clock", C.red, "/reglages/reveils", "alarme reveil sonnerie matin snooze repetition lever debout"),
  E("ecran", "Réveils et son", "Diagnostic du réveil", "stethoscope", C.green, "/reglages/reveil-diagnostic", "reveil rate pas sonne probleme journal synchronise recu objet demarrage automatique batterie xiaomi copier"),
  E("ecran", "Aspect de l’écran", "Fond noir la nuit", "sunset", C.indigo, "/reglages/ecran-nuit", "sombre noir nuit coucher soleil inverser"),
  E("ecran", "Aspect de l’écran", "Capteur de lumière", "lightbulb", C.yellow, "/reglages/ecran-nuit", "lumiere luminosite piece sombre photoresistance"),
  E("ecran", "Aspect de l’écran", "Pause", "pause", C.orange, "/reglages/ecran-veille", "pause veille eteindre ecran allume economie"),
  E("telephone", "Mes lieux", "Absence et voyage", "plane", C.teal, "/departs", "voyage vacances absent absence parti retour"),
  E("ecran", "Réveils et son", "Son", "volume-2", C.orange, "/reglages/reveils", "volume sonnerie bip melodie carillon musique du reveil"),
  E("ecran", "L’objet", "Batterie", "battery-medium", C.green, "/reglages/batterie", "charge autonomie pile recharger"),
  E("ecran", "L’objet", "Installer le programme", "cpu", C.indigo, "/reglages/installer", "televerser téléverser arduino usb cable navigateur chrome flasher installer programme"),
  E("ecran", "Réglages de l’écran", "L’objet", "rectangle-horizontal", C.gray, "/reglages/objet", "wifi wi-fi connexion connecte programme firmware mise a jour code appairage qr bouton"),
  // ---- Réglages de l'écran › Ce que l'écran montre
  E("ecran", "Ce que l’écran montre", "Envoyer à l’écran", "send", C.teal, "/reglages/envoyer", "envoyer message mot texte bandeau ecrire pensee du jour"),
  E("ecran", "Envoyer à l’écran", "Dessin", "pencil", C.pink, "/reglages/envoyer?tab=dessin", "dessiner croquis"),
  E("ecran", "Envoyer à l’écran", "Photo", "image", C.teal, "/reglages/envoyer?tab=photo", "image cadre photo souvenir"),
  E("ecran", "Ce que l’écran montre", "Agenda", "calendar-days", C.pink, "/reglages/agenda", "calendrier rendez-vous google outlook evenement"),
  E("ecran", "Agenda", "Anniversaires", "cake", C.purple, "/reglages/anniversaires", "fete anniversaire age"),
  E("ecran", "Agenda", "Tâches", "list-checks", C.orange, "/reglages/agenda", "google tasks a faire liste courses todo"),
  E("ecran", "Ce que l’écran montre", "Messages du téléphone", "message-square", C.blue, "/reglages/notifs", "musique mails gmail spotify deezer"),
  E("ecran", "Messages du téléphone", "Mails", "mail", C.blue, "/reglages/notifs", "email courriel gmail outlook"),
  E("ecran", "Messages du téléphone", "Musique", "music", C.pink, "/reglages/notifs", "spotify deezer lastfm last.fm chanson en ecoute"),
  // ---- Réglages de l'écran › Écrans
  E("ecran", "Écrans", "Transport", "train-front", C.blue, "/reglages/transport", "lignes sur l ecran nombre ordre departs direct prevu temps reel"),
  E("ecran", "Transport", "Style", "sparkles", C.pink, "/reglages/style", "style tableau londres gare epure quai sur mesure theme apparence"),
  E("ecran", "Écrans", "Maison", "house", C.green, "/screen-editor?screen=home", "maison cases cadres modeles famille"),
  E("ecran", "Accueil", "Programme", "calendar-clock", C.purple, "/reglages/planning", "programme des ecrans horaire moment heure automatique changer ecran maison horloge transport semaine week-end nuit veille sommeil heures calmes horloge de nuit"),
  // ---- sur l'accueil : Programme, Mes lieux (et le temps de marche)
  E("telephone", "Mes transports", "Mes lieux", "map-pin", C.teal, "/departs", "station arret ligne lieu domicile travail adresse mes departs"),
  E("ecran", "Mes lieux", "Temps de marche", "footprints", C.purple, "/reglages/marche", "marche pied pas minutes chrono marge quai"),
  // ---- Réglages de l'écran › Partage
  E("ecran", "L’objet", "Famille et partage", "users", C.purple, "/reglages/partage", "partager famille invite proche"),
  E("ecran", "L’objet", "Code PIN", "lock", C.gray, "/reglages/code", "code pin securite verrou"),

  // ---- Réglages du téléphone › Compte
  E("telephone", "Compte", "Compte", "user-round", C.orange, "/reglages/compte", "profil connexion e-mail ville pas photo anniversaire"),
  // V12.1 (point 6) : les sous-pages du compte
  E("telephone", "Compte", "Moi", "user-round", C.orange, "/reglages/compte?vue=moi", "nom prenom photo anniversaire ville pas couleur rond"),
  E("telephone", "Compte", "Adresse e-mail", "mail", C.indigo, "/reglages/compte?vue=email", "e-mail adresse confirmer code"),
  E("telephone", "Compte", "Mot de passe et appareils", "key-round", C.gray, "/reglages/compte?vue=securite", "mot de passe securite deconnecter appareils"),
  E("telephone", "Compte", "Exporter ou restaurer", "cloud-upload", C.blue, "/reglages/compte?vue=sauvegarde", "sauvegarde exporter restaurer fichier"),
  E("telephone", "Compte", "Couleur de mon profil", "palette", C.purple, "/reglages/compte?vue=moi", "couleur profil rond avatar"),
  E("telephone", "Mon écran", "Mes écrans", "monitor", C.blue, "/reglages/objets", "objets appareils ajouter renommer oublier"),
  // ---- Réglages du téléphone › Ce téléphone (V10, version B : des pages réunies)
  E("telephone", "Mes transports", "Notifications", "bell", C.red, "/reglages/notifications", "alerte rappel trafic prevenir notification notifications"),
  E("telephone", "Notifications", "Heures de silence", "moon", C.indigo, "/reglages/notifications", "silence nuit ne pas deranger calme dormir"),
  E("telephone", "Notifications", "Trafic du matin", "triangle-alert", C.red, "/reglages/notifications", "trafic perturbation greve travaux ligne incident"),
  E("telephone", "Notifications", "Partir pour mes rendez-vous", "calendar-days", C.pink, "/reglages/notifications", "rendez-vous rappel calendrier agenda partir quand ligne"),
  E("telephone", "Notifications", "Dernier métro", "moon-star", C.indigo, "/reglages/notifications", "dernier metro soir rentrer"),
  E("telephone", "Notifications", "Réveil du téléphone", "alarm-clock", C.orange, "/reglages/reveil-telephone", "horloge alarme telephone android relier suivre reveil du telephone heure du coucher heures suivies"),
  E("telephone", "L’appli", "Widgets", "layout-dashboard", C.indigo, "/widgets", "ecran d'accueil android widget widgets"),
  E("telephone", "Mes transports", "La maison", "house", C.orange, "/reglages/maison", "famille foyer depart du matin qui rentre prevenir la maison entree objet"),
  E("telephone", "La maison", "Les départs du matin", "monitor", C.blue, "/reglages/maison", "depart matin famille objet entree"),
  E("telephone", "La maison", "Qui rentre", "house", C.orange, "/reglages/maison", "rentrer arrivee prevenir maison partage trajet"),
  E("telephone", "Widgets", "Créer un widget", "sparkles", C.indigo, "/widgets?tab=creer", "decrire compose mes mots widget meteo metro du matin"),
  E("telephone", "Widgets", "Apparence des widgets", "layout-dashboard", C.indigo, "/widgets", "widget clair sombre minutes heures toucher xiaomi hyperos demarrage automatique batterie"),
  E("telephone", "Ce téléphone", "Carte", "map", C.green, "/carte?want=lines", "plan carte stations arrets autour ou trouver"),
  E("telephone", "Mes transports", "Réglages de la carte", "map", C.green, "/reglages/carte", "carte ouvrir sur ma position mode sombre rues 3d gestes station hors ligne"),
  E("telephone", "Carte", "Ouvrir sur", "navigation", C.blue, "/reglages/carte", "carte ouvrir position maison derniere"),
  E("telephone", "Carte", "Mode sombre de la carte", "moon", C.indigo, "/reglages/carte", "carte sombre nuit"),
  E("telephone", "Carte", "Noms des rues et 3D", "type", C.orange, "/reglages/carte", "carte rues noms batiments 3d"),
  E("telephone", "Carte", "Bouger la carte", "hand", C.pink, "/reglages/carte-bouger", "carte tourner deux doigts elan"),
  E("telephone", "Carte", "Station touchée", "bell", C.orange, "/reglages/carte-station", "carte station prevenir"),
  E("telephone", "Ce téléphone", "Itinéraire", "route", C.blue, "/itineraire", "trajet aller chemin"),
  // ---- Réglages du téléphone › L'appli
  E("telephone", "L’appli", "Apparence", "palette", C.blue, "/reglages/apparence", "theme couleur sombre clair accent police de l'appli apparence icone"),
  E("telephone", "Apparence", "Thème sombre", "moon", C.indigo, "/reglages/apparence", "sombre dark nuit clair automatique"),
  E("telephone", "Apparence", "Couleur", "palette", C.blue, "/reglages/couleur", "couleur accent bleu rose vert ma ligne pastilles"),
  E("telephone", "Apparence", "Police", "type", C.gray, "/reglages/police-appli", "police de l'appli ecriture caracteres inter manrope"),
  E("telephone", "Apparence", "Fond de l’accueil", "map", C.teal, "/reglages/fond-accueil", "fond de l accueil plan de metro cercle bandeau bleu entete lignes intensite ville"),
  E("telephone", "Apparence", "Icône", "app-window", C.gray, "/reglages/icone", "icone logo appli saison noel ete"),
  E("telephone", "Apparence", "Langue", "languages", C.blue, "/reglages/langue", "langue language idioma lingua sprache english espanol portugues russe hindi chinois nederlands turkce japonais coreen traduction"),
  E("telephone", "L’appli", "Accessibilité", "accessibility", C.blue, "/reglages/accessibilite", "accessibilite gros texte taille police lisible contraste animations vibrations lecteur d'ecran malvoyant"),
  E("telephone", "Accessibilité", "Gros texte", "a-large-small", C.blue, "/reglages/accessibilite", "gros texte grand taille police lire lisible"),
  E("telephone", "Accessibilité", "Réduire les animations", "move", C.purple, "/reglages/accessibilite", "animations mouvement rebond reduire"),
  E("telephone", "Accessibilité", "Vitesse des animations", "gauge", C.teal, "/reglages/accessibilite", "vitesse animations rapide lent lente douce transitions trop vite ralentir"),
  E("telephone", "Accessibilité", "Contraste renforcé", "contrast", C.gray, "/reglages/accessibilite", "contraste lisible gris fonce net malvoyant"),
  E("telephone", "Accessibilité", "Vibrations", "vibrate", C.orange, "/reglages/accessibilite", "vibrer vibration haptique"),
  E("telephone", "Accessibilité", "Lire les départs en phrases", "audio-lines", C.green, "/reglages/accessibilite", "lecteur d'ecran talkback voiceover voix lire aveugle malvoyant"),
  E("telephone", "Mes transports", "Horaires", "map", C.orange, "/reglages/donnees", "donnees horaires temps reel confidentialite"),
  E("telephone", "Horaires", "Source des horaires", "radio-tower", C.green, "/reglages/donnees", "serveur temps reel demo cle prim api render"),
  E("telephone", "L’appli", "Hors ligne", "wifi-off", C.gray, "/reglages/hors-ligne", "hors ligne sans reseau carte precharger region zone telecharger stockage wifi supprimer attente envoi"),
  E("telephone", "À propos", "Confidentialité", "shield", C.blue, "/reglages/confidentialite", "vie privee donnees"),
  E("telephone", "Confidentialité", "Utiliser ma position", "locate", C.blue, "/reglages/confidentialite", "position localisation gps ou je suis"),
  E("telephone", "L’appli", "Labo", "flask-conical", C.purple, "/reglages/labo", "labo beta test experimental essai fonctions trajet en direct depart automatique ok google affluence rame grain encre retard partager lucioles"),
  E("telephone", "Réglages du téléphone", "À propos", "info", C.gray, "/reglages/apropos", "a propos aide infos version mise a jour nouveautes presentation tutoriel quai"),
  E("telephone", "À propos", "Revoir la présentation", "play", C.teal, "/reglages/apropos", "presentation tutoriel visite bulles revoir"),
  E("telephone", "À propos", "Nouveautés", "star", C.orange, "/reglages/nouveautes", "nouveau version mise a jour"),
  E("telephone", "À propos", "Aide", "life-buoy", C.green, "/reglages/aide", "aide support appeler contact question"),
  E("telephone", "Aide", "Signaler un souci", "message-square-warning", C.orange, "/reglages/aide?report=1", "bug souci probleme signaler journal diagnostic"),
  E("telephone", "À propos", "Mise à jour de l’appli", "refresh-cw", C.blue, "/reglages/mise-a-jour", "mise a jour appli application nouvelle version telecharger installer automatique ota update"),
  E("telephone", "À propos", "Programme bêta", "flask-conical", C.purple, "/reglages/beta", "beta testeur tester code invitation avant tout le monde"),
  E("telephone", "À propos", "Temps réel", "radio", C.green, "/reglages/temps-reel", "temps reel en direct live minutes reseaux villes couverture grandes villes horaires prevus gtfs siri"),
  E("telephone", "À propos", "Couverture", "map", C.blue, "/reglages/couverture", "couverture toute la france regions communes habitants reseaux horaires cars regionaux ter transport data gouv"),
];

/** « Réglages de l’écran › L’objet » : où le réglage est rangé (en français ; chaque morceau se traduit) */
export function whereOf(e: SettingEntry): string {
  return e.family === SIDE_LABEL[e.side] ? e.family : `${SIDE_LABEL[e.side]} › ${e.family}`;
}

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Les réglages qui répondent à une recherche ; label = le libellé déjà traduit (on cherche dans les deux langues)
export function searchSettings(q: string, label: (s: string) => string): SettingEntry[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_INDEX.map((e, i) => {
    const hay = fold(`${e.label} ${label(e.label)} ${e.family} ${label(e.family)} ${e.keys} ${label(e.keys)}`); // les mots-clés aussi, dans la langue de l’appli
    const title = fold(`${e.label} ${label(e.label)}`);
    if (!words.every((w) => hay.includes(w))) return null;
    // d'abord les titres qui commencent par le mot, puis ceux qui le contiennent, puis les synonymes
    const score = words.every((w) => title.startsWith(w) || title.includes(` ${w}`)) ? 0 : words.every((w) => title.includes(w)) ? 1 : 2;
    return { e, score, i };
  })
    .filter((x): x is { e: SettingEntry; score: number; i: number } => !!x)
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .map((x) => x.e);
}

/** Les mots qui ont mené aux résultats sans être dans leur titre (« Aussi trouvé avec : alarme ») */
export function synonymsHit(q: string, found: SettingEntry[], label: (s: string) => string): string[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  return words.filter((w) => found.length > 0 && !found.some((e) => fold(`${e.label} ${label(e.label)}`).includes(w)));
}
