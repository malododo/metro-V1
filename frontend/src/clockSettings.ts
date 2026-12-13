// V14 (point 3, maquette « Horloge · la page, la famille, Mes cadrans », validée le 13/12) : ce que chaque cadran sait
// régler, partagé par la page Horloge, « Réglages de ce cadran » (app/reglages/cadran.tsx) et « Réglages de la famille »
// (app/reglages/famille.tsx). Aucun réglage nouveau : seulement ceux que l'objet dessine déjà, rangés autrement.
// Une couleur par réglage, toujours la même partout où il revient (la règle de la maquette).
import { CLOCK_STYLES, ClockFamily, ClockStyle, FACE_SEP, FACE_WEIGHTS, FaceBg, FaceBulbs, FaceSep, FaceWeight } from "@/src/api";

const HAS = (styles: ClockStyle[]) => (st: ClockStyle) => styles.includes(st);
// (V14 : les 6 nouveaux cadrans montrent aussi la date et la météo ; le réveil, ceux qui ont une ligne d'infos)
export const withDate = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "alarm", "nouveau", "cartouche", "muguet", "plaque", "indicateur", "ligne", "temps", "croises", "ticket", "frise", "pourcent"]);
export const withWeather = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "calendar", "ligne", "temps", "croises", "ticket", "frise", "pourcent"]);
export const withAlarm = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "poster", "calendar", "ligne", "temps", "croises", "pourcent"]);
/** V14 : « Prochain métro » en bas à droite (pas sur la grille de lettres ni sur les 1900, qui prennent tout l'écran) */
export const withMetro = (st: ClockStyle) => st !== "grid" && !["nouveau", "cartouche", "muguet", "plaque", "indicateur"].includes(st);
export const withSun = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "calendar", "alarm"]);
export const withZero = HAS(["digital", "classic", "dots", "alarm"]);

/** les couleurs des réglages (maquette : Épaisseur, Séparateur, Date, Météo, Couleurs… une couleur chacun) */
export const SET_TINT = {
  weight: "#5856D6", // Épaisseur
  sep: "#30B0C7", // Séparateur
  date: "#FF3B30", // Date
  weather: "#0A84FF", // Météo
  metro: "#34C759", // Prochain métro
  lang: "#32ADE6", // Langue
  temp: "#FF3B30", // Températures
  auto: "#FFCC00", // Changer de cadran tout seul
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

/** V14 (point 4) : le cadran qu'on vient d'ajouter depuis la page « Ajouter un cadran » : la page Horloge le met au
 *  centre de son carrousel en revenant */
export const focusNext: { style: ClockStyle | null } = { style: null };

// ------------------------------------------------------------------ V14 (point 4) : les 5 réglages des nouveaux cadrans
// Chaque réglage est une case de FaceOptions.x (0 = le réglage d'origine, celui de la maquette) ; l'objet lit les mêmes
// cases dans le même ordre (esp32/metro_display/faces_v14.h). Un interrupteur est allumé quand sa case vaut 0.
export type V14Setting = { i: number; label: string; icon: string; tint: string; group: "Style" | "Affichage"; options?: string[] };
export const V14_SETTINGS: Partial<Record<ClockStyle, V14Setting[]>> = {
  ligne: [
    { i: 0, label: "Rame", icon: "train-front", tint: "#34C759", group: "Style", options: ["Une rame", "Aucune"] },
    { i: 1, label: "Stations", icon: "ellipsis", tint: "#0A84FF", group: "Style", options: ["Toutes", "Les quatre", "Aucune"] },
    { i: 2, label: "Épaisseur de la ligne", icon: "minus", tint: "#5856D6", group: "Style", options: ["Épaisse", "Normale", "Fine"] },
    { i: 3, label: "Au centre", icon: "hash", tint: "#FF9500", group: "Style", options: ["Ta ligne", "La date", "Rien"] },
    { i: 4, label: "Aiguille des minutes", icon: "clock-3", tint: "#FF3B30", group: "Affichage" },
  ],
  temps: [
    { i: 0, label: "Remplissage", icon: "chart-pie", tint: "#1C1C1E", group: "Style", options: ["Les minutes", "Les heures"] },
    { i: 1, label: "Sens", icon: "rotate-cw", tint: "#30B0C7", group: "Style", options: ["Le noir grandit", "Le blanc grandit"] },
    { i: 2, label: "Graduations", icon: "sun", tint: "#5856D6", group: "Style", options: ["Les heures", "Toutes", "Aucune"] },
    { i: 3, label: "Aiguille des heures", icon: "clock", tint: "#FF3B30", group: "Style", options: ["Blanche", "Noire", "Aucune"] },
    { i: 4, label: "Minutes écrites", icon: "type", tint: "#A2845E", group: "Affichage" },
  ],
  croises: [
    { i: 0, label: "Cases noires", icon: "grid-2x2", tint: "#636366", group: "Style", options: ["Aucune", "La grille pleine"] },
    { i: 1, label: "Police", icon: "type", tint: "#8E8E93", group: "Style", options: ["Helvetica", "Classique"] },
    { i: 2, label: "Taille des cases", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Moyennes", "Petites", "Grandes"] },
    { i: 3, label: "Définitions", icon: "align-left", tint: "#0A84FF", group: "Affichage" },
    { i: 4, label: "Numéros des cases", icon: "hash", tint: "#FF9500", group: "Affichage" },
  ],
  ticket: [
    { i: 0, label: "Bande noire", icon: "credit-card", tint: "#1C1C1E", group: "Style" },
    { i: 1, label: "Trou du poinçon", icon: "circle", tint: "#8E8E93", group: "Style" },
    { i: 2, label: "Police", icon: "type", tint: "#8E8E93", group: "Style", options: ["Helvetica", "Classique"] },
    { i: 3, label: "Coins", icon: "square-dashed", tint: "#8E8E93", group: "Style", options: ["Arrondis", "Droits"] },
    { i: 4, label: "Ligne et date en bas", icon: "align-left", tint: "#30B0C7", group: "Affichage" },
  ],
  frise: [
    { i: 0, label: "Début de la frise", icon: "sunrise", tint: "#FF9500", group: "Style", options: ["Minuit", "6 h"] },
    { i: 1, label: "Le jour en épais", icon: "sun", tint: "#FFCC00", group: "Style" },
    { i: 2, label: "Heure", icon: "hash", tint: "#636366", group: "Style", options: ["En grand", "Petite"] },
    { i: 3, label: "Tes rendez-vous", icon: "calendar", tint: "#FF3B30", group: "Affichage" },
    { i: 4, label: "Heures du soleil", icon: "sunrise", tint: "#FFCC00", group: "Affichage" },
  ],
  pourcent: [
    { i: 0, label: "Barre", icon: "minus", tint: "#5856D6", group: "Style", options: ["Pleine", "Graduée"] },
    { i: 1, label: "Pourcentage", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["En grand", "Petit"] },
    { i: 2, label: "Compter depuis", icon: "arrow-right", tint: "#AF52DE", group: "Affichage", options: ["Minuit", "6 h"] },
    { i: 3, label: "Ce qu’il reste", icon: "clock", tint: "#30B0C7", group: "Affichage" },
    { i: 4, label: "Heure", icon: "hash", tint: "#636366", group: "Affichage" },
  ],
};
