// V14 (UX-31, maquettes F6 et G2 validées le 21/12) : ce que montre la fiche d'une station, d'une gare ou d'un arrêt de
// bus. Un bloc par réseau, sous son icône ; fiche normale : trois départs en tout, au moins un par réseau ; agrandie :
// tous. Et « À côté » : l'arrêt de bus du même nom (ou, depuis le bus, la station). Calcul pur, testé dans
// scripts/test-stations.mjs.
import { lineRank } from "./../trainGroup";
import { family, type Family } from "./stationKind";

type L = { id: string; code: string; mode?: string | null; color?: string; text_color?: string };
export type Dep<T extends L = L> = { line: T; destination: string; minutes: number[] };
export type BlockKey = Family | "bus";
const ORDER: BlockKey[] = ["train", "rer", "metro", "tram", "bus"];
export const SHORT_ROWS = 3;

export function cardBlocks<T extends L>(rows: Dep<T>[], big: boolean): { blocks: { family: BlockKey; rows: Dep<T>[] }[]; more: boolean } {
  const all = ORDER.map((f) => ({
    family: f,
    rows: rows
      .map((r, i) => ({ r, i }))
      .filter((x) => (family(x.r.line) ?? "bus") === f)
      .sort((a, b) => lineRank(a.r.line) - lineRank(b.r.line) || a.i - b.i)
      .map((x) => x.r),
  })).filter((b) => b.rows.length);
  if (big) return { blocks: all, more: false };
  // d'abord un départ par réseau, puis les places qui restent, dans l'ordre
  const n = all.map(() => 1);
  let left = SHORT_ROWS - all.length;
  while (left > 0 && all.some((b, i) => n[i] < b.rows.length))
    for (let i = 0; i < all.length && left > 0; i++)
      if (n[i] < all[i].rows.length) {
        n[i]++;
        left--;
      }
  return { blocks: all.map((b, i) => ({ ...b, rows: b.rows.slice(0, n[i]) })), more: all.some((b, i) => n[i] < b.rows.length) };
}

/** V14 (FICHE-01, maquette A validée le 22/12) : la fiche réduite, une rangée par ligne de métro, de RER, de train ou de tram,
 *  toutes là, avec ses deux sens ; les bus tiennent ensemble sur une seule rangée. Une ligne sans passage reste écrite. */
export type LineRow<T extends L = L> = { line: T; dirs: Dep<T>[] };
const same = (a: L, b: L) => (a.mode || "metro") === (b.mode || "metro") && a.code === b.code;
export function lineRows<T extends L>(lines: T[], rows: Dep<T>[]): { heavy: LineRow<T>[]; bus: T[]; busRows: Dep<T>[] } {
  const all: T[] = [];
  for (const l of [...lines, ...rows.map((r) => r.line)]) if (!all.some((x) => same(x, l))) all.push(l);
  const heavy = all
    .map((l, i) => ({ l, i }))
    .filter((x) => family(x.l))
    .sort((a, b) => ORDER.indexOf(family(a.l) as BlockKey) - ORDER.indexOf(family(b.l) as BlockKey) || lineRank(a.l) - lineRank(b.l) || byCode(a.l, b.l) || a.i - b.i)
    .map(({ l }) => ({ line: l, dirs: rows.filter((r) => same(r.line, l)) }));
  return { heavy, bus: all.filter((l) => !family(l)).sort(byCode), busRows: rows.filter((r) => !family(r.line)) };
}
export const byCode = (a: L, b: L) => a.code.localeCompare(b.code, "fr", { numeric: true });

/** V14 (MAP-11) : la station touchée, avec toutes les lignes du point de la carte (celles qui lui manquent s'ajoutent). */
export function withLines<S0 extends { lines: any[]; modes?: any[] }>(st: S0, more: L[] | null | undefined): S0 {
  const add = (more ?? []).filter((l) => family(l) && !st.lines.some((x: L) => same(x, l)));
  if (!add.length) return st;
  const lines = [...st.lines, ...add];
  return { ...st, lines, modes: [...new Set([...add.map((l) => l.mode || "metro"), ...(st.modes ?? [])])] };
}

type S = { id: string; name: string; lat: number; lon: number; lines: L[] };
const plain = (s: string) =>
  (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(metro|gare|station|tram|de|du|des|la|le|les|d|l)\b/g, " ").replace(/[^a-z0-9]+/g, "");
const isBus = (s: S) => s.lines.length > 0 && !s.lines.some((l) => family(l));
export const metersTo = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) =>
  Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 111000 * Math.cos((a.lat * Math.PI) / 180));
/** « À côté » : pour une station, ses arrêts de bus (même nom, 250 m au plus ; trois au plus) ; pour un arrêt, sa station. */
export function beside<T extends S>(st: T, stops: T[], max = 3): T[] {
  const bus = isBus(st);
  const n = plain(st.name);
  if (!n) return [];
  return stops
    .filter((x) => x.id !== st.id && x.lines.length && isBus(x) !== bus)
    .map((x) => ({ x, d: metersTo(st, x), p: plain(x.name) }))
    .filter((v) => v.d <= 250 && v.p && (v.p === n || v.p.startsWith(n) || n.startsWith(v.p)))
    .sort((a, b) => a.d - b.d)
    .slice(0, bus ? 1 : max)
    .map((v) => v.x);
}
/** « 30, 40, 54 » : les lignes d'un arrêt en peu de mots ; les bus de nuit seulement s'il n'y a qu'eux. */
export function lineCodes(lines: L[], max = 6): string {
  const codes = [...new Set(lines.map((l) => l.code).filter(Boolean))];
  const day = codes.filter((c) => !/^N\d/.test(c));
  const show = day.length ? day : codes;
  return show.slice(0, max).join(", ") + (show.length > max ? "…" : "");
}
