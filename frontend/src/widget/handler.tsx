// Android appelle ce code quand un widget est posé, redimensionné, touché ou à rafraîchir (toutes les 30 min), même
// appli fermée. 10.0 : chaque widget est dessiné à sa taille, en clair et en sombre (Android choisit selon le
// téléphone) ; un toucher peut le mettre à jour (« REFRESH ») ; un widget « Composé » posé prend la phrase qui attend.
import type { WidgetTaskHandlerProps } from "react-native-android-widget";

import { api, DashboardView, Device, ensureDeviceId } from "@/src/api";
import { loadLang } from "@/src/i18n";
import { storage } from "@/src/utils/storage";
import { drawAll, lastWidgetData, spotsFor, widgetData, withMeeting } from "./index";
import { forgetWidget, loadPrefs, loadRecipes, recipeFor } from "./prefs";
import { representation, WidgetData } from "./QuaiWidget";

async function fresh(prev: WidgetData): Promise<WidgetData> {
  try {
    const id = await ensureDeviceId();
    const raw = await storage.getItem("device_cache", "");
    const dev = raw ? (JSON.parse(String(raw)) as Device) : null;
    const v = await api<DashboardView>(`/dashboard/${id}?profile=${dev?.active_profile ?? "home"}`);
    const d = await withMeeting(widgetData(v), prev);
    await storage.setItem("widget_data", JSON.stringify(d));
    return d;
  } catch {
    return prev;
  }
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const info = props.widgetInfo;
  const name = info.widgetName;
  if (props.widgetAction === "WIDGET_DELETED") {
    if (name === "QuaiCompose") await forgetWidget(info.widgetId).catch(() => undefined);
    return;
  }
  await loadLang().catch(() => undefined);
  const prefs = await loadPrefs();
  const recipe = name === "QuaiCompose" ? await recipeFor(info.widgetId, props.widgetAction === "WIDGET_ADDED" || props.widgetAction === "WIDGET_UPDATE") : null;
  const spots = name === "QuaiCompose" ? await spotsFor((await loadRecipes()).list) : {};
  const draw = (d: WidgetData) => props.renderWidget(representation(name, { d, w: info.width, h: info.height, prefs, recipe, spots }));
  const last = await lastWidgetData();
  switch (props.widgetAction) {
    case "WIDGET_ADDED":
    case "WIDGET_RESIZED":
      draw(last);
      draw(await fresh(last));
      break;
    case "WIDGET_UPDATE":
      draw(await fresh(last));
      break;
    case "WIDGET_CLICK":
      // « Toucher un widget : le mettre à jour » — et tous les autres avec
      if (props.clickAction === "REFRESH") {
        const d = await fresh(last);
        draw(d);
        await drawAll(d);
      }
      break;
    default:
      break;
  }
}
