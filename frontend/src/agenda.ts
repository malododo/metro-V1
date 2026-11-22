// Agenda du téléphone : on lit les rendez-vous des calendriers choisis (Google, Samsung, Outlook… tout ce qui est
// synchronisé sur le téléphone), on programme les rappels 1, 2 ou 3 h avant, et on envoie à l'objet le titre et
// l'heure des 36 prochaines heures (rien d'autre : ni lieu, ni notes, ni invités).
// API « classique » d'expo-calendar : depuis le SDK 55, la racine « expo-calendar » expose une nouvelle API à classes,
// et ces fonctions n'y marchent plus (elles échouent au lancement). Elles restent dans « expo-calendar/legacy ».
import * as Calendar from "expo-calendar/legacy";

import { eventColors } from "@/modules/app-icon";
import { Platform } from "react-native";

import { AgendaEvent, api, ensureDeviceId } from "@/src/api";
import { loadNotifPrefs, NotifPrefs, Planned, replaceScheduled } from "@/src/notify";
import { t } from "@/src/i18n";
import { storage } from "@/src/utils/storage";

export type PhoneCalendar = { id: string; title: string; color: string; source: string };
export type PhoneEvent = { id: string; title: string; start: number; end: number; allDay: boolean; calendarId: string; location?: string; color?: string };

const HOUR = 3600 * 1000;

// Relié si le téléphone l'autorise — même quand l'autorisation a été donnée dans les réglages du téléphone,
// sans passer par le bouton de l'appli. Seul « Délier l'agenda » le coupe volontairement.
export async function agendaLinked(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  const flag = await storage.getItem("agenda_linked", null as boolean | null);
  if (flag === false) return false;
  try {
    const ok = (await Calendar.getCalendarPermissionsAsync()).granted;
    if (ok && flag == null) await storage.setItem("agenda_linked", true);
    return ok;
  } catch {
    return false;
  }
}

// Premier geste : l'autorisation du téléphone. « denied » si elle est refusée, « error » si le téléphone n'a pas répondu.
export async function linkAgenda(): Promise<"ok" | "denied" | "error"> {
  if (Platform.OS === "web") return "error";
  try {
    const cur = await Calendar.getCalendarPermissionsAsync();
    const r = cur.granted ? cur : await Calendar.requestCalendarPermissionsAsync();
    if (!r.granted) return "denied";
    await storage.setItem("agenda_linked", true);
    return "ok";
  } catch {
    return "error";
  }
}

export async function unlinkAgenda() {
  await storage.setItem("agenda_linked", false);
  await storage.removeItem("agenda_pushed");
  await replaceScheduled("agenda-", []);
  const id = await ensureDeviceId();
  await api(`/devices/${id}`, { method: "PUT", body: JSON.stringify({ agenda: [] }) }).catch(() => undefined);
}

export async function phoneCalendars(): Promise<PhoneCalendar[]> {
  try {
    const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
    return cals
      .filter((c: any) => c.isVisible !== false)
      .map((c: any) => ({
        id: String(c.id),
        title: c.title || c.name || "Calendrier",
        color: c.color || "#8E8E93",
        source: c.source?.name || c.ownerAccount || "",
      }))
      .sort((a: PhoneCalendar, b: PhoneCalendar) => a.source.localeCompare(b.source) || a.title.localeCompare(b.title));
  } catch {
    return [];
  }
}

// Comptes retirés de l'appli (leurs agendas ne s'affichent plus nulle part) ; « Ajouter un compte » les remet
export async function hiddenAccounts(): Promise<string[]> {
  try {
    return JSON.parse(String((await storage.getItem("agenda_hidden_accounts", "[]")) || "[]"));
  } catch {
    return [];
  }
}
export async function setHiddenAccounts(list: string[]) {
  await storage.setItem("agenda_hidden_accounts", JSON.stringify(list));
}

// Calendriers choisis (null : tous)
export async function chosenCalendars(): Promise<string[] | null> {
  try {
    const raw = await storage.getItem("agenda_calendars", "");
    return raw ? JSON.parse(String(raw)) : null;
  } catch {
    return null;
  }
}
export async function setChosenCalendars(ids: string[] | null) {
  if (ids == null) await storage.removeItem("agenda_calendars");
  else await storage.setItem("agenda_calendars", JSON.stringify(ids));
}

// Journée entière : Android la range à minuit UTC. On garde la date, à minuit chez nous.
function localDay(d: string | Date) {
  const iso = typeof d === "string" ? d : d.toISOString();
  const [y, m, dd] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, dd).getTime();
}

export async function upcomingEvents(days = 7): Promise<PhoneEvent[]> {
  if (!(await agendaLinked())) return [];
  try {
    const hidden = await hiddenAccounts();
    const all = (await phoneCalendars()).filter((c) => !hidden.includes(c.source));
    const chosen = await chosenCalendars();
    const ids = all.map((c) => c.id).filter((id) => !chosen || chosen.includes(id));
    if (!ids.length) return [];
    const now = Date.now();
    const raw = await Calendar.getEventsAsync(ids, new Date(now - 12 * HOUR), new Date(now + days * 24 * HOUR));
    const out: PhoneEvent[] = [];
    for (const e of raw as any[]) {
      if (e.status === "CANCELED" || e.status === "canceled") continue;
      const allDay = !!e.allDay;
      const start = allDay ? localDay(e.startDate) : new Date(e.startDate).getTime();
      const end = allDay ? start + 24 * HOUR : new Date(e.endDate ?? e.startDate).getTime();
      if (end < now) continue; // déjà terminé
      out.push({ id: String(e.id), title: (e.title || "Sans titre").trim(), start, end, allDay, calendarId: String(e.calendarId), location: e.location || undefined });
    }
    // la couleur de chaque événement (choisie dans Google Agenda), sinon celle de son agenda
    const cols = eventColors(out.map((e) => e.id));
    for (const e of out) e.color = cols[e.id] || all.find((c) => c.id === e.calendarId)?.color;
    return out.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
  } catch {
    return [];
  }
}

function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
export const hm = (t: number) => {
  const d = new Date(t);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const LEAD_WORD: Record<number, string> = { 60: "Dans 1 h", 120: "Dans 2 h", 180: "Dans 3 h" };

export function plannedReminders(events: PhoneEvent[], prefs: NotifPrefs): Planned[] {
  const out: Planned[] = [];
  for (const e of events) {
    if (e.allDay) {
      if (!prefs.agenda_all_day) continue;
      const at = new Date(e.start);
      at.setHours(8, 0, 0, 0);
      out.push({ id: `agenda-${hash(e.id + e.start)}`, title: e.title, body: t("Aujourd’hui"), date: at, channel: "agenda", data: { url: "/reglages/agenda" } });
    } else if (prefs.agenda_lead) {
      const where = e.location ? ` · ${e.location}` : "";
      out.push({
        id: `agenda-${hash(e.id + e.start)}`,
        title: e.title,
        body: `${t(LEAD_WORD[prefs.agenda_lead])} · ${hm(e.start)}${where}`, // V10 : traduit (le titre et le lieu restent les vôtres)
        date: new Date(e.start - prefs.agenda_lead * 60000),
        channel: "agenda",
        data: { url: "/reglages/agenda" },
      });
    }
  }
  return out.slice(0, 48);
}

// Ce que l'objet reçoit : titre et heure, sur 36 h
export function forScreen(events: PhoneEvent[]): AgendaEvent[] {
  const lim = Date.now() + 36 * HOUR;
  return events
    .filter((e) => e.start < lim)
    .slice(0, 40)
    .map((e) => ({ title: e.title.slice(0, 80), start: Math.floor(e.start / 1000), end: Math.floor(e.end / 1000), all_day: e.allDay }));
}

// Tout remettre à jour : rappels et écran. Appelé à l'ouverture de l'appli et en arrière-plan.
export async function syncAgenda(force = false): Promise<PhoneEvent[]> {
  if (!(await agendaLinked())) return [];
  const events = await upcomingEvents(7);
  const prefs = await loadNotifPrefs();
  await replaceScheduled("agenda-", plannedReminders(events, prefs));
  const body = forScreen(events);
  const key = JSON.stringify(body);
  const last = String((await storage.getItem("agenda_pushed", "")) ?? "");
  const lastAt = Number(await storage.getItem("agenda_pushed_at", 0)) || 0;
  if (force || key !== last || Date.now() - lastAt > 6 * HOUR) {
    try {
      const id = await ensureDeviceId();
      await api(`/devices/${id}`, { method: "PUT", body: JSON.stringify({ agenda: body }) });
      await storage.setItem("agenda_pushed", key);
      await storage.setItem("agenda_pushed_at", Date.now());
    } catch {}
  }
  return events;
}
