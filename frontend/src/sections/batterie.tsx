// Accueil › Batterie : la courbe heure par heure (deux dernières charges), la forme de l'icône (comme sur iPhone :
// barres, jauge, chiffres, anneau), le pourcentage, quand l'afficher, et l'autonomie estimée.
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Text } from "@/src/components/TText";
import Svg, { Circle, Line as SvgLine, Path } from "react-native-svg";

import { BatteryDisplay, BatteryShape } from "@/src/api";
import { BatteryIcon } from "@/src/components/EinkClock";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { fonts, makeStyles, useTheme, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

const SHAPES: { v: BatteryShape; label: string }[] = [
  { v: "barres", label: "Barres" },
  { v: "jauge", label: "Jauge" },
  { v: "chiffres", label: "Chiffres" },
  { v: "anneau", label: "Anneau" },
];

export default function BatterySettings() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const m = useMetro();
  const d = m.device;
  const level = m.v?.battery?.level ?? d?.battery_level ?? 72;
  const shape = d?.battery_style ?? "barres";
  const est = m.v?.battery?.estimate;
  const autonomy = est?.charging ? "En charge" : est?.days_left != null ? (est.days_left >= 1 ? `≈ ${Math.round(est.days_left)} jours` : `≈ ${est.hours_left} h`) : "Calcul en cours";

  return (
    <SubPage title="Batterie" testID="settings-battery">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <BatteryIcon level={level} shape={shape} percent={!!d?.battery_percent} color={colors.onSurface} paper={g.card} k={4.2} />
        <Text style={s.level}>{d?.battery_level != null ? `${d.battery_level} %` : "Objet pas encore relié"}</Text>
      </View>

      <BatteryChart history={d?.battery_history ?? []} />

      <Group title="Forme sur l’écran">
        <View style={s.grid}>
          {SHAPES.map((x) => {
            const on = shape === x.v;
            return (
              <Pressable key={x.v} testID={`battery-shape-${x.v}`} onPress={() => m.patchDevice({ battery_style: x.v }, { battery_style: x.v })} style={s.cell}>
                <View style={[s.tile, { backgroundColor: g.page, borderColor: on ? colors.brandPrimary : "transparent" }]}>
                  <BatteryIcon level={level} shape={x.v} color={colors.onSurface} paper={g.page} k={2.4} />
                </View>
                <Text style={[s.cellLabel, on && { color: colors.brandPrimary, fontFamily: fonts.semibold }]}>{x.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <ToggleRow icon="percent" tint={TINT.green} label="Pourcentage à côté" value={!!d?.battery_percent} onChange={(x) => m.patchDevice({ battery_percent: x }, { battery_percent: x })} testID="battery-percent" />
      </Group>

      <Group title="Affichage" footer="« Si faible » : l’icône n’apparaît que sous 20 %, quand il est temps de recharger.">
        <MenuRow
          testID="battery-display"
          icon="eye"
          tint={TINT.gray}
          label="Afficher"
          value={(d?.battery_display ?? "always") as BatteryDisplay}
          options={[
            { value: "always", label: "Toujours" },
            { value: "low", label: "Si faible" },
            { value: "never", label: "Jamais" },
          ]}
          onChange={(b) => m.setBatteryDisplay(b)}
        />
        <Row icon="battery-charging" tint={TINT.green} label="Autonomie" value={autonomy} />
      </Group>
    </SubPage>
  );
}

// Courbe de la batterie : un point par heure, envoyé par l'objet ; les recharges sont marquées d'un point
const DAYS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
function BatteryChart({ history }: { history: [number, number][] }) {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const H = 150;
  const PAD = { l: 34, r: 10, t: 10, b: 22 };
  const pts = history.filter((p) => p[1] != null);
  const ok = pts.length >= 2;
  const t0 = ok ? pts[0][0] : 0;
  const t1 = ok ? pts[pts.length - 1][0] : 1;
  const iw = Math.max(1, w - PAD.l - PAD.r);
  const ih = H - PAD.t - PAD.b;
  const X = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * iw;
  const Y = (lv: number) => PAD.t + (1 - lv / 100) * ih;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}`).join(" ");
  const area = ok ? `${line} L${X(t1).toFixed(1)} ${Y(0)} L${X(t0).toFixed(1)} ${Y(0)} Z` : "";
  // recharges : une montée continue d'au moins 10 points (marquée au début de la montée)
  const charges: [number, number][] = [];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][1] <= pts[i - 1][1] + 2) continue;
    let j = i;
    while (j + 1 < pts.length && pts[j + 1][1] > pts[j][1] + 2) j++;
    if (pts[j][1] - pts[i - 1][1] >= 10) charges.push(pts[i - 1]);
    i = j;
  }
  const day = (t: number) => {
    const d = new Date(t * 1000);
    return `${DAYS[d.getDay()]} ${d.getHours()} h`;
  };
  return (
    <Group title="Les derniers jours" footer={ok ? `Un point par heure, sur les deux dernières charges au plus${charges.length ? ` · ${charges.length} recharge${charges.length > 1 ? "s" : ""}` : ""}.` : "La courbe se dessine au fil des heures : l’objet note sa batterie à chaque connexion."}>
      <View style={s.chart} onLayout={(e: { nativeEvent: { layout: { width: number } } }) => setW(e.nativeEvent.layout.width)} testID="battery-chart">
        {w > 0 ? (
          <Svg width={w} height={H}>
            {[0, 50, 100].map((lv) => (
              <SvgLine key={lv} x1={PAD.l} x2={w - PAD.r} y1={Y(lv)} y2={Y(lv)} stroke={colors.divider} strokeWidth={1} />
            ))}
            {ok ? <Path d={area} fill={colors.brandPrimary} fillOpacity={0.14} /> : null}
            {ok ? <Path d={line} stroke={colors.brandPrimary} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
            {charges.map((p) => (
              <Circle key={p[0]} cx={X(p[0])} cy={Y(p[1])} r={4} fill={TINT.green} stroke={g.card} strokeWidth={2} />
            ))}
          </Svg>
        ) : null}
        {[100, 50, 0].map((lv) => (
          <Text key={lv} style={[s.axis, { top: Y(lv) - 8 }]}>
            {lv === 0 ? "0" : `${lv} %`}
          </Text>
        ))}
        {ok ? (
          <View style={[s.xAxis, { left: PAD.l, right: PAD.r }]}>
            <Text style={s.axisX}>{day(t0)}</Text>
            <Text style={s.axisX}>maintenant</Text>
          </View>
        ) : null}
      </View>
    </Group>
  );
}

const useStyles = makeStyles((c) => ({
  chart: { height: 150, marginVertical: 8 },
  axis: { position: "absolute", left: 8, fontFamily: fonts.regular, fontSize: 11, color: c.muted },
  xAxis: { position: "absolute", bottom: 2, flexDirection: "row", justifyContent: "space-between" },
  axisX: { fontFamily: fonts.regular, fontSize: 11, color: c.muted },
  hero: { marginTop: 20, borderRadius: radii.card, paddingVertical: 26, alignItems: "center", gap: 14 },
  level: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  grid: { flexDirection: "row", justifyContent: "space-between", padding: 14 },
  cell: { alignItems: "center", gap: 8, width: "24%" },
  tile: { width: "100%", aspectRatio: 1.25, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  cellLabel: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
}));
