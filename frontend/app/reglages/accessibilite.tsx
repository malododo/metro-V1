// /reglages/accessibilite (V10, Réglages du téléphone version B) : l'accessibilité est dans la page Apparence et langue. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/apparence" as any, params: { ...p } }} />;
}
