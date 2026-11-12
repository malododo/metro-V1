// Choisir sur la carte (8.0) : une page qui rend un résultat à celle qui l'a ouverte (un lieu, une station). On ouvre
// la carte, on attend sa réponse ; la carte répond en se fermant (null si on revient en arrière sans choisir).
import type { useRouter } from "expo-router";

type Router = ReturnType<typeof useRouter>;

export type MapPick =
  | { kind: "station"; id: string; name: string; lat: number; lon: number }
  | { kind: "place"; label: string; city: string; lat: number; lon: number };

let waiting: ((r: MapPick | null) => void) | null = null;

export function pickOnMap(router: Router, opts: { want: "place" | "any"; lat?: number; lon?: number; title?: string }): Promise<MapPick | null> {
  waiting?.(null);
  return new Promise((resolve) => {
    waiting = resolve;
    router.push({ pathname: "/carte", params: { want: opts.want, ...(opts.lat != null ? { lat: String(opts.lat), lon: String(opts.lon) } : {}), ...(opts.title ? { title: opts.title } : {}) } } as any);
  });
}

// appelée par la carte : le choix fait (ou null en partant)
export function answerPick(r: MapPick | null) {
  const w = waiting;
  waiting = null;
  w?.(r);
}

export const pickPending = () => waiting != null;
