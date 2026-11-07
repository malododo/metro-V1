// Mise à jour du widget Android depuis l'appli (après chaque chargement du tableau de bord) et en arrière-plan.
import { Platform } from "react-native";
import { requestWidgetUpdate } from "react-native-android-widget";
import React from "react";

import type { DashboardView } from "@/src/api";
import { setCountdown } from "@/modules/app-icon";
import { storage } from "@/src/utils/storage";
import { WidgetData, WIDGETS } from "./QuaiWidget";

export const WIDGET_NAME = "QuaiDheure";
const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const hm = (t: number) => {
  const d = new Date(t);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
};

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
      return { code: l.code, color: l.color, text_color: l.text_color, ok: !al, text: al ? (al.kind === "travaux" ? "travaux" : al.title || "perturbé") : "normal" };
    });
  const leaveMin = v.leave_in_minutes != null && v.toggles?.walking ? v.leave_in_minutes : null;
  const multi = (v.transit ?? [])
    .filter((e) => e.visible !== false && e.line)
    .slice(0, 3)
    .map((e) => ({ line: { code: e.line.code, color: e.line.color, text_color: e.line.text_color }, station: e.station, direction: e.direction, times: [e.time, ...(e.following ?? [])].filter(Boolean) as string[] }));
  const nextAlarm = (v.alarms ?? []).filter((a) => a.enabled && a.next_in_minutes != null).sort((a, b) => (a.next_in_minutes ?? 0) - (b.next_in_minutes ?? 0))[0];
  const alarm = nextAlarm
    ? { time: nextAlarm.time, label: nextAlarm.label ?? "", when: (nextAlarm.next_in_minutes ?? 0) < (24 - now.getHours()) * 60 - now.getMinutes() ? "aujourd’hui" : (nextAlarm.next_in_minutes ?? 0) < (48 - now.getHours()) * 60 ? "demain" : `dans ${Math.round((nextAlarm.next_in_minutes ?? 0) / 1440)} jours` }
    : null;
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
  };
}

export async function lastWidgetData(): Promise<WidgetData> {
  try {
    const raw = await storage.getItem("widget_data", "");
    if (raw) return JSON.parse(String(raw)) as WidgetData;
  } catch {}
  return widgetData(null);
}

// « 8:12 » → l'heure exacte (aujourd'hui, ou demain si elle vient de passer depuis plus de 2 h : passage après minuit)
export function epochOf(hm: string, at = Date.now()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || "");
  if (!m) return null;
  const d = new Date(at);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() < at - 2 * 3600000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export async function refreshWidget(v: DashboardView) {
  if (Platform.OS !== "android") return;
  // widget « Compte à rebours » (natif) : les minutes défilent toutes seules jusqu'au passage, puis le suivant
  const times = [v.next_time, ...(v.following ?? [])].map((t) => epochOf(t ?? "")).filter((t): t is number => t != null);
  const title = [v.line?.code ? (/^\d/.test(v.line.code) ? `M${v.line.code}` : v.line.code) : null, v.station].filter(Boolean).join(" · ");
  setCountdown(title || "Quai d’heure", v.direction ? `→ ${v.direction}` : "", times);
  const d = widgetData(v);
  await storage.setItem("widget_data", JSON.stringify(d));
  for (const [name, W] of Object.entries(WIDGETS)) {
    await requestWidgetUpdate({ widgetName: name, renderWidget: () => React.createElement(W, { d }), widgetNotFound: () => undefined }).catch(() => undefined);
  }
}
