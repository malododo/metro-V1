// La feuille « Calques » de la carte (10.0) : le type de carte (Plans, Transports, Satellite, Sombre) en vignettes, ce
// qu'on montre (Métro, RER, Tram, Bus, Vélib') en pastilles qu'on allume ou éteint, et le niveau de détail (Simple,
// Normal, Tout). Les choix sont gardés dans le téléphone (useMapLook) et s'appliquent tout de suite, sans recharger la
// carte (src/map/mapHtml.ts compare le style). Satellite : les photos de l'IGN, en France seulement (sans clé).
import { onPrefs } from "@/src/prefsBus";
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { Sheet } from "@/src/components/Sheet";
import { Text } from "@/src/components/TText";
import { MenuRow, useGrouped } from "@/src/components/IosList";
import { LineBadge, Segmented, Toggle } from "@/src/components/ui";
import { MODE_LABEL, type Line, type TransitMode } from "@/src/api";
import { t } from "@/src/i18n";
import type { MapLook } from "@/src/map/bridge";
import { DEFAULT_SHOW, Detail, DETAILS, MAP_TYPES, MapType, Show } from "@/src/map/style";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";
import { storage } from "@/src/utils/storage";
import { haptic } from "@/src/a11y";

export const DEFAULT_LOOK: MapLook = { type: "plans", detail: "normal", show: DEFAULT_SHOW };
const KEY = "map_look";
const GREEN = ink.green;
const TYPE_NAME: Record<MapType, string> = { plans: "Plan", transport: "Transports", satellite: "Satellite", dark: "Sombre" };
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
    // V14 (point 6 bis, 14/12, Malo : « satellite ça sert à rien, c'est pas beau ») : Satellite est retiré ; un fond
    // Satellite gardé d'avant repasse en Plans
    type: MAP_TYPES.includes(o.type) && o.type !== "satellite" ? o.type : DEFAULT_LOOK.type,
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
onPrefs([KEY], () =>
  void storage.getItem(KEY, "").then((raw) => {
    if (!raw) return;
    lookNow = parseLook(raw);
    lookSubs.forEach((f) => f(lookNow!));
  }),
);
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
  { k: "metro", label: "Métro", icon: "train-front", tint: ink.blue },
  { k: "rer", label: "RER et trains", icon: "train-track", tint: ink.purple },
  { k: "tram", label: "Tram", icon: "tram-front", tint: ink.green },
  { k: "bus", label: "Bus", icon: "bus", tint: ink.orange },
  { k: "velib", label: "Vélib’", icon: "bike", tint: ink.teal },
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
  const { colors, scheme } = useTheme();
  const win = useWindowDimensions();
  const g = { card: useGrouped().card, chip: scheme === "dark" ? "rgba(118,118,128,0.32)" : "rgba(118,118,128,0.14)" };
  const tick = () => haptic("select");
  const ramesOn = look.rames == null || look.rames.length > 0;
  const setShow = (k: keyof Show, on: boolean) => {
    const next = { ...look.show, [k]: on };
    if (k !== "velib" && !next.metro && !next.rer && !next.tram && !next.bus) return; // au moins un mode reste
    tick();
    onChange({ ...look, show: next });
  };
  const modes = ROWS.filter((x) => x.k !== "velib" || velibHere);
  // V14 (Malo, 13/12 : « je préfère juste avoir mes lignes ») : seulement tes lignes (celles de Mes lieux et de ton
  // écran) ; avant, les lignes lourdes autour de la vue s'y ajoutaient sous le même titre. Une ligne d'ici déjà cachée
  // reste dans la liste (éteinte), sinon on ne pourrait plus la rallumer. Cacher une ligne cache son tracé et ses rames.
  const hide = new Set(look.hide ?? []);
  const list = (lines ?? []).filter((x) => x.mine).slice(0, 12);
  // (Malo, 13/12 : « pourquoi j'ai la ligne P, ce n'est pas dans mes lignes ? ») : une ligne d'ailleurs, cachée du temps
  // où la liste montrait aussi les lignes du coin, ne pourrait plus se rallumer : elle est rallumée à l'ouverture
  const mineKeys = (lines ?? []).filter((x) => x.mine).map((x) => x.key).join("|");
  useEffect(() => {
    if (!visible || !lines?.length || !hide.size) return;
    const mine = new Set(mineKeys.split("|"));
    const keep = [...hide].filter((k) => mine.has(k));
    if (keep.length !== hide.size) onChange({ ...look, hide: keep });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mineKeys]);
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
  // V13 (10/12, Malo : « ce n'est pas la maquette ») : exactement la maquette A1 — fond gris, cartes blanches, une croix
  // en haut ; trois vignettes (Plan, Transports, Sombre) ; la vue dans le sélecteur habituel de l'appli (en pilule) ;
  // tes lignes dans une carte blanche (nom, rames ici, Suivre, interrupteur vert) ; Afficher en pilules ; puis Rames en
  // direct et Réglages de la carte dans la même carte. Le détail et Satellite sont dans Réglages › Carte (Satellite
  // reste ici tant qu'il est choisi).
  // V14 (point 6 bis, maquette gardée le 14/12) : la feuille garde ce qu'on regarde maintenant — 3 fonds (Satellite
  // retiré), la vue, tes lignes, Afficher, Rames en direct et le Détail ; plus de « Réglages de la carte » en bas
  const types = MAP_TYPES.filter((ty) => ty !== "satellite");
  const thumbW = Math.floor((win.width - 32 - (types.length - 1) * 10) / types.length);
  const name = (l: Line) => ((l.mode ?? "metro") === "metro" ? `${t("Ligne")} ${l.code}` : `${t(MODE_LABEL[(l.mode ?? "metro") as TransitMode])} ${l.code}`);
  const close = (
    <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t("Fermer")} testID="layers-close" style={[s.x, { backgroundColor: g.chip }]}>
      <Lucide name="x" size={17} color={colors.muted} />
    </Pressable>
  );
  return (
    <Sheet visible={visible} title={t("Sur la carte")} onClose={onClose} grouped right={close} testID="layers-sheet">
      <View style={s.types}>
        {types.map((ty) => {
          const on = look.type === ty;
          const off = false; // (Satellite, le seul fond qui pouvait manquer ici, est retiré)
          return (
            <Pressable
              key={ty}
              testID={`layers-type-${ty}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on, disabled: off }}
              disabled={off}
              onPress={() => (tick(), onChange({ ...look, type: ty }))}
              style={[{ width: thumbW, alignItems: "center", gap: 6 }, off && { opacity: 0.4 }]}
            >
              <View style={[s.thumbRing, { borderColor: on ? colors.brandPrimary : "transparent" }]}>
                <Thumb type={ty} w={thumbW - 9} />
              </View>
              <Text style={[s.typeName, { color: on ? colors.brandPrimary : colors.onSurface, fontFamily: on ? fonts.semibold : fonts.regular }]} numberOfLines={1}>
                {t(TYPE_NAME[ty])}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {onView ? (
        <>
          <Text style={s.label}>{t("Vue")}</Text>
          <View style={{ marginHorizontal: 16 }}>
            <Segmented
              options={[{ value: "flat", label: "À plat" }, { value: "tilt", label: "En 3D" }, { value: "deep", label: "Sous la ville" }] as { value: MapView3; label: string }[]}
              value={view ?? "flat"}
              onChange={(v) => (tick(), onView(v))}
              testID="layers-view"
            />
          </View>
        </>
      ) : null}

      {list.length ? (
        <>
          <Text style={s.label}>{t("Tes lignes")}</Text>
          <View style={[s.group, { backgroundColor: g.card }]}>
            {list.map((x, i) => {
              const n = rameCount?.[x.key] ?? 0;
              const sub = n ? t(n > 1 ? `${n} rames ici` : "1 rame ici") : x.mine ? x.label : undefined;
              return (
                <View key={x.key} style={[s.row, i > 0 && s.sep, { borderTopColor: colors.divider }, hide.has(x.key) && { opacity: 0.6 }]} testID={`layers-line-${x.key}`}>
                  <LineBadge line={x.line} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowLabel} numberOfLines={1}>{name(x.line)}</Text>
                    {sub ? <Text style={s.rowSub} numberOfLines={1}>{sub}</Text> : null}
                  </View>
                  {onFollow ? (
                    <Pressable onPress={() => (tick(), onFollow(x.line))} hitSlop={8} testID={`layers-follow-${x.key}`}>
                      <Text style={[s.follow, { color: colors.brandPrimary }]}>{t("Suivre")}</Text>
                    </Pressable>
                  ) : null}
                  <Toggle label={`${t("Ligne")} ${x.line.code}`} value={!hide.has(x.key)} onChange={() => toggleLine(x.key)} tint={GREEN} testID={`layers-show-line-${x.key}`} />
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
            <Pressable key={x.k} testID={`layers-show-${x.k}`} accessibilityRole="switch" accessibilityState={{ checked: on }} onPress={() => setShow(x.k, !on)} style={[s.chip, { backgroundColor: on ? colors.onSurface : g.chip }]}>
              <Text style={[s.chipText, { color: on ? colors.surface : colors.onSurface }]}>{t(x.label === "RER et trains" ? "RER" : x.label)}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[s.group, { backgroundColor: g.card, marginTop: 18 }]}>
        <View style={s.row}>
          <Text style={[s.rowLabel, { flex: 1 }]}>{t("Rames en direct")}</Text>
          <Toggle label="Rames en direct" value={ramesOn} onChange={(v) => (tick(), onChange({ ...look, rames: v ? null : [] }))} tint={GREEN} testID="layers-rames" />
        </View>
        {onDeep && !onView ? (
          <View style={[s.row, s.sep, { borderTopColor: colors.divider }]}>
            <Text style={[s.rowLabel, { flex: 1 }]}>{t("Sous la ville")}</Text>
            <Toggle label="Sous la ville" value={!!deepOn} onChange={(v) => (tick(), onDeep(v))} tint={GREEN} testID="layers-deep" />
          </View>
        ) : null}
        <View style={[s.sep, { borderTopColor: colors.divider }]}>
          <MenuRow<Detail>
            label="Détail"
            value={look.detail}
            options={[
              { value: "simple", label: t("Simple") },
              { value: "normal", label: t("Normal") },
              { value: "all", label: t("Tout") },
            ]}
            onChange={(v) => (tick(), onChange({ ...look, detail: v }))}
            testID="layers-detail"
          />
        </View>
      </View>
    </Sheet>
  );
}

// ------------------------------------------------------------------ les vignettes, dessinées (aucune image à charger)
function Thumb({ type, w }: { type: MapType; w: number }) {
  const h = Math.round(w * 0.62);
  const box = { width: w, height: h, borderRadius: radii.chip, overflow: "hidden" as const };
  // un bout de plan : des rues, un parc, une grande avenue, et la ligne qui traverse avec sa station
  const pal =
    type === "plans"
      ? { bg: "#F3EDE1", street: ink.white, big: "#F6D58A", park: "#CFE5BD", water: "#B7D7F0", line: "#007852", edge: ink.white }
      : type === "transport"
        ? { bg: "#EEEEEC", street: ink.white, big: "#E2E2DF", park: "#E4E8E1", water: "#D9DEE3", line: "#5B5B5B", edge: ink.white }
        : { bg: "#24262B", street: "#33363C", big: "#40434A", park: "#283229", water: "#1C2C3D", line: "#5FC9A2", edge: "#24262B" };
  if (type === "satellite")
    return (
      <View style={[box, { backgroundColor: "#4E5D3C" }]}>
        <View style={{ position: "absolute", left: w * 0.4, top: 0, width: w * 0.7, height: h * 0.55, backgroundColor: "#6B6A5A" }} />
        <View style={{ position: "absolute", left: -6, right: -6, top: h * 0.66, height: h * 0.2, backgroundColor: "#2F4A57", transform: [{ rotate: "-6deg" }] }} />
        <View style={{ position: "absolute", left: w * 0.55, top: -10, width: 6, height: h + 20, borderRadius: radii.round, backgroundColor: "#5FC9A2", transform: [{ rotate: "10deg" }] }} />
      </View>
    );
  return (
    <View style={[box, { backgroundColor: pal.bg }]}>
      <View style={{ position: "absolute", left: w * 0.06, top: h * 0.1, width: w * 0.28, height: h * 0.3, borderRadius: 4, backgroundColor: pal.park }} />
      <View style={{ position: "absolute", left: -10, right: -10, top: h * 0.74, height: h * 0.16, backgroundColor: pal.water, transform: [{ rotate: "-7deg" }] }} />
      {[0.22, 0.52].map((y) => (
        <View key={y} style={{ position: "absolute", left: -10, width: w + 20, top: h * y, height: 3, backgroundColor: pal.street, transform: [{ rotate: "-4deg" }] }} />
      ))}
      {[0.2, 0.78].map((x) => (
        <View key={x} style={{ position: "absolute", top: -10, height: h + 20, left: w * x, width: 3, backgroundColor: pal.street, transform: [{ rotate: "12deg" }] }} />
      ))}
      <View style={{ position: "absolute", left: -10, width: w + 20, top: h * 0.38, height: 5, backgroundColor: pal.big, transform: [{ rotate: "9deg" }] }} />
      <View style={{ position: "absolute", left: w * 0.52, top: -12, width: 8, height: h + 24, borderRadius: radii.round, backgroundColor: pal.line, borderWidth: 1.5, borderColor: pal.edge, transform: [{ rotate: "16deg" }] }} />
      <View style={{ position: "absolute", left: w * 0.52 - 3, top: h * 0.12, width: 13, height: 13, borderRadius: radii.round, backgroundColor: ink.white, borderWidth: 2.5, borderColor: pal.line }} />
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  types: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 6 },
  group: { marginHorizontal: 16, borderRadius: radii.tile, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, paddingHorizontal: 16, paddingVertical: 7 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth },
  rowIcon: { width: 29, height: 29, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  rowLabel: { fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  rowSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted, marginTop: 1 },
  follow: { fontFamily: fonts.medium, fontSize: fs.body, marginRight: 8 },
  thumbRing: { borderWidth: 2.5, borderRadius: radii.tile, padding: 2 },
  typeName: { fontSize: fs.text },
  label: { fontFamily: fonts.semibold, fontSize: fs.text, color: c.onSurface, opacity: 0.8, paddingHorizontal: 20, marginTop: 22, marginBottom: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 16 },
  chip: { height: 38, paddingHorizontal: 16, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  chipText: { fontFamily: fonts.semibold, fontSize: fs.body },
  x: { width: 30, height: 30, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
}));
