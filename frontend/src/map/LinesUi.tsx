// V11 suite n°2, point 6 (maquette « 8-carte-cote ») : la carte sans bande en bas. Tout est dans la barre du haut et la
// colonne de droite (Calques, Lignes, 3D, Position), qui reste la même :
//   - Calques : une bulle — les modes (Métro, RER, Tram, Bus), Rames en direct, Vélib’, Sous la ville, le type de carte
//     et le détail ;
//   - Lignes : une bulle — une pastille par ligne d'ici ; un toucher la cache ou la montre (tracé et rames), un appui
//     long la suit ; « Toutes » et « Mes lignes » ;
//   - une ligne suivie : la barre du haut devient la ligne (trafic, prochaine rame, l'autre sens) ; on la touche pour les
//     prochaines rames.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Alert, Line, MODE_LABEL, TransitMode } from "@/src/api";
import { haptic } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale, Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import type { MapLook } from "@/src/map/bridge";
import type { Detail, MapType } from "@/src/map/style";
import type { Rame } from "@/src/map/rames";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export const lineKey = (mode: string | undefined, code: string | undefined) => `${mode ?? "metro"}:${(code ?? "").toUpperCase()}`;
const RAMES_MODES = ["metro", "rer", "train", "tram"];
export type MapLine = { key: string; line: Line; label: string; mine: boolean };

type ModeK = "metro" | "rer" | "tram" | "bus";
const MODES: { k: ModeK; label: string }[] = [
  { k: "metro", label: "Métro" },
  { k: "rer", label: "RER" },
  { k: "tram", label: "Tram" },
  { k: "bus", label: "Bus" },
];
const TYPES: { k: MapType; label: string }[] = [
  { k: "plans", label: "Plan" },
  { k: "transport", label: "Transports" },
  { k: "satellite", label: "Satellite" },
  { k: "dark", label: "Sombre" },
];
const DETAIL: { k: Detail; label: string }[] = [
  { k: "simple", label: "Simple" },
  { k: "normal", label: "Normal" },
  { k: "all", label: "Tout" },
];

/** Une petite bulle à côté de la colonne de droite. */
function Pop({ top, right, children, testID }: { top: number; right: number; children: React.ReactNode; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.pop, { top, right, backgroundColor: colors.surface }]} testID={testID}>
      {children}
    </View>
  );
}

function Seg<T extends string>({ items, value, onPick, off, testID }: { items: { k: T; label: string }[]; value: T; onPick: (k: T) => void; off?: (k: T) => boolean; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.seg, { backgroundColor: colors.surfaceSecondary }]}>
      {items.map((x) => {
        const on = x.k === value;
        const no = !!off?.(x.k);
        return (
          <Pressable key={x.k} testID={`${testID}-${x.k}`} disabled={no} onPress={() => (haptic("select"), onPick(x.k))} style={[s.segBtn, on && [s.segOn, { backgroundColor: colors.surface }], no && { opacity: 0.35 }]}>
            <Text style={[s.segText, { color: on ? colors.onSurface : colors.muted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t(x.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SwitchRow({ label, sub, value, onChange, testID }: { label: string; sub?: string; value: boolean; onChange: (v: boolean) => void; testID: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.swRow, { borderTopColor: colors.divider }]}>
      <View style={{ flex: 1 }}>
        <Text style={s.swLabel}>{t(label)}</Text>
        {sub ? <Text style={s.swSub}>{sub}</Text> : null}
      </View>
      <Toggle value={value} onChange={(v) => (haptic("select"), onChange(v))} testID={testID} />
    </View>
  );
}

/** Calques : les modes, les rames, Vélib’, Sous la ville, le type de carte et le détail. */
export function LayersPop({ look, onLook, ramesHere, velibHere, velibOn, onVelib, deepOn, onDeep, satHere, top, right }: {
  look: MapLook;
  onLook: (l: MapLook) => void;
  ramesHere: number;
  velibHere: boolean;
  velibOn: boolean;
  onVelib: () => void;
  deepOn: boolean;
  onDeep: (on: boolean) => void;
  satHere: boolean;
  top: number;
  right: number;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const sh = look.show;
  const toggleMode = (k: ModeK) => {
    const next = { ...sh, [k]: !sh[k] };
    if (!next.metro && !next.rer && !next.tram && !next.bus) return; // au moins un mode reste
    haptic("select");
    onLook({ ...look, show: next });
  };
  const ramesOn = look.rames == null || look.rames.length > 0;
  return (
    <Pop top={top} right={right} testID="map-layers-pop">
      <Text style={s.popTitle}>{t("Calques")}</Text>
      <View style={s.modeRow}>
        {MODES.map(({ k, label }) => (
          <Pressable key={k} onPress={() => toggleMode(k)} style={[s.modeChip, { backgroundColor: sh[k] ? "#1C1C1E" : colors.surfaceSecondary }]} testID={`map-mode-${k}`} accessibilityRole="switch" accessibilityState={{ checked: sh[k] }}>
            <Text style={[s.modeText, { color: sh[k] ? "#FFFFFF" : colors.onSurface }]}>{t(label)}</Text>
          </Pressable>
        ))}
      </View>
      <SwitchRow label="Rames en direct" sub={ramesHere ? `${ramesHere} ${t("ici")}` : undefined} value={ramesOn} onChange={(v) => onLook({ ...look, rames: v ? null : [] })} testID="map-layers-rames" />
      {velibHere ? <SwitchRow label="Vélib’" value={velibOn} onChange={onVelib} testID="map-layers-velib" /> : null}
      <SwitchRow label="Sous la ville" sub={t("les couloirs et les quais")} value={deepOn} onChange={onDeep} testID="map-layers-deep" />
      <View style={{ marginTop: 8 }}>
        <Seg items={TYPES} value={look.type} onPick={(k) => onLook({ ...look, type: k })} off={(k) => k === "satellite" && !satHere} testID="layers-type" />
      </View>
      <View style={{ marginTop: 6 }}>
        <Seg items={DETAIL} value={look.detail} onPick={(k) => onLook({ ...look, detail: k })} testID="layers-detail" />
      </View>
    </Pop>
  );
}

/** Lignes : une pastille par ligne d'ici ; toucher = cacher ou montrer, appui long = suivre. */
export function LinesPop({ lines, look, onLook, alerts, onFollow, top, right }: { lines: MapLine[]; look: MapLook; onLook: (l: MapLook) => void; alerts: Alert[]; onFollow: (l: Line) => void; top: number; right: number }) {
  const s = useStyles();
  const hide = new Set(look.hide ?? []);
  const bad = alerts.filter((a) => !a.upcoming && (a.line_codes ?? []).some((c) => lines.some((x) => x.mine && (x.line.code ?? "").toUpperCase() === c.toUpperCase())));
  const withRames = lines.filter((x) => RAMES_MODES.includes(x.line.mode ?? "metro")).map((x) => x.key);
  // cacher une ligne cache son tracé et ses rames ; la montrer remet les deux
  const toggle = (k: string) => {
    haptic("select");
    const h = new Set(hide);
    const r = new Set(look.rames ?? withRames);
    if (h.has(k)) {
      h.delete(k);
      if (look.rames != null && withRames.includes(k)) r.add(k);
    } else {
      h.add(k);
      r.delete(k);
    }
    onLook({ ...look, hide: [...h], rames: look.rames == null && !h.size ? null : [...r] });
  };
  const mine = lines.filter((x) => x.mine).map((x) => x.key);
  // V11 suite n°2 (ergonomie) : toutes les lignes lourdes, et seulement les 12 bus les plus proches (les bus de nuit
  // noyaient la bulle) ; vos lignes restent toujours là
  const buses = lines.filter((x) => (x.line.mode ?? "metro") === "bus" && !x.mine);
  const shown = [...lines.filter((x) => (x.line.mode ?? "metro") !== "bus" || x.mine), ...buses.slice(0, 12)];
  const more = buses.length - Math.min(12, buses.length);
  return (
    <Pop top={top} right={right} testID="map-lines">
      <Text style={s.popTitle}>{t("Lignes ici")}</Text>
      {t("Toucher : cacher ou montrer · appui long : suivre").split(/\s*·\s*/).map((x, i) => (
        <Text key={i} style={[s.popHint, i > 0 && { marginTop: 0 }]} numberOfLines={1}>{x.charAt(0).toUpperCase() + x.slice(1)}</Text>
      ))}
      <View style={s.okRow}>
        <View style={[s.dot, { backgroundColor: bad.length ? "#FF9500" : "#34C759" }]} />
        <Text style={[s.okText, bad.length ? { color: "#C25E00" } : null]} numberOfLines={1}>{bad.length ? bad[0].tiny || bad[0].title : t("Trafic normal sur vos lignes")}</Text>
      </View>
      {lines.length ? (
        <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={s.badgeGrid}>
          {shown.map((x) => (
            <Pressable
              key={x.key}
              onPress={() => toggle(x.key)}
              onLongPress={() => (haptic("medium"), onFollow(x.line))}
              delayLongPress={380}
              style={[s.badgeCell, hide.has(x.key) && { opacity: 0.28 }]}
              testID={`map-line-${x.key}`}
              accessibilityRole="switch"
              accessibilityState={{ checked: !hide.has(x.key) }}
              accessibilityLabel={x.label}
            >
              <LineBadge line={x.line} />
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <Text style={s.popHint}>{t("Aucune ligne ici. Déplacez la carte ou zoomez.")}</Text>
      )}
      {more > 0 ? <Text style={[s.popHint, { marginTop: 0, marginBottom: 6 }]}>{`+ ${more} ${t(more > 1 ? "autres bus" : "autre bus")}`}</Text> : null}
      <View style={s.chipRow}>
        <PressableScale onPress={() => (haptic("select"), onLook({ ...look, hide: [], rames: null }))} scaleTo={0.96} style={[s.chip, { backgroundColor: "#F2F2F7" }]} testID="map-lines-all">
          <Text style={s.chipText}>{t("Toutes")}</Text>
        </PressableScale>
        <PressableScale
          onPress={() => (haptic("select"), onLook({ ...look, hide: lines.filter((x) => !x.mine).map((x) => x.key), rames: mine }))}
          scaleTo={0.96}
          style={[s.chip, { backgroundColor: "#F2F2F7" }, !mine.length && { opacity: 0.4 }]}
          disabled={!mine.length}
          testID="map-lines-mine"
        >
          <Text style={s.chipText}>{t("Mes lignes")}</Text>
        </PressableScale>
      </View>
    </Pop>
  );
}

/** Une ligne suivie : la barre du haut dit la ligne, le sens, le trafic et la prochaine rame ; on la touche pour les
 * prochaines rames ; « sens » passe à l'autre sens. */
export function FollowBar({ line, rames, alerts, center, onClose, top }: { line: Line; rames: Rame[]; alerts: Alert[]; center: { lat: number; lon: number }; onClose: () => void; top: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const key = lineKey(line.mode, line.code);
  const mine = rames.filter((r) => lineKey(r.mode, r.code) === key);
  // les deux sens : on sépare les rames selon qu'elles vont dans un sens ou dans l'autre le long de l'axe de la ligne
  const sides = useMemo(() => {
    const mv = mine.map((r) => {
      const a = r.prev ?? r.next;
      const b = r.prev ? r.next : r.after ?? r.next;
      return { r, dx: b.lon - a.lon, dy: b.lat - a.lat };
    });
    let ax = 0;
    let ay = 0;
    for (const m of mv) {
      const sgn = m.dx * ax + m.dy * ay < 0 ? -1 : 1;
      ax += sgn * m.dx;
      ay += sgn * m.dy;
    }
    const A: Rame[] = [];
    const B: Rame[] = [];
    for (const m of mv) (m.dx * ax + m.dy * ay >= 0 ? A : B).push(m.r);
    const label = (rs: Rame[]) => {
      const n: Record<string, number> = {};
      rs.forEach((r) => (n[r.dest] = (n[r.dest] ?? 0) + 1));
      return Object.entries(n)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([d]) => d)
        .join(", ");
    };
    return [A, B].filter((x) => x.length).map((rs) => ({ rs, label: label(rs) }));
  }, [mine.map((r) => r.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const [side, setSide] = useState(0);
  const [open, setOpen] = useState(false);
  const cur = sides[Math.min(side, Math.max(0, sides.length - 1))];
  const now = Date.now() / 1000;
  const d2 = (p: { lat: number; lon: number }) => (p.lat - center.lat) ** 2 + ((p.lon - center.lon) * Math.cos((center.lat * Math.PI) / 180)) ** 2;
  const next = (cur?.rs ?? [])
    .map((r) => ({ r, stop: r.next, min: Math.max(0, Math.round((r.next.at - now) / 60)) }))
    .sort((a, b) => d2(a.stop) - d2(b.stop))
    .slice(0, 4)
    .sort((a, b) => a.min - b.min);
  const al = alerts.filter((a) => !a.upcoming && (a.line_codes ?? []).some((c) => c.toUpperCase() === (line.code ?? "").toUpperCase())).sort((a, b) => (b.level ?? 1) - (a.level ?? 1))[0];
  const word = line.mode === "rer" || line.mode === "train" ? "Train à" : "Rame à";
  const name = `${t(MODE_LABEL[(line.mode ?? "metro") as TransitMode])} ${line.code}`;
  const first = next[0];
  return (
    <View style={[s.followWrap, { top }]} pointerEvents="box-none" testID="map-follow">
      <Pressable onPress={() => (haptic("select"), setOpen(!open))} style={[s.followBar, { backgroundColor: colors.surface }]} testID="map-follow-bar">
        <Pressable onPress={onClose} hitSlop={10} testID="map-follow-close" accessibilityLabel={t("Fermer")} style={s.followBack}>
          <Lucide name="chevron-left" size={22} color={colors.onSurface} />
        </Pressable>
        <LineBadge line={line} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.followTitle} numberOfLines={1}>{cur ? `${name} → ${cur.label}` : name}</Text>
          <Text style={[s.followSub, { color: al ? "#C25E00" : "#248A3D" }]} numberOfLines={1}>
            {`● ${al ? al.tiny || al.title : t("Trafic normal")}${first ? ` · ${first.min < 1 ? t("à quai") : `${t("dans")} ${first.min} min`}` : ""}`}
          </Text>
        </View>
        {sides.length > 1 ? (
          <Pressable onPress={() => (haptic("select"), setSide(side ? 0 : 1))} hitSlop={6} style={[s.sens, { backgroundColor: colors.surfaceSecondary }]} testID="map-follow-dir">
            <Text style={s.sensText}>{`⇄ ${t("sens")}`}</Text>
          </Pressable>
        ) : null}
      </Pressable>
      {open ? (
        <View style={[s.followList, { backgroundColor: colors.surface }]} testID="map-follow-list">
          {next.length ? (
            next.map((x) => (
              <View key={x.r.id} style={s.nextRow}>
                <View style={[s.dot, { backgroundColor: line.color || x.r.color }]} />
                <Text style={s.nextName} numberOfLines={1}>{`${t(word)} ${x.stop.name}`}</Text>
                <Text style={s.nextMin}>{x.min < 1 ? t("à quai") : `${t("dans")} ${x.min} min`}</Text>
              </View>
            ))
          ) : (
            <Text style={s.popHint}>{t("Pas de rame en direct sur cette ligne par ici pour l’instant.")}</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  pop: { position: "absolute", width: 272, borderRadius: 20, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, elevation: 12, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  popTitle: { fontFamily: fonts.bold, fontSize: 17, color: c.onSurface },
  popHint: { marginTop: 3, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16, color: c.muted },
  modeRow: { flexDirection: "row", gap: 5, marginTop: 10, marginBottom: 8 },
  modeChip: { height: 30, paddingHorizontal: 10, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  modeText: { fontFamily: fonts.semibold, fontSize: 13.5 },
  swRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7, borderTopWidth: 0.5 },
  swLabel: { fontFamily: fonts.regular, fontSize: 15, color: c.onSurface },
  swSub: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  seg: { flexDirection: "row", borderRadius: 10, padding: 3 },
  segBtn: { flexGrow: 1, flexShrink: 1, flexBasis: "auto", borderRadius: 8, paddingVertical: 6, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  segOn: { shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontFamily: fonts.semibold, fontSize: 12.5 },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 10, paddingVertical: 10 },
  badgeCell: { width: "25%", alignItems: "center" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip: { height: 32, paddingHorizontal: 12, borderRadius: 16, flexDirection: "row", alignItems: "center", gap: 6 },
  chipText: { fontFamily: fonts.semibold, fontSize: 13.5, color: "#1C1C1E" },
  okRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  okText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, color: "#248A3D" },
  followWrap: { position: "absolute", left: 12, right: 12 },
  followBar: { minHeight: 56, borderRadius: 28, flexDirection: "row", alignItems: "center", gap: 9, paddingLeft: 8, paddingRight: 10, elevation: 8, shadowColor: "#000", shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  followBack: { width: 30, height: 40, alignItems: "center", justifyContent: "center" },
  followTitle: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface },
  followSub: { fontFamily: fonts.regular, fontSize: 12.5 },
  sens: { height: 30, paddingHorizontal: 10, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  sensText: { fontFamily: fonts.semibold, fontSize: 13, color: c.onSurface },
  followList: { marginTop: 8, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, elevation: 8, shadowColor: "#000", shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 38 },
  nextName: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: c.onSurface },
  nextMin: { fontFamily: fonts.bold, fontSize: 15, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
