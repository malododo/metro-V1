// V14 (SITE-02, maquette 2A choisie le 22/12) : l'accueil sur un ordinateur. Tout sous les yeux : le bandeau bleu et la
// recherche, puis trois colonnes — mes lignes et mes lieux, les raccourcis et la carte, Mon écran. Les morceaux sont ceux de
// l'accueil du téléphone (app/dashboard.tsx les donne) : rien n'existe en double.
import Lucide from "@react-native-vector-icons/lucide";
import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { MapPreview } from "@/src/components/MapPreview";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, fs, ink, makeStyles, radii, useTheme } from "@/src/theme";

export function WideHome(p: {
  page: string;
  card: string;
  band: React.ReactNode; // le bandeau et la recherche (300 points de haut)
  lines: React.ReactNode;
  places: React.ReactNode;
  notes: React.ReactNode; // une alerte, la carte du moment
  shortcuts: React.ReactNode;
  onMap: () => void;
  customize: React.ReactNode;
  screen: React.ReactNode;
}) {
  const s = useStyles();
  const { colors } = useTheme();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: p.page }} contentContainerStyle={{ paddingBottom: 40 }} testID="wide-home">
      {p.band}
      <View style={s.cols}>
        <View style={s.col}>
          {p.lines}
          {p.notes}
          {p.places}
        </View>
        <View style={s.col}>
          {p.shortcuts}
          <Pressable onPress={p.onMap} style={[s.box, { backgroundColor: p.card, overflow: "hidden" }]} accessibilityRole="button" accessibilityLabel={t("Ouvrir la carte")} testID="wide-map">
            <View pointerEvents="none" style={{ marginBottom: -6 }}>
              <MapPreview height={270} />
            </View>
            <View style={s.foot}>
              <Text style={s.footText}>{t("Ouvrir la carte")}</Text>
              <Lucide name="chevron-right" size={18} color={colors.chevron} />
            </View>
          </Pressable>
          {p.customize}
        </View>
        <View style={s.col}>
          <View style={[s.box, { backgroundColor: p.card, padding: 18, paddingBottom: 14 }]} testID="wide-screen">
            {p.screen}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  cols: { flexDirection: "row", gap: 18, alignItems: "flex-start", width: "100%", maxWidth: 1280, alignSelf: "center", paddingHorizontal: 40, marginTop: -60 },
  col: { flex: 1, minWidth: 0, gap: 18 },
  box: { borderRadius: radii.card, shadowColor: ink.black, shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 2 } },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 58, paddingHorizontal: 18, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.divider },
  footText: { fontFamily: fonts.semibold, fontSize: fs.body, color: c.onSurface },
}));
