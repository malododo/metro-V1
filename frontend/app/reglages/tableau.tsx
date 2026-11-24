// /reglages/tableau (V10, Réglages du téléphone version B) : le mode tableau est dans la page Widgets et tableau. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/widgets" as any, params: { ...p } }} />;
}
