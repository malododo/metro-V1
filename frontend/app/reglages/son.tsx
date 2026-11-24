// /reglages/son (V10) : le Son est dans la page Réveils et son. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/reveils" as any, params: { ...p } }} />;
}
