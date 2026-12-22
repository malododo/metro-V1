// V14 (lot 8) : ce qui est propre à l'appli dans un navigateur. Rien ici ne change l'appli Android.
import { Platform, useWindowDimensions } from "react-native";

export const isWeb = Platform.OS === "web";
export const WIDE = 1100; // à partir de cette largeur : l'accueil en trois colonnes, la carte avec sa fiche à gauche
export const PANEL_W = 420; // la fiche posée sur la carte (maquette 3A)
export const PAGE_W = 760; // les autres pages (réglages, trajet…) : une colonne au milieu, pas des lignes de 1 400 points

/** Un ordinateur (ou une grande tablette) : jamais vrai dans l'appli Android. */
export function useWide(): boolean {
  const { width } = useWindowDimensions();
  return isWeb && width >= WIDE;
}
