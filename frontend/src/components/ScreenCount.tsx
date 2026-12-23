// « Lignes sur l'écran : 1 à 4 » (V11 suite, point 1 : dans Réglages › Transport, au-dessus des lignes qu'on range ; plus dans Mes lieux)
import { Widget } from "@/src/api";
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
    } else m.patchProfile({ transport_count: n, widgets: null, sur_mesure: false });
    toTransport();
  };
  return { count: Math.min(count, max), max, setCount };
}
