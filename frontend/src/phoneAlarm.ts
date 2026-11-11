// Réveils du téléphone ⇄ réveils de l'objet, reliés comme l'agenda.
// Android ne laisse lire que le PROCHAIN réveil de l'appli Horloge (pas la liste). Une fois relié, un récepteur
// Android (PhoneAlarmReceiver.kt) envoie ce réveil au serveur dès qu'il change, même appli fermée ; le serveur cale
// dessus le réveil « Téléphone » de l'objet. L'appli renvoie aussi l'heure à chaque ouverture (filet de sécurité).
// Dans l'autre sens, un réveil de l'objet peut être créé aussi dans l'appli Horloge (« Aussi sur le téléphone »).
import { alarmFollowNative, alarmSyncedAt, nextPhoneAlarm, phoneAlarmsAvailable, setAlarmFollow } from "@/modules/app-icon";
import { Alarm, cacheDevice, DEFAULT_ALARM, Device, MAX_ALARMS, postPhoneAlarm } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";

export const PHONE_ALARM_ID = "telephone";
export const followAvailable = phoneAlarmsAvailable;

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
    applyServer(await postPhoneAlarm({ follow: on, at: on ? nextPhoneAlarm() : null }));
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
  const r = await postPhoneAlarm({ at: nextPhoneAlarm(), ...(dev.follow_phone_alarm ? {} : { follow: true }) });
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
