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
  station: "#AF52DE", // Ta station (1900)
  message: "#32ADE6", // Message du téléphone (1900)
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
  { value: "all" as const, label: "Minutes" },
  { value: "hours" as const, label: "Heures" },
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

// ------------------------------------------------------------------ V14 : les 5 réglages de chaque cadran
// (maquettes « Horloge · famille Chiffres / Aiguilles / Mots / Journée / 1900 » du 13/12, et point 4 pour les 6 nouveaux)
// Chaque réglage est soit une case de FaceOptions.x (i : 0 à 4 ; 0 = le réglage de la maquette), soit un réglage qui
// existait déjà (field : l'épaisseur, le séparateur, le fond, les ampoules, les chiffres et les graduations du cadran à
// aiguilles, la lune du calendrier, la date du cadran). L'objet lit les mêmes cases dans le même ordre (gX,
// clock_alarm.h et faces_v14.h). Un interrupteur est allumé quand sa case vaut 0, sauf « off » : éteint au départ,
// allumé quand sa case vaut 1.
export type FaceField = "weight" | "sep" | "bg" | "bulbs" | "numerals" | "ticks" | "moon" | "date";
export type FaceSetting = { i: number; field?: FaceField; label: string; icon: string; tint: string; group: "Style" | "Affichage"; options?: string[]; off?: boolean };
/** @deprecated nom d'avant (point 4) */
export type V14Setting = FaceSetting;
const F = (field: FaceField, label: string, icon: string, tint: string, group: "Style" | "Affichage" = "Style"): FaceSetting => ({ i: -1, field, label, icon, tint, group });
export const FACE_SETTINGS: Partial<Record<ClockStyle, FaceSetting[]>> = {
  // --- Chiffres
  digital: [
    F("weight", "Épaisseur", "bold", "#5856D6"),
    F("sep", "Séparateur", "ellipsis-vertical", "#30B0C7"),
    { i: 0, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Grande", "Moyenne", "Petite"] },
    { i: 1, label: "Inclinaison", icon: "italic", tint: "#FF2D55", group: "Style", options: ["Droite", "Penchée"] },
    { i: 2, label: "Segments éteints", icon: "circle-dashed", tint: "#8E8E93", group: "Affichage", off: true },
  ],
  classic: [
    { i: 0, label: "Police", icon: "type", tint: "#8E8E93", group: "Style", options: ["Moderne", "1900"] },
    F("weight", "Épaisseur", "bold", "#5856D6"),
    F("sep", "Séparateur", "ellipsis-vertical", "#30B0C7"),
    { i: 1, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Très grande", "Grande"] },
    { i: 2, label: "Alignement", icon: "align-left", tint: "#32ADE6", group: "Affichage", options: ["Centré", "À gauche"] },
  ],
  stack: [
    { i: 0, label: "Police", icon: "type", tint: "#8E8E93", group: "Style", options: ["Helvetica", "1900"] },
    F("weight", "Épaisseur", "bold", "#5856D6"),
    { i: 1, label: "Trait entre les deux", icon: "minus", tint: "#34C759", group: "Style" },
    { i: 2, label: "À côté", icon: "panel-right", tint: "#FF3B30", group: "Affichage", options: ["La journée", "Rien"] },
    { i: 3, label: "Alignement", icon: "align-left", tint: "#32ADE6", group: "Affichage", options: ["À gauche", "Centré"] },
  ],
  dots: [
    { i: 0, label: "Forme", icon: "shapes", tint: "#FF3B30", group: "Style", options: ["Ronds", "Carrés"] },
    { i: 1, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Moyens", "Petits", "Gros"] },
    { i: 2, label: "Espacement", icon: "move-horizontal", tint: "#00C7BE", group: "Style", options: ["Serré", "Large"] },
    F("sep", "Séparateur", "ellipsis-vertical", "#30B0C7"),
    { i: 3, label: "Points éteints", icon: "circle-dashed", tint: "#8E8E93", group: "Affichage", off: true },
  ],
  flip: [
    { i: 0, label: "Trait au milieu", icon: "minus", tint: "#34C759", group: "Style" },
    { i: 1, label: "Coins arrondis", icon: "scan", tint: "#AF52DE", group: "Style" },
    { i: 2, label: "Ombre", icon: "layers", tint: "#636366", group: "Style", off: true },
    { i: 3, label: "Séparateur", icon: "ellipsis-vertical", tint: "#30B0C7", group: "Style", options: ["Aucun", "Deux points", "Un point"] },
    { i: 4, label: "Palettes", icon: "copy", tint: "#FFCC00", group: "Affichage", options: ["Une par chiffre", "Une pour les heures, une pour les minutes"] },
  ],
  // --- Aiguilles
  analog: [
    { i: 0, label: "Aiguilles", icon: "clock", tint: "#FF9500", group: "Style", options: ["Bâtons", "Effilées"] },
    F("numerals", "Chiffres", "clock-3", "#0A84FF"),
    F("ticks", "Graduations", "sun", "#5856D6"),
    { i: 1, label: "Bord", icon: "circle-dot", tint: "#A2845E", group: "Style", options: ["Simple", "Épais", "Aucun"] },
    { i: 2, label: "Guichet de la date", icon: "calendar", tint: "#34C759", group: "Affichage" },
  ],
  station: [
    { i: 0, label: "Aiguilles", icon: "clock", tint: "#FF9500", group: "Style", options: ["Pleines", "Évidées"] },
    { i: 1, label: "Graduations", icon: "sun", tint: "#5856D6", group: "Style", options: ["Minutes", "Heures"] },
    { i: 2, label: "Chiffres", icon: "clock-3", tint: "#0A84FF", group: "Style", options: ["Aucun", "12, 3, 6 et 9", "Tous"] },
    { i: 3, label: "Bord", icon: "circle-dot", tint: "#A2845E", group: "Style", options: ["Épais", "Fin", "Aucun"] },
    { i: 4, label: "Nom de ta station", icon: "signpost", tint: "#34C759", group: "Affichage" },
  ],
  epure: [
    { i: 0, label: "Cercle", icon: "circle", tint: "#A2845E", group: "Style", options: ["Fin", "Épais", "Aucun"] },
    { i: 1, label: "Repère de midi", icon: "crosshair", tint: "#FFCC00", group: "Style", options: ["Aucun", "Un trait", "Un point"] },
    { i: 2, label: "Aiguilles", icon: "clock", tint: "#FF9500", group: "Style", options: ["Fines", "Normales", "Épaisses"] },
    { i: 3, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Grande", "Moyenne"] },
    { i: 4, label: "Point au centre", icon: "dot", tint: "#8E8E93", group: "Affichage" },
  ],
  // --- Mots
  words: [
    { i: 0, label: "Précision", icon: "target", tint: "#FF2D55", group: "Style", options: ["5 minutes", "Au quart d’heure"] },
    { i: 1, label: "Majuscules", icon: "case-upper", tint: "#5856D6", group: "Style", off: true },
    { i: 2, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Grande", "Moyenne"] },
    { i: 3, label: "En gras", icon: "bold", tint: "#636366", group: "Style", options: ["L’heure", "Rien", "Tout"] },
    { i: 4, label: "Alignement", icon: "align-left", tint: "#32ADE6", group: "Affichage", options: ["À gauche", "Centré"] },
  ],
  poster: [
    { i: 0, label: "Police", icon: "type", tint: "#8E8E93", group: "Style", options: ["Helvetica", "Classique"] },
    { i: 1, label: "Majuscules", icon: "case-upper", tint: "#5856D6", group: "Style", off: true },
    { i: 2, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Remplit l’écran", "Grande"] },
    { i: 3, label: "Trait sous l’heure", icon: "underline", tint: "#30B0C7", group: "Style", off: true },
    { i: 4, label: "Alignement", icon: "align-left", tint: "#32ADE6", group: "Affichage", options: ["À gauche", "Centré"] },
  ],
  grid: [
    { i: 0, label: "Lettres éteintes", icon: "square-dashed", tint: "#8E8E93", group: "Style", options: ["Grises", "Cachées"] },
    { i: 1, label: "Police", icon: "type", tint: "#8E8E93", group: "Style", options: ["Machine", "Helvetica"] },
    { i: 2, label: "Espacement", icon: "move-horizontal", tint: "#00C7BE", group: "Style", options: ["Normal", "Serré"] },
    { i: 3, label: "Cadre", icon: "square", tint: "#A2845E", group: "Style", off: true },
    { i: 4, label: "Minutes dans les coins", icon: "dot", tint: "#8E8E93", group: "Affichage", off: true },
  ],
  // --- Journée
  sun: [
    { i: 0, label: "Horizon", icon: "sunset", tint: "#FF9500", group: "Style", options: ["Une ligne", "Pointillés"] },
    { i: 1, label: "Heure", icon: "hash", tint: "#636366", group: "Style", options: ["En grand", "Petite"] },
    { i: 2, label: "Graduations", icon: "sun", tint: "#5856D6", group: "Style" },
    { i: 3, label: "Heures du soleil", icon: "sunrise", tint: "#FFCC00", group: "Affichage" },
    { i: 4, label: "La lune la nuit", icon: "moon", tint: "#5856D6", group: "Affichage" },
  ],
  calendar: [
    F("moon", "Phase de la lune", "moon-star", "#AF52DE", "Affichage"),
    { i: 0, label: "Numéro de la semaine", icon: "calendar-days", tint: "#8E8E93", group: "Affichage" },
    { i: 1, label: "Fête du jour", icon: "party-popper", tint: "#FF9500", group: "Affichage", off: true },
    { i: 2, label: "Prochain rendez-vous", icon: "calendar-days", tint: "#FF2D55", group: "Affichage", off: true },
    { i: 3, label: "Les 7 jours", icon: "grid-3x3", tint: "#30B0C7", group: "Affichage", off: true },
  ],
  alarm: [
    { i: 0, label: "Heure du réveil", icon: "alarm-clock", tint: "#FF9500", group: "Style", options: ["En grand", "Normale"] },
    { i: 1, label: "Chiffres gras la nuit", icon: "bold", tint: "#636366", group: "Style" },
    { i: 2, label: "Pluie dans l’heure", icon: "cloud-rain", tint: "#0A84FF", group: "Affichage" },
    { i: 3, label: "Températures du jour", icon: "thermometer", tint: "#FF3B30", group: "Affichage" },
    { i: 4, label: "Premier départ", icon: "train-front", tint: "#34C759", group: "Affichage", off: true },
  ],
  // --- 1900
  nouveau: [
    { i: 0, label: "Enseigne", icon: "signpost", tint: "#FF9500", group: "Style", options: ["Métropolitain", "Ta station", "Rien"] },
    { i: 1, label: "Globes allumés", icon: "lightbulb", tint: "#FFCC00", group: "Style" },
    { i: 2, label: "Grille du bas", icon: "grid-2x2", tint: "#AF52DE", group: "Style" },
    { i: 3, label: "Cadre", icon: "square", tint: "#A2845E", group: "Style", options: ["Orné", "Simple"] },
    F("date", "Date sous l’heure", "calendar", "#FF3B30", "Affichage"),
  ],
  cartouche: [
    { i: 0, label: "Ornements", icon: "flower-2", tint: "#AF52DE", group: "Style", options: ["Riches", "Simples"] },
    { i: 1, label: "Chiffres", icon: "clock-3", tint: "#0A84FF", group: "Style", options: ["Didot", "Moderne"] },
    { i: 2, label: "Cadre", icon: "square", tint: "#A2845E", group: "Style", options: ["Coup de fouet", "Simple"] },
    { i: 3, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Grande", "Moyenne"] },
    { i: 4, label: "Sous l’heure", icon: "calendar", tint: "#FF3B30", group: "Affichage", options: ["La date", "Ta station", "Rien"] },
  ],
  muguet: [
    { i: 0, label: "Chiffres", icon: "clock-3", tint: "#0A84FF", group: "Style", options: ["Arabes", "Romains", "Aucun"] },
    { i: 1, label: "Lampe allumée", icon: "lamp", tint: "#FFCC00", group: "Style" },
    { i: 2, label: "Tige", icon: "spline", tint: "#34C759", group: "Style", options: ["Coup de fouet", "Aucune"] },
    { i: 3, label: "Graduations", icon: "sun", tint: "#5856D6", group: "Style", options: ["Heures", "Aucune"] },
    F("date", "Date", "calendar", "#FF3B30", "Affichage"),
  ],
  plaque: [
    F("bg", "Fond", "layout-grid", "#2F5A4C"),
    { i: 0, label: "Bordure", icon: "square", tint: "#A2845E", group: "Style", options: ["Simple", "Aucune"] },
    { i: 1, label: "Vis aux coins", icon: "disc", tint: "#8E8E93", group: "Style" },
    { i: 2, label: "Taille", icon: "maximize-2", tint: "#FF9500", group: "Style", options: ["Grande", "Moyenne"] },
    { i: 3, label: "Sous l’heure", icon: "calendar", tint: "#FF3B30", group: "Affichage", options: ["La date", "Ta station", "Rien"] },
  ],
  indicateur: [
    F("bulbs", "Ampoules", "lightbulb", "#FF9F0A"),
    { i: 0, label: "Cadre", icon: "square", tint: "#A2845E", group: "Style", options: ["Laiton", "Simple"] },
    { i: 1, label: "Ta ligne en titre", icon: "heading", tint: "#34C759", group: "Affichage", off: true },
    { i: 2, label: "Noms des stations", icon: "list", tint: "#0A84FF", group: "Affichage" },
    F("date", "Date", "calendar", "#FF3B30", "Affichage"),
  ],
  // --- les 6 nouveaux (point 4)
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
export const V14_SETTINGS = FACE_SETTINGS;
