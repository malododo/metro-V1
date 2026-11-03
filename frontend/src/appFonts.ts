// Polices de l'appli (Réglages › Apparence › Police) : chargées seulement quand on les choisit.
import * as Font from "expo-font";
import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold } from "@expo-google-fonts/dm-sans";
import { IBMPlexSans_400Regular, IBMPlexSans_500Medium, IBMPlexSans_600SemiBold, IBMPlexSans_700Bold } from "@expo-google-fonts/ibm-plex-sans";
import { Manrope_400Regular, Manrope_500Medium, Manrope_600SemiBold, Manrope_700Bold } from "@expo-google-fonts/manrope";
import { Nunito_400Regular, Nunito_500Medium, Nunito_600SemiBold, Nunito_700Bold } from "@expo-google-fonts/nunito";

import { AppFont, setAppFontApplied, storedAppFont } from "@/src/theme";

export const APP_FONTS: { key: AppFont; label: string; sub: string; family: string }[] = [
  { key: "inter", label: "Inter", sub: "Nette et neutre, comme les réglages d’iPhone", family: "Inter-Medium" },
  { key: "system", label: "Système", sub: "La police de votre téléphone", family: "sans-serif-medium" },
  { key: "manrope", label: "Manrope", sub: "Géométrique et douce", family: "Manrope-Medium" },
  { key: "dmsans", label: "DM Sans", sub: "Moderne et compacte", family: "DMSans-Medium" },
  { key: "nunito", label: "Nunito", sub: "Arrondie, chaleureuse", family: "Nunito-Medium" },
  { key: "plex", label: "IBM Plex Sans", sub: "L’esprit signalétique", family: "Plex-Medium" },
];

const FILES: Partial<Record<AppFont, Record<string, any>>> = {
  manrope: { "Manrope-Regular": Manrope_400Regular, "Manrope-Medium": Manrope_500Medium, "Manrope-SemiBold": Manrope_600SemiBold, "Manrope-Bold": Manrope_700Bold },
  dmsans: { "DMSans-Regular": DMSans_400Regular, "DMSans-Medium": DMSans_500Medium, "DMSans-SemiBold": DMSans_600SemiBold, "DMSans-Bold": DMSans_700Bold },
  nunito: { "Nunito-Regular": Nunito_400Regular, "Nunito-Medium": Nunito_500Medium, "Nunito-SemiBold": Nunito_600SemiBold, "Nunito-Bold": Nunito_700Bold },
  plex: { "Plex-Regular": IBMPlexSans_400Regular, "Plex-Medium": IBMPlexSans_500Medium, "Plex-SemiBold": IBMPlexSans_600SemiBold, "Plex-Bold": IBMPlexSans_700Bold },
};

export async function loadAppFont(f: AppFont) {
  const files = FILES[f];
  if (files) await Font.loadAsync(files);
}
// Toutes les polices de la liste, pour les aperçus de la page Police
export async function loadAllAppFonts() {
  await Promise.all(Object.keys(FILES).map((k) => loadAppFont(k as AppFont).catch(() => undefined)));
}
export async function chooseAppFont(f: AppFont) {
  try {
    await loadAppFont(f);
    setAppFontApplied(f);
    return true;
  } catch {
    return false;
  }
}
// Au démarrage : la police choisie, si ce n'est pas Inter
export async function restoreAppFont() {
  const f = await storedAppFont();
  if (f !== "inter") await chooseAppFont(f);
}
