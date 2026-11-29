// V11 suite, point 15 (maquettes « Carte » 1 à 9) : ce que la carte ajoute autour des rames, dans le même dessin que la
// carte (barre en pilule en haut, colonne de boutons à droite, fiche qui monte du bas) :
//   - la barre du haut : l'heure à la seconde et « Temps réel » (on la touche : le panneau du haut) ;
//   - le panneau du haut : chercher, l'info trafic, les lignes affichées, les Vélib', « Sous la ville » ;
//   - la fiche d'une rame : sa ligne, sa destination, son état, Suivre · Vue embarquée 3D · Isoler la ligne, ses arrêts ;
//   - la ligne isolée : son trafic, ses rames en ligne, l'écart entre deux rames ;
//   - la vue embarquée : « 12 → Mairie d'Issy · Quitter » et les prochains arrêts en petit ;
//   - « Sous la ville » : la profondeur, de la rue à −26 m, et « Cacher les rues ».
import Lucide from "@react-native-vector-icons/lucide";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { Alert, BACKEND } from "@/src/api";
import { haptic } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { StepSlider } from "@/src/components/StepSlider";
import { PressableScale, Toggle } from "@/src/components/ui";
import { t } from "@/src/i18n";
import type { RamesView } from "@/src/map/bridge";
import { Rame, RamesFeed, rameState } from "@/src/map/rames";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const two = (n: number) => String(n).padStart(2, "0");
const hms = (d: Date) => `${d.getHours()}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
const hm = (sec: number) => {
  const d = new Date(sec * 1000);
  return `${d.getHours()}:${two(d.getMinutes())}`;
};

/** Les rames autour de ce que montre la carte, demandées au serveur toutes les 20 s tant que la carte est à l'écran
 *  et assez près (les rames ne se voient pas de plus loin). `wide` : toute la région (pour une ligne isolée). */
export function useRames(onScreen: boolean, center: { lat: number; lon: number }, radiusM: number, zoom: number, wide: boolean) {
  const [feed, setFeed] = useState<{ feed: RamesFeed; skew: number } | null>(null);
  const live = useRef({ center, radiusM, zoom, wide });
  live.current = { center, radiusM, zoom, wide };
  const near = zoom >= 13.5 || wide;
  useEffect(() => {
    if (!onScreen || !near) return;
    let alive = true;
    const load = async () => {
      const { center: c, radiusM: r, wide: w } = live.current;
      const dLat = Math.min(0.3, (r * 1.6) / 111000);
      const dLon = dLat / Math.cos((c.lat * Math.PI) / 180);
      const q = w ? "" : `?w=${(c.lon - dLon).toFixed(4)}&s=${(c.lat - dLat).toFixed(4)}&e=${(c.lon + dLon).toFixed(4)}&n=${(c.lat + dLat).toFixed(4)}`;
      try {
        const r2 = await fetch(`${BACKEND}/api/map/rames${q}`);
        const j = (await r2.json()) as RamesFeed;
        if (alive && j && Array.isArray(j.rames)) setFeed({ feed: j, skew: (j.now ?? Date.now() / 1000) - Date.now() / 1000 });
      } catch {}
    };
    load();
    const id = setInterval(load, 20000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [onScreen, near, wide, Math.round(center.lat * 200), Math.round(center.lon * 200)]); // eslint-disable-line react-hooks/exhaustive-deps
  return near ? feed : null;
}

/** « Temps réel » : des données de moins de 5 minutes ; sinon on le dit. */
export function liveState(f: { feed: RamesFeed } | null): { on: boolean; label: string } {
  if (!f || f.feed.ok === false) return { on: false, label: t("Sans temps réel") };
  const fresh = f.feed.at != null && f.feed.now - f.feed.at < 300;
  return { on: fresh, label: t(fresh ? "Temps réel" : "Horaires prévus") };
}

// l'heure à la seconde (son propre minuteur : le reste de la carte ne se redessine pas chaque seconde)
function Clock({ live, open }: { live: { on: boolean; label: string }; open: boolean }) {
  const s = useStyles();
  const { colors } = useTheme();
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <View style={s.clock}>
      <View style={[s.dot, { backgroundColor: live.on ? "#34C759" : colors.muted }]} />
      <Text style={s.time}>{hms(now)}</Text>
      <Text style={[s.rt, { color: live.on ? "#248A3D" : colors.muted }]} numberOfLines={1}>{live.label}</Text>
      <Lucide name={open ? "chevron-up" : "chevron-down"} size={17} color={colors.muted} />
    </View>
  );
}

export function ClockBar({ live, onBack, onOpen, onSearch }: { live: { on: boolean; label: string }; onBack: () => void; onOpen: () => void; onSearch: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.bar, { backgroundColor: colors.surface }]} testID="map-clock-bar">
      <Pressable onPress={onBack} hitSlop={10} style={s.barBtn} testID="map-back" accessibilityLabel={t("Retour")}>
        <Lucide name="chevron-left" size={24} color={colors.onSurface} />
      </Pressable>
      <Pressable onPress={() => (haptic("select"), onOpen())} style={{ flex: 1 }} testID="map-clock" accessibilityRole="button" accessibilityLabel={`${live.label}, ${t("ouvrir le panneau")}`}>
        <Clock live={live} open={false} />
      </Pressable>
      <Pressable onPress={() => (haptic("select"), onSearch())} hitSlop={8} style={s.barBtn} testID="map-search-open" accessibilityLabel={t("Chercher")}>
        <Lucide name="search" size={20} color={colors.onSurface} />
      </Pressable>
    </View>
  );
}

/** L'en-tête du panneau du haut (le panneau garde la forme de la barre, en plus grand). */
export function PanelHead({ live, onBack, onClose }: { live: { on: boolean; label: string }; onBack: () => void; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={s.panelHead}>
      <Pressable onPress={onBack} hitSlop={10} style={s.barBtn} accessibilityLabel={t("Retour")}>
        <Lucide name="chevron-left" size={24} color={colors.onSurface} />
      </Pressable>
      <Pressable onPress={onClose} style={{ flex: 1 }} testID="map-panel-close" accessibilityLabel={t("Fermer le panneau")}>
        <Clock live={live} open />
      </Pressable>
    </View>
  );
}

function Badge({ code, color, text, size = 28 }: { code: string; color: string; text?: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: "center", justifyContent: "center" }}>
      <Text allowFontScaling={false} style={{ fontFamily: fonts.bold, fontSize: size * 0.46, color: text || "#FFFFFF" }}>{code}</Text>
    </View>
  );
}

/** Le reste du panneau : l'info trafic, les lignes affichées, les Vélib', « Sous la ville ». */
export function PanelBody({
  alerts,
  show,
  onShow,
  velibHere,
  onDeep,
}: {
  alerts: Alert[];
  show: { metro: boolean; rer: boolean; tram: boolean; bus: boolean; velib: boolean };
  onShow: (k: "metro" | "rer" | "tram" | "bus" | "velib", on: boolean) => void;
  velibHere: boolean;
  onDeep: () => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const shown = alerts.filter((a) => !a.upcoming).slice(0, 3);
  const chip = (k: "metro" | "rer" | "tram" | "bus", label: string) => {
    const on = show[k];
    return (
      <Pressable key={k} onPress={() => (haptic("select"), onShow(k, !on))} style={[s.chip, { backgroundColor: on ? colors.brandPrimary : colors.surfaceSecondary }]} testID={`map-show-${k}`}>
        {on ? <Lucide name="check" size={15} color="#FFFFFF" /> : null}
        <Text style={[s.chipText, { color: on ? "#FFFFFF" : colors.onSurface }]}>{t(label)}</Text>
      </Pressable>
    );
  };
  return (
    <View testID="map-panel">
      <Text style={s.head}>{t("Info trafic")}</Text>
      {shown.map((a) => (
        <View key={a.id} style={s.alertRow}>
          <View style={[s.alertDot, { backgroundColor: (a.level ?? 1) >= 2 ? "#FF3B30" : "#FF9500" }]}>
            <Text allowFontScaling={false} style={s.alertCode} numberOfLines={1}>{a.line_codes?.[0] ?? "!"}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.alertTitle} numberOfLines={1}>{a.tiny || a.title}</Text>
            <Text style={s.alertText} numberOfLines={1}>{a.short || a.text}</Text>
          </View>
          <Lucide name="triangle-alert" size={19} color="#FF9500" />
        </View>
      ))}
      <View style={s.okRow}>
        <View style={[s.dot, { backgroundColor: "#34C759" }]} />
        <Text style={s.okText}>{t(shown.length ? "Trafic normal sur les autres lignes" : "Trafic normal sur vos lignes")}</Text>
      </View>
      <Text style={s.head}>{t("Lignes affichées")}</Text>
      <View style={s.chips}>
        {chip("metro", "Métro")}
        {chip("rer", "RER")}
        {chip("tram", "Tram")}
        {chip("bus", "Bus")}
      </View>
      <View style={[s.rowLine, { borderTopColor: colors.divider }]}>
        {velibHere ? (
          <View style={s.toggleRow}>
            <View style={[s.tile, { backgroundColor: "#34C759" }]}>
              <Lucide name="bike" size={18} color="#FFFFFF" />
            </View>
            <Text style={s.rowLabel}>{t("Vélib’")}</Text>
            <Toggle value={show.velib} onChange={(v) => onShow("velib", v)} testID="map-show-velib" />
          </View>
        ) : null}
        <Pressable onPress={() => (haptic("select"), onDeep())} style={s.toggleRow} testID="map-deep-open">
          <View style={[s.tile, { backgroundColor: "#5856D6" }]}>
            <Lucide name="layers" size={18} color="#FFFFFF" />
          </View>
          <Text style={s.rowLabel}>{t("Sous la ville")}</Text>
          <Lucide name="chevron-right" size={17} color={colors.muted} />
        </Pressable>
      </View>
    </View>
  );
}

/** La fiche d'une rame touchée (maquettes 3 et 4). */
export function RameSheet({
  r,
  follow,
  onFollow,
  onRide,
  onIsolate,
  onClose,
}: {
  r: Rame;
  follow: boolean;
  onFollow: () => void;
  onRide: () => void;
  onIsolate: () => void;
  onClose: () => void;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  const st = rameState(r);
  const now = Date.now() / 1000;
  const calls = r.calls.filter((c) => c.at >= now - 30).slice(0, 4);
  const mode = r.mode === "rer" ? "RER" : r.mode === "tram" ? "TRAM" : r.mode === "train" ? "TRAIN" : "MÉTRO";
  return (
    <View testID="rame-sheet">
      <View style={s.hd}>
        <Badge code={r.code} color={r.color} text={r.text_color} />
        <Text style={s.kind}>{t(mode)}</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={onClose} hitSlop={8} style={[s.roundBtn, { backgroundColor: colors.surfaceSecondary }]} testID="rame-close" accessibilityLabel={t("Fermer")}>
          <Lucide name="x" size={19} color={colors.muted} />
        </Pressable>
      </View>
      <Text style={s.dest} numberOfLines={1}>{`→ ${r.dest}`}</Text>
      <View style={[s.state, { backgroundColor: st.late ? "#FFF1E0" : "#E6F6EA" }]} testID="rame-state">
        <View style={[s.dot, { backgroundColor: st.late ? "#FF9500" : "#34C759" }]} />
        <Text style={[s.stateText, { color: st.late ? "#C25E00" : "#1E7B34" }]}>{`${t("Temps réel")} · ${t(st.text)}`}</Text>
      </View>
      <View style={s.btns}>
        <PressableScale onPress={() => (haptic("select"), onFollow())} scaleTo={0.96} style={[s.pill, { backgroundColor: follow ? colors.brandPrimary : colors.surfaceSecondary }]} testID="rame-follow">
          {follow ? <Lucide name="locate" size={17} color="#FFFFFF" /> : null}
          <Text style={[s.pillText, { color: follow ? "#FFFFFF" : colors.onSurface }]}>{t(follow ? "Suivi activé" : "Suivre cette rame")}</Text>
        </PressableScale>
        <PressableScale onPress={() => (haptic("select"), onRide())} scaleTo={0.96} style={[s.pill, { backgroundColor: colors.surfaceSecondary }]} testID="rame-ride">
          <Text style={[s.pillText, { color: colors.onSurface }]}>{t("Vue embarquée 3D")}</Text>
        </PressableScale>
        <PressableScale onPress={() => (haptic("select"), onIsolate())} scaleTo={0.96} style={[s.pill, { backgroundColor: colors.surfaceSecondary }]} testID="rame-isolate">
          <Text style={[s.pillText, { color: colors.onSurface }]}>{t("Isoler la ligne")}</Text>
        </PressableScale>
      </View>
      <View style={{ marginTop: 6 }}>
        <View style={[s.rail, { backgroundColor: r.color }]} />
        {calls.map((c, i) => {
          const m = Math.max(0, Math.round((c.at - now) / 60));
          return (
            <View key={`${c.name}-${c.at}`} style={s.stRow}>
              <View style={[s.node, { borderColor: r.color, backgroundColor: colors.surface }]} />
              <Text style={[s.stName, i === 0 && { fontFamily: fonts.semibold }]} numberOfLines={1}>{c.name}</Text>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={s.stMin}>{m < 1 ? t("à quai") : `${m} min`}</Text>
                <Text style={s.stAt}>{hm(c.at)}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** L'écart habituel entre deux rames d'une ligne (minutes), d'après les heures de passage à l'arrêt le plus partagé. */
export function headway(list: Rame[]): number | null {
  const byDest: Record<string, Rame[]> = {};
  for (const r of list) (byDest[r.dest] ??= []).push(r);
  const gaps: number[] = [];
  for (const rs of Object.values(byDest)) {
    const count: Record<string, number[]> = {};
    for (const r of rs) for (const c of r.calls) (count[c.name] ??= []).push(c.at);
    const best = Object.values(count).sort((a, b) => b.length - a.length)[0];
    if (!best || best.length < 2) continue;
    best.sort((a, b) => a - b);
    for (let i = 1; i < best.length; i++) if (best[i] - best[i - 1] > 30) gaps.push((best[i] - best[i - 1]) / 60);
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  return Math.max(1, Math.round(gaps[Math.floor(gaps.length / 2)]));
}

/** La ligne isolée (maquette 6) : son trafic, le nombre de rames en ligne, l'écart entre deux rames. */
export function LineSheet({ line, rames, alerts, onAll }: { line: Rame; rames: Rame[]; alerts: Alert[]; onAll: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const mine = rames.filter((r) => r.line === line.line);
  const ends = [...new Set(mine.map((r) => r.dest))].slice(0, 2);
  const al = alerts.filter((a) => a.line_codes?.includes(line.code) && !a.upcoming).sort((a, b) => (b.level ?? 1) - (a.level ?? 1))[0];
  const gap = headway(mine);
  const mode = line.mode === "rer" ? "RER" : line.mode === "tram" ? "TRAM" : "MÉTRO";
  return (
    <View testID="line-sheet">
      <View style={s.hd}>
        <Badge code={line.code} color={line.color} text={line.text_color} />
        <Text style={s.kind}>{`${t(mode)} · ${t("LIGNE")} ${line.code}`}</Text>
        <View style={{ flex: 1 }} />
        <Pressable onPress={onAll} hitSlop={8} style={[s.roundBtn, { backgroundColor: colors.surfaceSecondary }]} testID="line-close" accessibilityLabel={t("Fermer")}>
          <Lucide name="x" size={19} color={colors.muted} />
        </Pressable>
      </View>
      <Text style={[s.dest, { fontSize: 20 }]} numberOfLines={2}>{ends.length === 2 ? `${ends[0]} ↔ ${ends[1]}` : ends[0] ?? ""}</Text>
      <View style={[s.state, { backgroundColor: al ? "#FFF1E0" : "#E6F6EA" }]}>
        <View style={[s.dot, { backgroundColor: al ? "#FF9500" : "#34C759" }]} />
        <Text style={[s.stateText, { color: al ? "#C25E00" : "#1E7B34" }]} numberOfLines={1}>{al ? al.tiny || al.title : t("Trafic normal")}</Text>
      </View>
      <View style={s.stats}>
        <View style={[s.stat, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={s.statBig}>{String(mine.length)}</Text>
          <Text style={s.statSub}>{t(mine.length > 1 ? "rames en ligne" : "rame en ligne")}</Text>
        </View>
        <View style={[s.stat, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={s.statBig}>{gap != null ? `${gap} min` : "—"}</Text>
          <Text style={s.statSub}>{t("entre deux rames")}</Text>
        </View>
      </View>
      <View style={s.btns}>
        <PressableScale onPress={onAll} scaleTo={0.96} style={[s.pill, { backgroundColor: colors.surfaceSecondary }]} testID="line-all">
          <Text style={[s.pillText, { color: colors.onSurface }]}>{t("Voir toutes les lignes")}</Text>
        </PressableScale>
      </View>
    </View>
  );
}

/** La vue embarquée (maquette 5) : la barre « 12 → Mairie d'Issy · Quitter » et les prochains arrêts en petit. */
export function RideBar({ r, top, onQuit }: { r: Rame; top: number; onQuit: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <View style={[s.bar, s.rideBar, { top, backgroundColor: colors.surface }]} testID="ride-bar">
      <Badge code={r.code} color={r.color} text={r.text_color} size={30} />
      <Text style={s.rideDest} numberOfLines={1}>{`→ ${r.dest}`}</Text>
      <Pressable onPress={onQuit} style={[s.quit, { backgroundColor: colors.surfaceSecondary }]} testID="ride-quit">
        <Text style={s.pillText}>{t("Quitter")}</Text>
      </Pressable>
    </View>
  );
}

export function RideStops({ r, bottom }: { r: Rame; bottom: number }) {
  const s = useStyles();
  const now = Date.now() / 1000;
  const calls = r.calls.filter((c) => c.at >= now - 30).slice(0, 3);
  return (
    <View style={[s.rideStops, { bottom }]} pointerEvents="none" testID="ride-stops">
      {calls.map((c, i) => (
        <View key={`${c.name}-${c.at}`} style={s.rideStop}>
          <Text style={[s.rideStopName, i === 0 && { fontFamily: fonts.semibold }]} numberOfLines={1}>{c.name}</Text>
          <Text style={s.rideStopMin}>{`${Math.max(0, Math.round((c.at - now) / 60))} min`}</Text>
        </View>
      ))}
    </View>
  );
}

/** « Sous la ville » (maquette 8) : de la rue à la vraie profondeur, et « Cacher les rues ». */
export function DeepSheet({ k, hide, onK, onHide, onClose }: { k: number; hide: boolean; onK: (k: number) => void; onHide: () => void; onClose: () => void }) {
  const s = useStyles();
  const { colors } = useTheme();
  const steps = 6;
  return (
    <View testID="deep-sheet">
      <View style={s.hd}>
        <Text style={[s.dest, { marginVertical: 0, flex: 1, fontSize: 20 }]}>{t("Sous la ville")}</Text>
        <PressableScale onPress={onHide} scaleTo={0.96} style={[s.pill, { height: 36, backgroundColor: hide ? colors.brandPrimary : colors.surfaceSecondary }]} testID="deep-hide">
          <Lucide name="eye-off" size={17} color={hide ? "#FFFFFF" : colors.onSurface} />
          <Text style={[s.pillText, { color: hide ? "#FFFFFF" : colors.onSurface }]}>{t("Cacher les rues")}</Text>
        </PressableScale>
        <Pressable onPress={onClose} hitSlop={8} style={[s.roundBtn, { backgroundColor: colors.surfaceSecondary }]} testID="deep-close" accessibilityLabel={t("Fermer")}>
          <Lucide name="x" size={19} color={colors.muted} />
        </Pressable>
      </View>
      <View style={s.deepLabels}>
        <Text style={s.statSub}>{t("Rue")}</Text>
        <Text style={[s.statSub, { color: colors.onSurface, fontFamily: fonts.semibold }]}>{`−${Math.round(26 * k)} m`}</Text>
      </View>
      <StepSlider value={1 + Math.round(k * (steps - 1))} steps={steps} onChange={(v) => onK((v - 1) / (steps - 1))} label={t("Profondeur")} testID="deep-slider" />
      <Text style={[s.statSub, { marginTop: 8 }]}>{t("Chaque ligne à sa vraie profondeur : la 2 juste sous la rue, la 14 à −22 m.")}</Text>
    </View>
  );
}

export type { RamesView };

const useStyles = makeStyles((c) => ({
  bar: { height: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", paddingLeft: 4, elevation: 6, shadowColor: "#000", shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } },
  barBtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  clock: { flexDirection: "row", alignItems: "center", gap: 7, height: 42 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  time: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface, fontVariant: ["tabular-nums"], letterSpacing: -0.2 },
  rt: { fontFamily: fonts.medium, fontSize: 15, flexShrink: 1 },
  panelHead: { flexDirection: "row", alignItems: "center", height: 46, paddingLeft: 4 },
  head: { marginTop: 18, marginBottom: 8, marginHorizontal: 18, fontFamily: fonts.regular, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.3 },
  alertRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, paddingHorizontal: 18 },
  alertDot: { minWidth: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  alertCode: { fontFamily: fonts.bold, fontSize: 11, color: "#FFFFFF" },
  alertTitle: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  alertText: { fontFamily: fonts.regular, fontSize: 13.5, color: c.muted },
  okRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 18, paddingTop: 4 },
  okText: { fontFamily: fonts.regular, fontSize: 13.5, color: "#248A3D" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 18 },
  chip: { height: 34, paddingHorizontal: 14, borderRadius: 17, flexDirection: "row", alignItems: "center", gap: 6 },
  chipText: { fontFamily: fonts.semibold, fontSize: 15 },
  rowLine: { marginTop: 16, marginHorizontal: 18, borderTopWidth: 1, paddingTop: 4 },
  toggleRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 50 },
  tile: { width: 29, height: 29, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  rowLabel: { flex: 1, fontFamily: fonts.regular, fontSize: 17, color: c.onSurface },
  hd: { flexDirection: "row", alignItems: "center", gap: 10 },
  kind: { fontFamily: fonts.semibold, fontSize: 13, color: c.muted, letterSpacing: 0.6 },
  roundBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  dest: { fontFamily: fonts.bold, fontSize: 27, letterSpacing: -0.6, color: c.onSurface, marginTop: 10, marginBottom: 8 },
  state: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, height: 28, paddingHorizontal: 11, borderRadius: 14 },
  stateText: { fontFamily: fonts.semibold, fontSize: 14 },
  btns: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14, marginBottom: 6 },
  pill: { height: 40, paddingHorizontal: 16, borderRadius: 20, flexDirection: "row", alignItems: "center", gap: 6 },
  pillText: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface },
  rail: { position: "absolute", left: 8, top: 18, bottom: 18, width: 3 },
  stRow: { flexDirection: "row", alignItems: "center", minHeight: 46, paddingLeft: 26, gap: 8 },
  node: { position: "absolute", left: 3, width: 13, height: 13, borderRadius: 7, borderWidth: 3 },
  stName: { flex: 1, fontFamily: fonts.regular, fontSize: 16.5, color: c.onSurface },
  stMin: { fontFamily: fonts.bold, fontSize: 17, color: c.onSurface, fontVariant: ["tabular-nums"] },
  stAt: { fontFamily: fonts.regular, fontSize: 12, color: c.muted },
  stats: { flexDirection: "row", gap: 10, marginTop: 16 },
  stat: { flex: 1, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
  statBig: { fontFamily: fonts.bold, fontSize: 26, letterSpacing: -0.5, color: c.onSurface },
  statSub: { fontFamily: fonts.regular, fontSize: 14, color: c.muted },
  rideBar: { position: "absolute", left: 12, right: 12, paddingLeft: 8, paddingRight: 6, gap: 10 },
  rideDest: { flex: 1, fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  quit: { height: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  rideStops: { position: "absolute", left: 12, width: 250, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: "rgba(255,255,255,0.94)", elevation: 4, shadowColor: "#000", shadowOpacity: 0.14, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } },
  rideStop: { flexDirection: "row", justifyContent: "space-between", gap: 14, paddingVertical: 3 },
  rideStopName: { flex: 1, fontFamily: fonts.regular, fontSize: 13.5, color: "#000000" },
  rideStopMin: { fontFamily: fonts.bold, fontSize: 13.5, color: "#000000", fontVariant: ["tabular-nums"] },
  deepLabels: { flexDirection: "row", justifyContent: "space-between", marginTop: 18, marginBottom: 8, paddingHorizontal: 2 },
}));
