// Icône de l'appli (Réglages › Apparence › Icône) : 4 dessins sur le thème du transport, 4 couleurs chacun.
// Le changement est appliqué quand l'appli passe en arrière-plan (Android ferme sinon l'écran en cours).
import { AppState, Platform } from "react-native";

import { appIconAvailable, getAppIcon, setAppIcon } from "@/modules/app-icon";
import { Accent, setAccent } from "@/src/theme";
import { storage } from "@/src/utils/storage";

export type IconDesign = "quai" | "rame" | "ticket" | "ligne";
export type IconColor = "nuit" | "bleu" | "vert" | "corail" | "or";

export const ICON_DESIGNS: { key: IconDesign; label: string; sub: string }[] = [
  { key: "quai", label: "Quai", sub: "L’horloge du quai (l’icône d’origine)" },
  { key: "rame", label: "Rame", sub: "Une rame de métro, vue de face" },
  { key: "ticket", label: "Ticket", sub: "Le ticket poinçonné" },
  { key: "ligne", label: "Ligne", sub: "Un plan de ligne et ses stations" },
];

// bg : fond de l'icône (repris par l'écran d'accueil de l'appli) ; accent : couleur de l'appli assortie
export const ICON_COLORS: Record<IconColor, { label: string; bg: string; accent: Accent | null; secret?: boolean }> = {
  nuit: { label: "Nuit", bg: "#000000", accent: null },
  bleu: { label: "Bleu", bg: "#0A84FF", accent: "bleu" },
  vert: { label: "Vert", bg: "#1E9E57", accent: "vert" },
  corail: { label: "Corail", bg: "#FF5A4E", accent: "rouge" },
  or: { label: "Or", bg: "#B8860B", accent: "or", secret: true },
};

const IMAGES: Record<string, number> = {
  quai_nuit: require("../assets/app-icons/quai_nuit.png"),
  quai_bleu: require("../assets/app-icons/quai_bleu.png"),
  quai_vert: require("../assets/app-icons/quai_vert.png"),
  quai_corail: require("../assets/app-icons/quai_corail.png"),
  rame_nuit: require("../assets/app-icons/rame_nuit.png"),
  rame_bleu: require("../assets/app-icons/rame_bleu.png"),
  rame_vert: require("../assets/app-icons/rame_vert.png"),
  rame_corail: require("../assets/app-icons/rame_corail.png"),
  ticket_nuit: require("../assets/app-icons/ticket_nuit.png"),
  ticket_bleu: require("../assets/app-icons/ticket_bleu.png"),
  ticket_vert: require("../assets/app-icons/ticket_vert.png"),
  ticket_corail: require("../assets/app-icons/ticket_corail.png"),
  ticket_or: require("../assets/app-icons/ticket_or.png"),
  ligne_nuit: require("../assets/app-icons/ligne_nuit.png"),
  ligne_bleu: require("../assets/app-icons/ligne_bleu.png"),
  ligne_vert: require("../assets/app-icons/ligne_vert.png"),
  ligne_corail: require("../assets/app-icons/ligne_corail.png"),
};
// pictogramme seul (blanc sur transparent), pour l'animation d'ouverture
export const ICON_GLYPHS: Record<IconDesign, number> = {
  quai: require("../assets/app-icons/fg_quai.png"),
  rame: require("../assets/app-icons/fg_rame.png"),
  ticket: require("../assets/app-icons/fg_ticket.png"),
  ligne: require("../assets/app-icons/fg_ligne.png"),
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

export async function loadIcon() {
  const v = String((await storage.getItem("app_icon", DEFAULT_ICON)) ?? DEFAULT_ICON);
  current = v in IMAGES ? v : DEFAULT_ICON;
  if (iconSwitchSupported) current = getAppIcon(ALL_ICONS, current);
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
    if (st === "background" && pending) {
      setAppIcon(pending, ALL_ICONS);
      pending = null;
    }
  });
  return () => sub.remove();
}
