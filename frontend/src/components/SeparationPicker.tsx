// Séparation des cases (8.0) : au lieu d'une liste de mots, des miniatures de l'écran — deux cases dessinées dans chaque
// style (cadres, traits, bandeaux, relief, pointillés, étiquettes, aéré). On voit, on touche.
import * as Haptics from "expo-haptics";
import React from "react";
import { Pressable, ScrollView, View } from "react-native";

import { CARD_STYLES, CardStyle } from "@/src/api";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";

const MW = 84, MH = 54;

function Mini({ k, ink, paper }: { k: CardStyle; ink: string; paper: string }) {
  // deux cases côte à côte, chacune : un en-tête (petite barre) et deux lignes de contenu
  const box = (left: number) => {
    const w = 34, h = 38, top = 8;
    const frame = k === "cadre" || k === "pointille" || k === "relief";
    return (
      <View key={left} style={{ position: "absolute", left, top, width: w, height: h }}>
        {k === "relief" ? <View style={{ position: "absolute", left: 2.5, top: 2.5, width: w, height: h, borderRadius: 6, backgroundColor: ink }} /> : null}
        {frame ? <View style={{ position: "absolute", left: 0, top: 0, width: w, height: h, borderRadius: 6, borderWidth: 1.4, borderStyle: k === "pointille" ? "dashed" : "solid", borderColor: ink, backgroundColor: paper }} /> : null}
        {k === "noir" ? <View style={{ position: "absolute", left: 2, top: 3, width: w - 4, height: 7, borderRadius: 2, backgroundColor: ink }} /> : null}
        {k === "etiquette" ? <View style={{ position: "absolute", left: 3, top: 2.5, width: 20, height: 8, borderRadius: 4, borderWidth: 1.2, borderColor: ink }} /> : null}
        {k !== "noir" ? <View style={{ position: "absolute", left: frame ? 5 : k === "etiquette" ? 6 : 3, top: 5.5, width: 13, height: 2.5, borderRadius: 1, backgroundColor: ink }} /> : null}
        {k === "discret" ? <View style={{ position: "absolute", left: 3, right: 3, top: 12.5, height: 1, backgroundColor: ink }} /> : null}
        <View style={{ position: "absolute", left: frame ? 5 : 3, top: 17, width: 22, height: 4, borderRadius: 1, backgroundColor: ink }} />
        <View style={{ position: "absolute", left: frame ? 5 : 3, top: 25, width: 15, height: 3, borderRadius: 1, backgroundColor: ink, opacity: 0.55 }} />
      </View>
    );
  };
  return (
    <View style={{ width: MW, height: MH, borderRadius: 8, backgroundColor: paper, overflow: "hidden" }}>
      {box(5)}
      {box(45)}
    </View>
  );
}

export function SeparationPicker({ value, onChange, testID }: { value: CardStyle; onChange: (v: CardStyle) => void; testID?: string }) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip} testID={testID}>
      {CARD_STYLES.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={`${testID}-${o.value}`}
            onPress={() => {
              Haptics.selectionAsync().catch(() => undefined);
              onChange(o.value);
            }}
            style={[s.cell, { borderColor: on ? colors.brandPrimary : "transparent", backgroundColor: colors.surfaceSecondary }]}
          >
            <View style={[s.screen, { borderColor: colors.border }]}>
              <Mini k={o.value} ink="#1C1C1E" paper="#FFFFFF" />
            </View>
            <Text style={[s.label, on && { color: colors.brandPrimary, fontFamily: fonts.semibold }]} numberOfLines={1}>{t(o.label)}</Text>
            {o.isNew ? <View style={[s.dot, { backgroundColor: colors.brandPrimary }]} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  strip: { gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  cell: { alignItems: "center", gap: 7, paddingTop: 8, paddingBottom: 8, paddingHorizontal: 7, borderRadius: 16, borderWidth: 2 },
  screen: { borderRadius: 9, borderWidth: 1 },
  label: { fontFamily: fonts.medium, fontSize: 12.5, color: c.muted, maxWidth: MW },
  dot: { position: "absolute", top: 6, right: 6, width: 7, height: 7, borderRadius: 4 },
}));
