// Tous les réglages, pour la recherche de la page Réglages (6.0) : un mot (« réveil », « wifi », « police »,
// « WhatsApp »…) et on y va. Les mots-clés couvrent les synonymes ; la recherche ignore accents et majuscules.
export type SettingEntry = { label: string; where: string; icon: string; tint: string; go: string; keys: string };

const C = { red: "#FF3B30", orange: "#FF9500", yellow: "#FFCC00", green: "#34C759", teal: "#30B0C7", blue: "#0A84FF", indigo: "#5856D6", purple: "#AF52DE", pink: "#FF2D55", gray: "#8E8E93" };

export const SETTINGS_INDEX: SettingEntry[] = [
  { label: "Réveils", where: "L’objet", icon: "alarm-clock", tint: C.red, go: "/reglages/reveils", keys: "alarme reveil sonnerie matin snooze repetition" },
  { label: "Son", where: "L’objet", icon: "volume-2", tint: C.orange, go: "/reglages/son", keys: "volume sonnerie bip melodie" },
  { label: "Programme des écrans", where: "L’objet", icon: "calendar-clock", tint: C.purple, go: "/reglages/planning", keys: "horaire plage heure automatique changer ecran maison horloge transport" },
  { label: "Écran Maison", where: "L’objet", icon: "house", tint: C.green, go: "/screen-editor?screen=home", keys: "maison cases cadres modeles famille" },
  { label: "Transport", where: "L’objet", icon: "train-front", tint: C.blue, go: "/reglages/transport", keys: "style tableau londres gare epure lignes departs" },
  { label: "Horloge", where: "L’objet", icon: "clock", tint: C.orange, go: "/reglages/horloge", keys: "cadran montre heure soleil analogique numerique" },
  { label: "Mes départs", where: "L’objet", icon: "map-pin", tint: C.teal, go: "/departs", keys: "station arret ligne lieu domicile travail adresse" },
  { label: "Marche et heures calmes", where: "L’objet", icon: "footprints", tint: C.green, go: "/reglages/trajets", keys: "marche pas temps marge heures calmes" },
  { label: "Affichage", where: "L’objet", icon: "rectangle-horizontal", tint: C.gray, go: "/reglages/ecran", keys: "police coins cases cadres rafraichissement nettoyage fond noir" },
  { label: "Veille", where: "L’objet", icon: "moon", tint: C.indigo, go: "/reglages/veille", keys: "nuit sommeil eteindre pause economie" },
  { label: "Batterie", where: "L’objet", icon: "battery-medium", tint: C.green, go: "/reglages/batterie", keys: "charge autonomie pile" },
  { label: "Photo", where: "Sur l’écran", icon: "image", tint: C.teal, go: "/reglages/photo", keys: "image cadre photo souvenir" },
  { label: "Dessin", where: "Sur l’écran", icon: "pencil", tint: C.yellow, go: "/reglages/dessin", keys: "dessiner croquis" },
  { label: "Écrire un mot", where: "Sur l’écran", icon: "message-square", tint: C.green, go: "/reglages/message", keys: "message mot texte bandeau" },
  { label: "Agenda", where: "Sur l’écran", icon: "calendar-days", tint: C.pink, go: "/reglages/agenda", keys: "calendrier rendez-vous google outlook evenement" },
  { label: "Anniversaires", where: "Sur l’écran", icon: "cake", tint: C.purple, go: "/reglages/anniversaires", keys: "fete anniversaire age" },
  { label: "Messages reçus", where: "Sur l’écran", icon: "message-circle", tint: C.teal, go: "/reglages/messages", keys: "whatsapp sms telegram signal messenger texto" },
  { label: "Mails", where: "Sur l’écran", icon: "mail", tint: C.blue, go: "/reglages/mails", keys: "email courriel gmail outlook" },
  { label: "Tâches", where: "Sur l’écran", icon: "list-checks", tint: C.orange, go: "/reglages/taches", keys: "google tasks a faire liste courses todo" },
  { label: "Musique", where: "Sur l’écran", icon: "music", tint: C.pink, go: "/reglages/musique", keys: "spotify deezer chanson en ecoute" },
  { label: "Code PIN", where: "L’objet", icon: "lock", tint: C.gray, go: "/reglages/code", keys: "code pin securite verrou" },
  { label: "Partage", where: "L’objet", icon: "users", tint: C.indigo, go: "/reglages/partage", keys: "partager famille invite proche" },
  { label: "Carte", where: "Téléphone", icon: "map", tint: C.green, go: "/carte?want=lines", keys: "plan carte stations arrets autour ou trouver" },
  { label: "Page Téléphone", where: "Téléphone", icon: "layout-list", tint: C.teal, go: "/dashboard?customize=1", keys: "personnaliser blocs ordre autour de moi raccourcis aujourd'hui" },
  { label: "Mode tableau", where: "Appli", icon: "tablet", tint: C.teal, go: "/reglages/tableau", keys: "tablette plein ecran grand mur ordinateur veilleuse horloge oled" },
  { label: "Séparation des cases", where: "L’objet", icon: "layout-grid", tint: C.purple, go: "/reglages/ecran", keys: "cadres traits bandeaux relief pointilles etiquettes aere separation" },
  { label: "Itinéraire", where: "Téléphone", icon: "route", tint: C.blue, go: "/itineraire", keys: "trajet aller chemin reveil serein" },
  { label: "Widgets", where: "Téléphone", icon: "layout-dashboard", tint: C.indigo, go: "/widgets", keys: "ecran d'accueil android widget" },
  { label: "Notifications", where: "Téléphone", icon: "bell", tint: C.red, go: "/reglages/notifications", keys: "alerte rappel trafic prevenir" },
  { label: "Langue", where: "Appli", icon: "languages", tint: C.blue, go: "/reglages/langue", keys: "langue language idioma lingua sprache english espanol portugues russe hindi chinois nederlands turkce japonais coreen traduction" },
  { label: "Apparence", where: "Appli", icon: "palette", tint: C.blue, go: "/reglages/apparence", keys: "theme couleur sombre clair police" },
  { label: "Icône", where: "Appli", icon: "app-window", tint: C.gray, go: "/reglages/icone", keys: "icone logo appli" },
  { label: "Compte", where: "Appli", icon: "user-round", tint: C.orange, go: "/reglages/compte", keys: "profil connexion mot de passe e-mail ville pas photo" },
  { label: "Mes écrans", where: "Appli", icon: "monitor-smartphone", tint: C.blue, go: "/reglages/objets", keys: "objets appareils ajouter wifi" },
  { label: "Horaires", where: "Appli", icon: "radio-tower", tint: C.green, go: "/reglages/serveur", keys: "serveur temps reel demo cle prim api render" },
  { label: "Confidentialité", where: "Appli", icon: "hand", tint: C.teal, go: "/reglages/confidentialite", keys: "vie privee donnees" },
  { label: "Nouveautés", where: "Appli", icon: "sparkles", tint: C.pink, go: "/reglages/nouveautes", keys: "nouveau version mise a jour" },
  { label: "À propos", where: "Appli", icon: "info", tint: C.gray, go: "/reglages/apropos", keys: "version aide licence" },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Les réglages qui répondent à une recherche ; label = le libellé déjà traduit (on cherche dans les deux langues)
export function searchSettings(q: string, label: (s: string) => string): SettingEntry[] {
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return SETTINGS_INDEX.map((e) => {
    const hay = fold(`${e.label} ${label(e.label)} ${e.keys} ${label(e.keys)}`); // les mots-clés aussi, dans la langue de l’appli
    const title = fold(`${e.label} ${label(e.label)}`);
    if (!words.every((w) => hay.includes(w))) return null;
    return { e, score: words.every((w) => title.includes(w)) ? 0 : 1 };
  })
    .filter((x): x is { e: SettingEntry; score: number } => !!x)
    .sort((a, b) => a.score - b.score)
    .map((x) => x.e);
}
