// Design tokens extracted from the Metro Figma file (light + dark).
// A plain key is a background; its `on` partner is the text/icon color on it.
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
import { ImageStyle, StyleSheet, TextStyle, useColorScheme, ViewStyle } from "react-native";

import { storage } from "@/src/utils/storage";

export type ColorScheme = "light" | "dark";
export type ThemePreference = "auto" | "light" | "dark";

const light = {
  surface: "#FFFFFF",
  onSurface: "#111111",
  surfaceSecondary: "#F5F5F5",
  onSurfaceSecondary: "#111111",
  surfaceTertiary: "#E5E5E5",
  onSurfaceTertiary: "#747474",
  surfaceInverse: "#111111",
  onSurfaceInverse: "#FFFFFF",
  muted: "#747474",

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
  borderStrong: "#0A84FF",
  divider: "#E5E5E5",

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
  surface: "#111111",
  onSurface: "#FFFFFF",
  surfaceSecondary: "#1C1C1C",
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
  divider: "#353535",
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

export const fonts = {
  regular: "Inter-Regular",
  medium: "Inter-Medium",
  semibold: "Inter-SemiBold",
  bold: "Inter-Bold",
};

// ---- Manual override (Auto / Light / Dark), persisted locally
let preference: ThemePreference = "auto";
const listeners = new Set<() => void>();
const PREF_KEY = "theme_pref";

export function getThemePreference() {
  return preference;
}

export function setThemePreference(p: ThemePreference) {
  preference = p;
  listeners.forEach((l) => l());
  storage.setItem(PREF_KEY, p);
}

export async function loadThemePreference() {
  const p = (await storage.getItem(PREF_KEY, "auto")) as string | null;
  if (p === "light" || p === "dark" || p === "auto") {
    preference = p;
    listeners.forEach((l) => l());
  }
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

export function useTheme(): { scheme: ColorScheme; colors: ThemeColors } {
  const system = useColorScheme();
  const pref = useThemePreference();
  const scheme: ColorScheme = pref === "auto" ? (system === "dark" ? "dark" : "light") : pref;
  const invert = useContext(EinkInvertContext);
  return { scheme, colors: (invert ? inverted : themes)[scheme] };
}

// (React Native 0.88 n'exporte plus StyleSheet.NamedStyles)
export function makeStyles<T extends Record<string, ViewStyle | TextStyle | ImageStyle>>(factory: (colors: ThemeColors) => T): () => T {
  return function useStyles(): T {
    const { colors } = useTheme();
    return useMemo(() => StyleSheet.create(factory(colors)), [colors]);
  };
}
