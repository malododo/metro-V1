// Widgets du téléphone (7.0) : on les voit tous d'un coup, comme posés sur un écran d'accueil, au lieu de les faire
// défiler un par un (la galerie d'avant sautait). Les grands en pleine largeur, les petits deux par deux ; chacun à sa
// vraie taille, avec vos départs, sur un fond discret. Un toucher sur le « + » le pose sur l'écran d'accueil.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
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

const STATIC = !!(globalThis as any).__STATIC;

// une carte qui monte doucement à l'ouverture de la page, l'une après l'autre
function Rise({ i, children, style }: { i: number; children: React.ReactNode; style?: any }) {
  const v = useRef(new Animated.Value(STATIC ? 1 : 0)).current;
  useEffect(() => {
    if (STATIC) return;
    Animated.spring(v, { toValue: 1, delay: 40 + i * 45, useNativeDriver: true, speed: 14, bounciness: 4 }).start();
  }, [v, i]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] }]}>{children}</Animated.View>
  );
}

export default function Widgets() {
  const s = useStyles();
  const g = useGrouped();
  const { colors, scheme } = useTheme();
  const m = useMetro();
  const { width } = useWindowDimensions();
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const toastV = useRef(new Animated.Value(0)).current;
  const d = useMemo(() => previewData(m.v ? widgetData(m.v) : null), [m.v]);
  const W = Math.min(width, 520) - 32; // la largeur du contenu
  const bigAvail = W - 2 * 18;
  const halfW = (W - 12) / 2;
  const wall = scheme === "dark" ? "#1C1C1E" : "#E9E9EE"; // fond d'écran discret, dans les gris de l'appli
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

  const Card = ({ w, i, cardW }: { w: PhoneWidget; i: number; cardW: number }) => {
    const z = w.cols === 4 ? widgetSize(bigAvail, w.cols, w.rows) : { w: cardW - 24, h: w.rows === 1 ? 76 : Math.min(168, cardW - 24) };
    return (
      <Rise i={i} style={{ width: cardW }}>
        <PressableScale testID={`widget-card-${w.name}`} onPress={() => add(w)} scaleTo={0.97} style={[s.card, { backgroundColor: g.card }]}>
          <View style={[s.stage, { backgroundColor: wall, height: z.h + (w.cols === 4 ? 36 : 24) }]}>
            <w.Draw d={d} w={z.w} h={z.h} />
          </View>
          <View style={s.foot}>
            <Text style={s.name} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{t(w.label)}</Text>
            <Text style={s.sub} numberOfLines={2}>{t(w.sub)}</Text>
          </View>
          {/* le « + » posé sur le coin du widget, comme en mode modification sur iPhone */}
          <View style={[s.plus, { backgroundColor: colors.brandPrimary, borderColor: g.card }]} testID={`widget-add-${w.name}`}>
            <Lucide name="plus" size={16} color={colors.onBrandPrimary} strokeWidth={3} />
          </View>
        </PressableScale>
      </Rise>
    );
  };

  return (
    <View style={{ flex: 1 }}>
    <SubPage title="Widgets" back="Accueil" testID="widgets-page">
      <Text style={s.lead}>{t("Vos départs d’un coup d’œil, sur l’écran d’accueil du téléphone. Touchez un widget pour le poser ; il se met à jour tout seul.")}</Text>

      <Text style={s.head}>{t("Grands")}</Text>
      <View style={{ gap: 12 }}>
        {big.map((w, i) => (
          <Card key={w.name} w={w} i={i} cardW={W} />
        ))}
      </View>

      <Text style={s.head}>{t("Petits")}</Text>
      <View style={s.grid}>
        {small.map((w, i) => (
          <Card key={w.name} w={w} i={big.length + i} cardW={halfW} />
        ))}
      </View>
      <Text style={s.foot2}>{t("Les widgets suivent l’appli : vos lignes et leur ordre viennent de « Mes départs ».")}</Text>
      <View style={{ height: 70 }} />
    </SubPage>
      {toast ? (
        <Animated.View
          pointerEvents="none"
          style={[s.toast, { backgroundColor: colors.onSurface, opacity: toastV, transform: [{ translateY: toastV.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) }] }]}
          testID="widgets-toast"
        >
          <Lucide name={toast.ok ? "circle-check" : "info"} size={18} color={g.page} />
          <Text style={[s.toastText, { color: g.page }]} numberOfLines={2}>{toast.text}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 4, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  head: { marginTop: 22, marginBottom: 10, paddingHorizontal: 4, fontFamily: fonts.semibold, fontSize: 20, color: c.onSurface, letterSpacing: -0.3 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  card: { borderRadius: 22, overflow: "hidden" },
  stage: { margin: 6, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  foot: { gap: 2, paddingHorizontal: 14, paddingTop: 6, paddingBottom: 14 },
  name: { fontFamily: fonts.semibold, fontSize: 15.5, color: c.onSurface },
  sub: { fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 16, color: c.muted },
  plus: { position: "absolute", top: 0, left: 0, width: 30, height: 30, borderRadius: 15, borderWidth: 3, alignItems: "center", justifyContent: "center" },
  foot2: { marginTop: 14, paddingHorizontal: 4, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18, color: c.muted },
  toast: { position: "absolute", left: 24, right: 24, bottom: 34, minHeight: 50, borderRadius: 25, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 12 },
  toastText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14 },
}));
