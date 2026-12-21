// Mise à jour des widgets Android depuis l'appli (après chaque chargement du tableau de bord) et en arrière-plan.
// 10.0 : chaque widget posé est dessiné à sa taille, en clair et en sombre (ou dans l'apparence choisie), avec les heures
// de passage elles-mêmes (les minutes sont recomptées à chaque dessin), la perturbation de vos lignes, la météo, le
// prochain rendez-vous de l'agenda du téléphone (avec « partir à ») et, pour les widgets « Composé », leur phrase.
import { Platform } from "react-native";
import * as RNAW from "react-native-android-widget";
import { requestWidgetUpdate } from "react-native-android-widget";

import type { DashboardView } from "@/src/api";
import { pinWidget, setCountdown } from "@/modules/app-icon";
import { storage } from "@/src/utils/storage";
import { nextMeeting } from "./meeting";
import { loadPrefs, loadRecipes, recipeFor, weatherSpots } from "./prefs";
import { epochOf, hm, representation, spotKey, WidgetData, WidgetLine, WidgetStop, WIDGETS } from "./QuaiWidget";
import { spotWeather, type SpotWeather } from "./weather";
import { noteQuiet } from "@/src/quiet";

export { epochOf } from "./QuaiWidget";
const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const lineOf = (l: { code: string; color: string; text_color: string; mode?: string }, mode?: string): WidgetLine => ({ code: l.code, color: l.color, text_color: l.text_color, mode: l.mode ?? mode });

/** Vos arrêts, avec les heures de passage (ms) et le temps pour y aller ; les arrêts cachés de l'écran sont marqués. */
export function stopsFrom(v: DashboardView, at = Date.now()): (WidgetStop & { hidden?: boolean })[] {
  const out: (WidgetStop & { hidden?: boolean })[] = [];
  for (const e of v.transit ?? []) {
    if (!e.line) continue;
    const x = e as typeof e & { epochs?: number[]; walk?: number; use_walk?: boolean };
    const deps = x.epochs?.length
      ? x.epochs.map((s) => s * 1000)
      : ([e.time, ...(e.following ?? [])].map((s) => epochOf(s ?? "", at)).filter((s): s is number => s != null) as number[]);
    const useWalk = x.use_walk ?? e.leave != null;
    out.push({
      id: e.id,
      line: lineOf(e.line, e.mode),
      station: e.station,
      direction: e.direction,
      deps,
      walk: useWalk && !e.too_far ? (x.walk ?? e.walk_total ?? null) : null,
      hidden: e.visible === false,
    });
  }
  if (!out.length && v.line && v.station) {
    const deps = [v.next_time, ...(v.following ?? [])].map((s) => epochOf(s ?? "", at)).filter((s): s is number => s != null);
    out.push({ id: "main", line: lineOf(v.line), station: v.station, direction: v.direction ?? null, deps, walk: v.toggles?.walking ? (v.walk?.total ?? null) : null });
  }
  return out;
}

export function widgetData(v: DashboardView | null, at = Date.now()): WidgetData {
  if (!v) return { times: [], empty: "Ouvrez l’appli une fois pour afficher vos départs." };
  if (v.state === "not_configured" || !v.station) return { times: [], empty: "Choisissez votre trajet dans l’appli." };
  const times = [v.next_time, ...(v.following ?? [])].filter(Boolean) as string[];
  const ev = v.agenda_next?.find((e) => !e.day);
  const note = v.birthdays_today?.length ? `Anniversaire de ${v.birthdays_today[0].name}` : ev ? `${ev.time ? `${ev.time} ` : ""}${ev.title}` : null;
  const now = new Date(at);
  const today = (v.agenda_next ?? []).filter((e) => !e.day).map((e) => ({ time: e.time, title: e.title }));
  const bd = v.birthdays_today?.[0];
  const wx = v.weather;
  // état de chaque ligne affichée : perturbée si une alerte en cours la cite
  const seen = new Set<string>();
  const lines = [v.line, ...(v.transit ?? []).map((t) => t.line)]
    .filter((l): l is NonNullable<typeof l> => !!l && !seen.has(l.code) && !!seen.add(l.code))
    .map((l) => {
      const al = (v.alerts ?? []).find((x) => !x.upcoming && x.line_codes?.includes(l.code));
      return { code: l.code, color: l.color, text_color: l.text_color, mode: l.mode, ok: !al, text: al ? (al.kind === "travaux" ? "travaux" : al.title || "perturbé") : "normal" };
    });
  const leaveMin = v.leave_in_minutes != null && v.toggles?.walking ? v.leave_in_minutes : null;
  const multi = (v.transit ?? [])
    .filter((e) => e.visible !== false && e.line)
    .slice(0, 3)
    .map((e) => ({ line: lineOf(e.line, e.mode), station: e.station, direction: e.direction, times: [e.time, ...(e.following ?? [])].filter(Boolean) as string[] }));
  const nextAlarm = (v.alarms ?? []).filter((a) => a.enabled && a.next_in_minutes != null).sort((a, b) => (a.next_in_minutes ?? 0) - (b.next_in_minutes ?? 0))[0];
  const alarm = nextAlarm
    ? { time: nextAlarm.time, label: nextAlarm.label ?? "", when: (nextAlarm.next_in_minutes ?? 0) < (24 - now.getHours()) * 60 - now.getMinutes() ? "aujourd’hui" : (nextAlarm.next_in_minutes ?? 0) < (48 - now.getHours()) * 60 ? "demain" : `dans ${Math.round((nextAlarm.next_in_minutes ?? 0) / 1440)} jours` }
    : null;
  // 10.0
  const stops = stopsFrom(v, at);
  const codes = new Set(stops.filter((s) => !s.hidden).map((s) => s.line.code));
  const mine = (v.alerts ?? []).filter((a) => !a.line_codes?.length || a.line_codes.some((c) => codes.has(c)));
  const pick = mine.filter((a) => !a.upcoming).sort((a, b) => (b.level ?? 1) - (a.level ?? 1))[0] ?? mine.find((a) => a.upcoming);
  const firstEv = (v.agenda_next ?? []).find((e) => !e.day && e.time);
  const evAt = firstEv ? epochOf(firstEv.time, at) : null;
  return {
    leaveAt: leaveMin != null ? hm(at + leaveMin * 60000) : null,
    walk: v.walk?.total ?? null,
    multi,
    alarm,
    line: v.line ?? null,
    station: v.station,
    direction: v.direction ?? null,
    times,
    leave: v.leave_in_minutes != null && v.toggles?.walking ? `Partir à ${hm(at + v.leave_in_minutes * 60000)}` : null,
    note,
    updated: hm(at),
    empty: v.state === "no_metro" ? "Aucun départ pour le moment." : null,
    day: `${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`,
    weather: wx?.temperature != null ? `${Math.round(wx.temperature)}°${wx.day ? ` · ${wx.day.min}° / ${wx.day.max}°` : ""}` : null,
    events: today,
    birthday: bd ? `Anniversaire de ${bd.name}${bd.age ? ` · ${bd.age} ans` : ""}` : null,
    lines,
    at,
    stops,
    alert: pick
      ? { label: pick.line_labels?.[0] ?? pick.title, text: (pick.tiny || pick.short || pick.title || "").replace(/\.$/, ""), level: pick.level ?? 1, codes: pick.line_codes ?? [] }
      : null,
    wx: wx?.temperature != null ? { temp: Math.round(wx.temperature), code: wx.weather_code ?? 3, night: !!v.sun?.night, precip: wx.precip ?? null } : null,
    // le rendez-vous vu par le serveur (sans « partir à ») ; l'agenda du téléphone le remplace s'il est relié
    meeting: firstEv && evAt && evAt > at ? { at: evAt, title: firstEv.title, leaveAt: null, line: null } : null,
    birthdayName: bd?.name ?? null,
  };
}

export async function lastWidgetData(): Promise<WidgetData> {
  try {
    const raw = await storage.getItem("widget_data", "");
    if (raw) return JSON.parse(String(raw)) as WidgetData;
  } catch (err) { noteQuiet("index:lastWidgetData", err); }
  return widgetData(null);
}

/** Le prochain rendez-vous de l'agenda du téléphone (avec « partir à »), sinon celui du serveur, sinon le dernier connu. */
export async function withMeeting(d: WidgetData, prev?: WidgetData | null): Promise<WidgetData> {
  const phone = await nextMeeting().catch(() => null);
  const old = prev?.meeting && prev.meeting.at > Date.now() ? prev.meeting : null;
  return { ...d, meeting: phone ?? d.meeting ?? old ?? null };
}

/** La météo des lieux des widgets « Composé » (« lat,lon » → météo), gardée 30 min. */
export async function spotsFor(list: Awaited<ReturnType<typeof loadRecipes>>["list"]): Promise<Record<string, SpotWeather | null>> {
  const out: Record<string, SpotWeather | null> = {};
  for (const s of weatherSpots(list)) out[spotKey(s.lat, s.lon)] = await spotWeather(s.lat, s.lon).catch(() => null);
  return out;
}

/** Redessine tous les widgets posés (après un réglage de la page Widgets, ou de nouvelles données). */
export async function drawAll(d?: WidgetData) {
  if (Platform.OS !== "android") return;
  const data = d ?? (await lastWidgetData());
  const prefs = await loadPrefs();
  const store = await loadRecipes();
  const spots = await spotsFor(store.list);
  for (const name of Object.keys(WIDGETS)) {
    await requestWidgetUpdate({
      widgetName: name,
      renderWidget: async (info) =>
        representation(name, { d: data, w: info.width, h: info.height, prefs, spots, recipe: name === "QuaiCompose" ? await recipeFor(info.widgetId, true) : null }),
      widgetNotFound: () => undefined,
    }).catch(() => undefined);
  }
}

export async function refreshWidget(v: DashboardView) {
  if (Platform.OS !== "android") return;
  // widget « Compte à rebours » (natif) : les minutes défilent toutes seules jusqu'au passage, puis le suivant
  const times = [v.next_time, ...(v.following ?? [])].map((t) => epochOf(t ?? "")).filter((t): t is number => t != null);
  const title = [v.line?.code ? (/^\d/.test(v.line.code) ? `M${v.line.code}` : v.line.code) : null, v.station].filter(Boolean).join(" · ");
  setCountdown(title || "OptiGo", v.direction ? `→ ${v.direction}` : "", times);
  const d = await withMeeting(widgetData(v), await lastWidgetData());
  // V12.0.2 (fluidité) : redessiner les widgets (des images fabriquées dans l'appli) coûte ; l'accueil relit le serveur
  // toutes les 30 s, mais on ne redessine que si quelque chose a changé (les minutes, une perturbation…)
  const json = JSON.stringify(d);
  if (json === lastDrawn) return;
  lastDrawn = json;
  await storage.setItem("widget_data", json);
  await drawAll(d);
}
let lastDrawn = "";

/** 10.0 : poser un widget sur l'écran d'accueil (le lanceur demande confirmation). true : la demande est partie ;
 *  false : le lanceur ne sait pas épingler (il faut le poser à la main). Le module de l'appli d'abord, puis celui de
 *  la bibliothèque (react-native-android-widget 0.22 et plus). */
export async function pinPhoneWidget(name: string): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  if (pinWidget(name)) return true;
  const req = (RNAW as unknown as { requestPinWidget?: (o: { widgetName: string }) => Promise<boolean> }).requestPinWidget;
  if (!req) return false;
  return req({ widgetName: name }).catch(() => false);
}

export type PlacedWidget = { name: string; id: number; w: number; h: number };
/** 10.0 : les widgets de l'appli posés sur l'écran d'accueil (vide ailleurs qu'Android, ou si on ne peut pas savoir). */
export async function placedWidgets(): Promise<PlacedWidget[]> {
  if (Platform.OS !== "android") return [];
  const info = (RNAW as unknown as { getWidgetInfo?: (n: string) => Promise<{ widgetId: number; width: number; height: number }[]> }).getWidgetInfo;
  if (!info) return [];
  const out: PlacedWidget[] = [];
  for (const name of Object.keys(WIDGETS)) {
    const list = await info(name).catch(() => []);
    for (const x of list ?? []) out.push({ name, id: x.widgetId, w: x.width, h: x.height });
  }
  return out;
}

/** 10.0 : un exemple parlant pour les aperçus quand l'appli n'a pas encore de départs (métro 12 à Abbesses…). */
export function sampleWidgetData(now = Date.now()): WidgetData {
  const at = (min: number) => now + min * 60000;
  const L12: WidgetLine = { code: "12", color: "#007852", text_color: "#FFFFFF", mode: "metro" };
  const L2: WidgetLine = { code: "2", color: "#003CA6", text_color: "#FFFFFF", mode: "metro" };
  const A: WidgetLine = { code: "A", color: "#E2231A", text_color: "#FFFFFF", mode: "rer" };
  return {
    times: [],
    at: now,
    line: L12,
    station: "Abbesses",
    direction: "Mairie d’Issy",
    stops: [
      { id: "main", line: L12, station: "Abbesses", direction: "Mairie d’Issy", deps: [at(9), at(16), at(23)], walk: 5 },
      { id: "x1", line: L2, station: "Pigalle", direction: "Nation", deps: [at(7), at(11)], walk: null },
      { id: "x2", line: A, station: "Auber", direction: "Boissy", deps: [at(12), at(20)], walk: null },
    ],
    alert: null,
    wx: { temp: 12, code: 2, night: false, precip: null },
    meeting: { at: at(140), title: "Réunion d’équipe", leaveAt: at(108), line: L12 },
    lines: [
      { ...L12, ok: true, text: "normal" },
      { ...L2, ok: true, text: "normal" },
      { ...A, ok: true, text: "normal" },
    ],
    alarm: { time: "7:00", when: "demain", label: "" },
  };
}
