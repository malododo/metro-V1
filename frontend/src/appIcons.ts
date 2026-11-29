// Icône de l'appli (Réglages › Apparence › Icône) : 6 dessins sur le thème du transport, 8 couleurs chacun.
// Le changement est appliqué quand l'appli passe en arrière-plan (Android ferme sinon l'écran en cours).
import { AppState, Platform } from "react-native";

import { appIconAvailable, getAppIcon, setAppIcon } from "@/modules/app-icon";
import { Accent, setAccent } from "@/src/theme";
import { storage } from "@/src/utils/storage";

export type IconDesign = "quai" | "rame" | "ticket" | "ligne" | "pastille" | "depart";
export type IconColor = "nuit" | "bleu" | "vert" | "corail" | "violet" | "orange" | "rose" | "menthe" | "or";

export const ICON_DESIGNS: { key: IconDesign; label: string; sub: string }[] = [
  { key: "quai", label: "Quai", sub: "L’horloge du quai (l’icône d’origine)" },
  { key: "rame", label: "Rame", sub: "Une rame de métro, vue de face" },
  { key: "ticket", label: "Ticket", sub: "Le ticket poinçonné" },
  { key: "ligne", label: "Ligne", sub: "Un plan de ligne et ses stations" },
  { key: "pastille", label: "Pastille", sub: "Le « M » des entrées de métro" },
  { key: "depart", label: "Départ", sub: "L’afficheur : « 3 min »" },
];

// bg : fond de l'icône (repris par l'écran d'ouverture) ; accent : couleur de l'appli assortie
export const ICON_COLORS: Record<IconColor, { label: string; bg: string; accent: Accent | null; secret?: boolean }> = {
  nuit: { label: "Nuit", bg: "#000000", accent: null },
  bleu: { label: "Bleu", bg: "#0A84FF", accent: "bleu" },
  vert: { label: "Vert", bg: "#1E9E57", accent: "vert" },
  corail: { label: "Corail", bg: "#FF5A4E", accent: "rouge" },
  violet: { label: "Violet", bg: "#62259D", accent: "violet" },
  orange: { label: "Orange", bg: "#F07D00", accent: "orange" },
  rose: { label: "Rose", bg: "#E8438B", accent: "rose" },
  menthe: { label: "Menthe", bg: "#00A88E", accent: "menthe" },
  or: { label: "Or", bg: "#B8860B", accent: "or", secret: true },
};

const IMAGES: Record<string, number> = {
  quai_nuit: require("../assets/app-icons/quai_nuit.png"),
  quai_bleu: require("../assets/app-icons/quai_bleu.png"),
  quai_vert: require("../assets/app-icons/quai_vert.png"),
  quai_corail: require("../assets/app-icons/quai_corail.png"),
  quai_violet: require("../assets/app-icons/quai_violet.png"),
  quai_orange: require("../assets/app-icons/quai_orange.png"),
  quai_rose: require("../assets/app-icons/quai_rose.png"),
  quai_menthe: require("../assets/app-icons/quai_menthe.png"),
  rame_nuit: require("../assets/app-icons/rame_nuit.png"),
  rame_bleu: require("../assets/app-icons/rame_bleu.png"),
  rame_vert: require("../assets/app-icons/rame_vert.png"),
  rame_corail: require("../assets/app-icons/rame_corail.png"),
  rame_violet: require("../assets/app-icons/rame_violet.png"),
  rame_orange: require("../assets/app-icons/rame_orange.png"),
  rame_rose: require("../assets/app-icons/rame_rose.png"),
  rame_menthe: require("../assets/app-icons/rame_menthe.png"),
  ticket_nuit: require("../assets/app-icons/ticket_nuit.png"),
  ticket_bleu: require("../assets/app-icons/ticket_bleu.png"),
  ticket_vert: require("../assets/app-icons/ticket_vert.png"),
  ticket_corail: require("../assets/app-icons/ticket_corail.png"),
  ticket_violet: require("../assets/app-icons/ticket_violet.png"),
  ticket_orange: require("../assets/app-icons/ticket_orange.png"),
  ticket_rose: require("../assets/app-icons/ticket_rose.png"),
  ticket_menthe: require("../assets/app-icons/ticket_menthe.png"),
  ligne_nuit: require("../assets/app-icons/ligne_nuit.png"),
  ligne_bleu: require("../assets/app-icons/ligne_bleu.png"),
  ligne_vert: require("../assets/app-icons/ligne_vert.png"),
  ligne_corail: require("../assets/app-icons/ligne_corail.png"),
  ligne_violet: require("../assets/app-icons/ligne_violet.png"),
  ligne_orange: require("../assets/app-icons/ligne_orange.png"),
  ligne_rose: require("../assets/app-icons/ligne_rose.png"),
  ligne_menthe: require("../assets/app-icons/ligne_menthe.png"),
  pastille_nuit: require("../assets/app-icons/pastille_nuit.png"),
  pastille_bleu: require("../assets/app-icons/pastille_bleu.png"),
  pastille_vert: require("../assets/app-icons/pastille_vert.png"),
  pastille_corail: require("../assets/app-icons/pastille_corail.png"),
  pastille_violet: require("../assets/app-icons/pastille_violet.png"),
  pastille_orange: require("../assets/app-icons/pastille_orange.png"),
  pastille_rose: require("../assets/app-icons/pastille_rose.png"),
  pastille_menthe: require("../assets/app-icons/pastille_menthe.png"),
  depart_nuit: require("../assets/app-icons/depart_nuit.png"),
  depart_bleu: require("../assets/app-icons/depart_bleu.png"),
  depart_vert: require("../assets/app-icons/depart_vert.png"),
  depart_corail: require("../assets/app-icons/depart_corail.png"),
  depart_violet: require("../assets/app-icons/depart_violet.png"),
  depart_orange: require("../assets/app-icons/depart_orange.png"),
  depart_rose: require("../assets/app-icons/depart_rose.png"),
  depart_menthe: require("../assets/app-icons/depart_menthe.png"),
  ticket_or: require("../assets/app-icons/ticket_or.png"),
};
// pictogramme seul (blanc sur transparent), pour l'animation d'ouverture
export const ICON_GLYPHS: Record<IconDesign, number> = {
  quai: require("../assets/app-icons/fg_quai.png"),
  rame: require("../assets/app-icons/fg_rame.png"),
  ticket: require("../assets/app-icons/fg_ticket.png"),
  ligne: require("../assets/app-icons/fg_ligne.png"),
  pastille: require("../assets/app-icons/fg_pastille.png"),
  depart: require("../assets/app-icons/fg_depart.png"),
};

export const ALL_ICONS = Object.keys(IMAGES);
export const DEFAULT_ICON = "quai_nuit";
export const iconImage = (name: string) => IMAGES[name] ?? IMAGES[DEFAULT_ICON];
export const iconParts = (name: string) => {
  const [d, c] = name.split("_") as [IconDesign, IconColor];
  return { design: d in ICON_GLYPHS ? d : "quai", color: c in ICON_COLORS ? c : "nuit" } as { design: IconDesign; color: IconColor };
};
export const colorsFor = (d: IconDesign, secret: boolean) =>
  (Object.keys(ICON_COLORS) as IconColor[]).filter((c) => !ICON_COLORS[c].secret || (secret && d === "ticket"));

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
}

export function chooseIcon(name: string, matchAccent = true) {
  if (!(name in IMAGES)) return;
  current = name;
  pending = name;
  storage.setItem("app_icon", name);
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
