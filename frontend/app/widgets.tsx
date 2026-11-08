// Widgets du téléphone : ce que l'écran d'accueil d'Android peut montrer sans ouvrir l'appli. Une galerie sobre, comme
// celle des widgets d'un iPhone : un widget à la fois, à sa vraie taille et avec vos départs, qu'on fait défiler ;
// son nom, ce qu'il montre, et un seul bouton pour le poser. La liste complète dessous, pour aller droit à l'un d'eux.
import Lucide from "@react-native-vector-icons/lucide";
import * as Haptics from "expo-haptics";
import React, { useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";

import { pinWidget } from "@/modules/app-icon";
import { Group, Row, SubPage, TINT, useGrouped } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { PHONE_WIDGETS, previewData, widgetSize } from "@/src/components/WidgetPreviews";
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
  const [msg, setMsg] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const scroller = useRef<any>(null);
  const d = useMemo(() => previewData(m.v ? widgetData(m.v) : null), [m.v]);
  const cardW = Math.min(width, 520) - 48;
  const step = cardW + 12;
  const avail = cardW - 2 * 22;
  const cur = PHONE_WIDGETS[page] ?? PHONE_WIDGETS[0];
  const add = (name: string) => {
    const ok = Platform.OS === "android" && pinWidget(name);
    Haptics.selectionAsync().catch(() => undefined);
    setMsg(ok ? t("Confirmez sur l’écran d’accueil") : t("Appui long sur l’écran d’accueil › Widgets › Quai d’heure"));
    setTimeout(() => setMsg(null), 4000);
  };
  const goTo = (i: number) => {
    scroller.current?.scrollTo({ x: i * step, animated: true });
    setPage(i);
  };
  // un fond d'écran discret, dans les gris de l'appli : le widget ressort, rien d'autre
  const wall = scheme === "dark" ? "#1C1C1E" : "#E9E9EE";

  return (
    <SubPage title="Widgets" back="Accueil" testID="widgets-page" bleed>
      <Text style={s.lead}>{t("Vos départs d’un coup d’œil, sur l’écran d’accueil du téléphone. Ils se mettent à jour tout seuls.")}</Text>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        disableIntervalMomentum
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: 24, gap: 12, paddingTop: 18 }}
        onMomentumScrollEnd={(e: any) => setPage(Math.max(0, Math.min(PHONE_WIDGETS.length - 1, Math.round(e.nativeEvent.contentOffset.x / step))))}
        testID="widgets-gallery"
      >
        {PHONE_WIDGETS.map((w, i) => {
          const z = widgetSize(avail, w.cols, w.rows);
          return (
            <Pressable key={w.name} onPress={() => goTo(i)} style={[s.stage, { width: cardW, backgroundColor: wall, opacity: i === page ? 1 : 0.6 }]} testID={`widget-preview-${w.name}`}>
              <w.Draw d={d} w={z.w} h={z.h} />
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={s.dots}>
        {PHONE_WIDGETS.map((w, i) => (
          <View key={w.name} style={[s.dot, { backgroundColor: i === page ? colors.onSurface : colors.border, width: i === page ? 16 : 6 }]} />
        ))}
      </View>
      <View style={s.info}>
        <Text style={s.name}>{t(cur.label)}</Text>
        <Text style={s.sub}>{t(cur.sub)}</Text>
        <Text style={s.size}>{`${cur.cols} × ${cur.rows}`}</Text>
        <PressableScale testID={`widget-add-${cur.name}`} onPress={() => add(cur.name)} style={[s.addBtn, { backgroundColor: colors.brandPrimary }]} scaleTo={0.96}>
          <Lucide name="plus" size={18} color={colors.onBrandPrimary} />
          <Text style={[s.addText, { color: colors.onBrandPrimary }]}>{t("Ajouter le widget")}</Text>
        </PressableScale>
        {msg ? <Text style={[s.msg, { color: colors.brandPrimary }]}>{msg}</Text> : null}
      </View>

      <View style={{ paddingHorizontal: 16 }}>
        <Group title="Tous les widgets" footer="Les widgets suivent l’appli : vos lignes et leur ordre viennent de « Mes départs ».">
          {PHONE_WIDGETS.map((w, i) => (
            <Row
              key={w.name}
              testID={`widget-row-${w.name}`}
              icon={w.rows === 1 ? "rectangle-horizontal" : w.cols === 4 ? "panel-top" : "square"}
              tint={i === page ? colors.brandPrimary : TINT.gray}
              label={w.label}
              value={`${w.cols} × ${w.rows}`}
              onPress={() => goTo(i)}
            />
          ))}
        </Group>
      </View>
      <View style={{ height: 8, backgroundColor: g.page }} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  lead: { marginTop: 8, paddingHorizontal: 20, fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: c.muted },
  stage: { height: 230, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 5, marginTop: 14 },
  dot: { height: 6, borderRadius: 3 },
  info: { alignItems: "center", paddingHorizontal: 28, paddingTop: 16, gap: 4 },
  name: { fontFamily: fonts.semibold, fontSize: 21, color: c.onSurface, letterSpacing: -0.3 },
  sub: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: c.muted, textAlign: "center" },
  size: { fontFamily: fonts.medium, fontSize: 12.5, color: c.muted, marginTop: 2 },
  addBtn: { marginTop: 14, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 22, height: 48, borderRadius: 24 },
  addText: { fontFamily: fonts.semibold, fontSize: 16.5 },
  msg: { marginTop: 8, fontFamily: fonts.semibold, fontSize: 14, textAlign: "center" },
}));
