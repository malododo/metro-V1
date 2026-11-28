// Réveils : l'appli, le serveur, l'objet et le téléphone (10.0).
// OptiGo est la source des réveils : on les crée dans l'appli, le serveur les garde, l'objet les reçoit à sa
// synchro suivante (au plus 15 min) et les enregistre — il sonne ensuite même sans Wi-Fi. Un réveil peut aussi être
// posé dans l'Horloge du téléphone (« Aussi dans l'Horloge du téléphone », sans ouvrir l'Horloge).
// En plus, « Suivre le réveil du téléphone » (réglage du côté Téléphone) : Android ne laisse lire que le PROCHAIN
// réveil de tout le téléphone. Le récepteur Android (PhoneAlarmReceiver.kt) l'envoie au serveur dès qu'il change,
// même appli fermée ; la tâche de fond le revérifie toutes les 15 min (WorkManager), et l'appli à chaque ouverture.
// Le serveur cale dessus le réveil « Téléphone » de l'objet — sauf si c'est déjà l'heure d'un réveil de l'appli.
// Chaque étape est notée dans le journal du réveil (src/alarmLog.ts), lu par « Diagnostic du réveil ».
import {
  addClockAlarm,
  alarmFollowNative,
  alarmSyncedAt,
  ClockResult,
  nextPhoneAlarm,
  phoneAlarmInfo,
  PhoneAlarmInfo,
  phoneAlarmsAvailable,
  setAlarmFollow,
  setAlarmRules,
} from "@/modules/app-icon";
import { logAlarm, setAlarmStatus, AlarmEventSource, alarmStatus } from "@/src/alarmLog";
import { Alarm, api, ApiError, cacheDevice, DEFAULT_ALARM, Device, ensureDeviceId, MAX_ALARMS, PinError, updateDevice } from "@/src/api";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";

export const PHONE_ALARM_ID = "telephone";
export const followAvailable = phoneAlarmsAvailable;

// ------------------------------------------------------------------ types 10.0 (champs ajoutés par le serveur)
// « Sur l'objet » : l'écran que l'objet montre quand ce réveil sonne (null : ne rien changer)
export type AlarmScreen = "transport" | "clock" | "home";
export type Alarm10 = Alarm & { screen?: AlarmScreen | null; phone_clock?: boolean; effective?: string };
export type PhoneAlarmState = {
  at: string | null;
  synced: string;
  app?: string;
  skipped?: string | null;
  same?: string | null; // le téléphone sonne à l'heure de ce réveil de l'appli : pas de doublon
  full?: boolean; // quatre réveils déjà : pas de place pour le réveil « Téléphone »
  by?: string | null; // « android », « app », « fond »
};
export type AlarmSync = { sig: string; received: boolean; seen_at: string | null; last_seen: string | null; firmware?: number | null };
export const phoneState = (dev?: Device | null) => (dev?.phone_alarm ?? null) as PhoneAlarmState | null;
export const alarmSync = (dev?: Device | null) => ((dev as (Device & { alarm_sync?: AlarmSync }) | null | undefined)?.alarm_sync ?? null);

// V11 (D28) : ce que l'objet a confirmé, pas ce que l'appli a demandé. `received` : l'objet a relu la liste actuelle
// des réveils (même signature) ; `seen_at` : à quelle heure. Sert sous chaque réveil et sur la tuile Réveil de l'accueil.
export type ObjectConfirm = { ok: boolean; at: string | null; text: string };
const hm = (iso: string) => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  const o: Intl.DateTimeFormatOptions = { timeZone: "Europe/Paris" };
  const day = (x: Date) => x.toLocaleDateString("fr-FR", { ...o, year: "numeric", month: "2-digit", day: "2-digit" });
  const time = d.toLocaleTimeString("fr-FR", { ...o, hour: "2-digit", minute: "2-digit" }).replace(/^0(\d)/, "$1");
  return day(d) === day(new Date()) ? `à ${time}` : `le ${d.toLocaleDateString("fr-FR", { ...o, day: "numeric", month: "short" })}`;
};
export function objectConfirm(dev: Device | null | undefined, enabled?: boolean): ObjectConfirm | null {
  const sync = alarmSync(dev);
  if (!sync) return null;
  if (!sync.received) return { ok: false, at: null, text: "Envoi à l’objet…" };
  const at = sync.seen_at ? hm(sync.seen_at) : null;
  const state = enabled == null ? "Sur l’objet" : enabled ? "Allumé sur l’objet" : "Éteint sur l’objet";
  return { ok: true, at, text: at ? `${state} · confirmé ${at}` : state };
}

// ------------------------------------------------------------------ quels réveils du téléphone comptent
// 9.0 : Android ne donne que le prochain « réveil » de tout le téléphone : le rappel « heure du coucher » (souvent
// 22:00), un agenda, une appli de sommeil passaient devant le vrai réveil. On ne suit que les heures de réveil (le
// matin par défaut) et pas les applis écartées ; le récepteur Android applique les mêmes règles.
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

// ------------------------------------------------------------------ envoi au serveur
type PhoneAlarmReply = { ok: boolean; follow: boolean; phone_alarm: PhoneAlarmState | null; alarms: Alarm[] };
// Pourquoi un envoi a échoué, en un mot (journal, diagnostic)
export function failReason(e: unknown): string {
  if (e instanceof PinError) return "pin";
  if (e instanceof ApiError) return `http ${e.status}`;
  const msg = String((e as Error)?.name === "AbortError" ? "timeout" : (e as Error)?.message ?? e);
  if (/abort|timeout/i.test(msg)) return "timeout";
  if (/network|fetch/i.test(msg)) return "offline";
  return msg.slice(0, 40) || "?";
}
// 10.0 : 45 s (le serveur, hébergé gratuitement, peut mettre 30 à 50 s à se réveiller : 15 s ne suffisaient pas)
async function postPhone(body: Record<string, unknown>): Promise<PhoneAlarmReply> {
  const id = await ensureDeviceId();
  return api<PhoneAlarmReply>(`/devices/${id}/phone_alarm`, { method: "POST", body: JSON.stringify({ keep_others: true, ...body }), timeout: 45000 });
}

// Le serveur répond avec la liste des réveils à jour : on la met tout de suite dans l'appli
function applyServer(r: PhoneAlarmReply) {
  const dev = queryClient.getQueryData<Device>(["device"]);
  if (!dev) return;
  const next = { ...dev, alarms: r.alarms, alarm: r.alarms[0] ?? dev.alarm, follow_phone_alarm: r.follow, phone_alarm: r.phone_alarm as Device["phone_alarm"] };
  queryClient.setQueryData(["device"], next);
  cacheDevice(next).catch(() => undefined);
}

// Note dans le journal ce qui a été lu, seulement quand ça change (la tâche de fond passe toutes les 15 min)
async function noteRead(n: PhoneAlarmInfo, src: AlarmEventSource, force: boolean) {
  const key = `${n.at ?? 0}|${n.reason}`;
  const st = await alarmStatus();
  if (!force && st.lastRead === key) return;
  await setAlarmStatus({ lastRead: key });
  await logAlarm({ k: n.kept || n.reason === "none" ? "read" : "skip", src, at: n.at, app: n.app || undefined, r: n.kept ? undefined : n.reason });
}
async function noteSend(ok: boolean, at: number | null, src: AlarmEventSource, ms: number, why?: string, reply?: PhoneAlarmReply | null, force = false) {
  const st = await alarmStatus();
  const key = `${at ?? 0}|${ok}|${reply?.phone_alarm?.same ?? ""}|${reply?.phone_alarm?.full ? 1 : 0}`;
  await setAlarmStatus({ sendAt: Date.now(), sendOk: ok, sendWhy: why, lastSent: key });
  if (!force && ok && st.lastSent === key) return; // rien de neuf : pas une ligne de plus
  const d = `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
  await logAlarm({ k: "send", src, at, ok, r: ok ? (reply?.phone_alarm?.same ? "same" : reply?.phone_alarm?.full ? "full" : undefined) : why, d });
}

// Relier (ou délier) l'Horloge du téléphone. true : c'est fait côté serveur.
export async function setFollowingPhone(on: boolean): Promise<boolean> {
  await storage.setItem("follow_phone_alarm", on ? "1" : "0");
  let ok = false;
  const t0 = Date.now();
  const n = await readPhoneAlarm();
  if (on) await noteRead(n, "app", true);
  try {
    // 10.0 : keep_others — les réveils de l'appli restent allumés (avant, relier l'Horloge les mettait en attente)
    const r = await postPhone({ follow: on, at: on && n.kept ? n.at : null, skipped: on && !n.kept ? n.at : null, app: n.pkg, by: "app" });
    applyServer(r);
    ok = true;
    if (on) await noteSend(true, n.kept ? n.at : null, "app", Date.now() - t0, undefined, r, true);
  } catch (e) {
    ok = false;
    if (on) await noteSend(false, n.kept ? n.at : null, "app", Date.now() - t0, failReason(e), null, true);
  }
  // le récepteur Android prend le relais (il renvoie l'heure tout de suite, puis à chaque changement)
  await setAlarmFollow(on);
  return ok;
}

// À chaque ouverture de l'appli, toutes les 15 min en arrière-plan (src « fond ») et à la demande (force) : l'heure
// du prochain réveil du téléphone, et le lien rétabli si besoin (réinstallation, données effacées)
export async function syncPhoneAlarm(dev: Device | null, force = false, src: AlarmEventSource = "app"): Promise<boolean> {
  if (!dev || !followAvailable()) return false;
  const local = await followingPhone();
  if (!local && !dev.follow_phone_alarm) return false;
  if (!local) await storage.setItem("follow_phone_alarm", "1");
  await setAlarmStatus(src === "fond" ? { bgAt: Date.now() } : { appAt: Date.now() });
  if (alarmFollowNative() && (force || !local || !alarmSyncedAt())) await setAlarmFollow(true).catch(() => false);
  const n = await readPhoneAlarm();
  await noteRead(n, src, force);
  const at = n.kept ? n.at : null;
  const t0 = Date.now();
  try {
    const r = await postPhone({ at, app: n.pkg, skipped: n.kept ? null : n.at, by: src, ...(dev.follow_phone_alarm ? {} : { follow: true }) });
    applyServer(r);
    await noteSend(true, at, src, Date.now() - t0, undefined, r, force);
    return true;
  } catch (e) {
    await noteSend(false, at, src, Date.now() - t0, failReason(e), null, force);
    throw e;
  }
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

// ------------------------------------------------------------------ réveils de l'appli (10.0)
export const isPhoneAlarm = (a?: Alarm | null) => a?.id === PHONE_ALARM_ID;
// Réveils créés dans l'appli (le réveil « Téléphone » vit à part, dans « Depuis le téléphone »)
export const ownAlarms = (list: Alarm[]) => list.filter((a) => !isPhoneAlarm(a)) as Alarm10[];

// Faut-il (re)poser ce réveil dans l'Horloge du téléphone ? Nouveau, rallumé, heure ou jours changés, option cochée
export function clockNeeded(prev: Alarm10 | undefined, next: Alarm10): boolean {
  if (!next.phone_clock || !next.enabled) return false;
  if (!prev || !prev.enabled || !prev.phone_clock) return true;
  return prev.time !== next.time || JSON.stringify([...prev.days].sort()) !== JSON.stringify([...next.days].sort()) || (prev.once ?? null) !== (next.once ?? null);
}
// Les jours pour l'Horloge : une fois (once) ou aucun jour → sans répétition
const clockDays = (a: Alarm10) => (a.once ? [] : a.days);

// Pose le réveil dans l'Horloge (sans l'ouvrir) et le note dans le journal
export async function pushToClock(a: Alarm10): Promise<ClockResult> {
  const [h, m] = a.time.split(":").map(Number);
  const r = addClockAlarm(h, m, clockDays(a), a.label || "OptiGo");
  await logAlarm({ k: "clock", src: "app", at: nextRingOf(a), ok: r === "ok", r: r === "ok" ? undefined : r, d: `${a.time}${a.label ? ` · ${a.label}` : ""}` });
  return r;
}

// Prochaine sonnerie d'un réveil, côté téléphone (ms) — pour le journal ; le serveur reste la référence
export function nextRingOf(a: Alarm, now = Date.now()): number | null {
  if (!a.enabled) return null;
  const [h, m] = a.time.split(":").map(Number);
  for (let add = 0; add < 8; add++) {
    const d = new Date(now);
    d.setDate(d.getDate() + add);
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) continue;
    if (a.once) {
      const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      if (ymd === a.once) return d.getTime();
      continue;
    }
    if (a.days.includes((d.getDay() + 6) % 7)) return d.getTime();
  }
  return null;
}

// Enregistre la liste des réveils (serveur → objet), pose dans l'Horloge ceux qui le demandent, et note tout.
// Renvoie ce qui s'est passé pour que la page puisse le dire.
export async function saveAlarmList(next: Alarm10[], prev: Alarm10[]): Promise<{ saved: boolean; why?: string; clock: ClockResult[] }> {
  const dev = queryClient.getQueryData<Device>(["device"]);
  if (dev) queryClient.setQueryData(["device"], { ...dev, alarms: next, alarm: next[0] ?? dev.alarm });
  let saved = false;
  let why: string | undefined;
  try {
    await updateDevice({ alarms: next });
    saved = true;
  } catch (e) {
    why = failReason(e);
    queryClient.invalidateQueries({ queryKey: ["device"] });
  }
  queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  await logAlarm({ k: "save", src: "app", ok: saved, r: why, d: next.filter((a) => a.enabled && !isPhoneAlarm(a)).map((a) => a.time).join(", ") || "—" });
  const clock: ClockResult[] = [];
  for (const a of next) {
    if (isPhoneAlarm(a)) continue;
    if (clockNeeded(prev.find((p) => p.id === a.id), a)) clock.push(await pushToClock(a));
  }
  return { saved, why, clock };
}
