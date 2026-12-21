// V14 (UX-31, 21/12) : ce qu'est un point de la carte, d'après ses lignes : une station de métro (M), de RER ou Transilien
// (R), de tram (T), une gare (un train), un arrêt de bus, ou un pôle (une gare où plusieurs réseaux se croisent : grand
// rond avec un train et un anneau aux couleurs de ses lignes). Calcul pur, le même que l'expression des calques (ICON_EXPR,
// lue par la carte sur chaque station) ; testé dans scripts/test-stations.mjs.
import { lineRank } from "./../trainGroup";

type L = { id?: string | null; code?: string | null; mode?: string | null; color?: string | null };
export type Family = "metro" | "rer" | "tram" | "train";
export type StationKind = Family | "bus" | "pole";

/** Le réseau d'une ligne : le train d'Île-de-France (Transilien) va avec le RER, ailleurs c'est une gare. */
export function family(l: L): Family | null {
  const m = l.mode || "metro";
  if (m === "metro" || m === "tram" || m === "rer") return m;
  if (m !== "train") return null;
  return (l.id || "").includes("IDFM") ? "rer" : "train";
}
/** Les réseaux d'une station, dans l'ordre de la fiche : grandes lignes et TER, RER, métro, tram. */
export function families(lines: L[]): Family[] {
  const got = new Set(lines.map(family));
  return (["train", "rer", "metro", "tram"] as Family[]).filter((f) => got.has(f));
}
export function stationKind(lines: L[]): StationKind {
  const f = families(lines);
  if (!f.length) return "bus";
  if (f.length > 1 && (f.includes("rer") || f.includes("train"))) return "pole";
  return f[0]; // métro et tram : le métro (il passe avant)
}
/** Les couleurs de l'anneau d'un pôle : six au plus, métro et RER d'abord ; une couleur n'y est qu'une fois. */
export function ringColors(lines: L[]): string[] {
  const out: string[] = [];
  const heavy = lines.filter((l) => family(l));
  for (const l of heavy.map((l, i) => ({ l, i })).sort((a, b) => lineRank(a.l) - lineRank(b.l) || a.i - b.i).map((x) => x.l)) {
    const c = (l.color || "").toUpperCase();
    if (/^#[0-9A-F]{6}$/.test(c) && !out.includes(c)) out.push(c);
  }
  return out.slice(0, 6);
}
/** Ce que la carte lit pour teinter l'anneau : n morceaux, leurs couleurs c0 à c5. */
export function ringProps(colors: string[]): Record<string, string | number> {
  const p: Record<string, string | number> = { n: colors.length };
  colors.forEach((c, i) => (p[`c${i}`] = c));
  return p;
}
type Feat = { type: "Feature"; geometry: any; properties: any };
/** Les anneaux des pôles d'un réseau (les stations telles que la carte les reçoit : `lines` en texte JSON). */
export function poleFeatures(feats: Feat[], extras: { lat: number; lon: number; ring?: string[] }[] = []): Feat[] {
  const out: Feat[] = [];
  for (const f of feats) {
    const pr = f.properties || {};
    if (pr.kind !== "st" || !pr.hub || !pr.lines) continue; // un pôle a au moins deux lignes : toujours « hub »
    let ls: L[];
    try {
      ls = JSON.parse(pr.lines);
    } catch {
      continue;
    }
    if (stationKind(ls) !== "pole") continue;
    const ring = ringColors(ls);
    if (ring.length) out.push({ type: "Feature", geometry: f.geometry, properties: { ...ringProps(ring), lines: pr.lines } });
  }
  for (const s of extras) if (s.ring?.length) out.push({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { ...ringProps(s.ring), lines: "" } });
  return out;
}

// la même règle, lue par la carte (tuiles : `heavy` = « metro,rer », `lines` = le texte des lignes)
const has = (m: string) => ["in", m, ["coalesce", ["get", "heavy"], ""]];
const IDF = ["any", ["in", "IDFM", ["coalesce", ["get", "lines"], ""]], ["==", ["get", "idf"], 1]];
const GL = ["all", has("train"), ["!", IDF]];
const RER = ["any", has("rer"), ["all", has("train"), IDF]];
export const POLE_EXPR = ["any", ["all", ["any", GL, RER], ["any", has("metro"), has("tram")]], ["all", GL, RER]];
export const ICON_EXPR = ["case", POLE_EXPR, "qh-i-pole", GL, "qh-i-train", RER, "qh-i-rer", has("metro"), "qh-i-metro", "qh-i-tram"];
