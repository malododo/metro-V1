// Choisir sur la carte (8.0) : une page qui rend un résultat à celle qui l'a ouverte (un lieu, une station). On ouvre
// la carte, on attend sa réponse ; la carte répond en se fermant (null si on revient en arrière sans choisir).
import type { useRouter } from "expo-router";

type Router = ReturnType<typeof useRouter>;

export type MapPick =
  | { kind: "station"; id: string; name: string; lat: number; lon: number }
  | { kind: "place"; label: string; city: string; lat: number; lon: number };

let waiting: ((r: MapPick | null) => void) | null = null;
// Mission P0.2 (12/12) : un double appui sur « Choisir sur la carte » ouvrait deux cartes l'une sur l'autre. Dans la
// seconde qui suit, la même demande reprend l'attente en cours (une seule carte, une seule réponse).
let pending: { p: Promise<MapPick | null>; at: number; key: string } | null = null;
const now = () => Date.now();

export function pickOnMap(router: Pick<Router, "push">, opts: { want: "place" | "any"; lat?: number; lon?: number; title?: string }): Promise<MapPick | null> {
  const key = `${opts.want}|${opts.title ?? ""}`;
  if (waiting && pending && pending.key === key && now() - pending.at < 1000) return pending.p;
  waiting?.(null);
  const p = new Promise<MapPick | null>((resolve) => {
    waiting = resolve;
    router.push({ pathname: "/carte", params: { want: opts.want, ...(opts.lat != null ? { lat: String(opts.lat), lon: String(opts.lon) } : {}), ...(opts.title ? { title: opts.title } : {}) } } as any);
  });
  pending = { p, at: now(), key };
  return p;
}

// appelée par la carte : le choix fait (ou null en partant)
export function answerPick(r: MapPick | null) {
  const w = waiting;
  waiting = null;
  pending = null;
  w?.(r);
}

export const pickPending = () => waiting != null;
