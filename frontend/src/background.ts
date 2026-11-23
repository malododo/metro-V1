// Travail en arrière-plan (Android décide du moment, au mieux toutes les 15 min) et à chaque ouverture de l'appli :
// rappels de l'agenda, anniversaires, alerte trafic du matin et widget de l'écran d'accueil.
// 10.0 : le réveil du téléphone (« Suivre le réveil du téléphone ») passe EN PREMIER : avant, il attendait le tableau
// de bord et l'agenda (jusqu'à 30 s quand le serveur dort), et Android coupait souvent la tâche avant lui. Chaque
// passage de la tâche de fond est noté (journal du réveil) pour que le diagnostic sache si elle tourne vraiment.
// Ce fichier est importé tout en haut de l'appli (index.js) : la tâche doit être déclarée avant tout le reste.
import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";

import { syncAgenda } from "@/src/agenda";
import { alertLabels, api, DashboardView, Device, ensureDeviceId } from "@/src/api";
import { scheduleBirthdays } from "@/src/birthdays";
import { loadLang, t } from "@/src/i18n";
import { loadNotifPrefs, notifyNow } from "@/src/notify";
import { syncPhoneAlarm } from "@/src/phoneAlarm";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";
import { refreshWidget } from "@/src/widget";

const TASK = "quai-dheure-sync";

async function cachedDevice(): Promise<Device | null> {
  try {
    const raw = await storage.getItem("device_cache", "");
    return raw ? (JSON.parse(String(raw)) as Device) : null;
  } catch {
    return null;
  }
}

// Fenêtre du matin : de 1 h avant le premier réveil du jour à 1 h 30 après (6:00 – 9:30 sans réveil)
export function morningWindow(dev: Device | null, now = new Date()): [number, number] {
  const wd = (now.getDay() + 6) % 7; // lundi = 0, comme sur le serveur
  let first: number | null = null;
  for (const a of dev?.alarms ?? []) {
    if (!a.enabled || !a.days.includes(wd)) continue;
    const [h, m] = a.time.split(":").map(Number);
    const t = h * 60 + m;
    if (first == null || t < first) first = t;
  }
  return first == null ? [6 * 60, 9 * 60 + 30] : [first - 60, first + 90];
}

// Le jour LOCAL (« 2026-11-22 ») : toISOString() donne le jour en UTC, qui change au milieu de la matinée ou de la soirée
// loin de Paris (Japon, Amériques) — la même alerte était alors notifiée deux fois (V10, relecture)
export function localDayKey(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function morningTraffic(dev: Device | null, view: DashboardView | null) {
  const prefs = await loadNotifPrefs();
  if (!prefs.traffic || !dev || !view) return;
  const now = new Date();
  const weekend = now.getDay() === 0 || now.getDay() === 6;
  if (weekend && !prefs.traffic_weekend) return;
  const [a, b] = morningWindow(dev, now);
  const mins = now.getHours() * 60 + now.getMinutes();
  if (mins < a || mins > b) return;
  const today = localDayKey(now);
  let seen: { day: string; ids: string[] } = { day: today, ids: [] };
  try {
    const s = JSON.parse(String(await storage.getItem("traffic_notified", "{}")));
    if (s.day === today) seen = s;
  } catch {}
  const fresh = (view.alerts ?? []).filter((x) => !x.upcoming && !seen.ids.includes(x.id));
  if (!fresh.length) return;
  const x = fresh[0];
  const what = t(x.kind === "travaux" ? "Travaux" : "Trafic perturbé"); // V10 : dans la langue de l’appli
  const lines = alertLabels(x);
  await notifyNow(`${what}${lines ? ` · ${lines}` : ""}`, x.text.length > 160 ? `${x.text.slice(0, 157)}…` : x.text, "traffic", { url: "/dashboard" });
  seen.ids.push(...fresh.map((f) => f.id));
  await storage.setItem("traffic_notified", JSON.stringify(seen));
}

// La veille au soir (18 h – 22 h 30) : grèves et travaux qui commencent demain (le vendredi : tout le week-end)
export function eveningWindow(now = new Date()) {
  const mins = now.getHours() * 60 + now.getMinutes();
  return mins >= 18 * 60 && mins <= 22 * 60 + 30;
}
export function startsTomorrow(begins: number | null | undefined, now = new Date()) {
  if (!begins) return false;
  const start = new Date(now);
  start.setHours(24, 0, 0, 0); // demain 0 h
  const end = new Date(start);
  end.setDate(end.getDate() + (now.getDay() === 5 ? 2 : 1)); // vendredi : samedi et dimanche
  const t = begins * 1000;
  return t >= start.getTime() && t < end.getTime();
}
async function eveningTraffic(view: DashboardView | null) {
  const prefs = await loadNotifPrefs();
  if (prefs.traffic_eve === false || !view || !eveningWindow()) return;
  const today = localDayKey();
  let seen: { day: string; ids: string[] } = { day: today, ids: [] };
  try {
    const s = JSON.parse(String(await storage.getItem("eve_notified", "{}")));
    if (s.day === today) seen = s;
  } catch {}
  const soon = (view.alerts ?? []).filter((x) => x.upcoming && startsTomorrow(x.begins) && !seen.ids.includes(x.id));
  if (!soon.length) return;
  const x = soon[0];
  const lines = alertLabels(x);
  const when = t(new Date().getDay() === 5 ? "Ce week-end" : "Demain");
  await notifyNow(`${when} · ${t(x.kind === "travaux" ? "Travaux" : "Perturbation prévue")}${lines ? ` · ${lines}` : ""}`, x.text.length > 160 ? `${x.text.slice(0, 157)}…` : x.text, "traffic", { url: "/dashboard" });
  seen.ids.push(...soon.map((f) => f.id));
  await storage.setItem("eve_notified", JSON.stringify(seen));
}

let running: Promise<void> | null = null;
// Tout remettre à jour. `view` : le tableau de bord déjà chargé par l'appli (sinon on le demande au serveur).
// fromTask : appelé par la tâche de fond (WorkManager), appli fermée.
export function syncAll(view?: DashboardView | null, fromTask = false) {
  if (running) return running;
  running = (async () => {
    try {
      const id = await ensureDeviceId();
      const dev = await cachedDevice();
      if (await syncPhoneAlarm(dev, false, fromTask ? "fond" : "app").catch(() => false)) queryClient.invalidateQueries({ queryKey: ["device"] });
      let v = view ?? null;
      // le tableau de bord que l'appli vient de charger, s'il a moins de 2 min (évite une requête de plus)
      const recent = queryClient
        .getQueryCache()
        .findAll({ queryKey: ["dashboard"] })
        .sort((x: { state: { dataUpdatedAt: number } }, y: { state: { dataUpdatedAt: number } }) => y.state.dataUpdatedAt - x.state.dataUpdatedAt)[0];
      if (!v && recent?.state.data && Date.now() - recent.state.dataUpdatedAt < 120000) v = recent.state.data as DashboardView;
      if (!v && dev) v = await api<DashboardView>(`/dashboard/${id}?profile=${dev.active_profile ?? "home"}`).catch(() => null);
      await syncAgenda().catch(() => undefined);
      if (dev) await scheduleBirthdays(dev.birthdays ?? []).catch(() => undefined);
      await morningTraffic(dev, v).catch(() => undefined);
      await eveningTraffic(v).catch(() => undefined);
      if (v) await refreshWidget(v).catch(() => undefined);
    } finally {
      running = null;
    }
  })();
  return running;
}

if (Platform.OS !== "web") {
  try {
    TaskManager.defineTask(TASK, async () => {
      try {
        await loadLang().catch(() => undefined); // V10 : appli fermée, la langue n'était pas chargée (notifications en français)
        await syncAll(null, true);
        return BackgroundTask.BackgroundTaskResult.Success;
      } catch {
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
    });
  } catch {}
}

// 10.0 : la vérification toutes les 15 minutes est-elle en place ? (diagnostic du réveil)
export async function backgroundState(): Promise<"on" | "off" | "unavailable"> {
  if (Platform.OS === "web") return "unavailable";
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return "unavailable";
    return (await TaskManager.isTaskRegisteredAsync(TASK)) ? "on" : "off";
  } catch {
    return "unavailable";
  }
}

export async function registerBackground() {
  if (Platform.OS === "web") return;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(TASK))) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 });
  } catch {}
}
