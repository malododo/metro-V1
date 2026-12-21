// Ce que partagent les pages qui posent une information (mails, messages…) sur l'écran.
import { HOME_PRESETS, Widget, WidgetType } from "@/src/api";
import { firstFree } from "@/src/gridLayout";
import { useMetro } from "@/src/useMetro";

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
  return { present, add, homeOn: true };
}
