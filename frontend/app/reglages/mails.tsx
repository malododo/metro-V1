// /reglages/mails (V10) : les Mails sont dans la page Notifications. Ce chemin y mène.
import { Redirect, useLocalSearchParams } from "expo-router";

export default function Go() {
  const p = useLocalSearchParams();
  return <Redirect href={{ pathname: "/reglages/notifs" as any, params: { ...p } }} />;
}
