// /reglages/veille (V10, point 11) : « Veille et nuit » a rejoint le Programme (la nuit, les heures calmes, l'horloge de
// nuit). Le fond noir, le capteur de lumière, l'écran allumé et la pause sont dans Réglages de l'écran › Écran ;
// l'absence en bas de Mes lieux. Ce chemin mène au Programme, avec ses paramètres (« ?from=home »…).
import { Redirect, useLocalSearchParams } from "expo-router";

export default function SleepRedirect() {
  const params = useLocalSearchParams<Record<string, string>>();
  return <Redirect href={{ pathname: "/reglages/planning", params } as any} />;
}
