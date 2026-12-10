// Le trajet en cours (10.0) : « Partir » dans l'itinéraire lance le suivi d'un trajet. Il s'affiche sur l'objet jusqu'au
// départ (le message de l'objet, comme « Sur l'écran » avant), le téléphone prévient quand partir puis deux arrêts avant
// de descendre, et le serveur le garde (/devices/{id}/trip) pour que l'objet puisse un jour le suivre lui-même (l'objet
// n°23 l'ignore). Il est aussi gardé sur le téléphone : l'itinéraire le montre en haut, avec « Arrêter ».
import { useEffect, useState } from "react";
import { Share } from "react-native";

import { api, ensureDeviceId, Journey, JourneyLeg } from "@/src/api";
import type { LiveLeg } from "@/src/liveStep";
import { RAME_WHERE, rameShort } from "@/src/components/RamePos";
import { t } from "@/src/i18n";
import { askNotifications, replaceScheduled } from "@/src/notify";
import { storage } from "@/src/utils/storage";

export type Ride = Extract<JourneyLeg, { kind: "ride" }>;
export type ActiveTrip = {
  from: string;
  to: string;
  dep: string;
  arr: string;
  dep_ts: number;
  arr_ts: number;
  lines: Ride["line"][];
  message: string; // le texte posé sur l'objet (effacé par « Arrêter » s'il y est encore)
  started: number;
  legs?: LiveLeg[]; // 10.0 (Labo, « Trajet en direct ») : chaque ligne avec ses arrêts, pour la notification qui avance
};

const KEY = "trip_active_v1";
let current: ActiveTrip | null | undefined;
const subs = new Set<(x: ActiveTrip | null) => void>();
const publish = (x: ActiveTrip | null) => {
  current = x;
  subs.forEach((f) => f(x));
};
/** Être prévenu quand un trajet commence ou s'arrête (le Labo s'y branche : trajet en direct). */
export function onTrip(f: (x: ActiveTrip | null) => void) {
  subs.add(f);
  return () => subs.delete(f);
}

export const ridesOf = (j: Journey) => j.legs.filter((l): l is Ride => l.kind === "ride");
export const arrivalTs = (j: Journey) => j.arr_ts ?? j.dep_ts + j.minutes * 60;

/** Le trajet en une ligne pour l'objet (80 caractères au plus) : les lignes, l'arrivée, et la voiture où monter du
 * premier métro qui en a une (version longue, sinon courte, sinon sans). */
export function objectText(j: Journey): string {
  const rides = ridesOf(j);
  const lines = rides.map((l) => l.line.code).join(" > ");
  const pos = rides.find((l) => l.position);
  const base = `${t("Départ")} ${j.dep} · ${lines} · ${t("arrivée")} ${j.arr}`;
  const long = pos?.position ? ` · ${pos.line.code} : ${rameShort(pos.position).replace(/^./, (c) => c.toLowerCase())}` : "";
  const short = pos?.position ? ` · ${pos.line.code} : ${t(RAME_WHERE[pos.position.where] ?? "").replace(/^./, (c) => c.toLowerCase())}` : "";
  return [base + long, base + short, base].find((x) => x.length <= 80) ?? base.slice(0, 80);
}

/** Minutes d'affichage du message sur l'objet : jusqu'au départ, plus 5 min (10 min au moins, 10 h au plus). */
export const screenMinutes = (j: Journey) => Math.min(600, Math.max(10, Math.round((j.dep_ts * 1000 - Date.now()) / 60000) + 5));

/** « C'est l'heure de partir » deux minutes avant le départ. null : c'est déjà l'heure. */
export async function scheduleLeave(j: Journey, dest: string): Promise<Date | null> {
  const at = new Date(j.dep_ts * 1000 - 2 * 60000);
  if (at.getTime() < Date.now()) return null;
  await replaceScheduled("trip-leave-", [{ id: "trip-leave-1", title: t("C’est l’heure de partir"), body: `${j.dep} → ${j.arr} · ${dest}`, date: at, channel: "traffic", data: { url: "/itineraire" } }]);
  return at;
}

/** « Bientôt <arrêt> » deux arrêts avant de descendre de la dernière ligne (ou 3 min avant, sans la liste des arrêts). */
export async function scheduleWake(j: Journey): Promise<Date | null> {
  const last = [...ridesOf(j)].reverse()[0];
  if (!last) return null;
  const stops = last.stop_list ?? [];
  const ref = new Date(stops.length >= 3 ? stops[stops.length - 3].ts * 1000 : (last.arr_ts ?? j.arr_ts ?? j.dep_ts) * 1000 - 3 * 60000);
  await replaceScheduled("trip-wake-", [{ id: "trip-wake-1", title: `${t("Bientôt")} ${last.to}`, body: t("Plus que deux arrêts : préparez-vous à descendre."), date: ref, channel: "traffic" }]);
  return ref;
}

export async function loadTrip(): Promise<ActiveTrip | null> {
  try {
    const x = JSON.parse(String((await storage.getItem(KEY, "")) || "null")) as ActiveTrip | null;
    return x && x.arr_ts * 1000 > Date.now() - 5 * 60000 ? x : null;
  } catch {
    return null;
  }
}

/** Le trajet suivi, s'il y en a un (et tant qu'on n'est pas arrivé depuis plus de 5 min). */
export function useActiveTrip(): ActiveTrip | null {
  const [x, setX] = useState<ActiveTrip | null>(current ?? null);
  useEffect(() => {
    subs.add(setX);
    if (current === undefined) loadTrip().then(publish);
    const h = setInterval(() => {
      if (current && current.arr_ts * 1000 < Date.now() - 5 * 60000) publish(null);
    }, 30000);
    return () => {
      subs.delete(setX);
      clearInterval(h);
    };
  }, []);
  return x;
}

/** Le trajet pour le serveur (/devices/{id}/trip) : l'objet en fait son panneau de départ (programme 56 et plus). */
export function tripBody(j: Journey, from: string, to: string, extra: Record<string, unknown> = {}) {
  const rides = ridesOf(j);
  return {
    from_name: from.slice(0, 80),
    to: to.slice(0, 80),
    dep: j.dep,
    arr: j.arr,
    dep_ts: j.dep_ts,
    arr_ts: arrivalTs(j),
    safe_by_ts: j.safe?.safe_by_ts ?? null,
    verdict: j.safe?.verdict ?? null,
    legs: rides.slice(0, 8).map((l) => ({
      code: l.line.code.slice(0, 8),
      color: l.line.color,
      text_color: l.line.text_color,
      mode: l.line.mode,
      from: (l.from ?? "").slice(0, 60),
      dep: (l.dep ?? "").slice(0, 8),
      to: l.to.slice(0, 60),
      direction: (l.direction ?? "").slice(0, 60),
      dep_ts: l.dep_ts ?? null,
      arr_ts: l.arr_ts ?? null,
      car: l.position ? rameShort(l.position).slice(0, 40) : null,
      stops: (l.stop_list ?? []).slice(0, 40).map((x) => ({ name: x.name.slice(0, 40), ts: x.ts })),
    })),
    ...extra,
  };
}

/** V13 (point 32) · « Prévenir la maison » : le trajet vers Maison, que l'objet de l'entrée montre (« Léa arrive à 17:52 »).
 * `who` : le prénom du compte (sinon « Quelqu'un »). S'efface tout seul à l'arrivée. */
export async function putHomeTrip(j: Journey, from: string, to: string, who: string) {
  const id = await ensureDeviceId();
  await api(`/devices/${id}/home_trip`, { method: "PUT", body: JSON.stringify(tripBody(j, from, to, { who: (who || "").trim().slice(0, 30) })) });
}

/** V13 (point 32) · « Sur l'objet » : le compte à rebours dans l'entrée, sans lancer le suivi du téléphone. */
export async function sendToObject(j: Journey, from: string, to: string, send: (text: string, minutes: number) => unknown, extra: Record<string, unknown> = {}): Promise<boolean> {
  send(objectText(j), screenMinutes(j)); // les programmes d'avant le 56 : le trajet en message, comme avant
  try {
    const id = await ensureDeviceId();
    await api(`/devices/${id}/trip`, { method: "PUT", body: JSON.stringify(tripBody(j, from, to, { panel: true, ...extra })) });
    return true;
  } catch {
    return false;
  }
}

/** « Partir » : sur l'objet, au serveur, les deux rappels du téléphone, et gardé ici. `notified` : rappels posés. */
export async function startTrip(j: Journey, from: string, to: string, send: (text: string, minutes: number) => unknown, extra: Record<string, unknown> = {}): Promise<{ notified: boolean }> {
  const message = objectText(j);
  send(message, screenMinutes(j));
  const rides = ridesOf(j);
  ensureDeviceId()
    .then((id) => api(`/devices/${id}/trip`, { method: "PUT", body: JSON.stringify(tripBody(j, from, to, { panel: true, phone: true, ...extra })) }))
    .catch(() => undefined); // l'objet affiche déjà le message : le serveur n'est qu'un plus
  const notified = await askNotifications();
  if (notified) {
    await scheduleLeave(j, to);
    await scheduleWake(j);
  }
  const legs: LiveLeg[] = rides.map((l) => ({
    code: l.line.code,
    from: l.from ?? "",
    to: l.to,
    direction: l.direction ?? "",
    dep_ts: l.dep_ts ?? 0,
    arr_ts: l.arr_ts ?? 0,
    car: l.position ? rameShort(l.position) : null,
    stops: (l.stop_list ?? []).map((x) => ({ name: x.name, ts: x.ts })),
  }));
  const trip: ActiveTrip = { from, to, dep: j.dep, arr: j.arr, dep_ts: j.dep_ts, arr_ts: arrivalTs(j), lines: rides.map((l) => l.line), message, started: Date.now(), legs };
  storage.setItem(KEY, JSON.stringify(trip)).catch(() => undefined);
  publish(trip);
  return { notified };
}

/** « Arrêter » : plus de rappels, plus de trajet au serveur, et le message retiré de l'objet s'il y est encore. */
export async function stopTrip(clearMessage?: (ours: string) => void) {
  const trip = current;
  publish(null);
  storage.removeItem(KEY).catch(() => undefined);
  await replaceScheduled("trip-leave-", []);
  await replaceScheduled("trip-wake-", []);
  if (trip) clearMessage?.(trip.message);
  ensureDeviceId()
    .then((id) => api(`/devices/${id}/trip`, { method: "DELETE" }))
    .catch(() => undefined);
}

/** 10.0 (Labo, « Partager mon trajet ») : un lien que le proche ouvre dans son navigateur ; il montre le trajet en
 * cours et s'éteint à l'arrivée ou quand on l'arrête. `name` : le prénom (« Malo est en route »). */
export async function shareTripLink(name = ""): Promise<string> {
  const id = await ensureDeviceId();
  const r = await api<{ url: string; until: number }>(`/devices/${id}/trip/share`, { method: "POST", body: JSON.stringify({ name: name.trim().slice(0, 30) }) });
  return r.url;
}

/** Partager le trajet en cours (la feuille de partage du téléphone). false : pas de trajet, ou le serveur ne répond pas. */
export async function shareActiveTrip(name = ""): Promise<boolean> {
  const trip = current ?? (await loadTrip());
  if (!trip) return false;
  try {
    const url = await shareTripLink(name);
    await Share.share({ message: `${t(`En route vers ${trip.to}, arrivée vers ${trip.arr}. Suivez mon trajet en direct :`)} ${url}` });
    return true;
  } catch {
    return false;
  }
}
