// 10.0 (Labo) : ce qui tourne en arrière-plan pendant un trajet, et pour le lancer tout seul.
// - « Trajet en direct » : tant qu'un trajet est en cours, le téléphone garde un suivi de position (service de premier
//   plan d'Android, obligatoire pour être réveillé toutes les 20 s) ; à chaque réveil, la notification « trip-live »
//   est remplacée si l'étape a changé (src/liveStep.ts) : en silence dans une ligne, avec un son au changement et deux
//   arrêts avant de descendre. Elle s'arrête à l'arrivée ou avec « Arrêter ».
// - « Départ automatique » : une zone de 150 m autour du Domicile ; en la quittant (de 5 h à 23 h, une fois toutes les
//   deux heures au plus, sans trajet en cours), le trajet favori (sinon le plus récent) qui part de chez soi se lance :
//   l'objet passe en « En route », et le trajet en direct suit si on l'a allumé.
// Les deux demandent la position « toujours » ; on la demande au moment d'allumer la fonction, dans le Labo.
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";

import { Device, fetchJourney, updateDevice } from "@/src/api";
import { t } from "@/src/i18n";
import { laboOn, loadLabo } from "@/src/labo";
import { liveStep } from "@/src/liveStep";
import { notifColor, notifyNow, setupNotifications } from "@/src/notify";
import { loadTrip, onTrip, startTrip } from "@/src/trip";
import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";

const LIVE_TASK = "qh-live-trip";
const DEPART_TASK = "qh-auto-depart";
const LIVE_ID = "trip-live";
const LAST_KEY = "live_trip_last_step";
const DEPART_LAST = "auto_depart_last";
const FAVS = "journey_favs_v1"; // les mêmes listes que l'itinéraire (app/itineraire.tsx)
const RECENT = "journey_recent_v1";

type End = { id: string; name: string; icon?: string };

/** La position « toujours » (premier plan puis arrière-plan). false : refusée, ou pas sur ce téléphone. */
export async function askBackgroundLocation(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (!fg.granted) return false;
    const bg = await Location.requestBackgroundPermissionsAsync();
    return bg.granted;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- trajet en direct
async function showStep(force = false) {
  const trip = await loadTrip();
  if (!trip?.legs?.length) return stopLive();
  const step = liveStep({ to: trip.to, dep_ts: trip.dep_ts, arr_ts: trip.arr_ts, legs: trip.legs }, Math.floor(Date.now() / 1000), t);
  const last = String((await storage.getItem(LAST_KEY, "")) || "");
  if (!force && last === step.key) return;
  await storage.setItem(LAST_KEY, step.key);
  await setupNotifications();
  await Notifications.scheduleNotificationAsync({
    identifier: LIVE_ID, // le même identifiant : la notification est remplacée, pas ajoutée
    content: { title: step.title, body: step.body, color: await notifColor(), data: { url: "/itineraire" }, sticky: !step.done, autoDismiss: step.done },
    trigger: { channelId: step.alert ? "traffic" : "live" } as any,
  });
  if (step.done) await stopLive(false);
}

export async function startLive() {
  if (Platform.OS === "web") return;
  try {
    const perm = await Location.getBackgroundPermissionsAsync();
    if (!perm.granted) {
      await showStep(true); // sans la position « toujours » : au moins l'étape du moment
      return;
    }
    if (!(await Location.hasStartedLocationUpdatesAsync(LIVE_TASK).catch(() => false)))
      await Location.startLocationUpdatesAsync(LIVE_TASK, {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 20000,
        distanceInterval: 0,
        pausesUpdatesAutomatically: false,
        foregroundService: { notificationTitle: t("Trajet en direct"), notificationBody: t("OptiGo suit votre trajet jusqu’à l’arrivée."), notificationColor: await notifColor(), killServiceOnDestroy: false },
      });
    await showStep(true);
  } catch (err) { noteQuiet("liveTrip:startLive", err); }
}

export async function stopLive(dismiss = true) {
  if (Platform.OS === "web") return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LIVE_TASK)) await Location.stopLocationUpdatesAsync(LIVE_TASK);
  } catch (err) { noteQuiet("liveTrip:stopLive", err); }
  await storage.removeItem(LAST_KEY).catch(() => undefined);
  if (dismiss) await Notifications.dismissNotificationAsync(LIVE_ID).catch(() => undefined);
}

// ---------------------------------------------------------------- départ automatique
const coords = (e: End) => {
  const m = /^(-?\d+(?:\.\d+)?);(-?\d+(?:\.\d+)?)$/.exec(e.id); // « lon;lat » (voir coordEnd dans l'itinéraire)
  return m ? { lat: Number(m[2]), lon: Number(m[1]) } : null;
};
const meters = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const k = Math.PI / 180;
  const x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.sqrt(x * x + y * y) * 6371000;
};

/** Le trajet à lancer en quittant la maison : le premier favori, sinon le plus récent, qui part de chez soi. */
async function pickFromHome(home: { lat: number; lon: number }): Promise<[End, End] | null> {
  for (const key of [FAVS, RECENT]) {
    try {
      const list = JSON.parse(String((await storage.getItem(key, "[]")) || "[]")) as [End, End][];
      const hit = list.find(([a]) => {
        const c = coords(a);
        return (c && meters(c, home) < 300) || a.icon === "house";
      });
      if (hit) return hit;
    } catch (err) { noteQuiet("liveTrip:pickFromHome", err); }
  }
  return null;
}

async function onLeaveHome(home: { lat: number; lon: number }) {
  await loadLabo();
  if (!laboOn("auto_depart")) return;
  const now = new Date();
  if (now.getHours() < 5 || now.getHours() >= 23) return;
  const last = Number((await storage.getItem(DEPART_LAST, 0)) || 0);
  if (Date.now() - last < 2 * 3600000) return;
  if (await loadTrip()) return;
  await storage.setItem(DEPART_LAST, Date.now());
  const pair = await pickFromHome(home);
  if (!pair) {
    await notifyNow(t("Départ automatique"), t("Mettez en favori un trajet qui part de chez vous : il se lancera tout seul."), "traffic", { url: "/itineraire" });
    return;
  }
  const [from, to] = pair;
  const r = await fetchJourney(from.id, to.id, from.name, to.name).catch(() => null);
  const j = r?.journeys?.[0];
  if (!j) return;
  await startTrip(j, from.name, to.name, (text, minutes) => updateDevice({ message_text: text, message_minutes: minutes }).catch(() => undefined));
  await notifyNow(t("Trajet lancé"), `${j.dep} → ${j.arr} · ${to.name}`, "traffic", { url: "/itineraire" }, { always: true });
}

/** Met en place (ou retire) la zone autour du Domicile, selon le Labo et la position « toujours ». */
export async function syncAutoDepart(device?: Device | null) {
  if (Platform.OS === "web") return;
  try {
    const place = device?.places?.find((p) => p.icon === "house") ?? device?.places?.[0];
    const on = laboOn("auto_depart") && !!place && (await Location.getBackgroundPermissionsAsync()).granted;
    const started = await Location.hasStartedGeofencingAsync(DEPART_TASK).catch(() => false);
    if (!on) {
      if (started) await Location.stopGeofencingAsync(DEPART_TASK);
      return;
    }
    await storage.setItem("auto_depart_home", JSON.stringify({ lat: place!.address.lat, lon: place!.address.lon }));
    await Location.startGeofencingAsync(DEPART_TASK, [{ identifier: "home", latitude: place!.address.lat, longitude: place!.address.lon, radius: 150, notifyOnEnter: false, notifyOnExit: true }]);
  } catch (err) { noteQuiet("liveTrip:syncAutoDepart", err); }
}

// ---------------------------------------------------------------- les tâches (définies au chargement de l'appli)
if (Platform.OS !== "web") {
  try {
    TaskManager.defineTask(LIVE_TASK, async ({ error }) => {
      if (error) return;
      await loadLabo();
      if (!laboOn("live_trip")) return stopLive();
      await showStep();
    });
    TaskManager.defineTask(DEPART_TASK, async ({ data, error }) => {
      if (error) return;
      const { eventType, region } = (data ?? {}) as { eventType?: Location.GeofencingEventType; region?: Location.LocationRegion };
      if (eventType !== Location.GeofencingEventType.Exit || !region) return;
      await onLeaveHome({ lat: region.latitude, lon: region.longitude });
    });
  } catch (err) { noteQuiet("liveTrip:syncAutoDepart", err); }
  // un trajet commence ou s'arrête : le trajet en direct suit (s'il est allumé dans le Labo)
  onTrip((x) => {
    if (x && laboOn("live_trip")) startLive();
    else if (!x) stopLive();
  });
}
