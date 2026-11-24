// /reglages/barre-info (V10) : la Barre d’info se règle directement sur la page Aspect de l’écran (plus de sous-page). Ce chemin y mène (Aspect de l’écran).
import { Redirect } from "expo-router";

export default function InfoBarRedirect() {
  return <Redirect href={"/reglages/ecran" as any} />;
}
