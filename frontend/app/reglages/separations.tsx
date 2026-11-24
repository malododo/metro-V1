// /reglages/separations (V10, points 12 et 13) : la page Séparations disparaît. La séparation de l'écran Transport se
// règle dans Réglages › Transport, celle de l'écran Maison sous son aperçu (page Maison) : chacune à un seul endroit.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function SeparationsRedirect() {
  const { screen } = useLocalSearchParams<{ screen?: string }>();
  return <Redirect href={(screen === "home" ? "/screen-editor?screen=home" : "/reglages/transport") as any} />;
}
