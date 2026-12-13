// V14, point 1 : une seule liste de recherche, classée comme Apple Plans.
//   1. ce que vous avez déjà choisi (vos lieux, vos récents) : tout de suite, sans réseau, dès la première lettre ;
//   2. les stations ;
//   3. les lieux et les adresses (IGN et OpenStreetMap, classés par le serveur : backend/geo.py).
// Ce qui correspond à tous les mots tapés passe devant le reste (une station « Abbesses » ne passe pas devant
// « Carrefour Abbesses » quand on a tapé les deux mots). Chaque ligne a sa distance.
// La liste ne se vide plus à chaque lettre : on garde les derniers résultats pendant que les nouveaux arrivent
// (et une réponse ancienne ne remplace jamais une plus récente : chaque texte tapé a sa propre question).
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { searchAddress, searchRefetch, searchStations } from "@/src/api";
import { mergeHits, type LatLon, type Mine } from "@/src/placeRank";

export { fold, matchLevel, mergeHits } from "@/src/placeRank";
export type { Hit, LatLon, Mine } from "@/src/placeRank";

/**
 * La recherche d'une page : `q` déjà « posé » (après la petite attente de frappe), `near` le point autour duquel classer.
 * Vos lieux apparaissent dès la première lettre ; les stations à partir de 2, les lieux à partir de 3.
 */
export function usePlaceSearch(q: string, near: LatLon | null, mine: Mine[], enabled = true) {
  const text = q.trim();
  const lat = near ? Math.round(near.lat * 100) / 100 : null;
  const lon = near ? Math.round(near.lon * 100) / 100 : null;
  const st = useQuery({
    queryKey: ["search", text, near?.lat],
    enabled: enabled && text.length >= 2,
    queryFn: () => searchStations(text, near?.lat, near?.lon),
    refetchInterval: searchRefetch,
    staleTime: 60000,
    placeholderData: keepPreviousData,
  });
  const pl = useQuery({
    queryKey: ["search-places", text, lat, lon],
    enabled: enabled && text.length >= 3,
    queryFn: () => searchAddress(text, near, true),
    staleTime: 5 * 60000,
    placeholderData: keepPreviousData,
  });
  const stations = text.length >= 2 ? st.data?.stations ?? [] : [];
  const places = text.length >= 3 ? pl.data ?? [] : [];
  const hits = useMemo(() => (text ? mergeHits(text, mine, stations, places, near) : []), [text, mine, stations, places, near]);
  const loading = (text.length >= 2 && st.isFetching) || (text.length >= 3 && pl.isFetching);
  // « Rien trouvé » seulement quand les deux réponses de CE texte sont arrivées (pas celles d'avant)
  const settled = text.length >= 3 && st.isSuccess && !st.isPlaceholderData && pl.isSuccess && !pl.isPlaceholderData && !st.isFetching && !pl.isFetching;
  return { hits, loading, nothing: settled && !hits.length };
}
