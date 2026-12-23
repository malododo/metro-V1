// Design tokens extracted from the Metro Figma file (light + dark).
// A plain key is a background; its `on` partner is the text/icon color on it.
import { onPrefs } from "@/src/prefsBus";
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { ImageStyle, StyleSheet, TextStyle, useColorScheme, ViewStyle } from "react-native";

import { storage } from "@/src/utils/storage";

export type ColorScheme = "light" | "dark";
export type ThemePreference = "auto" | "light" | "dark";

const light = {
  surface: "#FFFFFF",
  onSurface: "#111111",
  surfaceSecondary: "#EBEBF0", // V10, point 9 : le gris des pages « groupées » d'iPhone, un peu plus marqué
  onSurfaceSecondary: "#111111",
  surfaceTertiary: "#E5E5E5",
  onSurfaceTertiary: "#747474",
  surfaceInverse: "#111111",
  onSurfaceInverse: "#FFFFFF",
  muted: "#6C6C70",

  brand: "#0A84FF",
  onBrand: "#FFFFFF",
  brandPrimary: "#0A84FF",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#F5F5F5",
  onBrandSecondary: "#111111",
  brandTertiary: "#E5E5E5",
  onBrandTertiary: "#111111",

  success: "#15803D",
  onSuccess: "#FFFFFF",
  warning: "#B45309",
  onWarning: "#FFFFFF",
  error: "#D70015",
  onError: "#FFFFFF",
  info: "#0A84FF",
  onInfo: "#FFFFFF",

  border: "#E5E5E5",
  chevron: "#C4C4C8", // V14 (DS-05) : la flèche « › » des rangées, avant de la couleur des filets : invisible en sombre
  borderStrong: "#0A84FF",
  divider: "#D9D9DE",

  // Component tokens
  selectedCard: "#FFFFFF",
  selectionEmpty: "#FFFFFF",
  toggleOff: "#E5E5E5",
  thumb: "#FFFFFF",
  sliderThumb: "#FFFFFF",
  mapStreet: "#FFFFFF",
  brandHalo: "rgba(10,132,255,0.12)",
  backdrop: "rgba(0,0,0,0.35)",
  shadow: "#000000",
  // E-ink preview is always black on white, in both themes
  einkBg: "#FFFFFF",
  einkInk: "#000000",
};

export type ThemeColors = typeof light;

const dark: ThemeColors = {
  ...light,
  surface: "#000000", // V10, point 9 : noir d'iPhone, cartes #242426
  onSurface: "#FFFFFF",
  surfaceSecondary: "#242426",
  onSurfaceSecondary: "#FFFFFF",
  surfaceTertiary: "#353535",
  onSurfaceTertiary: "#A0A0A0",
  surfaceInverse: "#FFFFFF",
  onSurfaceInverse: "#111111",
  muted: "#A0A0A0",
  brandSecondary: "#1C1C1C",
  onBrandSecondary: "#FFFFFF",
  brandTertiary: "#353535",
  onBrandTertiary: "#FFFFFF",
  error: "#FF453A",
  border: "#353535",
  chevron: "#636367",
  divider: "#38383A",
  selectedCard: "#111111",
  selectionEmpty: "#111111",
  toggleOff: "#353535",
  sliderThumb: "#111111",
  mapStreet: "#111111",
  backdrop: "rgba(0,0,0,0.6)",
};

export const themes: { light: ThemeColors; dark: ThemeColors } = { light, dark };
// Aperçu de l'écran e-ink en « fond noir » : encre et papier échangés (objets créés une fois pour garder les styles en cache)
const inverted: { light: ThemeColors; dark: ThemeColors } = {
  light: { ...light, einkInk: light.einkBg, einkBg: light.einkInk },
  dark: { ...dark, einkInk: dark.einkBg, einkBg: dark.einkInk },
};
const EinkInvertContext = createContext(false);
export const EinkInvert = EinkInvertContext.Provider;
// Un morceau d'écran en clair ou en sombre quoi que choisisse l'appli (page de référence des composants)
const ForcedSchemeContext = createContext<ColorScheme | null>(null);
export const ForceScheme = ForcedSchemeContext.Provider;

// Police de l'appli : choisie dans Réglages › Apparence (chargée à la demande, Inter par défaut)
export type AppFont = "inter" | "system" | "manrope" | "dmsans" | "nunito" | "plex" | "outfit" | "jakarta" | "grotesk" | "fraunces";
export const fonts = {
  regular: "Inter-Regular",
  medium: "Inter-Medium",
  semibold: "Inter-SemiBold",
  bold: "Inter-Bold",
};
// V14 (DS-05) : les couleurs fixes (les mêmes de jour et de nuit) : une seule liste. Ce qui change avec le mode sombre est
// dans « colors » (useTheme). Les couleurs des lignes et des dessins viennent de leurs données.
export const ink = {
  bandCard: "#4A9DFB", // V14 (COMPTE-01) : la carte du nom, sur le bandeau bleu
  white: "#FFFFFF",
  black: "#000000",
  night: "#1C1C1E",
  nightCard: "#2C2C2E",
  nightField: "#3A3A3C",
  paleGray: "#F2F2F7",
  lineGray: "#C7C7CC",
  blue: "#0A84FF",
  orange: "#FF9500",
  purple: "#AF52DE",
  red: "#FF3B30",
  green: "#34C759",
  indigo: "#5856D6",
  gray: "#8E8E93",
  teal: "#30B0C7",
  pink: "#FF2D55",
  yellow: "#FFCC00",
  greenNight: "#30D158",
  redNight: "#FF453A",
  orangeNight: "#FF9F0A",
  greenText: "#248A3D",
  orangeText: "#C25E00",
  greenPale: "#E6F6EA",
  orangePale: "#FFF1E0",
};
// V14 (DS-03) : huit tailles de texte, et aucune autre (scripts/check-design.js le vérifie). Les chiffres géants (une heure
// en plein écran, 38 et plus) et les dessins à l'échelle (l'objet, les vignettes, les widgets) gardent leurs mesures.
export const fs = { micro: 11, small: 13, text: 15, body: 17, heading: 20, title: 24, large: 28, hero: 34 };
// V14 (DS-04) : trois arrondis — cartes et feuilles (22), tuiles et champs (16), petites cases (12) — et le rond (pilules,
// boutons ronds). Les pastilles de moins de 34 points suivent leur propre taille.
export const radii = { card: 22, tile: 16, chip: 12, round: 999 };
const FONT_PREFIX: Record<AppFont, string | null> = {
  inter: "Inter",
  system: null, // police du téléphone (Roboto sur Android)
  manrope: "Manrope",
  dmsans: "DMSans",
  nunito: "Nunito",
  plex: "Plex",
  outfit: "Outfit",
  jakarta: "Jakarta",
  grotesk: "Grotesk",
  fraunces: "Fraunces",
};
function applyFont(f: AppFont) {
  const p = FONT_PREFIX[f];
  fonts.regular = p ? `${p}-Regular` : "sans-serif";
  fonts.medium = p ? `${p}-Medium` : "sans-serif-medium";
  fonts.semibold = p ? `${p}-SemiBold` : "sans-serif-medium";
  fonts.bold = p ? `${p}-Bold` : "sans-serif";
}

// Polices de l'aperçu de l'écran e-ink : celles de l'objet (Réglages › Affichage › Police), approchées par celles du téléphone
export const inkFonts = { regular: "Inter-Regular", medium: "Inter-Medium", semibold: "Inter-SemiBold", bold: "Inter-Bold" };
const INK_FAMILIES: Record<string, [string, string]> = {
  helvetica: ["Inter-Regular", "Inter-Bold"],
  moderne: ["Manrope-Regular", "Manrope-Bold"],
  classique: ["serif", "serif"],
  machine: ["monospace", "monospace"],
  lucida: ["sans-serif", "sans-serif"],
  journal: ["serif", "serif"],
  dactylo: ["monospace", "monospace"],
  elegante: ["serif", "serif"],
  pixel: ["monospace", "monospace"],
};
// 10.0 : la police de l'appli la plus proche d'une police de l'objet (cartes de la page Police)
export const inkFamily = (name: string): [string, string] => INK_FAMILIES[name] ?? INK_FAMILIES.helvetica;
export function setInkFont(name: string) {
  const [r, b] = INK_FAMILIES[name] ?? INK_FAMILIES.helvetica;
  inkFonts.regular = r;
  inkFonts.medium = r;
  inkFonts.semibold = b;
  inkFonts.bold = b;
}

// Couleur de l'appli (Réglages › Apparence) : remplace le bleu partout, en clair comme en sombre
export type Accent = "ligne" | "bleu" | "indigo" | "violet" | "rose" | "rouge" | "orange" | "vert" | "menthe" | "graphite" | "moka" | "or";
export const ACCENTS: Record<Accent, { label: string; light: string; dark: string; secret?: boolean }> = {
  ligne: { label: "Ma ligne", light: "#0A84FF", dark: "#0A84FF" }, // 9.0 : la couleur de votre ligne (setLineColor)
  bleu: { label: "Bleu", light: "#0A84FF", dark: "#0A84FF" },
  indigo: { label: "Indigo", light: "#5856D6", dark: "#5E5CE6" },
  violet: { label: "Violet", light: "#AF52DE", dark: "#BF5AF2" },
  rose: { label: "Rose", light: "#FF2D55", dark: "#FF375F" },
  rouge: { label: "Rouge", light: "#E8352B", dark: "#FF453A" },
  orange: { label: "Orange", light: "#F28A00", dark: "#FF9F0A" },
  vert: { label: "Vert", light: "#28A745", dark: "#30D158" },
  menthe: { label: "Turquoise", light: "#00A6A0", dark: "#63E6E2" },
  graphite: { label: "Graphite", light: "#3A3A3C", dark: "#AEAEB2" },
  moka: { label: "Bronze", light: "#A2845E", dark: "#AC8E68" },
  or: { label: "Or", light: "#B8860B", dark: "#E6B422", secret: true }, // à débloquer (À propos)
};
const hexA = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

// ---- 9.0 : « Ma ligne » — l'appli prend la couleur de votre ligne principale (le vert de la 12, le jaune de la 1…),
// assombrie ou éclaircie juste ce qu'il faut pour rester lisible (texte blanc dessus en clair, sur fond noir en sombre)
let lineColor: string | null = null;
const rgbOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const lum = (rgb: number[]) => {
  const c = rgb.map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
function readableLine(hex: string, scheme: ColorScheme): string {
  let rgb = rgbOf(hex);
  const target = scheme === "light" ? [255, 255, 255] : [0, 0, 0];
  const need = scheme === "light" ? 3.2 : 4.5;
  for (let i = 0; i < 24 && contrast(rgb, target) < need; i++) rgb = rgb.map((v) => (scheme === "light" ? v * 0.9 : v + (255 - v) * 0.12));
  return toHex(rgb);
}
/** La couleur de la ligne principale (« #007852 ») ; null : on garde le bleu. */
export function setLineColor(hex?: string | null) {
  const v = hex && /^#[0-9a-f]{6}$/i.test(hex) && !/^#(000000|ffffff)$/i.test(hex) ? hex.toUpperCase() : null;
  if (v === lineColor) return;
  lineColor = v;
  if (accent === "ligne") notify();
}
export function accentHex(a: Accent, scheme: ColorScheme): string {
  if (a === "ligne") return lineColor ? readableLine(lineColor, scheme) : ACCENTS.bleu[scheme];
  return ACCENTS[a][scheme];
}

// ---- Réglages d'apparence (thème, couleur, police), gardés sur le téléphone
let preference: ThemePreference = "auto";
let accent: Accent = "bleu";
let appFont: AppFont = "inter";
let accentIcons = false; // pastilles des réglages à la couleur de l'appli (au lieu d'une couleur par famille)
let version = 0; // change à chaque réglage : les styles mémorisés sont recalculés
const listeners = new Set<() => void>();
const PREF_KEY = "theme_pref";
const notify = () => {
  version++;
  listeners.forEach((l) => l());
};

export function getThemePreference() {
  return preference;
}
export function getAccent() {
  return accent;
}
export function getAccentIcons() {
  return accentIcons;
}
export function setAccentIcons(on: boolean) {
  accentIcons = on;
  notify();
  storage.setItem("accent_icons", on ? "1" : "0");
}

export function setThemePreference(p: ThemePreference) {
  preference = p;
  notify();
  storage.setItem(PREF_KEY, p);
}
export function setAccent(a: Accent) {
  accent = a;
  notify();
  storage.setItem("accent_pref", a);
}
// La police doit être chargée avant d'être utilisée (voir loadAppFont dans src/appFonts.ts)
export function setAppFontApplied(f: AppFont) {
  appFont = f;
  applyFont(f);
  notify();
  storage.setItem("font_pref", f);
}

export async function loadThemePreference() {
  const p = (await storage.getItem(PREF_KEY, "auto")) as string | null;
  if (p === "light" || p === "dark" || p === "auto") preference = p;
  const a = (await storage.getItem("accent_pref", "bleu")) as string | null;
  if (a && a in ACCENTS) accent = a as Accent;
  accentIcons = String(await storage.getItem("accent_icons", "0")) === "1";
  notify();
}
onPrefs([PREF_KEY, "accent_pref", "accent_icons"], () => void loadThemePreference());
export async function storedAppFont(): Promise<AppFont> {
  const f = (await storage.getItem("font_pref", "inter")) as string | null;
  return f && f in FONT_PREFIX ? (f as AppFont) : "inter";
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useThemePreference() {
  return useSyncExternalStore(subscribe, getThemePreference, getThemePreference);
}
const getVersion = () => version;
export function useAppearance() {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return { accent, appFont, preference, accentIcons };
}

// 10.0 — Accessibilité › Contraste renforcé (src/a11y.ts) : textes gris plus sombres (plus clairs en sombre),
// séparations et interrupteurs éteints bien visibles. L'aperçu de l'écran à encre ne change pas.
let highContrast = false;
const CONTRAST: Record<ColorScheme, Partial<ThemeColors>> = {
  light: { muted: "#4A4A4A", onSurfaceTertiary: "#4A4A4A", border: "#9E9E9E", chevron: "#7A7A7A", divider: "#B8B8B8", toggleOff: "#B8B8B8", surfaceTertiary: "#DADADA" },
  dark: { muted: "#D0D0D0", onSurfaceTertiary: "#D0D0D0", border: "#7A7A7A", chevron: "#A0A0A0", divider: "#5E5E5E", toggleOff: "#6A6A6A" },
};
export function setHighContrast(on: boolean) {
  if (on === highContrast) return;
  highContrast = on;
  notify();
}

const cache = new Map<string, ThemeColors>();
function paletteFor(scheme: ColorScheme, invert: boolean): ThemeColors {
  const key = `${scheme}|${invert}|${accent}|${appFont}|${accent === "ligne" ? lineColor : ""}|${highContrast}`;
  let c = cache.get(key);
  if (!c) {
    const base = (invert ? inverted : themes)[scheme];
    const a = accentHex(accent, scheme);
    const onA = accent === "graphite" && scheme === "dark" ? "#111111" : "#FFFFFF";
    c = { ...base, brand: a, brandPrimary: a, info: a, borderStrong: a, onBrand: onA, onBrandPrimary: onA, brandHalo: hexA(a, 0.12) };
    if (highContrast) c = { ...c, ...CONTRAST[scheme] };
    cache.set(key, c);
  }
  return c;
}

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const pref = useThemePreference();
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const forced = useContext(ForcedSchemeContext);
  const scheme: ColorScheme = forced ?? (pref === "auto" ? (system === "dark" ? "dark" : "light") : pref);
  const invert = useContext(EinkInvertContext);
  return { scheme, colors: paletteFor(scheme, invert) };
}

export function makeStyles<T extends Record<string, ViewStyle | TextStyle | ImageStyle>>(factory: (colors: ThemeColors) => T): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}
