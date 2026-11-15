// Séparation des cases (8.0, refaite en 10.0) : des miniatures de l'écran — deux cases dessinées dans chaque style.
// En premier les quatre styles du plan (filets fins, cases arrondies, espace seul, titres inversés), en grandes cartes ;
// dessous, « Autres styles » (traits, relief, pointillés, étiquettes) en petit : rien n'a disparu. On voit, on touche.
import * as Haptics from "expo-haptics";
import React from "react";
import { Pressable, View } from "react-native";

import { CARD_STYLES, CardStyle } from "@/src/api";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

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

export function SeparationPicker({ value, onChange, testID }: { value: CardStyle; onChange: (v: CardStyle) => void; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  const pick = (v: CardStyle) => {
    Haptics.selectionAsync().catch(() => undefined);
    onChange(v);
  };
  const main = CARD_STYLES.filter((o) => o.main);
  const more = CARD_STYLES.filter((o) => !o.main);
  return (
    <View testID={testID}>
      <View style={s.grid}>
        {main.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              testID={`${testID}-${o.value}`}
              onPress={() => pick(o.value)}
              style={[s.card, { borderColor: on ? colors.brandPrimary : "transparent", backgroundColor: colors.surfaceSecondary }]}
            >
              <View style={[s.screen, { borderColor: colors.border }]}>
                <Mini k={o.value} ink="#1C1C1E" paper="#FFFFFF" z={1.45} />
              </View>
              <Text style={[s.cardLabel, on && { color: colors.brandPrimary }]} numberOfLines={1}>{t(o.label)}</Text>
              <Text style={s.cardSub} numberOfLines={2}>{t(o.sub)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={s.moreTitle}>{t("Autres styles")}</Text>
      <View style={s.more}>
        {more.map((o) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              testID={`${testID}-${o.value}`}
              onPress={() => pick(o.value)}
              style={[s.cell, { borderColor: on ? colors.brandPrimary : "transparent", backgroundColor: colors.surfaceSecondary }]}
            >
              <View style={[s.screen, { borderColor: colors.border }]}>
                <Mini k={o.value} ink="#1C1C1E" paper="#FFFFFF" z={0.8} />
              </View>
              <Text style={[s.label, on && { color: colors.brandPrimary, fontFamily: fonts.semibold }]} numberOfLines={1}>{t(o.label)}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, padding: 12 },
  card: { flexBasis: "47%", flexGrow: 1, alignItems: "center", gap: 6, paddingTop: 12, paddingBottom: 12, paddingHorizontal: 8, borderRadius: 16, borderWidth: 2 },
  cardLabel: { fontFamily: fonts.semibold, fontSize: 15, color: c.onSurface, marginTop: 4 },
  cardSub: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16, color: c.muted, textAlign: "center" },
  moreTitle: { fontFamily: fonts.medium, fontSize: 13, color: c.muted, paddingHorizontal: 16, paddingTop: 4 },
  more: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12 },
  cell: { flex: 1, alignItems: "center", gap: 6, paddingVertical: 8, borderRadius: 14, borderWidth: 2 },
  screen: { borderRadius: 9, borderWidth: 1 },
  label: { fontFamily: fonts.medium, fontSize: 12, color: c.muted },
}));
