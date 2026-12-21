// Séparation des cases (8.0, refaite en 10.0) : des miniatures de l'écran — deux cases dessinées dans chaque style.
// En premier les quatre styles du plan (filets fins, cases arrondies, espace seul, titres inversés), en grandes cartes ;
// dessous, « Autres styles » (traits, relief, pointillés, étiquettes) en petit : rien n'a disparu. On voit, on touche.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Pressable, View } from "react-native";

import { CARD_STYLES, CardStyle } from "@/src/api";
import { useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { haptic } from "@/src/a11y";

const MW = 84, MH = 54;

// Deux cases côte à côte, chacune : un en-tête (petite barre) et deux lignes de contenu. z : agrandissement.
function Mini({ k, ink, paper, z = 1 }: { k: CardStyle; ink: string; paper: string; z?: number }) {
  const box = (left: number) => {
    const w = 34, h = 38, top = 8;
    const frame = k === "cadre" || k === "pointille" || k === "relief";
    const r = (v: number) => v * z;
    return (
      <View key={left} style={{ position: "absolute", left: r(left), top: r(top), width: r(w), height: r(h) }}>
        {k === "relief" ? <View style={{ position: "absolute", left: r(2.5), top: r(2.5), width: r(w), height: r(h), borderRadius: r(6), backgroundColor: ink }} /> : null}
        {frame ? <View style={{ position: "absolute", left: 0, top: 0, width: r(w), height: r(h), borderRadius: r(6), borderWidth: 1.4, borderStyle: k === "pointille" ? "dashed" : "solid", borderColor: ink, backgroundColor: paper }} /> : null}
        {k === "noir" ? <View style={{ position: "absolute", left: r(2), top: r(3), width: r(w - 4), height: r(7), borderRadius: r(2), backgroundColor: ink }} /> : null}
        {k === "etiquette" ? <View style={{ position: "absolute", left: r(3), top: r(2.5), width: r(20), height: r(8), borderRadius: r(4), borderWidth: 1.2, borderColor: ink }} /> : null}
        {k !== "noir" ? <View style={{ position: "absolute", left: r(frame ? 5 : k === "etiquette" ? 6 : 3), top: r(5.5), width: r(13), height: r(2.5), borderRadius: 1, backgroundColor: ink }} /> : null}
        {k === "discret" ? <View style={{ position: "absolute", left: r(3), right: r(3), top: r(12.5), height: 1, backgroundColor: ink }} /> : null}
        <View style={{ position: "absolute", left: r(frame ? 5 : 3), top: r(17), width: r(22), height: r(4), borderRadius: 1, backgroundColor: ink }} />
        <View style={{ position: "absolute", left: r(frame ? 5 : 3), top: r(25), width: r(15), height: r(3), borderRadius: 1, backgroundColor: ink, opacity: 0.55 }} />
      </View>
    );
  };
  return (
    <View style={{ width: MW * z, height: MH * z, borderRadius: 8, backgroundColor: paper, overflow: "hidden" }}>
      {box(5)}
      {box(45)}
      {/* filets fins : un trait d'un pixel entre les deux cases */}
      {k === "filets" ? <View style={{ position: "absolute", left: 42 * z, top: 9 * z, width: 1, height: 36 * z, backgroundColor: ink }} /> : null}
    </View>
  );
}

// V13 (maquette « Séparation », idée A choisie le 8/12) : comme Réglages d'iPhone — une liste, le petit dessin, le nom,
// une coche ; les quatre styles principaux, puis « Autres styles » qui s'ouvre sur place (ouvert si l'un d'eux est choisi).
// Plus de phrase sous chaque style : l'aperçu au-dessus montre tout de suite ce que ça donne.
export function SeparationPicker({ value, onChange, testID }: { value: CardStyle; onChange: (v: CardStyle) => void; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const g = useGrouped();
  const main = CARD_STYLES.filter((o) => o.main);
  const more = CARD_STYLES.filter((o) => !o.main);
  const [open, setOpen] = React.useState(more.some((o) => o.value === value));
  const pick = (v: CardStyle) => {
    haptic("select");
    onChange(v);
  };
  const row = (o: (typeof CARD_STYLES)[number], i: number) => {
    const on = o.value === value;
    return (
      <Pressable
        key={o.value}
        testID={`${testID}-${o.value}`}
        onPress={() => pick(o.value)}
        accessibilityRole="radio"
        accessibilityState={{ selected: on }}
        style={({ pressed }) => [s.row, i > 0 && { borderTopWidth: 0.5, borderTopColor: colors.divider }, pressed && { opacity: 0.6 }]}
      >
        <View style={[s.screen, { borderColor: colors.border }]}>
          <Mini k={o.value} ink="#1C1C1E" paper="#FFFFFF" z={0.74} />
        </View>
        <Text style={[s.label, on && { fontFamily: fonts.semibold }]} numberOfLines={1}>{t(o.label)}</Text>
        {on ? <Lucide name="check" size={21} color={colors.brandPrimary} /> : null}
      </Pressable>
    );
  };
  return (
    <View testID={testID}>
      <View style={[s.group, { backgroundColor: g.card }]}>{main.map(row)}</View>
      <View style={[s.group, { backgroundColor: g.card, marginTop: 22 }]}>
        <Pressable testID={`${testID}-more`} onPress={() => (haptic("select"), setOpen((x) => !x))} style={({ pressed }) => [s.moreRow, pressed && { opacity: 0.6 }]} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <Text style={s.moreLabel}>{t("Autres styles")}</Text>
          <Text style={[s.moreCount, { color: colors.muted }]}>{more.length}</Text>
          <Lucide name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
        </Pressable>
        {open ? <View style={{ borderTopWidth: 0.5, borderTopColor: colors.divider }}>{more.map(row)}</View> : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  group: { marginHorizontal: 16, marginTop: 18, borderRadius: radii.tile, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, paddingHorizontal: 14, paddingVertical: 8 },
  screen: { borderRadius: 8, borderWidth: 1, overflow: "hidden" },
  label: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  moreRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 50, paddingHorizontal: 16 },
  moreLabel: { flex: 1, fontFamily: fonts.regular, fontSize: fs.body, color: c.onSurface },
  moreCount: { fontFamily: fonts.regular, fontSize: fs.body },
}));
