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
import { alertLabels, api, DashboardView, Device, ensureDeviceId, fetchJourney, TripPlan } from "@/src/api";
import { scheduleBirthdays } from "@/src/birthdays";
import { loadLang, t } from "@/src/i18n";
import { loadNotifPrefs, notifyNow } from "@/src/notify";
import { syncPhoneAlarm } from "@/src/phoneAlarm";
import { queryClient } from "@/src/query-client";
import { storage } from "@/src/utils/storage";
import { refreshWidget } from "@/src/widget";
import { quiet } from "@/src/quiet";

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

// V13 (point 32) · « Silence si tout va bien » : le réveil de trajet a sonné plus tôt (le serveur a vu la ligne
// perturbée) : une seule alerte, avec la solution déjà prête. Rien quand tout va bien.
export function wakeAlertText(a: { plan?: TripPlan | null }): string | null {
  const p = a.plan;
  if (!p || !p.advance) return null;
  const why = p.reason?.line ? t(`La ${p.reason.line} : ${p.reason.text}.`) : p.reason?.text ? `${t(p.reason.text)}.` : "";
  return `${why} ${t(`Ton réveil a sonné ${p.advance} min plus tôt : pars à ${p.dep}, ${p.lines_text}. Arrivée sûre avant ${p.safe_by}.`)}`.trim();
}
async function tripWakeAlert(view: DashboardView | null) {
  if (!view?.alarms?.length) return;
  const today = localDayKey();
  for (const a of view.alarms) {
    const text = wakeAlertText(a);
    if (!text || a.plan?.day !== today) continue;
    const key = `trip_wake_notified_${a.id ?? "trip"}`;
    if (String(await storage.getItem(key, "")) === today) continue;
    await notifyNow("OptiGo", text, "traffic", { url: "/itineraire" }, { always: true });
    await storage.setItem(key, today);
  }
}

// V13 (point 32) · « Si le trajet change » (Prévenir) : le trajet regardé de nouveau ; une alerte si le départ bouge
// de 3 min ou plus, ou si une de ses lignes est perturbée. Une fois parti (ou l'heure passée), on arrête.
async function tripWatch() {
  let w: { from?: { id: string; name: string }; to?: { id: string; name: string }; dep_ts: number; lines: string[]; dest: string; sent?: boolean } | null = null;
  try {
    w = JSON.parse(String(await storage.getItem("trip_watch_v1", "null")));
  } catch {}
  if (!w || !w.from || !w.to) return;
  const now = Date.now() / 1000;
  if (now > w.dep_ts + 120) return storage.removeItem("trip_watch_v1");
  if (w.sent || w.dep_ts - now > 3 * 3600) return;
  const r = await fetchJourney(w.from.id, w.to.id, w.from.name, w.to.name, { at: new Date((w.dep_ts - 600) * 1000) }).catch(() => null);
  const js = r?.journeys ?? [];
  if (!js.length) return;
  const sig = (j: (typeof js)[number]) => j.legs.filter((l) => l.kind === "ride").map((l) => (l.kind === "ride" ? l.line.code : "")).join(">");
  const same = js.filter((j) => sig(j) === w!.lines.join(">")).sort((a, b) => Math.abs(a.dep_ts - w!.dep_ts) - Math.abs(b.dep_ts - w!.dep_ts))[0];
  const hit = same?.legs.find((l) => l.kind === "ride" && l.disruption);
  const moved = same ? Math.round((same.dep_ts - w.dep_ts) / 60) : null;
  let text: string | null = null;
  if (hit && hit.kind === "ride") text = t(`La ${hit.line.code} est perturbée : ${String(hit.disruption).slice(0, 120)}`);
  else if (!same) text = t(`Ton trajet vers ${w.dest} n’est plus proposé : regarde les autres trajets.`);
  else if (moved != null && Math.abs(moved) >= 3) {
    const was = `${new Date(w.dep_ts * 1000).getHours()}:${String(new Date(w.dep_ts * 1000).getMinutes()).padStart(2, "0")}`;
    text = t(`Ton trajet vers ${w.dest} change : départ ${same.dep} au lieu de ${was}.`);
  }
  if (!text) return;
  await notifyNow(t("Le trajet change"), text, "traffic", { url: "/itineraire" }, { always: true });
  await storage.setItem("trip_watch_v1", JSON.stringify({ ...w, sent: true }));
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
      await syncAgenda().catch(quiet("background:179"));
      if (dev) await scheduleBirthdays(dev.birthdays ?? []).catch(quiet("background:180"));
      await morningTraffic(dev, v).catch(quiet("background:181"));
      await tripWakeAlert(v).catch(quiet("background:182"));
      await tripWatch().catch(quiet("background:183"));
      await eveningTraffic(v).catch(quiet("background:184"));
      if (v) await refreshWidget(v).catch(quiet("background:185"));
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
        await loadLang().catch(quiet("background:197")); // V10 : appli fermée, la langue n'était pas chargée (notifications en français)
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
