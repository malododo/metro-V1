// /reglages/taches (V10) : les Tâches sont dans la page Agenda. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/agenda" as any, params: { ...p } }} />;
}
