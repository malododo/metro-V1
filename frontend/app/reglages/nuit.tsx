// /reglages/nuit : la nuit est dans le Programme (V10, point 11). Ce chemin y mène,
// avec ses paramètres (« ?from=home »…), pour les liens et les recherches qui l'utilisent encore.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function NightRedirect() {
  const params = useLocalSearchParams<Record<string, string>>();
  return <Redirect href={{ pathname: "/reglages/planning", params } as any} />;
}
