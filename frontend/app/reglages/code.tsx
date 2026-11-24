// /reglages/code (V10) : le Code PIN est dans la page L’objet. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/objet" as any, params: { ...p } }} />;
}
