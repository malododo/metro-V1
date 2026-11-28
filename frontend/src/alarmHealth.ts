// Diagnostic du réveil (10.0) : dit si tout est synchronisé, ou ce qui ne va pas, et raconte ce qui s'est passé.
// Tout vient d'ailleurs : le journal du réveil (src/alarmLog.ts, appli + récepteur Android appli fermée), ce que sait
// le serveur (alarm_sync : l'objet a-t-il lu la liste actuelle ? phone_alarm : le réveil du téléphone reçu) et ce que
// dit le téléphone (démarrage automatique Xiaomi, batterie). Ce fichier est pur : il ne lit rien, la page lui passe
// tout (le banc de rendu aussi). Les textes sont en français et traduits à l'affichage (t()).
import type { AlarmEvent, AlarmStatus } from "@/src/alarmLog";
import type { AlarmSync, PhoneAlarmState } from "@/src/phoneAlarm";

export type HealthInput = {
  now: number;
  events: AlarmEvent[]; // le plus récent d'abord
  status: AlarmStatus;
  sync: AlarmSync | null; // le serveur : l'objet a-t-il lu la liste actuelle, et quand est-il passé ?
  phone: PhoneAlarmState | null; // le réveil du téléphone tel que le serveur l'a reçu
  following: boolean; // « Suivre le réveil du téléphone » est allumé
  android: boolean;
  strict: boolean; // téléphone qui bloque les applis fermées (Xiaomi, Oppo…)
  autostart: "on" | "off" | "unknown"; // démarrage automatique (Xiaomi seulement, sinon « unknown »)
  battery: boolean; // l'appli échappe à l'économie de batterie
  anyOn: boolean; // au moins un réveil allumé
};
export type Fix = "autostart" | "battery" | "retry";
export type Problem = { id: string; title: string; why?: string; text: string; fix?: Fix }; // why : la raison, avant le texte
export type Health = { level: "ok" | "wait" | "problem"; problems: Problem[]; offlineFor: number | null };
// sub : morceaux à traduire un par un (jamais un seul texte, sinon un gabarit avalerait le reste) ; data : tel quel
export type Step = { t: number; tone: "ok" | "muted" | "bad"; title: string; sub?: string[]; data?: string };

const p2 = (n: number) => String(n).padStart(2, "0");
export const hm = (ms?: number | null) => {
  if (!ms) return "—";
  const d = new Date(ms);
  return `${d.getHours()}:${p2(d.getMinutes())}`;
};
// « 12 min », « 3 h », « 2 j » (gabarits « il y a {0} min »… déjà traduits)
export function ago(ms: number, now: number): string {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.round(h / 24)} j`;
}

// Pourquoi un envoi n'est pas passé (failReason de src/phoneAlarm.ts), en clair
export function whyText(r?: string | null): string {
  if (!r) return "raison inconnue";
  if (r === "timeout") return "le serveur n’a pas répondu à temps";
  if (r === "offline" || r === "network") return "pas de connexion Internet";
  if (r === "pin") return "le code de l’objet est demandé";
  if (/^http 5/.test(r)) return "le serveur a eu un problème";
  if (/^http 4/.test(r)) return "le serveur a refusé l’envoi";
  if (r === "no_app") return "aucune appli Horloge ne répond";
  if (r === "denied") return "le téléphone a refusé";
  if (r === "unavailable") return "pas possible sur ce téléphone";
  return "erreur";
}
// Pourquoi un réveil du téléphone est écarté (règles de src/phoneAlarm.ts et du récepteur Android)
export function skipText(r?: string | null): string {
  if (r === "hours") return "hors des heures de réveil suivies (souvent le rappel du coucher)";
  if (r === "ignored") return "vient d’une appli écartée";
  if (r === "not_clock") return "posé par une appli qui n’est pas un réveil (rappels, agenda, sport…)";
  if (r === "self") return "posé par OptiGo lui-même";
  if (r === "same") return "même heure qu’un réveil de l’appli : pas de doublon";
  if (r === "none") return "aucun réveil sur le téléphone";
  return "écarté";
}
const srcText = (e: AlarmEvent) => (e.src === "android" ? "appli fermée" : e.src === "fond" ? "vérification de fond" : "appli ouverte");
// « 812 ms » (récepteur Android) ou « 0,8 s » (appli) → « en 0,8 s »
function took(d?: string) {
  if (!d) return "";
  const ms = /^(\d+)\s*ms$/.exec(d.trim());
  const s = ms ? `${(Number(ms[1]) / 1000).toFixed(1).replace(".", ",")} s` : d;
  return /\d\s*s$/.test(s) ? `en ${s}` : s; // gabarit « en {0} s »
}
function triggerText(d?: string) {
  const a = (d ?? "").toUpperCase();
  if (a.includes("NEXT_ALARM")) return "le réveil du téléphone a changé";
  if (a.includes("BOOT")) return "le téléphone a redémarré";
  if (a.includes("PACKAGE_REPLACED")) return "l’appli a été mise à jour";
  if (a.includes("TIME")) return "l’heure du téléphone a changé";
  return d || "Android";
}
const join = (...parts: (string | undefined | null | false)[]) => parts.filter((x): x is string => !!x);

// « 07:00 » → « 7:00 », comme le reste de la page
const short = (d?: string) => d?.replace(/\b0(\d:\d\d)/g, "$1");

// Une étape du journal, en clair
export function stepOf(e: AlarmEvent): Step {
  const step = stepRaw(e);
  return { ...step, data: short(step.data) };
}

function stepRaw(e: AlarmEvent): Step {
  switch (e.k) {
    case "read":
      return e.at
        ? { t: e.t, tone: "ok", title: `Réveil lu : ${hm(e.at)}`, sub: join(e.app ? `posé par ${e.app}` : "", srcText(e)) }
        : { t: e.t, tone: "muted", title: "Aucun réveil sur le téléphone", sub: [srcText(e)] };
    case "skip":
      return { t: e.t, tone: "muted", title: `Écarté : ${hm(e.at)}`, sub: join(skipText(e.r), e.app ? `posé par ${e.app}` : "") };
    case "send":
      return e.ok
        ? { t: e.t, tone: "ok", title: "Envoyé au serveur", sub: join(took(e.d), e.r === "same" ? skipText("same") : e.r === "full" ? "quatre réveils déjà : pas de place" : "", srcText(e)) }
        : { t: e.t, tone: "bad", title: "Envoi au serveur échoué", sub: join(whyText(e.r), took(e.d), srcText(e)) };
    case "save":
      return e.ok
        ? { t: e.t, tone: "ok", title: "Réveils enregistrés", data: e.d && e.d !== "—" ? e.d : undefined }
        : { t: e.t, tone: "bad", title: "Réveils non enregistrés", sub: [whyText(e.r)] };
    case "clock":
      return e.ok
        ? { t: e.t, tone: "ok", title: "Posé dans l’Horloge du téléphone", data: e.d }
        : { t: e.t, tone: "bad", title: "Pas posé dans l’Horloge", sub: [whyText(e.r)], data: e.d };
    default:
      return { t: e.t, tone: "muted", title: "Android a réveillé l’appli", sub: [triggerText(e.d)] };
  }
}

// Ce qui s'est passé : les dernières étapes (n au plus), dans l'ordre, puis « Reçu par l'objet » si le serveur le sait
export function timeline(events: AlarmEvent[], sync: AlarmSync | null, n = 8): Step[] {
  const steps = events.slice(0, n).map(stepOf);
  const seen = sync?.seen_at ? Date.parse(sync.seen_at) : NaN;
  if (sync && Number.isFinite(seen)) {
    steps.push(sync.received
      ? { t: seen, tone: "ok", title: "Reçu par l’objet" }
      : { t: seen, tone: "muted", title: "L’objet a lu une liste plus ancienne", sub: ["il recevra la nouvelle à sa prochaine connexion"] });
  }
  return steps.sort((a, b) => a.t - b.t);
}

const OFFLINE_MS = 2 * 3600000; // l'objet passe au moins toutes les 15 min : 2 h sans nouvelles, c'est anormal
const BACKGROUND_MS = 3 * 3600000; // la vérification de fond passe toutes les 15 min (Android peut l'espacer)

export function alarmHealth(x: HealthInput): Health {
  const problems: Problem[] = [];
  // 1. le dernier envoi (réveils de l'appli ou réveil du téléphone) n'est pas passé
  const last = x.events.find((e) => e.k === "send" || e.k === "save");
  if (last && last.ok === false)
    problems.push({ id: "send", title: "Le dernier envoi n’est pas passé", why: whyText(last.r), text: "Le serveur gratuit met parfois une minute à se réveiller : réessayez.", fix: "retry" });
  // 2. l'objet
  const seen = x.sync?.last_seen ? Date.parse(x.sync.last_seen) : NaN;
  const offlineFor = Number.isFinite(seen) && x.now - seen > OFFLINE_MS ? x.now - seen : null;
  if (offlineFor)
    problems.push({ id: "offline", title: `L’objet ne s’est pas connecté depuis ${ago(seen, x.now).replace(/^il y a /, "").replace(" ", "\u00a0")}`, text: "Vérifiez qu’il est branché et que le Wi‑Fi marche. Il garde ses réveils et sonne quand même." });
  // 3. ce qui empêche de suivre le téléphone appli fermée (Android)
  if (x.following && x.android) {
    if (x.strict && x.autostart === "off")
      problems.push({ id: "autostart", title: "Démarrage automatique désactivé", text: "Sans lui, ce téléphone bloque OptiGo appli fermée : l’objet ne suit l’Horloge qu’à l’ouverture de l’appli.", fix: "autostart" });
    if (!x.battery)
      problems.push({ id: "battery", title: "Batterie limitée", text: "La nuit, Android coupe le réseau des applis fermées : le changement de réveil n’arrive pas.", fix: "battery" });
    if (x.status.bgAt && x.now - x.status.bgAt > BACKGROUND_MS)
      problems.push({ id: "background", title: "La vérification de fond ne passe plus", why: "Aucune vérification depuis plus de 3 h", text: "Autorisez le démarrage automatique et la batterie sans restriction." });
    if (x.phone?.full)
      problems.push({ id: "full", title: "Pas de place pour le réveil du téléphone", text: "L’objet garde quatre réveils au plus : retirez-en un pour qu’il suive le téléphone." });
  }
  if (problems.length) return { level: "problem", problems, offlineFor };
  // en route : l'objet n'a pas encore lu la dernière liste (il passe au plus toutes les 15 min)
  if (x.anyOn && x.sync && !x.sync.received) return { level: "wait", problems, offlineFor };
  return { level: "ok", problems, offlineFor };
}
