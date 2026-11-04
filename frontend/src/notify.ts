// Notifications locales : rappels de l'agenda, anniversaires, trafic du matin.
// Tout est programmé sur le téléphone (pas de serveur de notifications) et reprogrammé à chaque ouverture de l'appli.
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";

import { storage } from "@/src/utils/storage";

export type Channel = "agenda" | "birthdays" | "traffic";
const CHANNELS: Record<Channel, { name: string; description: string }> = {
  agenda: { name: "Agenda", description: "Rappels avant vos rendez-vous" },
  birthdays: { name: "Anniversaires", description: "Le matin d’un anniversaire" },
  traffic: { name: "Trafic du matin", description: "Une ligne perturbée avant de partir" },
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
          importance: id === "traffic" ? Notifications.AndroidImportance.HIGH : Notifications.AndroidImportance.DEFAULT,
          lightColor: "#0A84FF",
        });
      }
    }
  } catch {
    // module absent (aperçu web) : pas de notifications
  }
}

// Demande l'autorisation une seule fois, au moment où l'on active une option qui en a besoin
export async function askNotifications(): Promise<boolean> {
  if (Platform.OS === "web") return false;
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
  if (Platform.OS === "web") return false;
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

// Remplace toutes les notifications d'une famille (« agenda-… », « bday-… ») par la nouvelle liste
export type Planned = { id: string; title: string; body: string; date: Date; channel: Channel; data?: Record<string, any> };
export async function replaceScheduled(prefix: string, list: Planned[]) {
  if (Platform.OS === "web") return;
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
        content: { title: p.title, body: p.body, data: { ...(p.data ?? {}), url: p.data?.url ?? "/dashboard" } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: p.date, channelId: p.channel },
      });
    }
  } catch {
    // jamais bloquant
  }
}

export async function notifyNow(title: string, body: string, channel: Channel, data?: Record<string, any>) {
  if (Platform.OS === "web") return;
  try {
    await setupNotifications();
    await Notifications.scheduleNotificationAsync({ content: { title, body, data: data ?? {} }, trigger: { channelId: channel } as any });
  } catch {}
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
};
export const DEFAULT_NOTIF: NotifPrefs = { agenda_lead: 60, agenda_all_day: true, birthdays: true, traffic: false, traffic_weekend: false, traffic_eve: true, last_metro: false };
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
