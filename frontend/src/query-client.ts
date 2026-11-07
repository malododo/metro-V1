// One QueryClient for the whole app; the provider in app/_layout.tsx uses
// this instance. Import it for cache calls outside components, for example
// queryClient.invalidateQueries or setQueryData in websocket or push
// handlers; inside components useQueryClient() returns this same instance.
import { focusManager, QueryClient } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";

export const queryClient = new QueryClient();

// Économie de batterie : l'appli en arrière-plan ne relance plus aucune requête (départs, météo, réessais
// toutes les 5 s hors connexion…). Au retour, tout est relu une fois. Le widget Android et les rappels
// ont leur propre tâche de fond, plus espacée.
if (Platform.OS !== "web") {
  focusManager.setEventListener((setFocused) => {
    const sub = AppState.addEventListener("change", (st) => setFocused(st === "active"));
    return () => sub.remove();
  });
}
