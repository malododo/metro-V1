// Mise à jour du widget Android depuis l'appli (après chaque chargement du tableau de bord) et en arrière-plan.
import { Platform } from "react-native";
import { requestWidgetUpdate } from "react-native-android-widget";
import React from "react";

import type { DashboardView } from "@/src/api";
import { storage } from "@/src/utils/storage";
import { QuaiWidget, WidgetData } from "./QuaiWidget";

export const WIDGET_NAME = "QuaiDheure";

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
  return {
    line: v.line ?? null,
    station: v.station,
    direction: v.direction ?? null,
    times,
    leave: v.leave_in_minutes != null && v.toggles?.walking ? `Partir à ${hm(at + v.leave_in_minutes * 60000)}` : null,
    note,
    updated: hm(at),
    empty: v.state === "no_metro" ? "Aucun départ pour le moment." : null,
  };
}

export async function lastWidgetData(): Promise<WidgetData> {
  try {
    const raw = await storage.getItem("widget_data", "");
    if (raw) return JSON.parse(String(raw)) as WidgetData;
  } catch {}
  return widgetData(null);
}

export async function refreshWidget(v: DashboardView) {
  if (Platform.OS !== "android") return;
  const d = widgetData(v);
  await storage.setItem("widget_data", JSON.stringify(d));
  await requestWidgetUpdate({ widgetName: WIDGET_NAME, renderWidget: () => React.createElement(QuaiWidget, { d }), widgetNotFound: () => undefined });
}
