// Icône de l'appli (Réglages › Apparence › Icône) : 6 dessins sur le thème du transport, en deux styles (V12) et 8 couleurs.
// Le changement est appliqué quand l'appli passe en arrière-plan (Android ferme sinon l'écran en cours).
import { AppState, Platform } from "react-native";

import { appIconAvailable, getAppIcon, setAppIcon, syncIconExtras } from "@/modules/app-icon";
import { ICON_FG, ICON_IMAGES } from "@/src/appIconImages";
import { Accent, setAccent } from "@/src/theme";
import { storage } from "@/src/utils/storage";

export type IconDesign = "quai" | "rame" | "ticket" | "ligne" | "pastille" | "depart";
export type IconColor = "nuit" | "bleu" | "vert" | "corail" | "violet" | "orange" | "rose" | "menthe" | "or" | "jaune";
// V12 (point 7) : deux styles. Classique : le dessin blanc sur une couleur ; Signature : fond noir, un détail en couleur.
export type IconStyle = "classique" | "signature";

// V12 : « Pastille » devient « Go » (une flèche dans un rond) ; la clé reste « pastille » pour les choix déjà faits
export const ICON_DESIGNS: { key: IconDesign; label: string; sub: string }[] = [
  { key: "quai", label: "Quai", sub: "L’horloge du quai" },
  { key: "rame", label: "Rame", sub: "Une rame de métro, vue de face" },
  { key: "ticket", label: "Ticket", sub: "Le ticket poinçonné" },
  { key: "ligne", label: "Ligne", sub: "Un plan de ligne et ses stations" },
  { key: "pastille", label: "Go", sub: "Une flèche dans un rond" },
  { key: "depart", label: "Départ", sub: "L’afficheur : « 3 min »" },
];

// Classique — bg : le fond (haut et bas du dégradé, comme l'icône) ; accent : la couleur de l'appli assortie
export const ICON_COLORS: Record<IconColor, { label: string; bg: string; bg2: string; accent: Accent | null; secret?: boolean }> = {
  nuit: { label: "Nuit", bg: "#2C2C2E", bg2: "#000000", accent: null },
  bleu: { label: "Bleu", bg: "#4BA3FF", bg2: "#0060DF", accent: "bleu" },
  vert: { label: "Vert", bg: "#3CC97A", bg2: "#128A47", accent: "vert" },
  corail: { label: "Corail", bg: "#FF8077", bg2: "#F0453A", accent: "rouge" },
  violet: { label: "Violet", bg: "#8A4FD0", bg2: "#4E1B86", accent: "violet" },
  orange: { label: "Orange", bg: "#FFA43A", bg2: "#E46D00", accent: "orange" },
  rose: { label: "Rose", bg: "#FF6FAE", bg2: "#D62E78", accent: "rose" },
  menthe: { label: "Menthe", bg: "#2FD3B6", bg2: "#008C76", accent: "menthe" },
  or: { label: "Or", bg: "#D9A93A", bg2: "#9A6E08", accent: "or", secret: true },
  jaune: { label: "Jaune", bg: "#FFD60A", bg2: "#FFD60A", accent: null }, // Signature seulement
};
// Signature — la couleur du détail (le fond est toujours noir)
export const SIG_COLORS: Partial<Record<IconColor, string>> = {
  jaune: "#FFD60A", bleu: "#409CFF", vert: "#32D74B", corail: "#FF6961", violet: "#BF5AF2", orange: "#FF9F0A", rose: "#FF6FAE", menthe: "#63E6E2", or: "#E0B33A",
};
const CLASSIC_ORDER: IconColor[] = ["nuit", "bleu", "vert", "corail", "violet", "orange", "rose", "menthe", "or"];
const SIG_ORDER: IconColor[] = ["jaune", "bleu", "vert", "corail", "violet", "orange", "rose", "menthe", "or"];

const IMAGES = ICON_IMAGES;
// premier plan seul (pour l'animation d'ouverture) : Classique blanc, Signature avec son détail en couleur
export const ICON_GLYPHS: Record<IconDesign, number> = {
  quai: ICON_FG.quai,
  rame: ICON_FG.rame,
  ticket: ICON_FG.ticket,
  ligne: ICON_FG.ligne,
  pastille: ICON_FG.pastille,
  depart: ICON_FG.depart,
};
export const iconGlyph = (name: string) => {
  const p = iconParts(name);
  return (p.style === "signature" ? ICON_FG[`${p.design}_${p.color}_sig`] : undefined) ?? ICON_GLYPHS[p.design];
};

export const ALL_ICONS = Object.keys(IMAGES);
export const DEFAULT_ICON = "rame_bleu"; // V13 : la rame en bleu classique par défaut
export const iconImage = (name: string) => IMAGES[name] ?? IMAGES[DEFAULT_ICON];
export const iconName = (design: IconDesign, color: IconColor, style: IconStyle) => `${design}_${color}${style === "signature" ? "_sig" : ""}`;
export const iconParts = (name: string) => {
  const [d, c, sig] = name.split("_");
  const style: IconStyle = sig === "sig" ? "signature" : "classique";
  const design = (d in ICON_GLYPHS ? d : "quai") as IconDesign;
  const ok = (style === "signature" ? SIG_ORDER : CLASSIC_ORDER).includes(c as IconColor);
  const color = (ok ? c : style === "signature" ? "jaune" : "nuit") as IconColor;
  return { design, color, style };
};
/** Les couleurs proposées pour ce dessin et ce style (l'or : seulement le Ticket, une fois trouvé). */
export const colorsFor = (d: IconDesign, secret: boolean, style: IconStyle = "classique") =>
  (style === "signature" ? SIG_ORDER : CLASSIC_ORDER).filter((c) => !ICON_COLORS[c].secret || (secret && d === "ticket"));
/** La couleur gardée en changeant de style (ou de dessin) ; sinon la première. */
export const keepColor = (d: IconDesign, c: IconColor, style: IconStyle, secret: boolean): IconColor => {
  const list = colorsFor(d, secret, style);
  if (list.includes(c)) return c;
  if (style === "signature" && c === "nuit") return "jaune";
  if (style === "classique" && c === "jaune") return "nuit";
  return list[0];
};
/** Pour les cercles de couleur : Classique, le dégradé du fond ; Signature, le détail. */
export const swatchOf = (c: IconColor, style: IconStyle) => (style === "signature" ? SIG_COLORS[c] ?? "#FFD60A" : ICON_COLORS[c].bg2);

export const iconSwitchSupported = Platform.OS === "android" && appIconAvailable;

// ---- choix gardé sur le téléphone, lu tout de suite au démarrage (écran d'ouverture assorti)
let current = DEFAULT_ICON;
let pending: string | null = null;
const listeners = new Set<() => void>();
export const getIcon = () => current;
export function subscribeIcon(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

// V11 suite (point 12) : avant, au démarrage, l'icône en place sur le téléphone remplaçait le choix gardé — si Android
// n'avait pas encore changé l'icône (appli fermée d'un geste, lanceur Xiaomi lent), le choix était perdu pour de bon.
// Maintenant le choix gardé reste la référence : tant que le téléphone montre une autre icône, on la remet au prochain
// passage en arrière-plan.
export async function loadIcon() {
  const v = String((await storage.getItem("app_icon", DEFAULT_ICON)) ?? DEFAULT_ICON);
  current = v in IMAGES ? v : DEFAULT_ICON;
  if (iconSwitchSupported && getAppIcon(ALL_ICONS, current) !== current) pending = current;
  extras(current);
}

// V12 (point 7) : l'icône choisie suit aussi dans les applis récentes (Android) et dans la petite icône des notifications
function extras(name: string) {
  if (!iconSwitchSupported) return;
  const p = iconParts(name);
  const tint = p.style === "signature" ? SIG_COLORS[p.color] ?? "#000000" : ICON_COLORS[p.color].bg2;
  syncIconExtras(name, p.design, tint);
}

export function chooseIcon(name: string, matchAccent = true) {
  if (!(name in IMAGES)) return;
  current = name;
  pending = name;
  storage.setItem("app_icon", name);
  extras(name);
  const a = ICON_COLORS[iconParts(name).color].accent;
  if (matchAccent && a) setAccent(a);
  listeners.forEach((l) => l());
}

// Appelé une fois au démarrage : applique l'icône choisie dès que l'appli passe en arrière-plan
export function watchIconChange() {
  if (!iconSwitchSupported) return () => undefined;
  const sub = AppState.addEventListener("change", (st) => {
    if (st !== "background") return;
    const want = pending ?? (getAppIcon(ALL_ICONS, current) !== current ? current : null);
    if (want && setAppIcon(want, ALL_ICONS)) pending = null;
  });
  return () => sub.remove();
}
