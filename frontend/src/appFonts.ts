// Polices de l'appli (Réglages › Apparence › Police) : chargées seulement quand on les choisit.
import { onPrefs } from "@/src/prefsBus";
import * as Font from "expo-font";
import { AppFont, setAppFontApplied, storedAppFont } from "@/src/theme";

export const APP_FONTS: { key: AppFont; label: string; sub: string; family: string }[] = [
  { key: "inter", label: "Inter", sub: "Nette et neutre, comme sur iPhone", family: "Inter-Medium" },
  { key: "system", label: "Système", sub: "La police de votre téléphone", family: "sans-serif-medium" },
  { key: "manrope", label: "Manrope", sub: "Géométrique et douce", family: "Manrope-Medium" },
  { key: "dmsans", label: "DM Sans", sub: "Moderne et compacte", family: "DMSans-Medium" },
  { key: "nunito", label: "Nunito", sub: "Arrondie, chaleureuse", family: "Nunito-Medium" },
  { key: "plex", label: "IBM Plex Sans", sub: "L’esprit signalétique", family: "Plex-Medium" },
  { key: "outfit", label: "Outfit", sub: "Ronde et graphique", family: "Outfit-Medium" },
  { key: "jakarta", label: "Plus Jakarta Sans", sub: "Élégante et moderne", family: "Jakarta-Medium" },
  { key: "grotesk", label: "Space Grotesk", sub: "Technique, avec du caractère", family: "Grotesk-Medium" },
  { key: "fraunces", label: "Fraunces", sub: "À empattements, comme un magazine", family: "Fraunces-Medium" },
];

// Seulement les 4 graisses utilisées (importer le paquet entier embarquait les 18 graisses, italiques comprises :
// plusieurs Mo de polices inutiles dans l'appli)
const FILES: Partial<Record<AppFont, () => Record<string, any>>> = {
  manrope: () => ({
    "Manrope-Regular": require("@expo-google-fonts/manrope/400Regular/Manrope_400Regular.ttf"),
    "Manrope-Medium": require("@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf"),
    "Manrope-SemiBold": require("@expo-google-fonts/manrope/600SemiBold/Manrope_600SemiBold.ttf"),
    "Manrope-Bold": require("@expo-google-fonts/manrope/700Bold/Manrope_700Bold.ttf"),
  }),
  dmsans: () => ({
    "DMSans-Regular": require("@expo-google-fonts/dm-sans/400Regular/DMSans_400Regular.ttf"),
    "DMSans-Medium": require("@expo-google-fonts/dm-sans/500Medium/DMSans_500Medium.ttf"),
    "DMSans-SemiBold": require("@expo-google-fonts/dm-sans/600SemiBold/DMSans_600SemiBold.ttf"),
    "DMSans-Bold": require("@expo-google-fonts/dm-sans/700Bold/DMSans_700Bold.ttf"),
  }),
  nunito: () => ({
    "Nunito-Regular": require("@expo-google-fonts/nunito/400Regular/Nunito_400Regular.ttf"),
    "Nunito-Medium": require("@expo-google-fonts/nunito/500Medium/Nunito_500Medium.ttf"),
    "Nunito-SemiBold": require("@expo-google-fonts/nunito/600SemiBold/Nunito_600SemiBold.ttf"),
    "Nunito-Bold": require("@expo-google-fonts/nunito/700Bold/Nunito_700Bold.ttf"),
  }),
  plex: () => ({
    "Plex-Regular": require("@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf"),
    "Plex-Medium": require("@expo-google-fonts/ibm-plex-sans/500Medium/IBMPlexSans_500Medium.ttf"),
    "Plex-SemiBold": require("@expo-google-fonts/ibm-plex-sans/600SemiBold/IBMPlexSans_600SemiBold.ttf"),
    "Plex-Bold": require("@expo-google-fonts/ibm-plex-sans/700Bold/IBMPlexSans_700Bold.ttf"),
  }),
  outfit: () => ({
    "Outfit-Regular": require("@expo-google-fonts/outfit/400Regular/Outfit_400Regular.ttf"),
    "Outfit-Medium": require("@expo-google-fonts/outfit/500Medium/Outfit_500Medium.ttf"),
    "Outfit-SemiBold": require("@expo-google-fonts/outfit/600SemiBold/Outfit_600SemiBold.ttf"),
    "Outfit-Bold": require("@expo-google-fonts/outfit/700Bold/Outfit_700Bold.ttf"),
  }),
  jakarta: () => ({
    "Jakarta-Regular": require("@expo-google-fonts/plus-jakarta-sans/400Regular/PlusJakartaSans_400Regular.ttf"),
    "Jakarta-Medium": require("@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf"),
    "Jakarta-SemiBold": require("@expo-google-fonts/plus-jakarta-sans/600SemiBold/PlusJakartaSans_600SemiBold.ttf"),
    "Jakarta-Bold": require("@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf"),
  }),
  grotesk: () => ({
    "Grotesk-Regular": require("@expo-google-fonts/space-grotesk/400Regular/SpaceGrotesk_400Regular.ttf"),
    "Grotesk-Medium": require("@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf"),
    "Grotesk-SemiBold": require("@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf"),
    "Grotesk-Bold": require("@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf"),
  }),
  fraunces: () => ({
    "Fraunces-Regular": require("@expo-google-fonts/fraunces/400Regular/Fraunces_400Regular.ttf"),
    "Fraunces-Medium": require("@expo-google-fonts/fraunces/500Medium/Fraunces_500Medium.ttf"),
    "Fraunces-SemiBold": require("@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf"),
    "Fraunces-Bold": require("@expo-google-fonts/fraunces/700Bold/Fraunces_700Bold.ttf"),
  }),
};

export async function loadAppFont(f: AppFont) {
  const files = FILES[f];
  if (files) await Font.loadAsync(files());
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
onPrefs(["font_pref"], () => void storedAppFont().then(chooseAppFont).catch(() => undefined));
export async function restoreAppFont() {
  const f = await storedAppFont();
  if (f !== "inter") await chooseAppFont(f);
}
