// Réveils du téléphone ⇄ réveils de l'objet, reliés comme l'agenda.
// Android ne laisse lire que le PROCHAIN réveil de l'appli Horloge (pas la liste). Une fois relié, un récepteur
// Android (PhoneAlarmReceiver.kt) envoie ce réveil au serveur dès qu'il change, même appli fermée ; le serveur cale
// dessus le réveil « Téléphone » de l'objet. L'appli renvoie aussi l'heure à chaque ouverture (filet de sécurité).
// Dans l'autre sens, un réveil de l'objet peut être créé aussi dans l'appli Horloge (« Aussi sur le téléphone »).
import { alarmFollowNative, alarmSyncedAt, nextPhoneAlarm, phoneAlarmInfo, PhoneAlarmInfo, phoneAlarmsAvailable, setAlarmFollow, setAlarmRules } from "@/modules/app-icon";
import { Alarm, cacheDevice, DEFAULT_ALARM, Device, MAX_ALARMS, postPhoneAlarm } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";

export const PHONE_ALARM_ID = "telephone";
export const followAvailable = phoneAlarmsAvailable;

// 9.0 : quels réveils du téléphone comptent. Android ne donne que le prochain « réveil » de tout le téléphone : le
// rappel « heure du coucher » (souvent 22:00), un agenda, une appli de sommeil passaient devant le vrai réveil. On ne
// suit que les heures de réveil (le matin par défaut) et pas les applis écartées ; le récepteur Android applique les
// mêmes règles (PhoneAlarmReceiver.kt).
export type AlarmRules = { from: number; to: number; ignore: string[] };
export const ALARM_HOURS: { id: string; from: number; to: number; label: string; sub: string }[] = [
  { id: "morning", from: 3, to: 13, label: "Le matin", sub: "De 3 h à 13 h" },
  { id: "day", from: 3, to: 22, label: "Le matin et la journée", sub: "De 3 h à 22 h" },
  { id: "all", from: 0, to: 0, label: "À toute heure", sub: "Même le rappel « heure du coucher »" },
];
const DEFAULT_RULES: AlarmRules = { from: 3, to: 13, ignore: [] };
export async function alarmRules(): Promise<AlarmRules> {
  try {
    const r = JSON.parse(String(await storage.getItem("alarm_rules", "")));
    if (r && typeof r.from === "number" && typeof r.to === "number") return { from: r.from, to: r.to, ignore: Array.isArray(r.ignore) ? r.ignore : [] };
  } catch {}
  return DEFAULT_RULES;
}
export async function saveAlarmRules(r: AlarmRules) {
  await storage.setItem("alarm_rules", JSON.stringify(r));
  await setAlarmRules(r.from, r.to, r.ignore); // le récepteur relit et renvoie aussitôt
}
function inHours(at: number, r: AlarmRules) {
  if (r.from === r.to) return true;
  const h = new Date(at).getHours();
  return r.from < r.to ? h >= r.from && h < r.to : h >= r.from || h < r.to;
}
// Le prochain réveil du téléphone et s'il compte (le récepteur sait aussi quelle appli l'a posé)
export async function readPhoneAlarm(): Promise<PhoneAlarmInfo> {
  const info = phoneAlarmInfo();
  if (info) return info;
  // téléphone resté sur une appli plus ancienne : la même règle des heures, sans le nom de l'appli
  const at = nextPhoneAlarm();
  const r = await alarmRules();
  if (!at) return { at: null, pkg: "", app: "", kept: false, reason: "none" };
  return { at, pkg: "", app: "", kept: inHours(at, r), reason: inHours(at, r) ? "ok" : "hours" };
}

export async function followingPhone(): Promise<boolean> {
  return String(await storage.getItem("follow_phone_alarm", "0")) === "1";
}

// Le serveur répond avec la liste des réveils à jour : on la met tout de suite dans l'appli
function applyServer(r: { follow: boolean; phone_alarm: Device["phone_alarm"]; alarms: Alarm[] }) {
  const dev = queryClient.getQueryData<Device>(["device"]);
  if (!dev) return;
  const next = { ...dev, alarms: r.alarms, alarm: r.alarms[0] ?? dev.alarm, follow_phone_alarm: r.follow, phone_alarm: r.phone_alarm };
  queryClient.setQueryData(["device"], next);
  cacheDevice(next).catch(() => undefined);
}

// Relier (ou délier) l'Horloge du téléphone. true : c'est fait côté serveur.
export async function setFollowingPhone(on: boolean): Promise<boolean> {
  await storage.setItem("follow_phone_alarm", on ? "1" : "0");
  let ok = false;
  try {
    const n = await readPhoneAlarm();
    applyServer(await postPhoneAlarm({ follow: on, at: on && n.kept ? n.at : null, app: n.pkg }));
    ok = true;
  } catch {
    ok = false;
  }
  // le récepteur Android prend le relais (il renvoie l'heure tout de suite, puis à chaque changement)
  await setAlarmFollow(on);
  return ok;
}

// À chaque ouverture de l'appli et en arrière-plan : l'heure du prochain réveil, et le lien rétabli si besoin
// (réinstallation, ou réveil suivi seulement par l'appli avant la 4.0)
export async function syncPhoneAlarm(dev: Device | null, force = false): Promise<boolean> {
  if (!dev || !followAvailable()) return false;
  // 8.0 : relié côté serveur mais pas (ou plus) sur ce téléphone (réinstallation, données effacées) : on rétablit le lien
  // ici aussi, au lieu de ne plus rien envoyer
  const local = await followingPhone();
  if (!local && !dev.follow_phone_alarm) return false;
  if (!local) await storage.setItem("follow_phone_alarm", "1");
  if (alarmFollowNative() && (force || !local || !alarmSyncedAt())) await setAlarmFollow(true).catch(() => false);
  const n = await readPhoneAlarm();
  const r = await postPhoneAlarm({ at: n.kept ? n.at : null, app: n.pkg, skipped: n.kept ? null : n.at, ...(dev.follow_phone_alarm ? {} : { follow: true }) });
  applyServer(r);
  return true;
}

// Dernière synchronisation : celle du serveur (envoyée par le récepteur ou l'appli), sinon celle du téléphone
export function lastPhoneSync(dev?: Device | null): number | null {
  const s = dev?.phone_alarm?.synced ? Date.parse(dev.phone_alarm.synced) : NaN;
  const n = alarmSyncedAt();
  const best = Math.max(Number.isFinite(s) ? s : 0, n ?? 0);
  return best > 0 ? best : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

// Le réveil « Téléphone » à écrire dans la liste (null : rien à changer) — même règle que le serveur
export function phoneAlarmFor(list: Alarm[], at: number | null): Alarm[] | null {
  const i = list.findIndex((a) => a.id === PHONE_ALARM_ID);
  if (at == null) {
    if (i < 0 || !list[i].enabled) return null;
    return list.map((a, k) => (k === i ? { ...a, enabled: false } : a)); // plus de réveil sur le téléphone : on l'éteint
  }
  const d = new Date(at);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const day = (d.getDay() + 6) % 7; // lundi = 0
  const cur = i >= 0 ? list[i] : null;
  if (cur && cur.enabled && cur.time === time && cur.days.length === 1 && cur.days[0] === day) return null;
  const a: Alarm = { ...DEFAULT_ALARM, ...(cur ?? {}), id: PHONE_ALARM_ID, label: "Téléphone", enabled: true, time, days: [day] };
  if (i >= 0) return list.map((x, k) => (k === i ? a : x));
  if (list.length >= MAX_ALARMS) return null;
  return [a, ...list];
}
