// V14 (HOR-08, maquette F5 validée le 22/12) : les lignes d'une gare rangées par moment. « Bientôt » (moins d'1 h 30, en
// minutes), puis plus tard dans la journée et demain, avec l'heure ; les lignes sans horaire connu restent écrites : le
// nombre annoncé est toujours celui affiché. Calcul pur, testé dans scripts/test-stations.mjs.
import { hourIn } from "./cityTime";

type L = { id: string; code: string; mode?: string | null; color?: string; text_color?: string };
type Dir = { destination: string; minutes: number[] };
export const FAR_MIN = 90;

/** « 5:30 » : l'heure qu'il sera dans tant de minutes. */
export const clockIn = (min: number, now = Date.now(), stationId?: string | null) => hourIn(now + min * 60000, stationId);
/** « 12 min », et à partir d'1 h 30 l'heure (« 5:30 »), jamais « 355 min ». */
export const whenText = (min: number, now = Date.now(), stationId?: string | null) => (min >= FAR_MIN ? clockIn(min, now, stationId) : `${min} min`);

const same = (a: L, b: L) => (a.mode || "metro") === (b.mode || "metro") && a.code === b.code;
/** Une même ligne une seule fois, dans l'ordre de leur numéro. */
export function uniqueLines<T extends L>(lines: T[]): T[] {
  const out: T[] = [];
  for (const l of lines) if (!out.some((x) => same(x, l))) out.push(l);
  return out;
}

export type PassageRow<T extends L = L> = { line: T; first: { destination: string; min: number } | null; other: { destination: string; min: number } | null };
export type PassageGroup<T extends L = L> = { key: "soon" | "later" | "morning" | "tomorrow" | "none"; title: string; rows: PassageRow<T>[] };
/** `later` : pour une ligne sans rien d'annoncé, les minutes jusqu'à son prochain passage de la fiche horaire. */
export function passageGroups<T extends L>(lines: T[], data: { line: L; directions: Dir[] }[], later: Record<string, number | null | undefined>, now = Date.now()): PassageGroup<T>[] {
  const rows: PassageRow<T>[] = uniqueLines(lines).map((line) => {
    const dirs = data
      .filter((x) => same(x.line, line))
      .flatMap((x) => x.directions)
      .filter((d) => d.minutes.length)
      .map((d) => ({ destination: d.destination, min: d.minutes[0] }))
      .sort((a, b) => a.min - b.min);
    const other = dirs.find((d) => d.destination !== dirs[0].destination) ?? null;
    const m = later[line.id];
    return { line, first: dirs[0] ?? (m != null ? { destination: "", min: m } : null), other };
  });
  const day = (min: number) => {
    const a = new Date(now);
    const b = new Date(now + min * 60000);
    if (a.getDate() === b.getDate()) return a.getHours() < 4 && b.getHours() >= 4 && b.getHours() < 12 ? "morning" : "later";
    return b.getHours() < 12 ? "morning" : "tomorrow";
  };
  const of = (r: PassageRow<T>): PassageGroup["key"] => (!r.first ? "none" : r.first.min < FAR_MIN ? "soon" : day(r.first.min));
  const night = new Date(now).getHours() < 4;
  const TITLES: [PassageGroup["key"], string][] = [
    ["soon", "Bientôt"],
    ["later", "Plus tard"],
    ["morning", night ? "Ce matin" : "Demain matin"],
    ["tomorrow", "Demain"],
    ["none", "Pas de passage annoncé"],
  ];
  return TITLES.map(([key, title]) => ({
    key,
    title,
    rows: rows.filter((r) => of(r) === key).sort((a, b) => (a.first?.min ?? 0) - (b.first?.min ?? 0) || a.line.code.localeCompare(b.line.code, "fr", { numeric: true })),
  })).filter((g) => g.rows.length);
}

/** Le bas de la page d'une gare : « Bus de la gare », « Métro et bus de la gare »… selon ce qu'il y a vraiment. */
export function placeTitle(lines: L[]): string {
  const has = (m: string) => lines.some((l) => (l.mode || "metro") === m);
  const names = [has("metro") && "métro", has("tram") && "tram", has("bus") && "bus"].filter(Boolean) as string[];
  const text = names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}` : names[0] ?? "lignes";
  return `${text[0].toUpperCase()}${text.slice(1)} de la gare`;
}

export type Next = { time?: string; date?: string; days?: number; minutes?: number; none?: boolean };
const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
/** Une ligne de train qui n'est pas dans le tableau des départs : quand elle repasse. null : rien de sûr à dire. */
export function absentLine(n: Next | null | undefined, now = Date.now()): string | null {
  if (!n) return null;
  if (n.none) return "Aucun train prévu ces prochains jours";
  if (!n.time || n.days == null) return null;
  const at = n.time.replace(/^0(\d:)/, "$1");
  const h = new Date(now).getHours();
  const th = Number(n.time.split(":")[0]);
  if (n.days === 0) return h < 4 && th >= 4 ? `Plus de train cette nuit, premier à ${at}` : `Prochain train à ${at}`;
  if (n.days === 1) return th < 3 ? `Prochain train à ${at}` : h >= 17 ? `Plus de train ce soir, premier à ${at}` : `Plus de train aujourd’hui, demain à ${at}`;
  return `Prochain train ${DAYS[new Date(`${n.date}T12:00:00`).getDay()]} à ${at}`;
}
