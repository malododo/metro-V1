// Widgets du téléphone (8.0) : comme la galerie de widgets d'un iPhone. Chaque widget posé sur un petit fond d'écran
// doux, à sa vraie taille, avec vos départs ; dessous son nom, une phrase, et un bouton « Ajouter ». Un sélecteur en
// haut sépare les grands des petits : moins à faire défiler, rien qui déborde.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, useWindowDimensions, View } from "react-native";

import { pinWidget } from "@/modules/app-icon";
import { SubPage } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale, Segmented } from "@/src/components/ui";
import { PhoneWidget, PHONE_WIDGETS, previewData, widgetSize } from "@/src/components/WidgetPreviews";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { widgetData } from "@/src/widget";

const STATIC = !!(globalThis as any).__STATIC;

// une carte qui monte doucement, l'une après l'autre (et qui remonte quand on change de taille)
function Rise({ i, children, style }: { i: number; children: React.ReactNode; style?: any }) {
  const v = useRef(new Animated.Value(STATIC ? 1 : 0)).current;
  useEffect(() => {
    if (STATIC) return;
    v.setValue(0);
    Animated.spring(v, { toValue: 1, delay: 30 + i * 55, useNativeDriver: true, speed: 15, bounciness: 3 }).start();
  }, [v, i]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) }] }]}>
      {children}
    </Animated.View>
  );
}

export default function Widgets() {
  const s = useStyles();
  const { colors, scheme } = useTheme();
  const m = useMetro();
  const { width } = useWindowDimensions();
  const [size, setSize] = useState<"big" | "small">("big");
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const toastV = useRef(new Animated.Value(0)).current;
  const d = useMemo(() => previewData(m.v ? widgetData(m.v) : null), [m.v]);
  const W = Math.min(width, 520) - 32;
  const dark = scheme === "dark";
  // des fonds d'écran doux (un par widget), dans les tons de l'appli
  const walls: [string, string][] = dark
    ? [["#1E2433", "#2A2238"], ["#1D2B2A", "#22283A"], ["#2D2420", "#2A2335"], ["#1F2631", "#2C2A22"]]
    : [["#E6EDFF", "#F3E8FF"], ["#E3F5EF", "#E9EDFF"], ["#FFF0E3", "#F2E8FF"], ["#E8F1FF", "#FFF6DF"]];
  const list = PHONE_WIDGETS.filter((w) => (size === "big" ? w.cols === 4 : w.cols < 4));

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

  const Big = (w: PhoneWidget, i: number) => {
    const z = widgetSize(W - 40, w.cols, w.rows);
    return (
      <Rise key={`${size}-${w.name}`} i={i}>
        <View style={s.item} testID={`widget-card-${w.name}`}>
          <LinearGradient colors={walls[i % walls.length]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.wall, { paddingVertical: w.rows === 1 ? 22 : 26 }]}>
            <View style={s.shadow}>
              <w.Draw d={d} w={z.w} h={z.h} />
            </View>
          </LinearGradient>
          <View style={s.info}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.name} numberOfLines={1}>{t(w.label)}</Text>
              <Text style={s.sub} numberOfLines={2}>{t(w.sub)}</Text>
            </View>
            <PressableScale testID={`widget-add-${w.name}`} onPress={() => add(w)} scaleTo={0.94} style={[s.add, { backgroundColor: colors.brandPrimary }]}>
              <Lucide name="plus" size={15} color={colors.onBrandPrimary} strokeWidth={3} />
              <Text style={[s.addText, { color: colors.onBrandPrimary }]}>{t("Ajouter")}</Text>
            </PressableScale>
          </View>
        </View>
      </Rise>
    );
  };
  const half = (W - 14) / 2;
  const Small = (w: PhoneWidget, i: number) => {
    const z = { w: half - 34, h: w.rows === 1 ? 70 : Math.min(150, half - 34) };
    return (
      <Rise key={`${size}-${w.name}`} i={i} style={{ width: half }}>
        <View style={s.item} testID={`widget-card-${w.name}`}>
          <LinearGradient colors={walls[(i + 1) % walls.length]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[s.wall, { height: 196 }]}>
            <View style={s.shadow}>
              <w.Draw d={d} w={z.w} h={z.h} />
            </View>
          </LinearGradient>
          <Text style={[s.name, { marginTop: 10, paddingHorizontal: 4 }]} numberOfLines={1}>{t(w.label)}</Text>
          <Text style={[s.sub, { paddingHorizontal: 4, minHeight: 34 }]} numberOfLines={2}>{t(w.sub)}</Text>
          <PressableScale testID={`widget-add-${w.name}`} onPress={() => add(w)} scaleTo={0.95} style={[s.addWide, { backgroundColor: colors.brandHalo }]}>
            <Lucide name="plus" size={15} color={colors.brandPrimary} strokeWidth={3} />
            <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter")}</Text>
          </PressableScale>
        </View>
      </Rise>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <SubPage title="Widgets" back="Accueil" testID="widgets-page">
        <Text style={s.lead}>{t("Vos départs d’un coup d’œil, sur l’écran d’accueil du téléphone. Ils se mettent à jour tout seuls.")}</Text>
        <View style={{ marginTop: 14, marginBottom: 18 }}>
          <Segmented
            testID="widgets-size"
            value={size}
            onChange={(v) => {
              Haptics.selectionAsync().catch(() => undefined);
              setSize(v);
            }}
            options={[
              { value: "big", label: t("Grands") },
              { value: "small", label: t("Petits") },
            ]}
          />
        </View>
        {size === "big" ? <View style={{ gap: 26 }}>{list.map(Big)}</View> : <View style={s.grid}>{list.map(Small)}</View>}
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
  item: {},
  wall: { borderRadius: 26, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  shadow: { shadowColor: "#000", shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 6, borderRadius: 22 },
  info: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 4, paddingTop: 12 },
  name: { fontFamily: fonts.semibold, fontSize: 16, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 17, color: c.muted },
  add: { flexDirection: "row", alignItems: "center", gap: 5, height: 36, paddingHorizontal: 15, borderRadius: 18 },
  addWide: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, height: 36, borderRadius: 18, marginTop: 8 },
  addText: { fontFamily: fonts.semibold, fontSize: 14.5 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 14, rowGap: 24 },
  foot: { marginTop: 22, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  toast: { position: "absolute", left: 24, right: 24, bottom: 34, minHeight: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 12 },
  toastText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14 },
}));
