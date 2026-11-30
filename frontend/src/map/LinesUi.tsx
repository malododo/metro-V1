// V11 suite, point 4 (maquette « 7-carte ») : une nouvelle façon de choisir ses lignes sur la carte.
//   - sous la barre du haut, les filtres par mode : Tout, Métro, RER, Tram, Bus ;
//   - au repos, en bas, « Autour » (à la place de « Touchez une station ») : les rames en direct, les lignes autour (on en
//     touche une pour la suivre), puis Lignes, Vélib’ et Sous la ville ;
//   - « Lignes sur la carte » : ligne par ligne, deux interrupteurs — son tracé, et ses rames en direct ;
//   - une ligne suivie : son trafic, ses deux sens, les prochaines rames.
import Lucide from "@react-native-vector-icons/lucide";
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { Alert, Line, MODE_LABEL, TransitMode } from "@/src/api";
import { haptic } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { LineBadge, PressableScale, Segmented, Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import type { MapLook } from "@/src/map/bridge";
import type { Rame } from "@/src/map/rames";
import { fonts, makeStyles, useTheme } from "@/src/theme";

export const lineKey = (mode: string | undefined, code: string | undefined) => `${mode ?? "metro"}:${(code ?? "").toUpperCase()}`;
const RAMES_MODES = ["metro", "rer", "train", "tram"];
export type MapLine = { key: string; line: Line; label: string; mine: boolean };

/** Les filtres par mode, sous la barre du haut. « Tout » : tout ; un mode : seulement lui. */
type ModeK = "metro" | "rer" | "tram" | "bus";
export function ModeChips({ look, onLook, top, right }: { look: MapLook; onLook: (l: MapLook) => void; top: number; right: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const sh = look.show;
  const all = sh.metro && sh.rer && sh.tram && sh.bus;
  const one = (["metro", "rer", "tram", "bus"] as ModeK[]).filter((k) => sh[k]);
  const cur: "all" | ModeK | null = all ? "all" : one.length === 1 ? one[0] : null;
  const pick = (k: "all" | ModeK) => {
    haptic("select");
    const show = k === "all" ? { ...sh, metro: true, rer: true, tram: true, bus: true } : { ...sh, metro: k === "metro", rer: k === "rer", tram: k === "tram", bus: k === "bus" };
    onLook({ ...look, show });
  };
  const chip = (k: "all" | ModeK, label: string) => {
    const on = cur === k;
    return (
      <Pressable key={k} onPress={() => pick(k)} style={[s.modeChip, { backgroundColor: on ? "#1C1C1E" : colors.surface }]} testID={`map-mode-${k}`} accessibilityRole="button" accessibilityState={{ selected: on }}>
        <Text style={[s.modeText, { color: on ? "#FFFFFF" : colors.onSurface }]}>{t(label)}</Text>
      </Pressable>
    );
  };
  return (
    <View style={[s.modes, { top, right }]} pointerEvents="box-none" testID="map-modes">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 5, paddingRight: 4 }} keyboardShouldPersistTaps="handled">
        {chip("all", "Tout")}
        {chip("metro", "Métro")}
        {chip("rer", "RER")}
        {chip("tram", "Tram")}
        {chip("bus", "Bus")}
      </ScrollView>
    </View>
  );
}

/** Au repos, en bas : « Autour ». */
export function AroundPanel({
  lines,
  ramesLive,
  onLine,
  onLines,
  velibHere,
  velibOn,
  onVelib,
  onDeep,
  bottom,
}: {
  lines: Line[];
  ramesLive: number;
  onLine: (l: Line) => void;
  onLines: () => void;
  velibHere: boolean;
  velibOn: boolean;
  onVelib: () => void;
  onDeep: () => void;
  bottom: number;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.sheet, { backgroundColor: colors.surface, paddingBottom: bottom }]} testID="map-around">
      <View style={[s.grab, { backgroundColor: colors.divider }]} />
      <View style={s.hd}>
        <Text style={s.title}>{t("Autour")}</Text>
        {ramesLive ? (
          <View style={s.livePill} testID="map-around-live">
            <Text style={s.liveText}>{`${ramesLive} ${t(ramesLive > 1 ? "rames en direct" : "rame en direct")}`}</Text>
          </View>
        ) : null}
      </View>
      {lines.length ? (
        <View style={s.aroundRow}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: "center" }} style={{ flexGrow: 0, maxWidth: "58%" }}>
            {lines.slice(0, 8).map((l) => (
              <Pressable key={l.id} onPress={() => (haptic("select"), onLine(l))} hitSlop={4} testID={`map-around-${l.code}`} accessibilityLabel={`${t(MODE_LABEL[(l.mode ?? "metro") as TransitMode])} ${l.code}`}>
                <LineBadge line={l} />
              </Pressable>
            ))}
          </ScrollView>
          <Text style={s.aroundHint} numberOfLines={2}>{t("Touchez une ligne pour la suivre")}</Text>
        </View>
      ) : (
        <Text style={[s.aroundHint, { marginTop: 6 }]}>{t("Touchez une station")}</Text>
      )}
      <View style={s.chipRow}>
        <PressableScale onPress={() => (haptic("select"), onLines())} scaleTo={0.96} style={[s.chip, { backgroundColor: colors.surfaceSecondary }]} testID="map-around-lines">
          <Lucide name="layers" size={15} color={colors.onSurface} />
          <Text style={s.chipText}>{t("Lignes")}</Text>
        </PressableScale>
        {velibHere ? (
          <PressableScale onPress={() => (haptic("select"), onVelib())} scaleTo={0.96} style={[s.chip, { backgroundColor: velibOn ? "#34C759" : colors.surfaceSecondary }]} testID="map-around-velib">
            <Lucide name="bike" size={15} color={velibOn ? "#FFFFFF" : colors.onSurface} />
            <Text style={[s.chipText, velibOn && { color: "#FFFFFF" }]}>{t("Vélib’")}</Text>
          </PressableScale>
        ) : null}
        <PressableScale onPress={() => (haptic("select"), onDeep())} scaleTo={0.96} style={[s.chip, { backgroundColor: colors.surfaceSecondary }]} testID="map-around-deep">
          <Lucide name="layers-2" size={15} color={colors.onSurface} />
          <Text style={s.chipText}>{t("Sous la ville")}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

/** « Lignes sur la carte » : vos lignes, puis celles autour ; pour chacune, son tracé et ses rames. */
type Tab = "mine" | "metro" | "rer" | "tram" | "bus";
export function LinesPanel({ lines, look, onLook, alerts, onClose, bottom }: { lines: MapLine[]; look: MapLook; onLook: (l: MapLook) => void; alerts: Alert[]; onClose: () => void; bottom: number }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>("mine");
  const hide = new Set(look.hide ?? []);
  const rames = look.rames == null ? null : new Set(look.rames);
  const list = tab === "mine" ? lines : lines.filter((x) => (x.line.mode === "train" ? "rer" : x.line.mode ?? "metro") === tab);
  const bad = alerts.filter((a) => !a.upcoming && (a.line_codes ?? []).some((c) => lines.some((x) => x.mine && (x.line.code ?? "").toUpperCase() === c.toUpperCase())));
  const setTrace = (k: string, on: boolean) => {
    const h = new Set(hide);
    if (on) h.delete(k);
    else h.add(k);
    onLook({ ...look, hide: [...h] });
  };
  const setRames = (k: string, on: boolean) => {
    // la première fois : on part de « toutes les lignes autour » (ce qu'on voyait), puis on retire ou ajoute celle-ci
    const cur = new Set(rames ?? lines.filter((x) => RAMES_MODES.includes(x.line.mode ?? "metro")).map((x) => x.key));
    if (on) cur.add(k);
    else cur.delete(k);
    onLook({ ...look, rames: [...cur] });
  };
  const mine = lines.filter((x) => x.mine).map((x) => x.key);
  return (
    <View style={[s.sheet, s.tall, { backgroundColor: colors.surface, paddingBottom: bottom }]} testID="map-lines">
      <View style={[s.grab, { backgroundColor: colors.divider }]} />
      <View style={s.hd}>
        <Text style={[s.title, { flex: 1 }]}>{t("Lignes sur la carte")}</Text>
        <Pressable onPress={onClose} hitSlop={10} testID="map-lines-ok">
          <Text style={[s.ok, { color: colors.brandPrimary }]}>{t("OK")}</Text>
        </Pressable>
      </View>
      <View style={s.okRow}>
        <View style={[s.dot, { backgroundColor: bad.length ? "#FF9500" : "#34C759" }]} />
        <Text style={[s.okText, bad.length ? { color: "#C25E00" } : null]} numberOfLines={1}>
          {bad.length ? bad[0].tiny || bad[0].title : t("Trafic normal sur vos lignes")}
        </Text>
      </View>
      <View style={{ marginTop: 10 }}>
        <Segmented
          testID="map-lines-tab"
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          options={[
            { value: "mine", label: t("Mes lignes") },
            { value: "metro", label: t("Métro") },
            { value: "rer", label: t("RER") },
            { value: "tram", label: t("Tram") },
            { value: "bus", label: t("Bus") },
          ]}
        />
      </View>
      <Text style={s.section}>{t(tab === "mine" ? "Vos lignes, puis celles autour" : "Autour")}</Text>
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 6 }}>
        {list.length ? null : <Text style={s.aroundHint}>{t("Aucune ligne ici. Déplacez la carte ou zoomez.")}</Text>}
        {list.map((x, i) => {
          const canRames = RAMES_MODES.includes(x.line.mode ?? "metro");
          const rOn = canRames && (rames ? rames.has(x.key) : true);
          return (
            <View key={x.key} style={[s.lineRow, i > 0 && { borderTopWidth: 0.5, borderTopColor: colors.divider }]} testID={`map-line-${x.key}`}>
              <LineBadge line={x.line} />
              <Text style={s.lineLabel} numberOfLines={2}>{x.label}</Text>
              <View style={s.tog}>
                <Toggle value={!hide.has(x.key)} onChange={(v) => (haptic("select"), setTrace(x.key, v))} testID={`map-line-trace-${x.key}`} />
                <Text style={s.togCap}>{t("tracé")}</Text>
              </View>
              <View style={[s.tog, !canRames && { opacity: 0.35 }]} pointerEvents={canRames ? "auto" : "none"}>
                <Toggle value={rOn} onChange={(v) => (haptic("select"), setRames(x.key, v))} testID={`map-line-rames-${x.key}`} />
                <Text style={s.togCap}>{t("rames")}</Text>
              </View>
            </View>
          );
        })}
      </ScrollView>
      <View style={s.chipRow}>
        <PressableScale onPress={() => (haptic("select"), onLook({ ...look, hide: [], rames: null }))} scaleTo={0.96} style={[s.chip, { backgroundColor: colors.surfaceSecondary }]} testID="map-lines-all">
          <Text style={s.chipText}>{t("Tout afficher")}</Text>
        </PressableScale>
        <PressableScale
          onPress={() => (haptic("select"), onLook({ ...look, hide: lines.filter((x) => !x.mine).map((x) => x.key), rames: mine }))}
          scaleTo={0.96}
          style={[s.chip, { backgroundColor: colors.surfaceSecondary }, !mine.length && { opacity: 0.4 }]}
          disabled={!mine.length}
          testID="map-lines-mine"
        >
          <Text style={s.chipText}>{t("Seulement mes lignes")}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

/** Une ligne suivie : son trafic, ses deux sens (d'après les rames en direct), les prochaines rames. */
export function FollowPanel({ line, rames, alerts, center, onClose, bottom }: { line: Line; rames: Rame[]; alerts: Alert[]; center: { lat: number; lon: number }; onClose: () => void; bottom: number }) {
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
      // l'axe : la somme des déplacements, retournés pour aller tous dans le même demi-plan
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
        .slice(0, 3)
        .map(([d]) => d)
        .join(", ");
    };
    return [A, B].filter((x) => x.length).map((rs) => ({ rs, label: label(rs) }));
  }, [mine.map((r) => r.id).join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const [side, setSide] = useState(0);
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
  return (
    <View style={[s.sheet, { backgroundColor: colors.surface, paddingBottom: bottom }]} testID="map-follow">
      <View style={[s.grab, { backgroundColor: colors.divider }]} />
      <View style={s.hd}>
        <LineBadge line={line} />
        <Text style={[s.title, { flex: 1 }]} numberOfLines={1}>{`${t(MODE_LABEL[(line.mode ?? "metro") as TransitMode])} ${line.code}`}</Text>
        <View style={[s.state, { backgroundColor: al ? "#FFF1E0" : "#E6F6EA" }]}>
          <View style={[s.dot, { backgroundColor: al ? "#FF9500" : "#34C759" }]} />
          <Text style={[s.stateText, { color: al ? "#C25E00" : "#1E7B34" }]} numberOfLines={1}>{al ? al.tiny || al.title : t("Trafic normal")}</Text>
        </View>
        <Pressable onPress={onClose} hitSlop={8} style={[s.round, { backgroundColor: colors.surfaceSecondary }]} testID="map-follow-close" accessibilityLabel={t("Fermer")}>
          <Lucide name="x" size={18} color={colors.muted} />
        </Pressable>
      </View>
      {sides.length > 1 ? (
        <View style={[s.dirs, { backgroundColor: colors.surfaceSecondary }]} testID="map-follow-dirs">
          {sides.map((x, i) => (
            <Pressable key={i} onPress={() => (haptic("select"), setSide(i))} style={[s.dir, side === i && { backgroundColor: colors.surface }]} testID={`map-follow-dir-${i}`}>
              <Text style={s.dirText} numberOfLines={2}>{`→ ${x.label}`}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {next.length ? (
        next.map((x) => (
          <View key={x.r.id} style={s.nextRow}>
            <View style={[s.dot, { backgroundColor: line.color || x.r.color }]} />
            <Text style={s.nextName} numberOfLines={1}>{`${t(word)} ${x.stop.name}`}</Text>
            <Text style={s.nextMin}>{x.min < 1 ? t("à quai") : `${t("dans")} ${x.min} min`}</Text>
          </View>
        ))
      ) : (
        <Text style={[s.aroundHint, { marginTop: 8 }]}>{t("Pas de rame en direct sur cette ligne par ici pour l’instant.")}</Text>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  modes: { position: "absolute", left: 12 },
  modeChip: { height: 34, paddingHorizontal: 11, borderRadius: 17, alignItems: "center", justifyContent: "center", elevation: 3, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  modeText: { fontFamily: fonts.semibold, fontSize: 15 },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 18, elevation: 10, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 18, shadowOffset: { width: 0, height: -2 } },
  tall: { maxHeight: "66%" },
  grab: { alignSelf: "center", width: 36, height: 5, borderRadius: 3, marginTop: -10, marginBottom: 10 },
  hd: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { fontFamily: fonts.bold, fontSize: 22, letterSpacing: -0.4, color: c.onSurface },
  ok: { fontFamily: fonts.semibold, fontSize: 17 },
  livePill: { marginLeft: "auto", height: 30, paddingHorizontal: 12, borderRadius: 15, backgroundColor: "#E5F0FF", alignItems: "center", justifyContent: "center" },
  liveText: { fontFamily: fonts.semibold, fontSize: 14.5, color: "#0A84FF" },
  aroundRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  aroundHint: { flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: c.muted },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  chip: { height: 36, paddingHorizontal: 13, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 6 },
  chipText: { fontFamily: fonts.semibold, fontSize: 14.5, color: c.onSurface },
  okRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  okText: { flex: 1, fontFamily: fonts.regular, fontSize: 14, color: "#248A3D" },
  section: { marginTop: 16, marginBottom: 4, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 62, paddingVertical: 6 },
  lineLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 15.5, lineHeight: 20, color: c.onSurface },
  tog: { alignItems: "center", gap: 2, width: 58 },
  togCap: { fontFamily: fonts.regular, fontSize: 11.5, color: c.muted },
  state: { flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 14, maxWidth: 170 },
  stateText: { fontFamily: fonts.semibold, fontSize: 13.5, flexShrink: 1 },
  round: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  dirs: { flexDirection: "row", borderRadius: 12, padding: 3, marginTop: 14, gap: 3 },
  dir: { flex: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  dirText: { fontFamily: fonts.semibold, fontSize: 13.5, color: c.onSurface, textAlign: "center" },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 },
  nextName: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: c.onSurface },
  nextMin: { fontFamily: fonts.bold, fontSize: 16, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
