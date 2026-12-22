// V14 (ALERTE-01) : une seule alerte de passage à la fois, posée sur le téléphone. Un horaire lointain est un horaire prévu :
// il est gardé ici et revérifié avec le temps réel dans la dernière heure (tâche de fond, ou appli ouverte).
import { api, Line, MODE_LABEL, TransitMode } from "@/src/api";
import { t } from "@/src/i18n";
import { type PassageWatch, ringAt, shifted, watchDue, type WarnWhen } from "@/src/map/warnRules";
import { replaceScheduled } from "@/src/notify";
import { noteQuiet } from "@/src/quiet";
import { storage } from "@/src/utils/storage";

const KEY = "passage_watch_v1";
export const hm = (ts: number) => {
  const d = new Date(ts);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const TITLE: Record<WarnWhen, string> = { leave: "C’est l’heure de partir", five: "Votre métro passe dans 5 min", pass: "Votre métro arrive" };
const OTHER: Record<WarnWhen, string> = { leave: "C’est l’heure de partir", five: "Il passe dans 5 min", pass: "Il arrive" };

async function schedule(w: PassageWatch): Promise<boolean> {
  const mode = (w.line.mode ?? "metro") as TransitMode;
  const body = `${t(MODE_LABEL[mode])} ${w.line.code} · ${w.station.name} → ${w.destination} · ${t(`passe à ${hm(w.pass)}`)}`;
  return replaceScheduled("passage-", [{ id: "passage-1", title: t((mode === "metro" ? TITLE : OTHER)[w.when]), body, date: new Date(ringAt(w.pass, w.when, w.walk)), channel: "traffic", data: { url: "/carte" } }]);
}
/** Pose l'alerte (elle remplace la précédente) ; `planned` : un horaire prévu, à revérifier. */
export async function setPassageAlert(w: PassageWatch, planned: boolean): Promise<boolean> {
  if (!(await schedule(w))) return false;
  if (planned) await storage.setItem(KEY, JSON.stringify(w));
  else await storage.removeItem(KEY);
  return true;
}
export async function cancelPassageAlert() {
  await replaceScheduled("passage-", []);
  await storage.removeItem(KEY);
}
/** Dans la dernière heure : le vrai passage a bougé ? L'alerte aussi. Sans réponse, elle sonne à l'heure prévue. */
export async function checkPassageAlert() {
  let w: PassageWatch | null = null;
  try {
    w = JSON.parse(String(await storage.getItem(KEY, "null")));
  } catch (err) {
    noteQuiet("passageAlert:check", err);
  }
  if (!w) return;
  const now = Date.now();
  if (w.pass < now) return storage.removeItem(KEY);
  if (!watchDue(w, now)) return;
  const r = await api<{ lines: { line: Line; directions: { destination: string; minutes: number[] }[] }[] }>("/stop/next?split=2", {
    method: "POST",
    body: JSON.stringify({ ...w.station, distance_m: 0, lines: [w.line] }),
    timeout: 15000,
  }).catch(() => null);
  const real = (r?.lines ?? []).flatMap((l) => l.directions.filter((d) => d.destination === w!.destination).flatMap((d) => d.minutes.map((m) => now + m * 60000)));
  const at = shifted(w, real, now);
  if (at == null) return;
  const next = { ...w, pass: at };
  await schedule(next);
  await storage.setItem(KEY, JSON.stringify(next));
}
