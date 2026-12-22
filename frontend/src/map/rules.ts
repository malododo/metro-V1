// V11 (Q06) : les mêmes règles que la page de la carte (src/map/netRules.ts et src/map/stopsRules.ts, écrites en
// JavaScript simple pour la WebView), en TypeScript pour la carte native (src/map/engine.ts). Mêmes calculs, mêmes seuils.
import type { MapStop } from "@/src/api";

type Feat = { type: "Feature"; geometry: any; properties: any };
export type NetResp = { features?: Feat[]; loading?: boolean; networks?: string[] };
export type NetHeld = { data: Feat[]; full: boolean; use?: number; old?: boolean };

/** Vrai si la réponse du serveur doit remplacer ce qui est montré (une version partielle ne remplace jamais une complète). */
export function netReplace(cur: NetHeld | undefined, inc: NetResp | null): boolean {
  const n = (inc?.features ?? []).length;
  if (!inc) return false;
  if (!inc.loading) return true;
  if (!n) return false;
  if (!cur) return true;
  if (cur.full) return false;
  return n >= (cur.data ?? []).length;
}
/** La version gardée sur le téléphone : seulement si la carte n'a pas déjà une version complète. */
export function netUseStored(cur: NetHeld | undefined, stored: NetResp | null): boolean {
  return !!(stored && (stored.features ?? []).length && !(cur && cur.full));
}
type AppStop = { id: string; lat: number; lon: number; name: string; color: string; big: boolean; hub?: boolean; modes: string; ring?: string[]; idf?: boolean };
// V12.0.3 : les stations du réseau rangées par carreau (≈ 500 m), pour savoir vite s'il y en a une à côté
export type NetPts = Record<string, { lon: number; lat: number; n: string }[]>;
const cellOf = (lon: number, lat: number) => `${Math.floor(lon / 0.005)}:${Math.floor(lat / 0.005)}`;
export const normName = (s: string) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(metro|gare|station|tram)\b/g, "").replace(/[^a-z0-9]/g, "");
export function netPoints(feats: Feat[]): NetPts {
  const out: NetPts = {};
  for (const f of feats) {
    const pr = f.properties || {};
    if (pr.kind !== "st") continue;
    const c = f.geometry?.coordinates;
    if (!c) continue;
    const pts = pr.lon0 != null ? [[pr.lon0, pr.lat0], c] : [c]; // la vraie position et le dessin sur le tracé
    for (const [lon, lat] of pts) (out[cellOf(lon, lat)] ??= []).push({ lon, lat, n: normName(pr.name) });
  }
  return out;
}
/** V14 (MAP-04) : où le réseau dessine cette station (le même nom à moins de 400 m, ou un nom contenu à moins de 200 m) */
export function drawnAt(feats: Feat[], s: { lat: number; lon: number; name?: string }): number[] | null {
  const n = normName(s.name ?? "");
  let best: number[] | null = null;
  let bd = 400;
  for (const f of feats) {
    const pr = f.properties || {};
    const c = f.geometry?.coordinates;
    if (pr.kind !== "st" || !c || Math.abs(c[1] - s.lat) > 0.005 || Math.abs(c[0] - s.lon) > 0.008) continue;
    const d = hav(s.lat, s.lon, c[1], c[0]);
    const m = normName(pr.name);
    const same = !!n && !!m && (m === n || (d < 200 && m.length > 4 && (n.includes(m) || m.includes(n))));
    if (same && d < bd) (bd = d), (best = c);
  }
  return best;
}
/** une station du réseau déjà là : à moins de 150 m, ou à moins de 400 m avec le même nom */
function nearNet(s: AppStop, pts: NetPts): boolean {
  const n = normName(s.name);
  const cx = Math.floor(s.lon / 0.005);
  const cy = Math.floor(s.lat / 0.005);
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++)
      for (const p of pts[`${cx + dx}:${cy + dy}`] ?? []) {
        const d = hav(s.lat, s.lon, p.lat, p.lon);
        if (d < 150 || (d < 400 && n && p.n && (p.n.includes(n) || n.includes(p.n)))) return true;
      }
  return false;
}
/** Les grandes stations de l'appli (arrêts autour) absentes du réseau dessiné. V12.0.3 : une station du réseau à côté
 *  (autre identifiant, position réelle à côté du dessin) compte comme la même — avant, deux ronds pour une station. */
export function netExtras(list: AppStop[], ids: Record<string, 1>, pts?: NetPts): AppStop[] {
  const out: AppStop[] = [];
  const seen: Record<string, 1> = {};
  for (const s of list ?? []) {
    if (!s || !s.big || ids[s.id] || seen[s.id]) continue;
    if (pts && nearNet(s, pts)) continue;
    seen[s.id] = 1;
    out.push(s);
  }
  return out;
}
export const netExtrasSig = (extras: AppStop[]) => extras.map((s) => s.id).sort().join(",");

// ---------------------------------------------------------------- les arrêts de la région (comme stopsRules.ts)
export const STOPS_ZOOM = 13.5;
const STOPS_KEEP = 4;
const STOPS_OLD = 7 * 86400000;
export type StopsDump = { rank?: string[]; lines?: any[]; st?: any[]; nets?: { id: string; bbox: number[] }[]; complete?: boolean };
export type StopsEntry = { u: string; k: string; b: number[] | null; t: number };
function hav(a: number, b: number, c: number, d: number) {
  const p1 = (a * Math.PI) / 180;
  const p2 = (c * Math.PI) / 180;
  const dp = ((c - a) * Math.PI) / 180;
  const dl = ((d - b) * Math.PI) / 180;
  const x = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
}
export function stopsNear(dump: StopsDump, lat: number, lon: number, r: number): MapStop[] {
  r = Math.max(150, Math.min(3000, r));
  const R = dump.rank || ["metro", "rer", "train", "tram", "bus"];
  const L = dump.lines || [];
  const S = dump.st || [];
  const rank = (m: string) => {
    const i = R.indexOf(m);
    return i < 0 ? 5 : i;
  };
  const out: any[] = [];
  const dla = r / 110000;
  const dlo = r / (110000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  for (const s of S) {
    if (Math.abs(s[2] - lat) > dla || Math.abs(s[3] - lon) > dlo) continue;
    const d = hav(lat, lon, s[2], s[3]);
    if (d > r) continue;
    const lines: any[] = [];
    const modes: string[] = [];
    for (const j of s[4]) {
      const l = L[j];
      if (!l) continue;
      const m = l[4] || "bus";
      lines.push({ id: l[0], code: l[1], color: l[2], text_color: l[3], mode: m });
      if (!modes.includes(m)) modes.push(m);
    }
    if (!lines.length) continue;
    modes.sort((a, b) => rank(a) - rank(b));
    out.push({ id: s[0], name: s[1], lat: s[2], lon: s[3], distance_m: Math.round(d), modes, lines });
  }
  const big = (x: any) => (x.modes.some((m: string) => m !== "bus") ? 0 : 1);
  out.sort((a, b) => big(a) - big(b) || a.distance_m - b.distance_m);
  return out.slice(0, 150);
}
export const stopsCovers = (b: number[] | null | undefined, lat: number, lon: number) =>
  !!b && lon >= b[0] - 0.01 && lon <= b[2] + 0.01 && lat >= b[1] - 0.01 && lat <= b[3] + 0.01;
export const stopsFind = (ix: StopsEntry[], lat: number, lon: number) => ix.find((e) => stopsCovers(e.b, lat, lon)) ?? null;
export function stopsIndexAdd(ix: StopsEntry[], e: StopsEntry) {
  const keep = [e];
  const drop: string[] = [];
  for (const x of ix) {
    if (x.u === e.u) continue;
    if (x.k === e.k || keep.length >= STOPS_KEEP) drop.push(x.u);
    else keep.push(x);
  }
  return { ix: keep, drop };
}
export const stopsStale = (e: StopsEntry | null | undefined, now: number) => !e || now - e.t > STOPS_OLD;
export const stopsUrl = (api: string, lat: number, lon: number) => `${api}/map/stops/region?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}&split=1`; // split (V14, UX-31) : les arrêts de bus à part des stations
