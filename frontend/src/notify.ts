// Notifications locales : rappels de l'agenda, anniversaires, trafic du matin.
// Tout est programmé sur le téléphone (pas de serveur de notifications) et reprogrammé à chaque ouverture de l'appli.
// 10.0 : trois préréglages (Calme, Normal, Tout) qui règlent l'ensemble, et des heures de silence : pendant ces heures,
// rien d'automatique ne sonne (trafic, agenda, anniversaires) ; les rappels demandés soi-même passent toujours.
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

import { accentHex, ACCENTS, Accent } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { noteQuiet } from "@/src/quiet";
import { askWebPush, planWebPush, pushSupport, webAllowed } from "@/src/webPush";

/** V11 (Q04) : la couleur des notifications (petite icône, nom de l'appli) suit la couleur choisie dans l'appli (ou
 *  celle de l'icône), lue dans les réglages gardés : juste aussi quand l'appli n'est pas ouverte (tâche de fond). */
export async function notifColor(): Promise<string> {
  try {
    const a = String((await storage.getItem("accent_pref", "bleu")) ?? "bleu");
    return accentHex((a in ACCENTS ? a : "bleu") as Accent, "light");
  } catch {
    return "#0A84FF";
  }
}

export type Channel = "agenda" | "birthdays" | "traffic" | "live";
const CHANNELS: Record<Channel, { name: string; description: string }> = {
  agenda: { name: "Agenda", description: "Rappels avant vos rendez-vous" },
  birthdays: { name: "Anniversaires", description: "Le matin d’un anniversaire" },
  traffic: { name: "Trafic du matin", description: "Une ligne perturbée avant de partir" },
  // 10.0 (Labo) : la notification du trajet en direct, mise à jour sans bruit entre deux étapes
  live: { name: "Trajet en direct", description: "Où vous en êtes du trajet, mis à jour en silence" },
};

let ready = false;
export async function setupNotifications() {
  if (ready || Platform.OS === "web") return;
  ready = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
    });
    if (Platform.OS === "android") {
      for (const [id, c] of Object.entries(CHANNELS)) {
        await Notifications.setNotificationChannelAsync(id, {
          name: c.name,
          description: c.description,
          importance: id === "traffic" ? Notifications.AndroidImportance.HIGH : id === "live" ? Notifications.AndroidImportance.LOW : Notifications.AndroidImportance.DEFAULT,
          lightColor: await notifColor(),
        });
      }
    }
  } catch {
    // module absent (aperçu web) : pas de notifications
  }
}

// Demande l'autorisation une seule fois, au moment où l'on active une option qui en a besoin
// V14 (SITE-04) : dans un navigateur, c'est le serveur qui envoie (src/webPush.ts). Sur un iPhone où OptiGo n'est pas encore
// gardé sur l'écran d'accueil, on montre comment faire, au lieu d'un refus sans explication.
export async function askNotifications(): Promise<boolean> {
  if (Platform.OS === "web") {
    if (pushSupport() === "install") {
      const { openIosGuide } = await import("@/src/components/IosGuide");
      openIosGuide("alerts");
      return false;
    }
    return askWebPush();
  }
  try {
    await setupNotifications();
    const cur = await Notifications.getPermissionsAsync();
    if (cur.granted) return true;
    if (!cur.canAskAgain) return false;
    const r = await Notifications.requestPermissionsAsync();
    return r.granted;
  } catch {
    return false;
  }
}

export async function notificationsAllowed() {
  if (Platform.OS === "web") return webAllowed();
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

// Remplace toutes les notifications d'une famille (« agenda-… », « bday-… ») par la nouvelle liste
export type Planned = { id: string; title: string; body: string; date: Date; channel: Channel; data?: Record<string, any> };
/** Vrai si les alertes sont bien posées (sur le web : prises par le serveur). */
export async function replaceScheduled(prefix: string, list: Planned[]): Promise<boolean> {
  // heures de silence : seules les familles automatiques se taisent (« Me prévenir », l'itinéraire, le dernier métro passent)
  if (SILENCEABLE.includes(prefix)) {
    const prefs = await loadNotifPrefs();
    list = list.filter((p) => !inQuiet(p.date, prefs));
  }
  if (Platform.OS === "web") {
    // les familles tenues à jour toutes seules à chaque ouverture (agenda, anniversaires) restent à l'appli Android
    if (SILENCEABLE.includes(prefix)) return true;
    return planWebPush(prefix, list.filter((p) => p.date.getTime() > Date.now()).map((p) => ({ id: p.id, title: p.title, body: p.body, at: p.date.getTime(), url: String(p.data?.url ?? "/dashboard") })));
  }
  try {
    await setupNotifications();
    const all = await Notifications.getAllScheduledNotificationsAsync();
    const keep = new Set(list.map((p) => p.id));
    for (const n of all) if (n.identifier.startsWith(prefix) && !keep.has(n.identifier)) await Notifications.cancelScheduledNotificationAsync(n.identifier);
    const now = Date.now();
    for (const p of list) {
      if (p.date.getTime() <= now + 30000) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: p.id,
        content: { title: p.title, body: p.body, color: await notifColor(), data: { ...(p.data ?? {}), url: p.data?.url ?? "/dashboard" } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.date, channelId: p.channel },
      });
    }
    return true;
  } catch {
    return false; // jamais bloquant
  }
}

// always : une notification demandée par vous (l'essai) passe même pendant les heures de silence.
// Pendant le silence, une alerte n'est pas perdue : elle attend la fin du silence (« 7:00 ») pour s'afficher.
export async function notifyNow(title: string, body: string, channel: Channel, data?: Record<string, any>, opts?: { always?: boolean }) {
  if (Platform.OS === "web") {
    await planWebPush("now-", [{ id: "now-1", title, body, at: Date.now() + 1000, url: String(data?.url ?? "/dashboard") }]);
    return;
  }
  const prefs = opts?.always ? null : await loadNotifPrefs();
  if (prefs && inQuiet(new Date(), prefs)) {
    try {
      await setupNotifications();
      await Notifications.scheduleNotificationAsync({
        content: { title, body, color: await notifColor(), data: data ?? {} },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: quietEnd(new Date(), prefs), channelId: channel },
      });
    } catch (err) { noteQuiet("notify:notifyNow", err); }
    return;
  }
  try {
    await setupNotifications();
    await Notifications.scheduleNotificationAsync({ content: { title, body, color: await notifColor(), data: data ?? {} }, trigger: { channelId: channel } as any });
  } catch (err) { noteQuiet("notify:notifyNow", err); }
}

// Réglages des notifications, gardés sur ce téléphone
export type NotifPrefs = {
  agenda_lead: 0 | 60 | 120 | 180; // minutes avant le rendez-vous (0 : aucun rappel)
  agenda_all_day: boolean; // journées entières : un rappel à 8 h
  birthdays: boolean; // le matin à 9 h
  traffic: boolean; // trafic du matin
  traffic_weekend: boolean;
  traffic_eve?: boolean; // la veille au soir : grèves et travaux de demain (ou du week-end) sur vos lignes
  last_metro?: boolean; // le soir, loin de la maison : dernier métro dans 30 min
  quiet?: boolean; // 10.0 : heures de silence
  quiet_from?: string; // « 22:00 »
  quiet_to?: string; // « 07:00 »
  leave?: boolean; // V11 (D15) : « Me prévenir de partir » — l'alerte de l'heure de partir, demandée depuis l'accueil
  rdv_leave?: boolean; // V14 (point 9) : « Partir pour mes rendez-vous » (src/agenda.ts : plannedRdvLeave)
};
export const DEFAULT_NOTIF: NotifPrefs = {
  agenda_lead: 60,
  agenda_all_day: true,
  birthdays: true,
  traffic: false,
  traffic_weekend: false,
  traffic_eve: true,
  last_metro: false,
  rdv_leave: true,
  quiet: false,
  quiet_from: "22:00",
  quiet_to: "07:00",
};

// ---- 10.0 : heures de silence
// Les familles programmées d'avance qui se taisent (agenda, anniversaires) ; le trafic se tait dans notifyNow.
const SILENCEABLE = ["agenda-", "bday-"];
const hmToMin = (hm: string | undefined, fallback: number) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm ?? "");
  return m ? (Number(m[1]) % 24) * 60 + Number(m[2]) : fallback;
};
/** Cette heure tombe-t-elle dans les heures de silence ? (« 22:00 – 07:00 » passe minuit) */
export function inQuiet(d: Date, p: NotifPrefs): boolean {
  if (!p.quiet) return false;
  const a = hmToMin(p.quiet_from, 22 * 60);
  const b = hmToMin(p.quiet_to, 7 * 60);
  if (a === b) return false;
  const m = d.getHours() * 60 + d.getMinutes();
  return a < b ? m >= a && m < b : m >= a || m < b;
}
/** La fin des heures de silence qui suit cette heure (aujourd'hui ou demain) */
export function quietEnd(d: Date, p: NotifPrefs): Date {
  const b = hmToMin(p.quiet_to, 7 * 60);
  const end = new Date(d);
  end.setHours(Math.floor(b / 60), b % 60, 0, 0);
  if (end.getTime() <= d.getTime()) end.setDate(end.getDate() + 1);
  return end;
}

// ---- 10.0 : trois préréglages qui règlent l'ensemble ; Normal = les réglages d'origine (rien ne change sans vous)
export type NotifPreset = "calme" | "normal" | "tout";
// V14 (point 9) : les anniversaires et les rappels de l'agenda ne sont plus des notifications (retirés) ; « Partir pour mes
// rendez-vous » entre dans les préréglages (éteint en Calme)
const PRESET_KEYS = ["traffic", "traffic_weekend", "traffic_eve", "last_metro", "rdv_leave", "quiet"] as const;
type PresetPart = Pick<NotifPrefs, (typeof PRESET_KEYS)[number]>;
export const NOTIF_PRESETS: Record<NotifPreset, PresetPart> = {
  // l'essentiel : les grèves et travaux de demain, la veille ; rien la nuit
  calme: { traffic: false, traffic_weekend: false, traffic_eve: true, last_metro: false, rdv_leave: false, quiet: true },
  // comme à l'installation
  normal: { traffic: false, traffic_weekend: false, traffic_eve: true, last_metro: false, rdv_leave: true, quiet: false },
  // tout ce que l'appli sait dire
  tout: { traffic: true, traffic_weekend: true, traffic_eve: true, last_metro: true, rdv_leave: true, quiet: false },
};
export const NOTIF_PRESET_LABEL: Record<NotifPreset, string> = { calme: "Calme", normal: "Normal", tout: "Tout" };
/** Le préréglage qui correspond aux réglages, ou null (« Sur mesure ») */
export function notifPreset(p: NotifPrefs | undefined | null): NotifPreset | null {
  const cur: NotifPrefs = { ...DEFAULT_NOTIF, ...(p ?? {}) };
  for (const k of Object.keys(NOTIF_PRESETS) as NotifPreset[]) {
    const want = NOTIF_PRESETS[k];
    if (PRESET_KEYS.every((key) => (cur[key] ?? false) === (want[key] ?? false))) return k;
  }
  return null;
}
export async function loadNotifPrefs(): Promise<NotifPrefs> {
  try {
    return { ...DEFAULT_NOTIF, ...JSON.parse(String(await storage.getItem("notif_prefs", "{}"))) };
  } catch {
    return DEFAULT_NOTIF;
  }
}
export async function saveNotifPrefs(p: NotifPrefs) {
  await storage.setItem("notif_prefs", JSON.stringify(p));
}
