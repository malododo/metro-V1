// Android appelle ce code quand le widget est posé, redimensionné ou à rafraîchir (toutes les 30 min).
import type { WidgetTaskHandlerProps } from "react-native-android-widget";

import { api, DashboardView, Device, ensureDeviceId } from "@/src/api";
import { storage } from "@/src/utils/storage";
import { QuaiWidget, WIDGETS } from "./QuaiWidget";
import { lastWidgetData, widgetData } from "./index";

async function fresh() {
  try {
    const id = await ensureDeviceId();
    const raw = await storage.getItem("device_cache", "");
    const dev = raw ? (JSON.parse(String(raw)) as Device) : null;
    const v = await api<DashboardView>(`/dashboard/${id}?profile=${dev?.active_profile ?? "home"}`);
    const d = widgetData(v);
    await storage.setItem("widget_data", JSON.stringify(d));
    return d;
  } catch {
    return lastWidgetData();
  }
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const W = WIDGETS[props.widgetInfo.widgetName] ?? QuaiWidget;
  switch (props.widgetAction) {
    case "WIDGET_ADDED":
    case "WIDGET_RESIZED":
      props.renderWidget(<W d={await lastWidgetData()} />);
      props.renderWidget(<W d={await fresh()} />);
      break;
    case "WIDGET_UPDATE":
      props.renderWidget(<W d={await fresh()} />);
      break;
    default:
      break;
  }
}
