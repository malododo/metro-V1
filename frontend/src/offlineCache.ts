// V13, point 7 : toute l'appli s'ouvre sans réseau. Les dernières réponses du serveur utiles hors ligne (accueil, écran
// Maison, Mon écran, horaires prévus, stations, itinéraires déjà cherchés, agenda…) sont gardées sur le téléphone et
// remises au démarrage, « périmées » : l'appli les relit dès que le réseau est là, et les montre en attendant.
// Au plus 1 Mo, les plus récentes d'abord ; rien de plus de 7 jours.
import type { Query } from "@tanstack/react-query";

import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";

const KEY = "offline_cache_v1";
const MAX_BYTES = 1_000_000;
const MAX_AGE = 7 * 86400000;
// les familles de requêtes gardées (premier élément de la clé)
const KEEP = new Set([
  "dashboard",
  "myDevices",
  "screenStates",
  "directions",
  "journey",
  "timetable",
  "station-lines",
  "line-stations",
  "stop-next",
  "next-passage",
  "stops-around",
  "around",
  "gares",
  "gare-board",
  "board",
  "trains",
  "agenda",
  "google-tasks",
  "gmail",
  "notifPrefs",
  "account",
  "boardOpts",
  "nearby",
  "neighbors",
  "status",
]);
type Entry = { k: unknown[]; d: unknown; at: number };

const kept = (q: Query) => Array.isArray(q.queryKey) && KEEP.has(String(q.queryKey[0])) && q.state.status === "success" && q.state.data !== undefined;

// l'heure vraie des données remises au démarrage (elles sont marquées « périmées » pour être relues)
const restoredAt = new Map<string, number>();
const atOf = (q: Query) => (q.state.dataUpdatedAt <= 1 ? (restoredAt.get(q.queryHash) ?? 0) : q.state.dataUpdatedAt);
let timer: ReturnType<typeof setTimeout> | null = null;
function save() {
  timer = null;
  try {
    const list = queryClient
      .getQueryCache()
      .getAll()
      .filter(kept)
      .sort((a, b) => atOf(b) - atOf(a));
    const out: string[] = [];
    let bytes = 2;
    for (const q of list) {
      const at = atOf(q);
      if (Date.now() - at > MAX_AGE) continue;
      let s: string;
      try {
        s = JSON.stringify({ k: q.queryKey, d: q.state.data, at } as Entry);
      } catch {
        continue;
      }
      if (bytes + s.length + 1 > MAX_BYTES) continue;
      bytes += s.length + 1;
      out.push(s);
    }
    storage.setItem(KEY, `[${out.join(",")}]`).catch(() => undefined);
  } catch (err) { noteQuiet("offlineCache:save", err); }
}

let started = false;
// À appeler une fois au démarrage : remet ce qui est gardé, puis garde chaque nouvelle réponse (2 s après la dernière)
export async function startOfflineCache() {
  if (started) return;
  started = true;
  // les données remises restent en mémoire même sans page ouverte (sinon effacées au bout de 5 min)
  for (const k of KEEP) queryClient.setQueryDefaults([k], { gcTime: 24 * 3600000 });
  try {
    const raw = await storage.getItem(KEY, "");
    const list = raw && typeof raw === "string" ? (JSON.parse(raw) as Entry[]) : [];
    for (const e of Array.isArray(list) ? list : []) {
      if (!Array.isArray(e?.k) || e.d === undefined || Date.now() - (e.at ?? 0) > MAX_AGE) continue;
      // une réponse déjà là (le cache de l'accueil, plus récent) n'est jamais remplacée
      if (queryClient.getQueryData(e.k) !== undefined) continue;
      queryClient.setQueryData(e.k, e.d, { updatedAt: 1 });
      const h = queryClient.getQueryCache().find({ queryKey: e.k, exact: true })?.queryHash;
      if (h) restoredAt.set(h, e.at);
    }
  } catch (err) { noteQuiet("offlineCache:startOfflineCache", err); }
  queryClient.getQueryCache().subscribe((ev) => {
    if (ev.type !== "updated" || (ev as any).action?.type !== "success" || !kept(ev.query)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 2000);
  });
}

// Réglages › Hors ligne : la place prise, et « Supprimer »
export async function offlineCacheBytes() {
  try {
    const raw = await storage.getItem(KEY, "");
    return typeof raw === "string" ? raw.length : 0;
  } catch {
    return 0;
  }
}
export async function clearOfflineCache() {
  await storage.setItem(KEY, "[]").catch(() => undefined);
}
