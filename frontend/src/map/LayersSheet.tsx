// La feuille « Calques » de la carte (10.0) : le type de carte (Plans, Transports, Satellite, Sombre) en vignettes, ce
// qu'on montre (Métro, RER, Tram, Bus, Vélib') en pastilles qu'on allume ou éteint, et le niveau de détail (Simple,
// Normal, Tout). Les choix sont gardés dans le téléphone (useMapLook) et s'appliquent tout de suite, sans recharger la
// carte (src/map/mapHtml.ts compare le style). Satellite : les photos de l'IGN, en France seulement (sans clé).
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import type { MapLook } from "@/src/map/bridge";
import { DEFAULT_SHOW, Detail, DETAILS, MAP_TYPES, MapType, Show } from "@/src/map/style";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { haptic } from "@/src/a11y";

export const DEFAULT_LOOK: MapLook = { type: "plans", detail: "normal", show: DEFAULT_SHOW };
const KEY = "map_look";
const TYPE_NAME: Record<MapType, string> = { plans: "Plans", transport: "Transports", satellite: "Satellite", dark: "Sombre" };
const DETAIL_NAME: Record<Detail, string> = { simple: "Simple", normal: "Normal", all: "Tout" };
const SHOW: { k: keyof Show; label: string }[] = [
  { k: "metro", label: "Métro" },
  { k: "rer", label: "RER" },
  { k: "tram", label: "Tram" },
  { k: "bus", label: "Bus" },
  { k: "velib", label: "Vélib’" },
];

/** Relit un choix gardé (une chaîne JSON) ; tout ce qui manque ou ne va pas reprend la valeur par défaut. */
export function parseLook(raw: unknown): MapLook {
  let o: any = null;
  try {
    o = typeof raw === "string" && raw ? JSON.parse(raw) : null;
  } catch {
    o = null;
  }
  if (!o || typeof o !== "object") return DEFAULT_LOOK;
  const show = { ...DEFAULT_SHOW };
  for (const { k } of SHOW) if (typeof o.show?.[k] === "boolean") show[k] = o.show[k];
  const strs = (x: unknown) => (Array.isArray(x) ? x.filter((k) => typeof k === "string").slice(0, 300) : undefined);
  return {
    type: MAP_TYPES.includes(o.type) ? o.type : DEFAULT_LOOK.type,
    detail: DETAILS.includes(o.detail) ? o.detail : DEFAULT_LOOK.detail,
    show,
    ...(strs(o.hide)?.length ? { hide: strs(o.hide) } : {}),
    ...(Array.isArray(o.rames) ? { rames: strs(o.rames) ?? [] } : {}),
  };
}

/** Les choix du bouton Calques, gardés dans le téléphone. */
export function useMapLook(): [MapLook, (l: MapLook) => void] {
  const [look, setLook] = useState<MapLook>(() => (globalThis as any).__MAPLOOK ?? DEFAULT_LOOK);
  useEffect(() => {
    let live = true;
    storage.getItem(KEY, "").then((raw) => live && raw && setLook(parseLook(raw)));
    return () => {
      live = false;
    };
  }, []);
  const save = (l: MapLook) => {
    setLook(l);
    storage.setItem(KEY, JSON.stringify(l));
  };
  return [look, save];
}

export function LayersSheet({ visible, look, onChange, onClose, satHere, velibHere }: {
  visible: boolean;
  look: MapLook;
  onChange: (l: MapLook) => void;
  onClose: () => void;
  /** les photos de l'IGN couvrent-elles la vue ? */
  satHere: boolean;
  /** Vélib' : Paris et sa métropole */
  velibHere: boolean;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const tick = () => haptic("select");
  return (
    <Sheet visible={visible} title={t("Calques")} onClose={onClose} testID="layers-sheet">
      <View style={s.types}>
        {MAP_TYPES.map((ty) => {
          const on = look.type === ty;
          const off = ty === "satellite" && !satHere;
          return (
            <Pressable
              key={ty}
              testID={`layers-type-${ty}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: off }}
              disabled={off}
              onPress={() => (tick(), onChange({ ...look, type: ty }))}
              style={[s.type, off && { opacity: 0.4 }]}
            >
              <View style={[s.thumbRing, { borderColor: on ? colors.brandPrimary : "transparent" }]}>
                <Thumb type={ty} />
              </View>
              <Text style={[s.typeName, { color: on ? colors.onSurface : colors.muted, fontFamily: on ? fonts.semibold : fonts.regular }]} numberOfLines={1}>
                {t(TYPE_NAME[ty])}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {!satHere && look.type !== "satellite" ? <Text style={s.note}>{t("Satellite : en France seulement.")}</Text> : null}

      <Text style={s.label}>{t("Afficher")}</Text>
      <View style={s.chips}>
        {SHOW.filter((x) => x.k !== "velib" || velibHere).map(({ k, label }) => {
          const on = look.show[k];
          return (
            <Pressable
              key={k}
              testID={`layers-show-${k}`}
              accessibilityRole="switch"
              accessibilityState={{ checked: on }}
              onPress={() => (tick(), onChange({ ...look, show: { ...look.show, [k]: !on } }))}
              style={[s.chip, { backgroundColor: on ? colors.onSurface : colors.surfaceSecondary }]}
            >
              {on ? <Lucide name="check" size={15} color={colors.surface} /> : null}
              <Text style={[s.chipText, { color: on ? colors.surface : colors.onSurface }]}>{t(label)}</Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={s.label}>{t("Détail")}</Text>
      <View style={[s.seg, { backgroundColor: colors.surfaceSecondary }]}>
        {DETAILS.map((d) => {
          const on = look.detail === d;
          return (
            <Pressable
              key={d}
              testID={`layers-detail-${d}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => (tick(), onChange({ ...look, detail: d }))}
              style={[s.segBtn, on && [s.segOn, { backgroundColor: colors.surface }]]}
            >
              <Text style={[s.segText, { color: on ? colors.onSurface : colors.muted, fontFamily: on ? fonts.semibold : fonts.medium }]}>{t(DETAIL_NAME[d])}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={s.note}>{t(look.detail === "simple" ? "Les lignes et les grandes stations, sans le reste." : look.detail === "all" ? "Tout : les lieux, les numéros des rues et les lignes de bus." : "Les rues, les lieux connus et toutes les stations.")}</Text>
    </Sheet>
  );
}

// ------------------------------------------------------------------ les vignettes, dessinées (aucune image à charger)
function Thumb({ type }: { type: MapType }) {
  const box = { width: 72, height: 54, borderRadius: 12, overflow: "hidden" as const };
  if (type === "plans")
    return (
      <View style={[box, { backgroundColor: "#F5F2EA" }]}>
        <View style={{ position: "absolute", left: -6, right: -6, top: 30, height: 18, backgroundColor: "#AED3F2", transform: [{ rotate: "-8deg" }] }} />
        <View style={{ position: "absolute", left: 6, top: 6, width: 22, height: 16, borderRadius: 4, backgroundColor: "#D5E7C6" }} />
        <View style={{ position: "absolute", left: 40, top: -4, width: 5, height: 64, backgroundColor: "#FFFFFF", transform: [{ rotate: "14deg" }] }} />
        <View style={{ position: "absolute", left: -4, top: 22, width: 84, height: 4, backgroundColor: "#FFFFFF" }} />
      </View>
    );
  if (type === "transport")
    return (
      <View style={[box, { backgroundColor: "#F4F4F2" }]}>
        <View style={{ position: "absolute", left: 18, top: -10, width: 6, height: 80, borderRadius: 3, backgroundColor: "#00814F", transform: [{ rotate: "38deg" }] }} />
        <View style={{ position: "absolute", left: 38, top: -10, width: 6, height: 80, borderRadius: 3, backgroundColor: "#6ECA97", transform: [{ rotate: "38deg" }] }} />
        <View style={{ position: "absolute", left: 30, top: 20, width: 12, height: 12, borderRadius: 6, backgroundColor: "#FFFFFF", borderWidth: 2, borderColor: "#1C1C1E" }} />
      </View>
    );
  if (type === "satellite")
    return (
      <View style={[box, { backgroundColor: "#4E5D3C" }]}>
        <View style={{ position: "absolute", left: 30, top: 0, width: 50, height: 30, backgroundColor: "#6B6A5A" }} />
        <View style={{ position: "absolute", left: -6, right: -6, top: 36, height: 12, backgroundColor: "#2F4A57", transform: [{ rotate: "-6deg" }] }} />
        <View style={{ position: "absolute", left: 26, top: -4, width: 3, height: 64, backgroundColor: "rgba(255,255,255,0.45)", transform: [{ rotate: "10deg" }] }} />
      </View>
    );
  return (
    <View style={[box, { backgroundColor: "#1D1E21" }]}>
      <View style={{ position: "absolute", left: -6, right: -6, top: 32, height: 14, backgroundColor: "#15324D", transform: [{ rotate: "-8deg" }] }} />
      <View style={{ position: "absolute", left: 40, top: -4, width: 5, height: 64, backgroundColor: "#46474D", transform: [{ rotate: "14deg" }] }} />
      <View style={{ position: "absolute", left: -4, top: 20, width: 84, height: 3, backgroundColor: "#3A3B40" }} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  types: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 4 },
  type: { alignItems: "center", gap: 6, width: 78 },
  thumbRing: { borderWidth: 2.5, borderRadius: 15, padding: 1.5 },
  typeName: { fontSize: 13 },
  label: { fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.4, paddingHorizontal: 20, marginTop: 22, marginBottom: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, height: 40, paddingHorizontal: 16, borderRadius: 14 },
  chipText: { fontFamily: fonts.semibold, fontSize: 16 },
  seg: { flexDirection: "row", marginHorizontal: 16, borderRadius: 14, padding: 3 },
  segBtn: { flex: 1, height: 38, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  segOn: { elevation: 2, shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  segText: { fontSize: 16 },
  note: { fontFamily: fonts.regular, fontSize: 13, color: c.muted, paddingHorizontal: 20, marginTop: 10, marginBottom: 4 },
}));
