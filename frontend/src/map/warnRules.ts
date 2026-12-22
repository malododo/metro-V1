// V14 (ALERTE-01, maquettes A et A3 validées le 22/12) : la feuille « Prévenir » : quels métros proposer, quand sonner, et
// le rappel d'un horaire lointain revérifié. Calcul pur, testé dans scripts/test-stations.mjs.
export type WarnWhen = "leave" | "five" | "pass";
export const LEADS: WarnWhen[] = ["leave", "five", "pass"];

/** Les passages qu'on peut encore attraper (la marche comprise), cinq au plus ; s'il n'y en a aucun, ceux à venir. */
export function catchable(minutes: number[], walk: number, base: number, now: number, max = 5): number[] {
  const ts = [...new Set(minutes)].sort((a, b) => a - b).map((m) => base + m * 60000);
  const next = ts.filter((x) => x > now + 30000);
  const ok = next.filter((x) => x - walk * 60000 > now - 30000);
  return (ok.length ? ok : next).slice(0, max);
}
/** L'heure de la sonnerie pour ce passage. */
export const ringAt = (pass: number, when: WarnWhen, walk: number) => pass - (when === "leave" ? walk : when === "five" ? 5 : 0) * 60000;
/** Trop tard pour sonner à cette heure-là (il faut au moins une demi-minute pour la programmer). */
export const tooLate = (ring: number, now: number) => ring <= now + 30000;
/** Ce qui est coché : le choix habituel s'il est encore possible, sinon le premier qui l'est ; null : plus rien à temps. */
export function bestWhen(want: WarnWhen, pass: number, walk: number, now: number): WarnWhen | null {
  const ok = (w: WarnWhen) => (w !== "leave" || walk > 0) && !tooLate(ringAt(pass, w, walk), now);
  return ok(want) ? want : LEADS.find(ok) ?? null;
}
/** « dans 7 min », « dans 2 h 04 » : [heures, minutes] d'ici le passage. */
export function until(pass: number, now: number): { h: number; m: number } {
  const m = Math.max(0, Math.round((pass - now) / 60000));
  return { h: Math.floor(m / 60), m: m % 60 };
}
/** L'heure choisie à la roue, aujourd'hui ou demain ; une heure déjà passée aujourd'hui, avant 4 h : la nuit qui vient. */
export function wheelTime(now: number, day: 0 | 1, h: number, min: number): number {
  const d = new Date(now);
  d.setDate(d.getDate() + day);
  d.setHours(h, min, 0, 0);
  if (day === 0 && d.getTime() < now && h < 4) d.setDate(d.getDate() + 1);
  return d.getTime();
}
/** Où la roue s'ouvre : dans une heure, aux cinq minutes près. */
export function wheelStart(now: number): { day: 0 | 1; h: number; min: number } {
  const d = new Date(Math.ceil((now + 3600000) / 300000) * 300000);
  return { day: d.getDate() === new Date(now).getDate() || d.getHours() < 4 ? 0 : 1, h: d.getHours(), min: d.getMinutes() };
}

/** Un rappel posé sur un horaire prévu : revérifié avant de sonner (src/background.ts). */
export type PassageWatch = {
  station: { id: string; name: string; lat: number; lon: number };
  line: { id: string; code: string; mode?: string | null; color?: string; text_color?: string };
  destination: string;
  pass: number;
  when: WarnWhen;
  walk: number;
};
/** Le vrai passage le plus proche de l'horaire prévu (6 min d'écart au plus), si l'alerte doit bouger d'une minute ou plus ;
 *  null : rien à changer. On n'avance jamais une sonnerie dans le passé. */
export function shifted(w: PassageWatch, real: number[], now: number): number | null {
  const near = real.filter((x) => Math.abs(x - w.pass) <= 6 * 60000).sort((a, b) => Math.abs(a - w.pass) - Math.abs(b - w.pass))[0];
  if (near == null || Math.abs(near - w.pass) < 60000 || tooLate(ringAt(near, w.when, w.walk), now)) return null;
  return near;
}
/** Le moment de revérifier : dans la dernière heure avant la sonnerie. */
export const watchDue = (w: PassageWatch, now: number) => {
  const r = ringAt(w.pass, w.when, w.walk);
  return r > now && r - now <= 60 * 60000;
};
