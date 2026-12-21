// V14 (ARCH-02) : ce que partagent les morceaux de Trajet : les bouts d'un trajet, les heures, les distances, le tracé.
import { Hit, Mine } from "@/src/placeSearch";
import { Journey, JourneyProfile, TransitMode } from "@/src/api";
import { ink } from "@/src/theme";

export type End = { id: string; name: string; sub?: string; icon?: string };
export type When = { mode: "now" | "depart" | "arrive"; at: Date };
export const RECENT = "journey_recent_v1";
export const FAVS = "journey_favs_v1";
export const PROFILES: { v: JourneyProfile; label: string; icon: string }[] = [
  { v: "best", label: "Conseillé", icon: "sparkles" },
  { v: "fast", label: "Plus rapide", icon: "zap" },
  { v: "less_walk", label: "Moins de marche", icon: "footprints" },
  { v: "less_transfers", label: "Moins de correspondances", icon: "git-merge" },
  { v: "accessible", label: "Accessible", icon: "accessibility" },
];
export const AVOIDS: { v: string; label: string; icon: string }[] = [
  { v: "bus", label: "Bus", icon: "bus" },
  { v: "rer", label: "RER", icon: "train-front" },
  { v: "train", label: "Train", icon: "train-track" },
  { v: "tram", label: "Tram", icon: "tram-front" },
  { v: "metro", label: "Métro", icon: "train-front-tunnel" },
];
export const MODE_ICON_OF: Record<TransitMode, string> = { metro: "train-front-tunnel", rer: "train-front", train: "train-track", tram: "tram-front", bus: "bus" };
export const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (d: Date) => `${d.getHours()}:${pad(d.getMinutes())}`;
export const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
// Un lieu ou une adresse : ses coordonnées (« lon;lat », comprises par le calculateur d'Île-de-France)
export const coordEnd = (name: string, lat: number, lon: number, extra: Partial<End> = {}): End => ({ id: `${lon.toFixed(5)};${lat.toFixed(5)}`, name, ...extra });
// La couleur d'une ligne sur la frise (le noir des lignes « sans couleur » passe en couleur du texte, lisible en sombre)
export const railOf = (c: string, fallback: string) => (!c || /^#0{3,6}$/i.test(c) ? fallback : c);
export const walkOf = (j: Journey) => j.walk_minutes ?? j.legs.reduce((a, l) => a + (l.kind === "walk" ? l.minutes : 0), 0);

// ------------------------------------------------------------------ V13 (11/12) : les morceaux de la page Trajet
const distTxt = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);
export const fold = (x: string) => x.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** la réponse : la marge, « Partez dans 2 min » en grand, l'arrivée à droite, le trajet, la vignette de la carte */
// Mission P1.1 : la frise repart fermée pour un AUTRE trajet (même à la même heure de départ), et garde ses arrêts
// dépliés quand le même trajet est seulement rafraîchi
export const friseKey = (j: Journey) => `${j.dep_ts}|${j.legs.map((l) => (l.kind === "ride" ? `${l.line.code}:${l.from}` : l.kind)).join(">")}`;

// le tracé d'un trajet (marche en pointillés bleus, chaque ligne à sa couleur)
export function shapeOf(j: Journey | null | undefined) {
  if (!j) return null;
  const features: object[] = [];
  for (const l of j.legs) {
    if (l.kind === "wait" || !l.path || l.path.length < 2) continue;
    features.push({ type: "Feature", geometry: { type: "LineString", coordinates: l.path }, properties: l.kind === "walk" ? { walk: 1, color: ink.blue } : { color: railOf(l.line.color, ink.blue) } });
  }
  // V14 : les arrêts du trajet — la montée et la descente de chaque ligne (les changements compris), au-dessus des traits
  for (const l of j.legs) {
    if (l.kind !== "ride" || !l.path || l.path.length < 2) continue;
    const color = railOf(l.line.color, ink.blue);
    for (const c of [l.path[0], l.path[l.path.length - 1]]) features.push({ type: "Feature", geometry: { type: "Point", coordinates: c }, properties: { color } });
  }
  return features.length ? { type: "FeatureCollection", features } : null;
}
// V14 (Malo, 13/12, capture : les lignes 12 et 8 dessinées de bout en bout sous le trajet) : toujours le trajet SEUL —
// jamais une ligne entière (avant : il suffisait qu'un morceau n'ait pas son vrai tracé pour que toutes les lignes du
// trajet soient dessinées en entier) ; et aucune station du réseau : seulement les arrêts du trajet (« stopsOf »)
// les traits d'un tracé (sans les ronds des arrêts) : pour cadrer la carte
export const lineFeatures = (shape: any): any[] => (shape?.features ?? []).filter((f: any) => f.geometry?.type === "LineString");
export function lookOf(look: any, j: Journey | null | undefined) {
  const rides = j ? j.legs.filter((l) => l.kind === "ride") : [];
  const codes = [...new Set(rides.flatMap((l) => (l.line?.code ? [String(l.line.code)] : [])))];
  return { ...look, only: ["__trajet__"], stopsOf: codes };
}

// la distance (en mètres, à peu près) entre deux points proches
export function metersApart(p: { lat: number; lon: number }, q: { lat: number; lon: number }) {
  const k = 111320;
  return Math.hypot((p.lat - q.lat) * k, (p.lon - q.lon) * k * Math.cos((p.lat * Math.PI) / 180));
}

// le centre et le zoom (tuiles de 256 px, comme flyTo) qui montrent tous ces points dans une vue de w × h, avec des
// marges (en haut le bouton retour)
export function frameOf(pts: [number, number][], w: number, h: number, top: number, side: number, bottom = 28) {
  const mx = (lon: number) => (lon + 180) / 360;
  const my = (lat: number) => {
    const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
    return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
  };
  const xs = pts.map((p) => mx(p[0]));
  const ys = pts.map((p) => my(p[1]));
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const aw = Math.max(60, w - 2 * side), ah = Math.max(60, h - top - bottom);
  const span = Math.max((x1 - x0) / aw, (y1 - y0) / ah, 1e-9);
  const zoom = Math.max(10, Math.min(16, Math.log2(1 / (256 * span))));
  const scale = 256 * Math.pow(2, zoom);
  // le milieu de la boîte, décalé pour tomber au milieu de la partie libre (le haut est réservé au bouton)
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2 - (top - bottom) / 2 / scale;
  const lon = cx * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * cy))) * 180) / Math.PI;
  return { center: { lat, lon }, zoom };
}

export const llOf = (e: End | null) => {
  const r = e ? /^(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?)$/.exec(e.id) : null;
  return r ? { lon: Number(r[1]), lat: Number(r[2]) } : null;
};
export const placeEnd = (p: { name: string; icon: string; address: { lat: number; lon: number; label?: string } }): End =>
  coordEnd(p.name, p.address.lat, p.address.lon, { icon: p.icon, sub: p.address.label });

// V14, point 1 : vos lieux et vos récents pour la liste de recherche, et ce qu'on garde quand on en choisit un
export function mineOf(placeEnds: End[], recentEnds: End[]) {
  const ends = new Map<string, End>();
  const list: Mine[] = [];
  const all: [End, boolean][] = [...placeEnds.map((e): [End, boolean] => [e, false]), ...recentEnds.map((e): [End, boolean] => [e, !e.icon])];
  for (const [e, recent] of all) {
    if (ends.has(e.id) || e.icon === "locate") continue; // « Ma position » d'hier n'est plus là où vous êtes
    ends.set(e.id, e);
    const ll = llOf(e);
    list.push({ id: e.id, name: e.name, sub: e.sub, icon: e.icon, lat: ll?.lat, lon: ll?.lon, recent });
  }
  return { list, ends };
}
export type CardPlace = { name: string; sub?: string; lat: number; lon: number; dist: number | null };
export const cardOf = (h: Extract<Hit, { type: "place" }>): CardPlace => ({ name: h.p.street || h.p.label, sub: h.p.city, lat: h.p.lat, lon: h.p.lon, dist: h.dist });
export function endOfHit(h: Hit, ends: Map<string, End>): End {
  if (h.type === "mine") return ends.get(h.mine.id) ?? { id: h.mine.id, name: h.mine.name, sub: h.mine.sub, icon: h.mine.icon };
  if (h.type === "station") return { id: h.st.id, name: h.st.name, sub: [h.st.city, h.st.network_label].filter(Boolean).join(" · ") };
  return coordEnd(h.p.street || h.p.label, h.p.lat, h.p.lon, { sub: h.p.city });
}
