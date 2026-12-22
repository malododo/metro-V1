// V14, point 1 : le classement de la liste de recherche (pur, sans React : testé par scripts/test-recherche.mjs).
// Voir src/placeSearch.ts pour l'ordre voulu.
import type { AddressResult, SearchStation } from "./api";

// la distance à vol d'oiseau, en mètres (la même que src/geo.ts, recopiée pour que ce fichier se teste seul)
function haversine(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

export type LatLon = { lat: number; lon: number };
/** Un de vos lieux ou un récent (au format des pages : un nom, une adresse, une icône, et sa position si on la connaît). */
export type Mine = { id: string; name: string; sub?: string; icon?: string; lat?: number; lon?: number; recent?: boolean };
export type Hit =
  | { type: "mine"; key: string; mine: Mine; dist: number | null }
  | { type: "station"; key: string; st: SearchStation; dist: number | null }
  | { type: "place"; key: string; p: AddressResult; dist: number | null };

const STOP = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "en", "et", "sur", "rue", "the"]);
export const fold = (s: string) =>
  (s || "")
    .replace(/œ/g, "oe")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const words = (s: string) => fold(s).split(" ").filter(Boolean);

/** 2 : chaque mot tapé commence un mot du nom ; 1 : le texte tapé est dans le nom ; 0 : ni l'un ni l'autre. */
export function matchLevel(q: string, name: string): 0 | 1 | 2 {
  const typed = words(q).filter((w) => !STOP.has(w));
  const have = words(name);
  if (!typed.length || !have.length) return 0;
  if (typed.every((w) => have.some((h) => h.startsWith(w)))) return 2;
  return fold(name).includes(fold(q)) ? 1 : 0;
}

const distOf = (near: LatLon | null, lat?: number, lon?: number) =>
  near && lat != null && lon != null && Number.isFinite(lat) && Number.isFinite(lon) ? Math.round(haversine(near.lat, near.lon, lat, lon)) : null;

/** Le classement (pur, testé) : vos lieux, puis stations et lieux qui correspondent à tous les mots, puis le reste. */
export function mergeHits(q: string, mine: Mine[], stations: SearchStation[], places: AddressResult[], near: LatLon | null): Hit[] {
  const out: Hit[] = [];
  const seenMine = new Set<string>();
  for (const m of mine) {
    if (seenMine.has(m.id) || seenMine.has(fold(m.name))) continue;
    if (matchLevel(q, m.name) || matchLevel(q, m.sub ?? "") === 2) {
      seenMine.add(m.id);
      seenMine.add(fold(m.name));
      out.push({ type: "mine", key: `m:${m.id}`, mine: m, dist: distOf(near, m.lat, m.lon) });
    }
    if (out.length >= 3) break;
  }
  // Comme Google Maps et Apple Plans : les arrêts de bus (qui portent presque toujours un nom de rue) ne sortent que si
  // rien d'autre ne correspond — ni une station de métro, RER, train ou tram, ni un lieu qui a tous les mots tapés
  const busOnly = (s: SearchStation) => !!s.modes?.length && s.modes.every((m) => m === "bus");
  const rail = stations.filter((s) => !busOnly(s));
  const strongPlace = places.some((p) => matchLevel(q, p.street || p.label) === 2);
  if (rail.length || strongPlace) stations = rail;
  const stNames = new Set(stations.map((s) => fold(s.name)));
  // V14 (22/12, vu sur le vrai serveur : « Hôtel de Ville Bordeaux » ouvrait Mairie d'Issy, « Paris Gare de Lyon » un lieu) :
  // la ville tapée compte comme un mot du nom, et ce qui répond à tout passe avant de couper la liste à six
  const cityOf = (s: SearchStation) => s.city || (s.network === "idf" && haversine(s.lat, s.lon, 48.8566, 2.3522) < 8000 ? "Paris" : "");
  const sts = stations
    .filter((s) => !seenMine.has(fold(s.name)))
    .map((st) => ({ hit: { type: "station" as const, key: `s:${st.id}`, st, dist: st.distance_m ?? distOf(near, st.lat, st.lon) }, lv: Math.max(matchLevel(q, st.name), matchLevel(q, `${st.name} ${cityOf(st)}`) === 2 ? 2 : 0) }))
    .sort((x, y) => (y.lv === 2 ? 1 : 0) - (x.lv === 2 ? 1 : 0))
    .slice(0, 6);
  // la gare décrite comme un lieu (« Paris-Gare-de-Lyon ») à côté de la même gare dans la liste : une fois suffit
  const sameGare = (p: AddressResult) => /\bgare\b/.test(fold(p.street || p.label)) && sts.some((x) => x.lv === 2 && haversine(p.lat, p.lon, x.hit.st.lat, x.hit.st.lon) < 400);
  const pls = places
    // une gare trouvée par IGN ou OpenStreetMap qui porte le nom d'une station de la liste : c'est la même
    .filter((p) => !sameGare(p) && !(p.cat === "station" && stNames.has(fold(p.street || p.label))) && !seenMine.has(fold(p.street || p.label)))
    .slice(0, 6)
    .map((p) => ({ hit: { type: "place" as const, key: `p:${p.id}`, p, dist: distOf(near, p.lat, p.lon) }, lv: matchLevel(q, p.street || p.label) }));
  const strong = (x: { lv: number }) => x.lv === 2;
  out.push(...sts.filter(strong).map((x) => x.hit), ...pls.filter(strong).map((x) => x.hit));
  out.push(...sts.filter((x) => !strong(x)).map((x) => x.hit), ...pls.filter((x) => !strong(x)).map((x) => x.hit));
  return out.slice(0, 12);
}

