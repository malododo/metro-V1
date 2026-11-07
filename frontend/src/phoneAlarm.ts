// Réveils du téléphone ⇄ réveils de l'objet.
// Android ne laisse lire que le PROCHAIN réveil réglé dans l'appli Horloge (pas la liste) : avec « Suivre le réveil
// du téléphone », l'objet garde un réveil « Téléphone » calé dessus, remis à jour à chaque ouverture de l'appli
// et en arrière-plan. Dans l'autre sens, un réveil de l'objet peut être créé aussi dans l'appli Horloge.
import { nextPhoneAlarm, phoneAlarmsAvailable } from "@/modules/app-icon";
import { Alarm, api, DEFAULT_ALARM, Device, ensureDeviceId, MAX_ALARMS } from "@/src/api";
import { storage } from "@/src/utils/storage";

export const PHONE_ALARM_ID = "telephone";
export const followAvailable = phoneAlarmsAvailable;

export async function followingPhone(): Promise<boolean> {
  return String(await storage.getItem("follow_phone_alarm", "0")) === "1";
}
export async function setFollowingPhone(on: boolean) {
  await storage.setItem("follow_phone_alarm", on ? "1" : "0");
}

const pad = (n: number) => String(n).padStart(2, "0");

// Le réveil « Téléphone » à écrire dans la liste (null : rien à changer)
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
  return [...list, a];
}

// À chaque ouverture et en arrière-plan
export async function syncPhoneAlarm(dev: Device | null): Promise<boolean> {
  if (!dev || !followAvailable() || !(await followingPhone())) return false;
  const next = phoneAlarmFor(dev.alarms ?? [], nextPhoneAlarm());
  if (!next) return false;
  const id = await ensureDeviceId();
  await api(`/devices/${id}`, { method: "PUT", body: JSON.stringify({ alarms: next, alarm: next[0] }) });
  return true;
}
