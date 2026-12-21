// 10.0 : le prochain rendez-vous de l'agenda du téléphone pour les widgets, avec « partir à » quand il a un lieu.
// L'heure de départ vient de l'itinéraire de l'appli (le même calcul que la page Itinéraire : de chez vous, pour
// arriver à l'heure). Elle est gardée par rendez-vous et recalculée au plus toutes les 2 h : un widget ne fait pas
// deux recherches à chaque mise à jour. Sans agenda relié : rien (le widget n'invente pas de rendez-vous).
import { agendaLinked, upcomingEvents } from "@/src/agenda";
import { Device, fetchJourney, homeAddress, searchAddress } from "@/src/api";
import { storage } from "@/src/utils/storage";
import type { WidgetLine } from "./QuaiWidget";
import { noteQuiet } from "@/src/quiet";

export type WidgetMeeting = { at: number; title: string; leaveAt: number | null; line: WidgetLine | null };
type Cached = { key: string; leaveAt: number | null; line: WidgetLine | null; at: number };
const CACHE = "widget_meeting";
const AGAIN = 2 * 3600000;

async function cachedDevice(): Promise<Device | null> {
  try {
    const raw = await storage.getItem("device_cache", "");
    return raw ? (JSON.parse(String(raw)) as Device) : null;
  } catch {
    return null;
  }
}

/** L'heure de départ (ms) et la première ligne du trajet de chez vous jusqu'au lieu du rendez-vous, pour y être à `start`. */
async function leaveFor(location: string, start: number): Promise<{ leaveAt: number | null; line: WidgetLine | null }> {
  const home = homeAddress(await cachedDevice());
  if (!home) return { leaveAt: null, line: null };
  const found = await searchAddress(location, { lat: home.lat, lon: home.lon }).catch(() => []);
  const to = found[0];
  if (!to) return { leaveAt: null, line: null };
  const id = (lat: number, lon: number) => `${lon.toFixed(5)};${lat.toFixed(5)}`;
  const r = await fetchJourney(id(home.lat, home.lon), id(to.lat, to.lon), "Domicile", location, { at: new Date(start), arrive: true }).catch(() => null);
  const j = r?.journeys?.[0];
  if (!j || r?.demo) return { leaveAt: null, line: null };
  const ride = j.legs.find((l) => l.kind === "ride");
  const leaveAt = j.dep_ts ? j.dep_ts * 1000 : null;
  return {
    leaveAt: leaveAt && leaveAt < start ? leaveAt : null,
    line: ride && ride.kind === "ride" ? { code: ride.line.code, color: ride.line.color, text_color: ride.line.text_color, mode: ride.line.mode } : null,
  };
}

/** Le prochain rendez-vous (pas une journée entière) des 18 prochaines heures, ou null. */
export async function nextMeeting(now = Date.now()): Promise<WidgetMeeting | null> {
  if (!(await agendaLinked())) return null;
  const events = await upcomingEvents(2).catch(() => []);
  const e = events.find((x) => !x.allDay && x.start > now && x.start < now + 18 * 3600000);
  if (!e) return null;
  const base: WidgetMeeting = { at: e.start, title: e.title, leaveAt: null, line: null };
  if (!e.location) return base;
  const key = `${e.id}|${e.start}|${e.location}`;
  let c: Cached | null = null;
  try {
    const raw = await storage.getItem(CACHE, "");
    c = raw ? (JSON.parse(String(raw)) as Cached) : null;
  } catch (err) { noteQuiet("meeting:nextMeeting", err); }
  if (!c || c.key !== key || now - c.at > AGAIN) {
    const got = await leaveFor(e.location, e.start).catch(() => ({ leaveAt: null, line: null }));
    // en cas d'échec, on garde l'ancien calcul de ce même rendez-vous plutôt que rien
    c = got.leaveAt || !c || c.key !== key ? { key, ...got, at: now } : c;
    await storage.setItem(CACHE, JSON.stringify(c));
  }
  return { ...base, leaveAt: c.leaveAt, line: c.line };
}
