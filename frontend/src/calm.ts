// « Serein » (6.0) : ce que les autres itinéraires ne disent pas. Pour chaque trajet : que se passe-t-il si je rate ce
// départ (le suivant arrive combien de minutes plus tard ?), et une correspondance est-elle trop juste ? D'où trois
// niveaux : serein, juste, tendu. Tout est calculé ici, à partir des trajets proposés (rien de plus à demander).
import { Journey, JourneyLeg } from "@/src/api";
import { locale, t } from "@/src/i18n";

export type CalmLevel = "calm" | "tight" | "tense";
export type Calm = { level: CalmLevel; miss: number | null; missDep: string | null; tight: { at: string; minutes: number } | null };

const arrOf = (j: Journey) => j.arr_ts ?? j.dep_ts + j.minutes * 60;
type Ride = Extract<JourneyLeg, { kind: "ride" }>;

export function calmOf(js: Journey[], i: number): Calm {
  const j = js[i];
  // raté ? le meilleur des trajets qui partent après lui
  const later = js.filter((x) => x.dep_ts > j.dep_ts);
  const plan = later.length ? later.reduce((a, b) => (arrOf(b) < arrOf(a) ? b : a)) : null;
  const miss = plan ? Math.max(0, Math.round((arrOf(plan) - arrOf(j)) / 60)) : null;
  // la correspondance la plus juste : temps entre l'arrivée d'une ligne et le départ de la suivante, marche ôtée
  let tight: Calm["tight"] = null;
  let prev: Ride | null = null;
  let walk = 0;
  for (const l of j.legs) {
    if (l.kind === "walk") walk += l.minutes;
    if (l.kind !== "ride") continue;
    if (prev && prev.arr_ts && l.dep_ts) {
      const slack = Math.round((l.dep_ts - prev.arr_ts) / 60 - walk);
      if (slack < 3 && (!tight || slack < tight.minutes)) tight = { at: prev.to, minutes: Math.max(0, slack) };
    }
    prev = l;
    walk = 0;
  }
  const level: CalmLevel =
    (tight && tight.minutes <= 1) || (miss != null && miss >= 20) || j.disrupted ? "tense" : tight || (miss != null && miss >= 10) ? "tight" : "calm";
  return { level, miss, missDep: plan?.dep ?? null, tight };
}

export const CALM_LABEL: Record<CalmLevel, string> = { calm: "Serein", tight: "Juste", tense: "Tendu" };

// Une phrase courte : la correspondance juste d'abord (c'est elle qui se rate), sinon le coût d'un départ raté
export function calmLine(c: Calm): string | null {
  if (c.tight) return c.tight.minutes ? t(`Correspondance de ${c.tight.minutes} min · ${c.tight.at}`) : `${t("Correspondance au pas de course")} · ${c.tight.at}`;
  if (c.miss == null) return null;
  if (c.miss <= 2) return t("Raté ? Le suivant arrive presque en même temps");
  return t(`Raté ? Le suivant arrive ${c.miss} min plus tard`);
}

// Le réveil d'un trajet : on remonte de l'heure de départ (se préparer, puis la marge)
export function wakeFor(depTs: number, prepMin: number, marginMin: number): Date {
  return new Date((depTs - (prepMin + marginMin) * 60) * 1000);
}

// « Rien ne presse » (7.0) : partir plus tard sans arriver plus tard. Parmi les trajets proposés, le dernier départ qui
// arrive aussi tôt que le plus rapide (à une minute près). Aucune appli de cartes ne le dit : elle propose le premier.
export function relaxed(js: Journey[]): { i: number; gain: number } | null {
  if (js.length < 2) return null;
  const first = js.reduce((a, b) => (b.dep_ts < a.dep_ts ? b : a));
  const best = Math.min(...js.map(arrOf));
  let pick = -1;
  js.forEach((j, i) => {
    if (arrOf(j) <= best + 60 && (pick < 0 || j.dep_ts > js[pick].dep_ts)) pick = i;
  });
  if (pick < 0) return null;
  const gain = Math.round((js[pick].dep_ts - first.dep_ts) / 60);
  return gain >= 3 ? { i: pick, gain } : null;
}

// Le trajet en une phrase (9.0), comme Citymapper : ce qu'il a de mieux que les autres, puis ce qu'il coûte.
//   « Le plus rapide, mais 2 correspondances serrées » · « Direct, 4 min de plus » · « Le moins de marche »
// Rien n'est inventé : tout vient de la comparaison avec les autres trajets proposés.
function tightCount(j: Journey) {
  let n = 0;
  let prev: Ride | null = null;
  let walk = 0;
  for (const l of j.legs) {
    if (l.kind === "walk") walk += l.minutes;
    if (l.kind !== "ride") continue;
    if (prev && prev.arr_ts && l.dep_ts && (l.dep_ts - prev.arr_ts) / 60 - walk < 3) n++;
    prev = l;
    walk = 0;
  }
  return n;
}
export function verdict(js: Journey[], i: number): string | null {
  if (js.length < 2) return null;
  const j = js[i];
  const arr = arrOf(j);
  const bestArr = Math.min(...js.map(arrOf));
  const minTr = Math.min(...js.map((x) => x.transfers));
  const walkOf = (x: Journey) => x.walk_minutes ?? x.legs.reduce((a, l) => a + (l.kind === "walk" ? l.minutes : 0), 0);
  const minWalk = Math.min(...js.map(walkOf));
  const late = Math.round((arr - bestArr) / 60);
  const good: string[] = [];
  const bad: string[] = [];
  if (late <= 0) good.push(t("Le plus rapide"));
  if (j.transfers === 0) good.push(t("Direct"));
  else if (j.transfers === minTr && js.some((x) => x.transfers > minTr)) good.push(t("Le moins de changements"));
  if (walkOf(j) === minWalk && js.some((x) => walkOf(x) >= minWalk + 3)) good.push(t("Le moins de marche"));
  const tight = tightCount(j);
  if (j.disrupted) bad.push(t("une ligne perturbée"));
  if (tight === 1) bad.push(t("une correspondance serrée"));
  else if (tight > 1) bad.push(t(`${tight} correspondances serrées`));
  if (late >= 2) bad.push(t(`${late} min de plus`));
  if (!good.length && j.transfers > minTr) bad.push(t(`${j.transfers - minTr} changement${j.transfers - minTr > 1 ? "s" : ""} de plus`));
  if (!good.length && !bad.length) return null;
  const and = ` ${t("et")} `;
  const pos = good.slice(0, 2).map((x, k) => (k ? x[0].toLowerCase() + x.slice(1) : x)).join(and);
  if (!pos) return cap(bad.slice(0, 2).join(", "));
  return bad.length ? `${pos}, ${t("mais")} ${bad.slice(0, 2).join(and)}` : pos;
}
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// 10.0 : le verdict d'une carte de trajet, une phrase courte en morceaux (chacun traduit à part, puis réunis par des
// virgules : verdictText) :
//   « Le plus rapide, une correspondance tranquille » · « Sans changement, 3 min de plus » ·
//   « Plus court, mais correspondance serrée ».
// D'abord ce que le trajet a de mieux que les autres, puis son risque (correspondance serrée, ligne perturbée : `warn`,
// la phrase passe en orange), sinon ce qu'il coûte (minutes de plus à l'arrivée), sinon ce qui rassure (une
// correspondance tranquille, sans changement). Rien n'est inventé : tout vient de la comparaison des trajets proposés.
export type Verdict10 = { parts: string[]; warn: boolean };
export function verdict10(js: Journey[], i: number): Verdict10 {
  const j = js[i];
  const many = js.length > 1;
  const late = Math.round((arrOf(j) - Math.min(...js.map(arrOf))) / 60);
  const minDur = Math.min(...js.map((x) => x.minutes));
  const minTr = Math.min(...js.map((x) => x.transfers));
  const walkOf = (x: Journey) => x.walk_minutes ?? x.legs.reduce((a, l) => a + (l.kind === "walk" ? l.minutes : 0), 0);
  const minWalk = Math.min(...js.map(walkOf));
  const tight = tightCount(j);
  const risk = j.disrupted ? "ligne perturbée" : tight > 1 ? `${tight} correspondances serrées` : tight === 1 ? "correspondance serrée" : null;
  let head: string | null = null;
  if (many && late <= 0) head = "Le plus rapide";
  else if (many && j.transfers === 0 && js.some((x) => x.transfers > 0)) head = "Sans changement";
  else if (many && j.minutes === minDur && js.some((x) => x.minutes > minDur)) head = "Plus court";
  else if (many && walkOf(j) === minWalk && js.some((x) => walkOf(x) >= minWalk + 3)) head = "Le moins de marche";
  else if (many && j.transfers === minTr && js.some((x) => x.transfers > minTr)) head = "Le moins de changements";
  const calm = j.transfers === 0 ? "sans changement" : j.transfers === 1 ? "une correspondance tranquille" : `${j.transfers} correspondances tranquilles`;
  const more = late >= 1 ? [`${late} min de plus`] : [];
  if (head) {
    if (risk) return { parts: [head, `mais ${risk}`], warn: true };
    if (more.length) return { parts: [head, ...more], warn: false };
    return { parts: head === "Sans changement" ? [head] : [head, calm], warn: false };
  }
  if (risk) return { parts: [cap(risk), ...more], warn: true };
  return { parts: [cap(calm), ...more], warn: false };
}
/** Le verdict dans la langue de l'appli : chaque morceau traduit, réunis par des virgules (« 、 » en japonais, « ， » en
 * chinois). */
export const verdictText = (v: Verdict10) => {
  const l = locale();
  return v.parts.map((p) => t(p)).join(l.startsWith("ja") ? "、" : l.startsWith("zh") ? "，" : ", ");
};
