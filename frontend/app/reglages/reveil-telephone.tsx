// /reglages/reveil-telephone (V10, Réglages du téléphone version B) : le réveil du téléphone est dans la page Alertes. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/notifications" as any, params: { ...p } }} />;
}
