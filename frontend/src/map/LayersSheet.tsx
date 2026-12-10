// La feuille « Calques » de la carte (10.0) : le type de carte (Plans, Transports, Satellite, Sombre) en vignettes, ce
// qu'on montre (Métro, RER, Tram, Bus, Vélib') en pastilles qu'on allume ou éteint, et le niveau de détail (Simple,
// Normal, Tout). Les choix sont gardés dans le téléphone (useMapLook) et s'appliquent tout de suite, sans recharger la
// carte (src/map/mapHtml.ts compare le style). Satellite : les photos de l'IGN, en France seulement (sans clé).
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { LineBadge, Toggle } from "@/src/components/ui";
import type { Line } from "@/src/api";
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
    ...(o.streets === false ? { streets: false } : {}),
    ...(o.b3d === false ? { b3d: false } : {}),
  };
}

/** Les choix du bouton Calques, gardés dans le téléphone. V13 : partagés en direct entre la carte ouverte (gardée vivante)
 *  et Réglages › Carte. */
let lookNow: MapLook | null = null;
const lookSubs = new Set<(l: MapLook) => void>();
export function useMapLook(): [MapLook, (l: MapLook) => void] {
  const [look, setLook] = useState<MapLook>(() => (globalThis as any).__MAPLOOK ?? lookNow ?? DEFAULT_LOOK);
  useEffect(() => {
    let live = true;
    lookSubs.add(setLook);
    if (!(globalThis as any).__MAPLOOK)
      storage.getItem(KEY, "").then((raw) => {
        if (!live || !raw) return;
        const l = lookNow ?? parseLook(raw);
        lookNow = l;
        setLook(l);
      });
    return () => {
      live = false;
      lookSubs.delete(setLook);
    };
  }, []);
  const save = (l: MapLook) => {
    lookNow = l;
    lookSubs.forEach((f) => f(l));
    storage.setItem(KEY, JSON.stringify(l));
  };
  return [look, save];
}

// V13 · 8 « Sur la carte » (le bouton des calques) : le fond en vignettes, les lignes à montrer (interrupteurs, façon
// Réglages d'iPhone), les rames en direct, « Sous la ville », le détail, et un lien vers Réglages › Carte
const ROWS: { k: keyof Show; label: string; icon: string; tint: string }[] = [
  { k: "metro", label: "Métro", icon: "train-front", tint: "#0A84FF" },
  { k: "rer", label: "RER et trains", icon: "train-track", tint: "#AF52DE" },
  { k: "tram", label: "Tram", icon: "tram-front", tint: "#34C759" },
  { k: "bus", label: "Bus", icon: "bus", tint: "#FF9500" },
  { k: "velib", label: "Vélib’", icon: "bike", tint: "#30B0C7" },
];
export type MapView3 = "flat" | "tilt" | "deep";
type SheetLine = { key: string; line: Line; label: string; mine: boolean };
const RAMES_MODES = ["metro", "rer", "train", "tram"];
export function LayersSheet({ visible, look, onChange, onClose, satHere, velibHere, ramesHere, deepOn, onDeep, onSettings, view, onView, lines, rameCount, onFollow }: {
  visible: boolean;
  look: MapLook;
  onChange: (l: MapLook) => void;
  onClose: () => void;
  /** les photos de l'IGN couvrent-elles la vue ? */
  satHere: boolean;
  /** Vélib' : Paris et sa métropole */
  velibHere: boolean;
  ramesHere?: number;
  deepOn?: boolean;
  onDeep?: (on: boolean) => void;
  onSettings?: () => void;
  /** V13 (idée A) : la vue — à plat, en 3D, sous la ville (l'ancien bouton 3D) */
  view?: MapView3;
  onView?: (v: MapView3) => void;
  /** V13 (idée A) : tes lignes et celles d'ici (l'ancien bouton aux deux ronds), à montrer ou cacher, ou à suivre */
  lines?: SheetLine[];
  rameCount?: Record<string, number>;
  onFollow?: (l: Line) => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const tick = () => haptic("select");
  const ramesOn = look.rames == null || look.rames.length > 0;
  const setShow = (k: keyof Show, on: boolean) => {
    const next = { ...look.show, [k]: on };
    if (k !== "velib" && !next.metro && !next.rer && !next.tram && !next.bus) return; // au moins un mode reste
    tick();
    onChange({ ...look, show: next });
  };
  const row = (icon: string, tint: string, label: string, sub: string | undefined, right: React.ReactNode, i: number, onPress?: () => void, testID?: string) => (
    <Pressable key={label} onPress={onPress} disabled={!onPress} testID={testID} style={[s.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
      <View style={[s.rowIcon, { backgroundColor: tint }]}>
        <Lucide name={icon as any} size={16} color="#FFFFFF" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowLabel}>{t(label)}</Text>
        {sub ? <Text style={s.rowSub}>{sub}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
  const modes = ROWS.filter((x) => x.k !== "velib" || velibHere);
  // tes lignes d'abord, puis les lignes lourdes d'ici (8 au plus) ; cacher une ligne cache son tracé et ses rames
  const hide = new Set(look.hide ?? []);
  const list = [...(lines ?? []).filter((x) => x.mine), ...(lines ?? []).filter((x) => !x.mine && (x.line.mode ?? "metro") !== "bus")].slice(0, 8);
  const withRames = (lines ?? []).filter((x) => RAMES_MODES.includes(x.line.mode ?? "metro")).map((x) => x.key);
  const toggleLine = (k: string) => {
    tick();
    const h = new Set(hide);
    const r = new Set(look.rames ?? withRames);
    if (h.has(k)) {
      h.delete(k);
      if (look.rames != null && withRames.includes(k)) r.add(k);
    } else {
      h.add(k);
      r.delete(k);
    }
    onChange({ ...look, hide: [...h], rames: look.rames == null && !h.size ? null : [...r] });
  };
  return (
    <Sheet visible={visible} title={t("Sur la carte")} onClose={onClose} testID="layers-sheet">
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
              <Text style={[s.typeName, { color: on ? colors.brandPrimary : colors.muted, fontFamily: on ? fonts.semibold : fonts.regular }]} numberOfLines={1}>
                {t(TYPE_NAME[ty])}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {!satHere && look.type !== "satellite" ? <Text style={s.note}>{t("Satellite : en France seulement.")}</Text> : null}

      {onView ? (
        <>
          <Text style={s.label}>{t("Vue")}</Text>
          <View style={[s.seg, { backgroundColor: colors.surfaceSecondary }]}>
            {([["flat", "À plat"], ["tilt", "En 3D"], ["deep", "Sous la ville"]] as [MapView3, string][]).map(([v, label]) => {
              const on = (view ?? "flat") === v;
              return (
                <Pressable key={v} testID={`layers-view-${v}`} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => (tick(), onView(v))} style={[s.segBtn, on && [s.segOn, { backgroundColor: colors.surface }]]}>
                  <Text style={[s.segText, { color: on ? colors.onSurface : colors.muted, fontFamily: on ? fonts.semibold : fonts.medium }]}>{t(label)}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      {list.length ? (
        <>
          <Text style={s.label}>{t("Tes lignes")}</Text>
          <View style={[s.group, { backgroundColor: colors.surface }]}>
            {list.map((x, i) => {
              const n = rameCount?.[x.key] ?? 0;
              return (
                <View key={x.key} style={[s.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }, hide.has(x.key) && { opacity: 0.6 }]} testID={`layers-line-${x.key}`}>
                  <LineBadge line={x.line} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowLabel} numberOfLines={1}>{x.label}</Text>
                    {n ? <Text style={s.rowSub}>{t(n > 1 ? `${n} rames ici` : "1 rame ici")}</Text> : null}
                  </View>
                  {onFollow ? (
                    <Pressable onPress={() => (tick(), onFollow(x.line))} hitSlop={8} testID={`layers-follow-${x.key}`}>
                      <Text style={[s.follow, { color: colors.brandPrimary }]}>{t("Suivre")}</Text>
                    </Pressable>
                  ) : null}
                  <Toggle value={!hide.has(x.key)} onChange={() => toggleLine(x.key)} testID={`layers-show-line-${x.key}`} />
                </View>
              );
            })}
          </View>
        </>
      ) : null}

      <Text style={s.label}>{t("Afficher")}</Text>
      <View style={s.chips}>
        {modes.map((x) => {
          const on = look.show[x.k];
          return (
            <Pressable key={x.k} testID={`layers-show-${x.k}`} accessibilityRole="switch" accessibilityState={{ checked: on }} onPress={() => setShow(x.k, !on)} style={[s.chip, { backgroundColor: on ? colors.onSurface : colors.surfaceSecondary }]}>
              <Text style={[s.chipText, { color: on ? colors.surface : colors.onSurface }]}>{t(x.label === "RER et trains" ? "RER" : x.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[s.group, { backgroundColor: colors.surface, marginTop: 14 }]}>
        {row("radio", "#FF2D55", "Rames en direct", ramesHere ? `${ramesHere} ${t("ici")}` : undefined, <Toggle value={ramesOn} onChange={(v) => (tick(), onChange({ ...look, rames: v ? null : [] }))} testID="layers-rames" />, 0)}
        {onDeep && !onView ? row("layers-2", "#8E8E93", "Sous la ville", t("les couloirs et les quais"), <Toggle value={!!deepOn} onChange={(v) => (tick(), onDeep(v))} testID="layers-deep" />, 1) : null}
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
      {onSettings ? (
        <View style={[s.group, { backgroundColor: colors.surface, marginTop: 14 }]}>
          {row("settings", "#8E8E93", "Réglages de la carte", undefined, <Lucide name="chevron-right" size={18} color={colors.muted} />, 0, onSettings, "layers-settings")}
        </View>
      ) : null}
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
  group: { marginHorizontal: 16, borderRadius: 14, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 6 },
  rowIcon: { width: 29, height: 29, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontFamily: fonts.regular, fontSize: 16.5, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
  follow: { fontFamily: fonts.semibold, fontSize: 14.5, marginRight: 6 },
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
