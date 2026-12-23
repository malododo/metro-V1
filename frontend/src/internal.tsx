// V14 (SEC-03) : les pages internes (Développeur, État du serveur, Mesures, Banc de la carte, Réglage de l'élan,
// Composants) ne s'ouvrent que dans l'appli construite avec EXPO_PUBLIC_INTERNAL=1, dans l'appli de développement, ou avec
// le compte de l'organisateur de la bêta (le serveur le dit). Ailleurs, même par un lien direct : retour à l'accueil.
// La mise à jour bêta est la même pour l'organisateur et les testeurs : c'est donc le compte qui fait la différence.
// Le Labo, lui, reste pour tout le monde (V13) : ses fonctions sont faites pour être essayées.
import { useQuery } from "@tanstack/react-query";
import { Redirect } from "expo-router";
import React from "react";

import { fetchBeta } from "@/src/beta";

let organizer = false; // déjà reconnu depuis l'ouverture de l'appli : la page s'ouvre aussi sans réseau
const BUILT = process.env.EXPO_PUBLIC_INTERNAL === "1" || __DEV__;

/** V14 (lot 12) : la même question pour un morceau de page (l'onglet « Pincement » de Réglage de l'élan). */
export function useInternal(): boolean {
  const q = useQuery({ queryKey: ["beta-state", "settings"], queryFn: fetchBeta, staleTime: 5 * 60_000, retry: false, enabled: !BUILT });
  if (q.data) organizer = !!q.data.admin;
  return BUILT || organizer;
}

export function internalOnly<P extends object>(Page: React.ComponentType<P>): React.ComponentType<P> {
  if (BUILT) return Page;
  return function Guarded(props: P) {
    const q = useQuery({ queryKey: ["beta-state", "settings"], queryFn: fetchBeta, staleTime: 5 * 60_000, retry: false });
    if (q.data) organizer = !!q.data.admin;
    if (organizer) return <Page {...props} />;
    if (q.isLoading) return null; // la réponse du serveur arrive (gardée 5 minutes)
    return <Redirect href={"/dashboard" as any} />;
  };
}
