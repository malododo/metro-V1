// V14 (lot 4 bis, HOR-02 à HOR-05) : le tableau d'une gare, partagé par la page d'une gare (maquette F2) et la tuile
// Horaires de l'accueil (maquettes A1 à A4), et les prochains passages d'une station (F3, A5).
// - la gare se retrouve par son nom (« Ermont - Eaubonne » → « Ermont-Eaubonne ») : le nom exact d'abord (HOR-03) ;
// - un échec dit pourquoi : gare introuvable, ou tableau qui ne répond pas ;
// - la pastille d'un train d'Île-de-France (RER A à E, Transilien H à V) a sa vraie couleur.
import { useQuery } from "@tanstack/react-query";

import { api, Line } from "@/src/api";

export type Board = "departs" | "arrivees";
export type TrainFilter = "tous" | "grandes" | "rer";
export type GareRow = { time: string; type: string; number: string; dest: string; platform: string; hint?: string; delay: number; cancelled: boolean; group?: "gl" | "local" };
export type GareBoard = { id: string; board: Board; rows: GareRow[]; demo: boolean; source: string; updated: string };

// ---- la gare par son nom
const plain = (s: string) =>
  s
    .replace(/\(.*?\)/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
function names(n: string) {
  const out = new Set([n]);
  for (const head of ["gare", "station"])
    if (n.startsWith(head)) {
      const rest = n.slice(head.length);
      out.add(rest);
      for (const p of ["des", "du", "de", "d"]) if (rest.startsWith(p) && rest.length > p.length + 2) out.add(rest.slice(p.length));
    }
  out.delete("");
  return [...out];
}
/** Comme le serveur (backend/garename.py) : 0 même nom, 1 finit par, 2 commence par, 3 contient, 4 rien. */
export function gareRank(q: string, name: string) {
  const qs = names(plain(q));
  const ns = names(plain(name));
  if (qs.some((a) => ns.includes(a))) return 0;
  if (ns.some((n) => qs.some((a) => n.endsWith(a)))) return 1;
  if (ns.some((n) => qs.some((a) => n.startsWith(a)))) return 2;
  return ns.some((n) => qs.some((a) => n.includes(a))) ? 3 : 4;
}
/** La gare qui porte ce nom parmi les réponses de /gares : la plus ressemblante, sinon la première (le serveur a déjà
 * trouvé tous les mots, « Aéroport CDG 2 » pour « Aéroport Charles de Gaulle 2 TGV ») ; rien si aucune n'est une gare. */
export function pickGare(gares: { id: string; name: string }[], name: string) {
  const ok = gares.filter((g) => /^(sncf:\d{8}|ch:\d{5,9})$/.test(g.id));
  let best: { id: string; name: string } | null = null;
  let rank = 4;
  for (const g of ok) {
    const r = gareRank(name, g.name);
    if (r < rank) {
      best = g;
      rank = r;
    }
  }
  return best ?? ok[0] ?? null;
}

/** Le tableau d'une gare : l'identifiant s'il est connu, sinon la gare retrouvée par son nom. */
export function useGareBoard(name: string | null | undefined, opts: { id?: string | null; at?: { lat?: number; lon?: number } | null; board?: Board; trains?: TrainFilter; enabled?: boolean } = {}) {
  const { board = "departs", trains = "tous", enabled = true } = opts;
  // V14 (HOR-03) : avec la position de la station, le serveur trouve sa gare même si le nom diffère
  const at = opts.at && opts.at.lat != null && opts.at.lon != null ? `&lat=${opts.at.lat.toFixed(5)}&lon=${opts.at.lon.toFixed(5)}` : "";
  const found = useQuery({
    queryKey: ["gare-id", name ?? "", at],
    enabled: enabled && !opts.id && !!name,
    queryFn: () => api<{ gares: { id: string; name: string }[] }>(`/gares?q=${encodeURIComponent(name ?? "")}${at}`, { timeout: 20000 }),
    staleTime: 86400000,
    retry: 1,
  });
  // la gare trouvée par la position est en tête de la réponse : à ressemblance égale, c'est elle qui est prise
  const id = opts.id || (found.data ? pickGare(found.data.gares ?? [], name ?? "")?.id : undefined);
  const q = useQuery({
    queryKey: ["gare-board", id ?? "", board, trains],
    enabled: enabled && !!id,
    queryFn: () => api<GareBoard>(`/gares/board?id=${encodeURIComponent(id!)}&board=${board}&trains=${trains}`, { timeout: 30000 }),
    refetchInterval: 60000,
    retry: 1,
  });
  // V14 (HOR-07) : un tableau gardé de plus de 10 min ne passe pas pour celui d'aujourd'hui (la gare ne répond plus)
  const old = !!q.data && Date.now() - q.dataUpdatedAt > 600000;
  const data = old ? null : q.data ?? null;
  // pourquoi il n'y a rien : la gare n'existe pas pour la SNCF (une station de métro…), ou le tableau ne répond pas
  const why: "notfound" | "down" | null =
    !opts.id && found.isSuccess && !id ? "notfound" : (!opts.id && found.isError) || (!!id && !data && !q.isFetching && (q.isError || old)) ? "down" : null;
  const loading = (!opts.id && !!name && found.isLoading) || (!!id && !data && (q.isLoading || q.isFetching));
  return { id, data, rows: data?.rows ?? [], loading, why, refetch: () => (id ? q.refetch() : found.refetch()) };
}

// ---- la pastille d'un train
const IDF: Record<string, [string, string]> = {
  "RER A": ["#E3051C", "#FFFFFF"],
  "RER B": ["#5291CE", "#FFFFFF"],
  "RER C": ["#FFCE00", "#1C1C1E"],
  "RER D": ["#00814F", "#FFFFFF"],
  "RER E": ["#C04191", "#FFFFFF"],
  H: ["#8D5E2A", "#FFFFFF"],
  J: ["#D5C900", "#1C1C1E"],
  K: ["#9F9825", "#FFFFFF"],
  L: ["#CEADD2", "#1C1C1E"],
  N: ["#00B297", "#FFFFFF"],
  P: ["#F28E42", "#1C1C1E"],
  R: ["#F49FB3", "#1C1C1E"],
  U: ["#B6134C", "#FFFFFF"],
  V: ["#9F9825", "#FFFFFF"],
};
/** « RER C », « J » : une pastille de couleur ; « TER », « TGV INOUI »… : rien (le nom est écrit à la place). */
export function trainLine(type: string): Line | null {
  const k = (type || "").trim().toUpperCase().replace(/\s+/g, " ");
  const c = IDF[k];
  if (!c) return null;
  const rer = k.startsWith("RER");
  return { id: `train:${k}`, code: rer ? k.slice(4) : k, color: c[0], text_color: c[1], mode: rer ? "rer" : "train" };
}

/** Les minutes d'ici « HH:MM » (le train de 0:05 vu à 23:50 : dans 15 min). */
export function minutesTo(hm: string, now = new Date()) {
  const [h, m] = hm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  let d = h * 60 + m - (now.getHours() * 60 + now.getMinutes());
  if (d < -720) d += 1440;
  return d;
}
export const addMinutes = (hm: string, d: number) => {
  const [h, m] = hm.split(":").map(Number);
  const x = (((h * 60 + m + d) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};

// ---- les prochains passages d'une station (même lecture que la fiche de la carte)
export type StopNext = { lines: { line: Line; directions: { destination: string; minutes: number[]; rt?: boolean }[]; live?: "ok" | "wait" | "off" }[]; traffic?: { normal: boolean; text?: string; info?: { title: string; place: string; full: string } } | null; loading?: boolean; partial?: boolean };
export function useStopNext(st: { id: string; name: string; lat?: number; lon?: number; lines?: Line[] } | null | undefined, enabled = true) {
  return useQuery({
    // 20/12 : les lignes demandées font partie de la clé (la tuile et la page d'une station ne demandent pas les mêmes ;
    // avec la même clé, l'une recevait la réponse de l'autre : « Bus 40 · aucun passage » à côté de « 40 · 2 min »)
    queryKey: ["stop-next", st?.id ?? "", (st?.lines ?? []).map((l) => l.id).sort().join(",")],
    enabled: enabled && !!st && st.lat != null && st.lon != null,
    queryFn: () =>
      api<StopNext>("/stop/next?split=2", {
        method: "POST",
        body: JSON.stringify({ id: st!.id, name: st!.name, lat: st!.lat, lon: st!.lon, distance_m: 0, lines: st!.lines ?? [] }),
        timeout: 20000,
      }),
    staleTime: 30000,
    // un réseau de province qui charge encore les horaires répond « loading » : redemandé toutes les 1,5 s (2 min au plus),
    // puis toutes les minutes
    refetchInterval: (q: any) => ((q.state.data?.loading || q.state.data?.partial) && q.state.dataUpdateCount < 80 ? 1500 : 60000),
  });
}
const MODE_RANK: Record<string, number> = { rer: 0, train: 1, metro: 2, tram: 3, bus: 4 };
/** Les lignes d'une station dans l'ordre des panneaux : RER, train, métro, tram, bus ; puis par numéro. */
export function sortLines<T extends { line: Line }>(xs: T[]) {
  return [...xs].sort((a, b) => (MODE_RANK[a.line.mode ?? "metro"] ?? 5) - (MODE_RANK[b.line.mode ?? "metro"] ?? 5) || a.line.code.localeCompare(b.line.code, "fr", { numeric: true }));
}
