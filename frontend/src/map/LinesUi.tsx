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
import { Pressable, View } from "react-native";

import { Alert, Line, MODE_LABEL, TransitMode } from "@/src/api";
import { haptic } from "@/src/a11y";
import { Text } from "@/src/components/TText";
import { LineBadge } from "@/src/components/ui";
import { t } from "@/src/i18n";
import type { Rame } from "@/src/map/rames";
import { fonts, makeStyles, useTheme, fs, radii, ink } from "@/src/theme";

export const lineKey = (mode: string | undefined, code: string | undefined) => `${mode ?? "metro"}:${(code ?? "").toUpperCase()}`;
export type MapLine = { key: string; line: Line; label: string; mine: boolean };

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
          <Text style={[s.followSub, { color: al ? ink.orangeText : ink.greenText }]} numberOfLines={1}>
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
  pop: { position: "absolute", width: 272, borderRadius: radii.card, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, elevation: 12, shadowColor: ink.black, shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 8 } },
  popTitle: { fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface },
  popHint: { marginTop: 3, fontFamily: fonts.regular, fontSize: fs.small, lineHeight: 16, color: c.muted },
  modeRow: { flexDirection: "row", gap: 5, marginTop: 10, marginBottom: 8 },
  modeChip: { height: 30, paddingHorizontal: 10, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  modeText: { fontFamily: fonts.semibold, fontSize: fs.small },
  swRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7, borderTopWidth: 0.5 },
  swLabel: { fontFamily: fonts.regular, fontSize: fs.text, color: c.onSurface },
  swSub: { fontFamily: fonts.regular, fontSize: fs.small, color: c.muted },
  seg: { flexDirection: "row", borderRadius: radii.chip, padding: 3 },
  segBtn: { flexGrow: 1, flexShrink: 1, flexBasis: "auto", borderRadius: 8, paddingVertical: 6, paddingHorizontal: 6, alignItems: "center", justifyContent: "center" },
  segOn: { shadowColor: ink.black, shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontFamily: fonts.semibold, fontSize: fs.small },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 10, paddingVertical: 10 },
  badgeCell: { width: "25%", alignItems: "center" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip: { height: 32, paddingHorizontal: 12, borderRadius: radii.round, flexDirection: "row", alignItems: "center", gap: 6 },
  chipText: { fontFamily: fonts.semibold, fontSize: fs.small, color: c.onSurface },
  okRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 },
  dot: { width: 8, height: 8, borderRadius: radii.round },
  okText: { flex: 1, fontFamily: fonts.regular, fontSize: fs.small, color: ink.greenText },
  followWrap: { position: "absolute", left: 12, right: 12 },
  followBar: { minHeight: 56, borderRadius: radii.round, flexDirection: "row", alignItems: "center", gap: 9, paddingLeft: 8, paddingRight: 10, elevation: 8, shadowColor: ink.black, shadowOpacity: 0.16, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  followBack: { width: 30, height: 40, alignItems: "center", justifyContent: "center" },
  followTitle: { fontFamily: fonts.bold, fontSize: fs.body, color: c.onSurface },
  followSub: { fontFamily: fonts.regular, fontSize: fs.small },
  sens: { height: 30, paddingHorizontal: 10, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  sensText: { fontFamily: fonts.semibold, fontSize: fs.small, color: c.onSurface },
  followList: { marginTop: 8, borderRadius: radii.card, paddingHorizontal: 16, paddingVertical: 8, elevation: 8, shadowColor: ink.black, shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 38 },
  nextName: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, color: c.onSurface },
  nextMin: { fontFamily: fonts.bold, fontSize: fs.text, color: c.onSurface, fontVariant: ["tabular-nums"] },
}));
