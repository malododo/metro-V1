// Ce que partagent les pages « Mails » et « Messages » : l'autorisation d'Android (accès aux notifications), suivie
// au retour des réglages, et la case à poser sur l'écran Maison d'un toucher.
import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { musicAccess } from "@/modules/app-icon";
import { HOME_PRESETS, Widget, WidgetType } from "@/src/api";
import { firstFree } from "@/src/gridLayout";
import { locale } from "@/src/i18n";
import { useMetro } from "@/src/useMetro";

export function useNotifAccess() {
  const [access, setAccess] = useState(musicAccess());
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => st === "active" && setAccess(musicAccess())); // retour des réglages Android
    return () => sub.remove();
  }, []);
  return access;
}

// La case est-elle sur l'écran Maison ? La poser à la première place libre (grande si possible)
export function useHomeCase(type: WidgetType) {
  const m = useMetro();
  const base: Widget[] = m.profile?.home_widgets ?? HOME_PRESETS[0].widgets();
  const present = base.some((w) => w.type === type);
  const add = (): boolean => {
    for (const [w, h] of [[2, 2], [2, 1], [1, 2], [1, 1]] as const) {
      const at = firstFree(base, w, h);
      if (at) {
        m.patchProfile({ home_widgets: [...base, { id: `${type}-${Date.now().toString(36)}`, type, x: at.x, y: at.y, w, h, settings: {} }] });
        return true;
      }
    }
    return false;
  };
  return { present, add, homeOn: !!m.device?.home_enabled };
}

// « 14:32 » aujourd'hui, sinon « dim. 8 »
export const whenShort = (at: number) => {
  const d = new Date(at * 1000);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString(locale(), { weekday: "short", day: "numeric" });
};
