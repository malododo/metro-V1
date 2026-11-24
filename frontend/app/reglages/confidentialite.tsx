// /reglages/confidentialite (V10, Réglages du téléphone version B) : la confidentialité est dans la page Données et carte. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/donnees" as any, params: { ...p } }} />;
}
