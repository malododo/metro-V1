// Lieux d'où l'on part : couleur de chaque icône (Domicile en bleu, Travail en orange…)
// V12.1 (point 13, maquette « Les icônes des lieux ») : 16 icônes au trait en quatre familles, une couleur au choix
// (dix), l'icône devinée d'après le nom et l'adresse (une gare → le train, un aéroport → l'avion, une fac → le
// bâtiment), ou bien un emoji (« emoji:🏖️ ») ou l'initiale du lieu (« letter »).
import { TINT } from "@/src/components/IosList";

export const PLACE_TINT: Record<string, string> = {
  house: TINT.blue, briefcase: TINT.orange, "tree-palm": TINT.orange, school: TINT.green, dumbbell: TINT.teal, heart: TINT.pink,
  users: TINT.pink, "building-2": TINT.gray, tent: TINT.green, star: TINT.purple, "map-pin": TINT.teal, baby: TINT.pink,
  landmark: TINT.indigo, "door-open": TINT.pink, coffee: "#A2845E", music: TINT.purple, "shopping-cart": TINT.teal,
  "train-front": "#248A3D", plane: TINT.blue, stethoscope: TINT.red,
};

/** Les 16 icônes, par familles (dans cet ordre sur la page « Nom et icône »). */
export const PLACE_FAMILIES: { title: string; icons: { icon: string; label: string }[] }[] = [
  { title: "Le quotidien", icons: [{ icon: "house", label: "Maison" }, { icon: "briefcase", label: "Travail" }, { icon: "school", label: "École" }, { icon: "landmark", label: "Fac" }] },
  { title: "Les proches", icons: [{ icon: "users", label: "Famille" }, { icon: "door-open", label: "Chez quelqu’un" }, { icon: "heart", label: "Cœur" }, { icon: "star", label: "Autre" }] },
  { title: "Les sorties", icons: [{ icon: "dumbbell", label: "Sport" }, { icon: "coffee", label: "Café" }, { icon: "music", label: "Concert" }, { icon: "shopping-cart", label: "Courses" }] },
  { title: "Les voyages", icons: [{ icon: "train-front", label: "Gare" }, { icon: "plane", label: "Aéroport" }, { icon: "tree-palm", label: "Vacances" }, { icon: "stethoscope", label: "Médecin" }] },
];

/** Les dix couleurs au choix. */
export const PLACE_COLORS = ["#0A84FF", "#34C759", "#FF9500", "#FF3B30", "#FF2D55", "#AF52DE", "#5856D6", "#30B0C7", "#A2845E", "#8E8E93"];

const fold = (x: string) => x.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

// V10 (point 10) : l'icône devinée d'après le nom du lieu (« Salle de sport » → haltère) ; on peut toujours la changer
const GUESS: [RegExp, string][] = [
  [/domicile|maison|chez moi|appart|home|casa/, "house"],
  [/travail|bureau|boulot|taf|job|work|usine|agence/, "briefcase"],
  [/vacance|plage|mer|chalet|camping|campagne/, "tree-palm"],
  [/universit|\bfac\b|faculte|campus|sorbonne/, "landmark"],
  [/ecole|college|lycee|cours|creche/, "school"],
  [/sport|gym|salle|piscine|foot|tennis|danse|club|stade|muscu|basket|judo|yoga/, "dumbbell"],
  [/parent|famille|mamie|papi|grand/, "users"],
  [/maman|papa|mere|pere|copine|copain|cherie|amoureu/, "heart"],
  [/chez /, "door-open"],
  [/cafe|bar|resto|restaurant|brasserie/, "coffee"],
  [/concert|salle de spectacle|theatre|opera|cinema|zenith|olympia/, "music"],
  [/courses|supermarche|marche|carrefour|monoprix|franprix|leclerc|auchan|lidl/, "shopping-cart"],
  [/gare|sncf/, "train-front"],
  [/aeroport|orly|roissy|charles de gaulle|beauvais/, "plane"],
  [/medecin|docteur|hopital|clinique|dentiste|kine|cabinet/, "stethoscope"],
];
/** L'icône devinée d'après le nom, sinon d'après l'adresse (une gare, un aéroport, une fac…). */
export function guessPlaceIcon(name: string, address?: string): string {
  for (const txt of [name, address ?? ""]) {
    const n = fold(txt);
    if (!n) continue;
    for (const [re, ic] of GUESS) if (re.test(n)) return ic;
  }
  return "map-pin";
}
/** Ce qu'une adresse fait deviner (sans le nom) : « une gare : le train », pour la page « Plus d'idées ». */
export function guessFromAddress(address: string): { icon: string; why: string } | null {
  const n = fold(address);
  if (/gare|sncf/.test(n)) return { icon: "train-front", why: "une gare : le train" };
  if (/aeroport|orly|roissy|charles de gaulle/.test(n)) return { icon: "plane", why: "un aéroport : l’avion" };
  if (/universit|faculte|\bfac\b|campus|sorbonne/.test(n)) return { icon: "landmark", why: "une fac : le bâtiment" };
  if (/hopital|clinique|medecin|cabinet/.test(n)) return { icon: "stethoscope", why: "un hôpital : le médecin" };
  return null;
}

/** La couleur d'un lieu : celle choisie, sinon celle de son icône. */
export const placeColor = (p: { icon: string; color?: string | null }, fallback = TINT.blue) => p.color || PLACE_TINT[p.icon] || fallback;
/** Ce que montre l'icône : une icône au trait, un emoji, ou l'initiale du nom. */
export function placeGlyph(p: { icon: string; name: string }): { kind: "icon" | "text"; value: string } {
  if (p.icon.startsWith("emoji:")) return { kind: "text", value: p.icon.slice(6) || "📍" };
  if (p.icon === "letter") return { kind: "text", value: (p.name.trim()[0] ?? "?").toUpperCase() };
  return { kind: "icon", value: p.icon };
}
/** Pour les endroits qui ne dessinent qu'une icône au trait : un emoji ou une initiale y devient l'épingle. */
export const lucideOf = (icon?: string | null) => (!icon || icon.startsWith("emoji:") || icon === "letter" ? "map-pin" : icon);
