// /reglages/carte (V10, Réglages du téléphone version B) : la carte hors ligne est dans Réglages › Hors ligne (V13). Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/hors-ligne" as any, params: { ...p } }} />;
}
