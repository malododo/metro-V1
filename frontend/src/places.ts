// Lieux d'où l'on part : couleur de chaque icône (Domicile en bleu, Travail en orange…)
import { TINT } from "@/src/components/IosList";

export const PLACE_TINT: Record<string, string> = {
  house: TINT.blue, briefcase: TINT.orange, "tree-palm": TINT.teal, school: TINT.purple, dumbbell: TINT.red, heart: TINT.pink,
  users: TINT.indigo, "building-2": TINT.gray, tent: TINT.green, star: TINT.yellow, "map-pin": TINT.teal, baby: TINT.pink,
};

// V10 (point 10) : l'icône devinée d'après le nom du lieu (« Salle de sport » → haltère) ; on peut toujours la changer
const GUESS: [RegExp, string][] = [
  [/domicile|maison|chez moi|appart|home|casa/, "house"],
  [/travail|bureau|boulot|taf|job|work|usine|agence/, "briefcase"],
  [/vacance|plage|mer|chalet|camping|campagne/, "tree-palm"],
  [/ecole|college|lycee|fac|universit|campus|cours|creche|ecole/, "school"],
  [/sport|gym|salle|piscine|foot|tennis|danse|club|stade|muscu|basket|judo|yoga/, "dumbbell"],
  [/parent|maman|papa|mere|pere|famille|mamie|papi|grand/, "heart"],
  [/ami|copain|copine|pote|bande/, "users"],
  [/nounou|bebe|garde/, "baby"],
  [/tente|rando|nature/, "tent"],
  [/immeuble|hopital|mairie|banque|centre|gare|aeroport/, "building-2"],
];
export function guessPlaceIcon(name: string): string {
  const n = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  for (const [re, ic] of GUESS) if (re.test(n)) return ic;
  return "map-pin";
}
