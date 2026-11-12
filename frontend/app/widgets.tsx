// Widgets du téléphone (8.0, épurée en 9.0) : dans le style des réglages de l'appli. Chaque widget dans une carte
// blanche, à sa vraie taille, avec vos départs, posé sur un fond gris très doux ; dessous son nom, une phrase, et
// « Ajouter ». Les grands d'abord, puis les petits deux par deux. Pas de couleurs en plus : celles de l'appli.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React, { useMemo, useRef, useState } from "react";
import { Animated, Platform, useWindowDimensions, View } from "react-native";

import { pinWidget } from "@/modules/app-icon";
import { SubPage, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { PhoneWidget, PHONE_WIDGETS, previewData, widgetSize } from "@/src/components/WidgetPreviews";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { widgetData } from "@/src/widget";

export default function Widgets() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const m = useMetro();
  const { width } = useWindowDimensions();
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const toastV = useRef(new Animated.Value(0)).current;
  const d = useMemo(() => previewData(m.v ? widgetData(m.v) : null), [m.v]);
  const W = Math.min(width, 520) - 32;
  const well = scheme === "dark" ? "#1C1C1E" : "#F2F2F4"; // le « fond d'écran » : un gris très doux, le même partout
  const big = PHONE_WIDGETS.filter((w) => w.cols === 4);
  const small = PHONE_WIDGETS.filter((w) => w.cols < 4);

  const add = (w: PhoneWidget) => {
    const ok = Platform.OS === "android" && pinWidget(w.name);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setToast({ ok, text: ok ? `${t(w.label)} · ${t("confirmez sur l’écran d’accueil")}` : t("Appui long sur l’écran d’accueil › Widgets › Quai d’heure") });
    toastV.setValue(0);
    Animated.sequence([
      Animated.spring(toastV, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 6 }),
      Animated.delay(2600),
      Animated.timing(toastV, { toValue: 0, duration: 220, useNativeDriver: true }),
    ]).start(() => setToast(null));
  };

  const half = (W - 12) / 2;
  return (
    <View style={{ flex: 1 }}>
      <SubPage title="Widgets" back="Accueil" testID="widgets-page">
        <Text style={s.lead}>{t("Vos départs d’un coup d’œil, sur l’écran d’accueil du téléphone. Ils se mettent à jour tout seuls.")}</Text>

        <Text style={s.head}>{t("Grands")}</Text>
        <View style={{ gap: 12 }}>
          {big.map((w) => {
            const z = widgetSize(W - 48, w.cols, w.rows);
            return (
              <View key={w.name} style={[s.card, { backgroundColor: g.card }]} testID={`widget-card-${w.name}`}>
                <View style={[s.well, { backgroundColor: well }]}>
                  <w.Draw d={d} w={z.w} h={z.h} />
                </View>
                <View style={s.info}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={s.name} numberOfLines={1}>{t(w.label)}</Text>
                    <Text style={s.sub} numberOfLines={2}>{t(w.sub)}</Text>
                  </View>
                  <PressableScale testID={`widget-add-${w.name}`} onPress={() => add(w)} scaleTo={0.94} style={[s.add, { backgroundColor: colors.brandHalo }]}>
                    <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter")}</Text>
                  </PressableScale>
                </View>
              </View>
            );
          })}
        </View>

        <Text style={s.head}>{t("Petits")}</Text>
        <View style={s.grid}>
          {small.map((w) => {
            const z = { w: half - 40, h: w.rows === 1 ? 64 : Math.min(140, half - 40) };
            return (
              <View key={w.name} style={[s.card, { backgroundColor: g.card, width: half }]} testID={`widget-card-${w.name}`}>
                <View style={[s.well, { backgroundColor: well, height: 168, paddingVertical: 0 }]}>
                  <w.Draw d={d} w={z.w} h={z.h} />
                  <PressableScale testID={`widget-add-${w.name}`} onPress={() => add(w)} scaleTo={0.9} style={[s.plus, { backgroundColor: colors.brandPrimary }]}>
                    <Lucide name="plus" size={17} color={colors.onBrandPrimary} strokeWidth={2.8} />
                  </PressableScale>
                </View>
                <View style={[s.info, { flexDirection: "column", alignItems: "flex-start", gap: 1 }]}>
                  <Text style={s.name} numberOfLines={1}>{t(w.label)}</Text>
                  <Text style={s.sub} numberOfLines={2}>{t(w.sub)}</Text>
                </View>
              </View>
            );
          })}
        </View>
        <Text style={s.foot}>{t("Les widgets suivent l’appli : vos lignes et leur ordre viennent de « Mes départs ».")}</Text>
        <View style={{ height: 70 }} />
      </SubPage>
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[s.toast, { backgroundColor: colors.onSurface, opacity: toastV, transform: [{ translateY: toastV.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }] }]}
          testID="widgets-toast"
        >
          <Lucide name={toast.ok ? "circle-check" : "info"} size={18} color={colors.surface} />
          <Text style={[s.toastText, { color: colors.surface }]} numberOfLines={2}>{toast.text}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 4, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  head: { marginTop: 24, marginBottom: 8, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 13, color: c.muted, textTransform: "uppercase", letterSpacing: 0.6 },
  card: { borderRadius: 22, padding: 8, paddingBottom: 12 },
  well: { borderRadius: 16, alignItems: "center", justifyContent: "center", paddingVertical: 18, overflow: "hidden" },
  info: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 8, paddingTop: 10 },
  name: { fontFamily: fonts.semibold, fontSize: 15.5, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16, color: c.muted },
  add: { height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: "center" },
  addText: { fontFamily: fonts.semibold, fontSize: 14 },
  plus: { position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  foot: { marginTop: 20, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  toast: { position: "absolute", left: 24, right: 24, bottom: 34, minHeight: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 12 },
  toastText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14 },
}));
