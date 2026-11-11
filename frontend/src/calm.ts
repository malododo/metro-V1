// « Serein » (6.0) : ce que les autres itinéraires ne disent pas. Pour chaque trajet : que se passe-t-il si je rate ce
// départ (le suivant arrive combien de minutes plus tard ?), et une correspondance est-elle trop juste ? D'où trois
// niveaux : serein, juste, tendu. Tout est calculé ici, à partir des trajets proposés (rien de plus à demander).
import { Journey, JourneyLeg } from "@/src/api";
import { t } from "@/src/i18n";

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
  if (c.tight) return c.tight.minutes ? `${t("Correspondance de")} ${c.tight.minutes} min · ${c.tight.at}` : `${t("Correspondance au pas de course")} · ${c.tight.at}`;
  if (c.miss == null) return null;
  if (c.miss <= 2) return t("Raté ? Le suivant arrive presque en même temps");
  return `${t("Raté ? Le suivant arrive")} ${c.miss} min ${t("plus tard")}`;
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
