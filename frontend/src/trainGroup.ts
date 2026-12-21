// V14 (TRAIN-02, 21/12, Malo : « il faut séparer les grandes lignes / TER et les RER, ça n'a pas de sens sinon ») :
// le groupe d'une ligne de train, pour ranger les passages d'une gare sous des titres séparés. Calcul pur, testé dans
// scripts/test-bugs.mjs.
export type TrainGroup = "rer" | "transilien" | "ter" | "gl";

type L = { mode?: string | null; code?: string | null; name?: string | null; id?: string | null };

const RER = /^(RER\s*)?[A-E]$/i;
const TRANSILIEN = /^[HJKLNPRUV]$/i; // les lettres des trains de banlieue d'Île-de-France

export function trainGroup(l: L): TrainGroup | null {
  const mode = (l.mode || "").toLowerCase();
  const code = (l.code || "").trim();
  const name = (l.name || "").toUpperCase();
  const idf = (l.id || "").includes("IDFM");
  if (mode === "rer" || (idf && RER.test(code))) return "rer";
  if (mode !== "train") return null;
  if (idf && TRANSILIEN.test(code)) return "transilien";
  if (/TGV|INOUI|OUIGO|INTERCIT|LYRIA|EUROSTAR|FRECCIA|\bICE\b/.test(name) || /^\d{3,4}[A-Z]?$/.test(code)) return "gl";
  return idf && /^[A-Z]$/.test(code) ? "transilien" : "ter";
}

export const TRAIN_GROUP_LABEL: Record<TrainGroup, string> = { rer: "RER", transilien: "Transilien", ter: "TER", gl: "Grandes lignes" };

const RANK: Record<string, number> = { metro: 0, rer: 1, transilien: 2, tram: 3, ter: 4, gl: 5, bus: 6 };

/** Le rang d'une ligne dans la fiche : métro, RER, Transilien, tram, TER, grandes lignes, puis bus. */
export function lineRank(l: L): number {
  const g = trainGroup(l);
  return RANK[g ?? (l.mode || "").toLowerCase()] ?? 5.5;
}
