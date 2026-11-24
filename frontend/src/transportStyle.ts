// Le style de l'écran Transport (V10, point 12) : la liste validée — Quai, Épuré, Tableau, Magazine, Londres, Gare — et
// ce qu'il faut pour en changer. « Sur mesure » (ses cases) n'est plus dans la liste ; un écran déjà sur mesure le
// reste tant qu'on ne choisit pas un style. Minimal et Gros texte s'affichent encore s'ils sont choisis (point 18).
import { useRouter } from "expo-router";

import { BoardStyle, SCREEN_PRESETS, Widget } from "@/src/api";
import { iosAlert } from "@/src/components/Dialog";
import { TINT } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

export type StyleKey = BoardStyle | "custom";
export type StyleInfo = { key: StyleKey; label: string; sub: string; icon: string; tint: string };
export const STYLES: StyleInfo[] = [
  { key: "quai", label: "Quai", sub: "Bandeau noir et majuscules, comme un panneau de quai", icon: "panel-top", tint: TINT.gray },
  { key: "epure", label: "Épuré", sub: "Grandes minutes, l’heure et la météo en bas", icon: "square", tint: TINT.blue },
  { key: "tableau", label: "Tableau", sub: "Une ligne par départ, minutes en colonne", icon: "rows-3", tint: TINT.gray },
  { key: "magazine", label: "Magazine", sub: "En serif, des phrases plutôt que des cases", icon: "newspaper", tint: TINT.red },
  { key: "londres", label: "Londres", sub: "Matrice lumineuse, fond noir ou blanc", icon: "grip", tint: TINT.orange },
  { key: "gare", label: "Gare", sub: "Les trains au départ d’une grande gare", icon: "train-front", tint: TINT.indigo },
];
// ceux d'avant, montrés seulement quand l'objet les a encore
export const OLD_STYLES: StyleInfo[] = [
  { key: "minimal", label: "Minimal", sub: "Beaucoup de blanc, une ligne d’info", icon: "minus", tint: TINT.teal },
  { key: "gros", label: "Gros texte", sub: "L’heure et le prochain départ, énormes", icon: "a-large-small", tint: TINT.orange },
  { key: "custom", label: "Sur mesure", sub: "Vos cases, où vous voulez", icon: "layout-grid", tint: TINT.purple },
];
export type Beside = "rien" | "agenda" | "anniv" | "journee";
const BESIDE_PRESET: Record<Exclude<Beside, "rien">, string> = { agenda: "departs_agenda", anniv: "departs_anniv", journee: "journee" };

export function useTransportStyle() {
  const m = useMetro();
  const router = useRouter();
  const p = m.profile;
  // les dispositions « départs + agenda / anniversaires » restent du style épuré
  const types = (p?.widgets ?? []).map((w: Widget) => w.type).sort().join(",");
  const beside: Beside | null = !m.custom
    ? "rien"
    : types === "agenda,clock,transit,weather"
      ? "agenda"
      : types === "birthday,clock,transit,weather"
        ? "anniv"
        : types === "agenda,birthday,clock,transit,weather"
          ? "journee"
          : null;
  const style: StyleKey = m.custom && beside === null ? "custom" : ((m.device?.transport_style ?? "epure") as BoardStyle);
  const info = [...STYLES, ...OLD_STYLES].find((x) => x.key === style) ?? STYLES[1];
  const toTransport = () => {
    if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
  };
  /** Prend le style k ; `needGare` : le style Gare sans gare choisie (à demander tout de suite). */
  const apply = (k: StyleKey, needGare: () => void) => {
    if (k === "custom") return router.push("/screen-editor");
    const go = () => {
      m.patchDevice({ transport_style: k }, { transport_style: k });
      if (m.custom && !(k === "epure" && beside && beside !== "rien")) m.patchProfile({ widgets: null, transport_count: Math.min(4, Math.max(1, m.count)) });
      toTransport();
      if (k === "gare" && !m.device?.gare) needGare();
    };
    if (style === "custom")
      return iosAlert("Quitter l’écran sur mesure ?", "L’écran reprend ce style ; vos cases sur mesure sont remplacées.", [
        { text: "Annuler", style: "cancel" },
        { text: "Changer", style: "destructive", onPress: go },
      ]);
    go();
  };
  const setBeside = (b: Beside) => {
    if (b === "rien") m.patchProfile({ widgets: null, transport_count: Math.min(4, Math.max(1, m.count)) });
    else {
      const ws = SCREEN_PRESETS.find((x) => x.id === BESIDE_PRESET[b])!.widgets().map((w) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: Math.max(1, Math.min(2, m.count)) } } : w));
      m.patchProfile({ widgets: ws });
      if (m.device?.transport_style !== "epure") m.patchDevice({ transport_style: "epure" }, { transport_style: "epure" });
    }
    toTransport();
  };
  return { style, info, beside, apply, setBeside, toTransport };
}
