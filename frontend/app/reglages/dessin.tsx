// /reglages/dessin (V10) : Dessin est un onglet d’Envoyer à l’écran. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/envoyer" as any, params: { ...p, tab: "dessin" } }} />;
}
