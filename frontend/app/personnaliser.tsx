// Mes transports › Personnaliser cette page (V11, BUG 3, maquette « perso-v11 ») : une vraie page plein écran qui
// défile, « Retour · Personnaliser · OK ». Elle ne règle que les blocs et les lignes ; seule la poignée ≡ déplace une
// ligne (pendant le geste, la page ne défile plus : ScrollLock).
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ScrollLock, useGrouped } from "@/src/components/IosList";
import { PhoneHomeEditor } from "@/src/components/PhoneHomeSheet";
import { Text } from "@/src/components/TText";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";

export default function Personalize() {
  const s = useStyles();
  const g = useGrouped();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const m = useMetro();
  const [locked, setLocked] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace("/dashboard"));
  const seen = new Set<string>();
  const lines = ((m.v?.transit ?? []) as any[])
    .filter((e) => e.line && !seen.has(e.line.code) && !!seen.add(e.line.code))
    .map((e) => ({ code: e.line.code, line: e.line, station: e.station }));
  return (
    <View style={{ flex: 1, backgroundColor: g.page, paddingTop: insets.top }} testID="personalize-page">
      <View style={[s.bar, { borderBottomColor: colors.divider }]}>
        <Pressable testID="personalize-back" onPress={back} style={s.side} hitSlop={10}>
          <Lucide name="chevron-left" size={24} color={colors.brandPrimary} />
          <Text style={[s.link, { color: colors.brandPrimary }]}>{t("Retour")}</Text>
        </Pressable>
        <Text style={s.title} numberOfLines={1}>{t("Personnaliser")}</Text>
        <Pressable testID="personalize-ok" onPress={back} style={[s.side, { justifyContent: "flex-end" }]} hitSlop={10}>
          <Text style={[s.link, { color: colors.brandPrimary }]}>{t("OK")}</Text>
        </Pressable>
      </View>
      <ScrollLock.Provider value={setLocked}>
        <ScrollView scrollEnabled={!locked} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 40 }} showsVerticalScrollIndicator={false} testID="personalize-scroll">
          <PhoneHomeEditor lines={lines} onAddLine={() => router.push("/departs")} />
        </ScrollView>
      </ScrollLock.Provider>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  bar: { height: 48, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, borderBottomWidth: 0.5 },
  side: { width: 110, flexDirection: "row", alignItems: "center" },
  link: { fontFamily: fonts.regular, fontSize: 17 },
  title: { flex: 1, textAlign: "center", fontFamily: fonts.semibold, fontSize: 17, color: c.onSurface },
}));
