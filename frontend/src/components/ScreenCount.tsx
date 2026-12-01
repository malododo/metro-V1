// « Lignes sur l'écran : 1 à 4 » (V11 suite, point 1 : dans Réglages › Transport, au-dessus des lignes qu'on range ; plus dans Mes lieux)
import { Widget } from "@/src/api";
import { Segmented } from "@/src/components/ui";
import { useTransportStyle } from "@/src/transportStyle";
import { useMetro } from "@/src/useMetro";

/** V11 (page Transport) : combien de lignes l'écran montre, le plus possible, et la façon de le changer */
export function useScreenCount() {
  const m = useMetro();
  const p = m.profile;
  const { beside, toTransport } = useTransportStyle();
  const transitW = (p?.widgets ?? []).find((w: Widget) => w.type === "transit");
  const side = !!beside && beside !== "rien";
  const count = side ? Number(transitW?.settings?.count ?? 2) : m.count;
  const max = side ? 2 : 4;
  const setCount = (n: number) => {
    if (side && p?.widgets) {
      m.patchProfile({ widgets: p.widgets.map((w: Widget) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: n } } : w)) });
    } else m.patchProfile({ transport_count: n, widgets: null });
    toTransport();
  };
  return { count: Math.min(count, max), max, setCount };
}

export function ScreenCount() {
  const m = useMetro();
  const p = m.profile;
  const { style, beside, toTransport } = useTransportStyle();
  const transitW = (p?.widgets ?? []).find((w: Widget) => w.type === "transit");
  const count = beside && beside !== "rien" ? Number(transitW?.settings?.count ?? 2) : m.count;
  const maxCount = beside && beside !== "rien" ? 2 : 4;
  if (style === "custom" || style === "gare") return null;
  const setCount = (n: number) => {
    if (beside && beside !== "rien" && p?.widgets) {
      m.patchProfile({ widgets: p.widgets.map((w: Widget) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: n } } : w)) });
    } else m.patchProfile({ transport_count: n, widgets: null });
    toTransport();
  };
  const counts = ["1", "2", "3", "4"].slice(0, maxCount);
  return <Segmented testID="transport-count" value={String(Math.min(count, maxCount))} onChange={(v) => setCount(Number(v))} options={counts.map((c) => ({ value: c, label: c }))} />;
}
