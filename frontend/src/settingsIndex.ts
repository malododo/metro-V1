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
  E("ecran", "L’objet", "Écran", "rectangle-horizontal", C.gray, "/reglages/ecran", "ecran affichage police caracteres typo coins taille du texte gros texte objet encre rafraichissement nettete nettoyage"),
  E("ecran", "Écran", "Police de l’écran", "type", C.gray, "/reglages/police", "police font typo caracteres ecriture helvetica lettres taille du texte gros texte grand curseur chiffres plus gras epais lisible"),
  E("ecran", "Écran", "Séparations", "layout-grid", C.gray, "/reglages/separations", "separation des cases filets fins cases arrondies espace seul titres inverses cadres traits bandeaux relief pointilles etiquettes aere maison"),
  E("ecran", "Écran", "Barre d’info", "panel-bottom", C.orange, "/reglages/barre-info", "barre info bandeau perturbation grave alerte trafic rendez-vous agenda partir priorites alternance"),
  E("ecran", "L’objet", "Horloge", "clock", C.orange, "/reglages/horloge", "cadran montre heure soleil analogique numerique aiguilles"),
  E("ecran", "L’objet", "Réveils", "alarm-clock", C.red, "/reglages/reveils", "alarme reveil sonnerie matin snooze repetition lever debout"),
  E("ecran", "Réveils", "Diagnostic du réveil", "stethoscope", C.green, "/reglages/reveil-diagnostic", "reveil rate pas sonne probleme journal synchronise recu objet demarrage automatique batterie xiaomi copier"),
  E("ecran", "L’objet", "Veille et nuit", "moon", C.indigo, "/reglages/veille", "veille nuit sommeil dormir eteindre pause economie heures calmes horloge de nuit"),
  E("ecran", "Veille et nuit", "Fond noir la nuit", "sunset", C.indigo, "/reglages/veille", "sombre noir nuit coucher soleil inverser"),
  E("ecran", "Veille et nuit", "Capteur de lumière", "lightbulb", C.yellow, "/reglages/veille", "lumiere luminosite piece sombre photoresistance"),
  E("ecran", "Veille et nuit", "Absence et voyage", "plane", C.teal, "/reglages/veille", "voyage vacances absent absence parti retour"),
  E("ecran", "L’objet", "Son", "volume-2", C.orange, "/reglages/son", "volume sonnerie bip melodie carillon musique du reveil"),
  E("ecran", "L’objet", "Batterie", "battery-medium", C.green, "/reglages/batterie", "charge autonomie pile recharger"),
  E("ecran", "L’objet", "Wi‑Fi et mise à jour", "wifi", C.green, "/reglages/objet", "wifi wi-fi connexion connecte programme firmware mise a jour code appairage qr bouton"),
  // ---- Réglages de l'écran › Sur l'écran
  E("ecran", "Sur l’écran", "Message", "message-square", C.green, "/reglages/message", "message mot texte bandeau ecrire pensee du jour"),
  E("ecran", "Sur l’écran", "Dessin", "pencil", C.yellow, "/reglages/dessin", "dessiner croquis"),
  E("ecran", "Sur l’écran", "Photo", "image", C.teal, "/reglages/photo", "image cadre photo souvenir"),
  E("ecran", "Sur l’écran", "Agenda", "calendar-days", C.pink, "/reglages/agenda", "calendrier rendez-vous google outlook evenement"),
  E("ecran", "Sur l’écran", "Anniversaires", "cake", C.purple, "/reglages/anniversaires", "fete anniversaire age"),
  E("ecran", "Sur l’écran", "Tâches", "list-checks", C.orange, "/reglages/taches", "google tasks a faire liste courses todo"),
  E("ecran", "Sur l’écran", "Messages reçus", "message-circle", C.green, "/reglages/messages", "whatsapp sms telegram signal messenger texto"),
  E("ecran", "Sur l’écran", "Mails", "mail", C.blue, "/reglages/mails", "email courriel gmail outlook"),
  E("ecran", "Sur l’écran", "Musique", "music", C.pink, "/reglages/musique", "spotify deezer chanson en ecoute"),
  // ---- Réglages de l'écran › Écrans
  E("ecran", "Écrans", "Transport", "train-front", C.blue, "/reglages/transport", "style tableau londres gare epure quai magazine minimal gros texte theme lignes departs direct prevu temps reel"),
  E("ecran", "Écrans", "Écran Maison", "house", C.green, "/screen-editor?screen=home", "maison cases cadres modeles famille"),
  E("ecran", "Écrans", "Programme des écrans", "calendar-clock", C.purple, "/reglages/planning", "horaire plage heure automatique changer ecran maison horloge transport"),
  // ---- Réglages de l'écran › Mes trajets
  E("ecran", "Mes trajets", "Lieux et départs", "map-pin", C.teal, "/departs", "station arret ligne lieu domicile travail adresse mes departs"),
  E("ecran", "Mes trajets", "Temps de marche", "footprints", C.purple, "/reglages/marche", "marche pied pas minutes chrono marge quai"),
  // ---- Réglages de l'écran › Partage
  E("ecran", "Partage", "Famille et partage", "users", C.purple, "/reglages/partage", "partager famille invite proche"),
  E("ecran", "Partage", "Code PIN", "lock", C.gray, "/reglages/code", "code pin securite verrou"),

  // ---- Réglages du téléphone › Compte
  E("telephone", "Compte", "Compte", "user-round", C.orange, "/reglages/compte", "profil connexion mot de passe e-mail ville pas photo"),
  E("telephone", "Compte", "Mes écrans", "monitor-smartphone", C.blue, "/reglages/objets", "objets appareils ajouter renommer oublier"),
  // ---- Réglages du téléphone › Téléphone
  E("telephone", "Téléphone", "Notifications", "bell", C.red, "/reglages/notifications", "alerte rappel trafic prevenir notification"),
  E("telephone", "Notifications", "Heures de silence", "moon", C.indigo, "/reglages/notifications", "silence nuit ne pas deranger calme dormir"),
  E("telephone", "Notifications", "Alerte trafic du matin", "triangle-alert", C.red, "/reglages/notifications", "trafic perturbation greve travaux ligne incident"),
  E("telephone", "Notifications", "Rappels de l’agenda", "calendar-days", C.pink, "/reglages/notifications", "rendez-vous rappel calendrier agenda"),
  E("telephone", "Notifications", "Dernier métro", "moon-star", C.indigo, "/reglages/notifications", "dernier metro soir rentrer"),
  E("telephone", "Téléphone", "Widgets", "layout-dashboard", C.indigo, "/widgets", "ecran d'accueil android widget"),
  E("telephone", "Widgets", "Créer un widget", "sparkles", C.indigo, "/widget-creer", "decrire compose mes mots widget meteo metro du matin"),
  E("telephone", "Widgets", "Apparence des widgets", "layout-dashboard", C.indigo, "/widgets", "widget clair sombre minutes heures toucher xiaomi hyperos demarrage automatique batterie"),
  E("telephone", "Téléphone", "Suivre le réveil du téléphone", "alarm-clock", C.orange, "/reglages/reveil-telephone", "horloge alarme telephone android relier suivre reveil du telephone heure du coucher heures suivies"),
  E("telephone", "Téléphone", "Carte", "map", C.green, "/reglages/carte", "precharger hors ligne region telecharger tuiles fluide zoom stockage wifi plans"),
  E("telephone", "Téléphone", "Raccourcis", "layout-grid", C.indigo, "/reglages/raccourcis", "raccourcis tuiles accueil page telephone choisir ordre fiches horaires rentrer maison meteo velib reveil message mode nuit"),
  E("telephone", "Téléphone", "Mode tableau", "tablet", C.teal, "/reglages/tableau", "tablette plein ecran grand mur ordinateur veilleuse horloge oled"),
  E("telephone", "Téléphone", "Page Téléphone", "layout-list", C.teal, "/dashboard?customize=1", "personnaliser blocs ordre autour de moi raccourcis aujourd'hui accueil"),
  E("telephone", "Téléphone", "Carte", "map", C.green, "/carte?want=lines", "plan carte stations arrets autour ou trouver"),
  E("telephone", "Téléphone", "Itinéraire", "route", C.blue, "/itineraire", "trajet aller chemin"),
  // ---- Réglages du téléphone › Appli
  E("telephone", "Appli", "Apparence", "palette", C.blue, "/reglages/apparence", "theme couleur sombre clair accent police de l'appli"),
  E("telephone", "Apparence", "Thème sombre", "moon", C.indigo, "/reglages/apparence", "sombre dark nuit clair automatique"),
  E("telephone", "Appli", "Icône", "app-window", C.gray, "/reglages/icone", "icone logo appli saison noel ete"),
  E("telephone", "Appli", "Langue", "languages", C.blue, "/reglages/langue", "langue language idioma lingua sprache english espanol portugues russe hindi chinois nederlands turkce japonais coreen traduction"),
  E("telephone", "Appli", "Accessibilité", "accessibility", C.blue, "/reglages/accessibilite", "accessibilite gros texte taille police lisible contraste animations vibrations lecteur d'ecran malvoyant"),
  E("telephone", "Accessibilité", "Gros texte", "a-large-small", C.blue, "/reglages/accessibilite", "gros texte grand taille police lire lisible"),
  E("telephone", "Accessibilité", "Réduire les animations", "move", C.purple, "/reglages/accessibilite", "animations mouvement rebond reduire"),
  E("telephone", "Accessibilité", "Contraste renforcé", "contrast", C.gray, "/reglages/accessibilite", "contraste lisible gris fonce net malvoyant"),
  E("telephone", "Accessibilité", "Vibrations", "vibrate", C.orange, "/reglages/accessibilite", "vibrer vibration haptique"),
  E("telephone", "Accessibilité", "Lire les départs en phrases", "audio-lines", C.green, "/reglages/accessibilite", "lecteur d'ecran talkback voiceover voix lire aveugle malvoyant"),
  // ---- Réglages du téléphone › Données
  E("telephone", "Données", "Horaires", "radio-tower", C.green, "/reglages/serveur", "serveur temps reel demo cle prim api render"),
  E("telephone", "Données", "Confidentialité", "hand", C.teal, "/reglages/confidentialite", "vie privee donnees"),
  E("telephone", "Confidentialité", "Utiliser ma position", "locate", C.blue, "/reglages/confidentialite", "position localisation gps ou je suis"),
  // ---- Réglages du téléphone › Labo, puis Aide et À propos
  E("telephone", "Labo", "Labo", "flask-conical", C.purple, "/reglages/labo", "labo beta test experimental essai fonctions trajet en direct depart automatique ok google affluence rame grain encre retard partager lucioles"),
  E("telephone", "Réglages du téléphone", "Nouveautés", "sparkles", C.pink, "/reglages/nouveautes", "nouveau version mise a jour"),
  E("telephone", "Réglages du téléphone", "Aide", "life-buoy", C.green, "/reglages/aide", "aide support appeler contact question"),
  E("telephone", "Aide", "Signaler un souci", "message-square-warning", C.orange, "/reglages/aide?report=1", "bug souci probleme signaler journal diagnostic"),
  E("telephone", "Réglages du téléphone", "Mise à jour de l’appli", "download", C.gray, "/reglages/mise-a-jour", "mise a jour appli application nouvelle version telecharger installer automatique ota update"),
  E("telephone", "Réglages du téléphone", "À propos", "info", C.gray, "/reglages/apropos", "version licence credits"),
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
