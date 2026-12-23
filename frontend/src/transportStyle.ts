// Le style de l'écran Transport (V10, point 12) : la liste validée — Quai, Épuré, Tableau, Londres, Gare — et
// ce qu'il faut pour en changer. V11 suite, point 2 : Magazine est retiré ; un objet encore sur Magazine est montré en
// Épuré (le serveur l'enregistre en Épuré). « Sur mesure » (ses cases) n'est plus dans la liste ; un écran déjà sur mesure le
// reste tant qu'on ne choisit pas un style. Minimal et Gros texte s'affichent encore s'ils sont choisis (point 18).
import { useRouter } from "expo-router";

import { BoardStyle, SCREEN_PRESETS, Widget } from "@/src/api";
import { TINT } from "@/src/components/IosList";
import { useMetro } from "@/src/useMetro";

export type StyleKey = BoardStyle | "custom";
export type StyleInfo = { key: StyleKey; label: string; sub: string; icon: string; tint: string };
export const STYLES: StyleInfo[] = [
  { key: "quai", label: "Quai", sub: "Bandeau noir et majuscules, comme un panneau de quai", icon: "panel-top", tint: TINT.gray },
  { key: "epure", label: "Épuré", sub: "Grandes minutes, l’heure et la météo en bas", icon: "square", tint: TINT.blue },
  { key: "tableau", label: "Tableau", sub: "Une ligne par départ, minutes en colonne", icon: "rows-3", tint: TINT.gray },
  { key: "londres", label: "Londres", sub: "Matrice lumineuse, fond noir ou blanc", icon: "grip", tint: TINT.orange },
  { key: "gare", label: "Gare", sub: "Les départs ou les arrivées d’une grande gare", icon: "train-front", tint: TINT.indigo },
];
// ceux d'avant, montrés seulement quand l'objet les a encore
export const OLD_STYLES: StyleInfo[] = [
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
  // V14 (EDIT-03) : « Sur mesure » est un choix en soi, gardé dans le profil ; avant, il était deviné d'après les cases, et des
  // cases « transports, heure, météo, agenda » passaient pour Épuré
  const beside: Beside | null = m.custom && p?.sur_mesure
    ? null
    : !m.custom
    ? "rien"
    : types === "agenda,clock,transit,weather"
      ? "agenda"
      : types === "birthday,clock,transit,weather"
        ? "anniv"
        : types === "agenda,birthday,clock,transit,weather"
          ? "journee"
          : null;
  const raw = (m.device?.transport_style ?? "epure") as BoardStyle;
  const style: StyleKey = m.custom && beside === null ? "custom" : raw === "magazine" ? "epure" : raw;
  const info = [...STYLES, ...OLD_STYLES].find((x) => x.key === style) ?? STYLES[1];
  const toTransport = () => {
    if (m.mode !== "transport") m.setScreen("transport", m.clockStyle);
  };
  /** Prend le style k ; `needGare` : le style Gare sans gare choisie (à demander tout de suite). */
  const apply = (k: StyleKey, needGare: () => void) => {
    if (k === "custom") return putCustom();
    const go = () => {
      m.patchDevice({ transport_style: k }, { transport_style: k });
      // les cases de Sur mesure sont gardées : on les retrouve en y revenant
      if (m.custom && !(k === "epure" && beside && beside !== "rien")) m.patchProfile({ ...(style === "custom" ? { my_widgets: p?.widgets ?? null } : null), widgets: null, sur_mesure: false, transport_count: Math.min(4, Math.max(1, m.count)) });
      toTransport();
      if (k === "gare" && !m.device?.gare) needGare();
    };
    go();
  };
  /** Met « Sur mesure » à l'écran : ses cases à soi, sinon celles de départ (envoyées par le serveur, `mine`) */
  const putCustom = (mine?: Widget[] | null) => {
    const ws = mine ?? p?.my_widgets ?? null;
    if (!ws?.length) return router.push("/screen-editor");
    m.patchProfile({ widgets: ws, my_widgets: ws, sur_mesure: true });
    toTransport();
  };
  const setBeside = (b: Beside) => {
    if (b === "rien") m.patchProfile({ sur_mesure: false, widgets: null, transport_count: Math.min(4, Math.max(1, m.count)) });
    else {
      const ws = SCREEN_PRESETS.find((x) => x.id === BESIDE_PRESET[b])!.widgets().map((w) => (w.type === "transit" ? { ...w, settings: { ...w.settings, count: Math.max(1, Math.min(2, m.count)) } } : w));
      m.patchProfile({ widgets: ws, sur_mesure: false });
      if (m.device?.transport_style !== "epure") m.patchDevice({ transport_style: "epure" }, { transport_style: "epure" });
    }
    toTransport();
  };
  return { style, info, beside, apply, putCustom, setBeside, toTransport };
}
