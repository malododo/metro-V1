// /reglages/nuit (10.0) : la nuit a rejoint la veille dans une seule page, « Veille et nuit ». Ce chemin y mène,
// avec ses paramètres (« ?from=home »…), pour les liens et les recherches qui l'utilisent encore.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function NightRedirect() {
  const params = useLocalSearchParams<Record<string, string>>();
  return <Redirect href={{ pathname: "/reglages/veille", params } as any} />;
}
