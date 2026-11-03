// Objet › Batterie : la forme de l'icône (comme sur iPhone : barres, jauge, chiffres, anneau), le pourcentage,
// quand l'afficher, et l'autonomie estimée.
import { Pressable, Text, View } from "react-native";

import { BatteryDisplay, BatteryShape } from "@/src/api";
import { BatteryIcon } from "@/src/components/EinkClock";
import { Group, MenuRow, Row, SubPage, TINT, ToggleRow, useGrouped } from "@/src/components/IosList";
import { fonts, makeStyles, useTheme } from "@/src/theme";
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
    <SubPage title="Batterie" back="Objet" testID="settings-battery">
      <View style={[s.hero, { backgroundColor: g.card }]}>
        <BatteryIcon level={level} shape={shape} percent={!!d?.battery_percent} color={colors.onSurface} paper={g.card} k={4.2} />
        <Text style={s.level}>{d?.battery_level != null ? `${d.battery_level} %` : "Objet pas encore relié"}</Text>
      </View>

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
        <ToggleRow label="Pourcentage à côté" value={!!d?.battery_percent} onChange={(x) => m.patchDevice({ battery_percent: x }, { battery_percent: x })} testID="battery-percent" />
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

const useStyles = makeStyles((c) => ({
  hero: { marginTop: 20, borderRadius: 16, paddingVertical: 26, alignItems: "center", gap: 14 },
  level: { fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
  grid: { flexDirection: "row", justifyContent: "space-between", padding: 14 },
  cell: { alignItems: "center", gap: 8, width: "24%" },
  tile: { width: "100%", aspectRatio: 1.25, borderRadius: 14, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  cellLabel: { fontFamily: fonts.regular, fontSize: 13, color: c.muted },
}));
