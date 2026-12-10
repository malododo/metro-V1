// V13 (maquettes de la carte et de l'itinéraire) : la durée du trajet vers chacun de vos lieux, sur leurs pastilles
// (« Maison 24 min »). Un calcul d'itinéraire par lieu, depuis un point arrondi à ~300 m : gardé 15 minutes, pour ne pas
// redemander à chaque ouverture (les quotas d'itinéraires du réseau sont comptés).
import { useQueries } from "@tanstack/react-query";

import { fetchJourney } from "@/src/api";

type LL = { lat: number; lon: number };
const round = (x: number) => Math.round(x * 330) / 330; // ≈ 300 m
const idOf = (p: LL) => `${p.lon.toFixed(5)};${p.lat.toFixed(5)}`;

/** id du lieu → minutes du trajet le plus court (absent tant qu'on ne sait pas, ou quand on y est déjà). */
export function usePlaceTimes(from: LL | null, places: { id: string; lat: number; lon: number }[], enabled = true): Record<string, number> {
  const f = from ? { lat: round(from.lat), lon: round(from.lon) } : null;
  const list = places.slice(0, 4);
  const qs = useQueries({
    queries: list.map((p) => {
      const near = f ? Math.hypot((p.lat - f.lat) * 111000, (p.lon - f.lon) * 111000 * Math.cos((f.lat * Math.PI) / 180)) < 250 : true;
      return {
        queryKey: ["place-time", f ? idOf(f) : "", idOf(p)],
        enabled: enabled && !!f && !near,
        staleTime: 15 * 60000,
        gcTime: 30 * 60000,
        retry: 0,
        queryFn: async () => {
          const r = await fetchJourney(idOf(f!), idOf(p));
          if (r.loading || !r.journeys.length) return null;
          const now = Date.now() / 1000;
          // le premier trajet qui part encore, sa durée de porte à porte
          const j = r.journeys.filter((x) => x.dep_ts >= now - 60).sort((a, b) => (a.arr_ts ?? a.dep_ts + a.minutes * 60) - (b.arr_ts ?? b.dep_ts + b.minutes * 60))[0] ?? r.journeys[0];
          return Math.max(1, Math.round(j.minutes));
        },
      };
    }),
  });
  const out: Record<string, number> = {};
  list.forEach((p, i) => {
    const v = qs[i]?.data;
    if (typeof v === "number") out[p.id] = v;
  });
  return out;
}
