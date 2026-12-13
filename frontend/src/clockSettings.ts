// V14 (point 3, maquette « Horloge · la page, la famille, Mes cadrans », validée le 13/12) : ce que chaque cadran sait
// régler, partagé par la page Horloge, « Réglages de ce cadran » (app/reglages/cadran.tsx) et « Réglages de la famille »
// (app/reglages/famille.tsx). Aucun réglage nouveau : seulement ceux que l'objet dessine déjà, rangés autrement.
// Une couleur par réglage, toujours la même partout où il revient (la règle de la maquette).
import { CLOCK_STYLES, ClockFamily, ClockStyle, FACE_SEP, FACE_WEIGHTS, FaceBg, FaceBulbs, FaceSep, FaceWeight } from "@/src/api";

const HAS = (styles: ClockStyle[]) => (st: ClockStyle) => styles.includes(st);
export const withDate = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "alarm", "nouveau", "cartouche", "muguet", "plaque", "indicateur"]);
export const withWeather = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "calendar"]);
export const withAlarm = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "poster", "calendar"]);
export const withSun = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "calendar", "alarm"]);
export const withZero = HAS(["digital", "classic", "dots", "alarm"]);

/** les couleurs des réglages (maquette : Épaisseur, Séparateur, Date, Météo, Couleurs… une couleur chacun) */
export const SET_TINT = {
  weight: "#5856D6", // Épaisseur
  sep: "#30B0C7", // Séparateur
  date: "#FF3B30", // Date
  weather: "#0A84FF", // Météo
  alarm: "#FF9500", // Prochain réveil
  sun: "#FFCC00", // Soleil
  moon: "#AF52DE", // Lune
  zero: "#8E8E93", // Zéro devant l'heure
  colors: "#1C1C1E", // Couleurs
  bg: "#2F5A4C", // Fond (La plaque)
  bulbs: "#FF9F0A", // Ampoules (L'indicateur)
  numerals: "#A2845E", // Chiffres du cadran
  ticks: "#64D2FF", // Graduations
  face: "#5856D6", // « Réglages de ce cadran »
  family: "#AF52DE", // « Réglages de la famille »
};

export const WEIGHT_LABEL: Record<FaceWeight, { label: string; sub: string }> = {
  fin: { label: "Fine", sub: "Un trait léger" },
  normal: { label: "Normale", sub: "Le dessin d’origine" },
  gras: { label: "Grasse", sub: "Lisible de loin" },
};
export const SEP_OPTIONS: { value: FaceSep; label: string; sub: string }[] = [
  { value: "colon", label: "Deux points", sub: "8:05" },
  { value: "dot", label: "Un point", sub: "8·05" },
  { value: "none", label: "Aucun", sub: "8 05" },
];
export const BG_OPTIONS: { value: FaceBg; label: string; sub: string }[] = [
  { value: "tiles", label: "Carrelage", sub: "Le carrelage blanc du quai" },
  { value: "plain", label: "Uni", sub: "La plaque seule, sur un mur uni" },
];
export const BULB_OPTIONS: { value: FaceBulbs; label: string; sub: string }[] = [
  { value: "fill", label: "Elles se remplissent", sub: "Une de plus toutes les 5 minutes" },
  { value: "one", label: "Une seule", sub: "Seulement celle des 5 minutes en cours" },
];
export const NUMERAL_OPTIONS = [
  { value: "none" as const, label: "Aucun" },
  { value: "quarters" as const, label: "12, 3, 6 et 9" },
  { value: "all" as const, label: "Tous" },
];
export const TICK_OPTIONS = [
  { value: "all" as const, label: "Toutes" },
  { value: "hours" as const, label: "Heures seulement" },
  { value: "none" as const, label: "Aucune" },
];

/** ce qu'un cadran règle pour lui seul (la page « Réglages de ce cadran ») */
export function faceOwn(st: ClockStyle) {
  return {
    weight: !!FACE_WEIGHTS[st],
    sep: FACE_SEP.includes(st),
    bg: st === "plaque",
    bulbs: st === "indicateur",
    numerals: st === "analog",
    ticks: st === "analog",
    moon: st === "calendar",
  };
}
export const faceOwnCount = (st: ClockStyle) => Object.values(faceOwn(st)).filter(Boolean).length;

/** les cadrans d'une famille */
export const familyStyles = (f: ClockFamily) => CLOCK_STYLES.filter((c) => c.family === f).map((c) => c.style);
