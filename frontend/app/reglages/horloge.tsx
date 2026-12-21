// Réglages › Horloge (V13, « Mes cadrans ») : on ne fait défiler que SES cadrans, dans le cadre en noyer, puis la carte
// « Ajouter un cadran ». Sous le cadran regardé : son nom, « Sur l'écran » s'il y est, ses réglages et « Retirer de mes
// cadrans » ; en bas, « Mettre sur l'écran ». « Modifier » range et enlève (page mes-cadrans) ; « Ajouter un cadran »
// ouvre la galerie, famille par famille (AddFaceSheet). L'appui long sur le bouton de l'objet fait le tour de Mes cadrans.
import { pagerDecel } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CLOCK_FAMILIES, clockFace, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS, faceOptions, mineOrDefault } from "@/src/api";
import { focusNext, SET_TINT } from "@/src/clockSettings";
import { FaceThumb } from "@/src/components/ClockFaces";
import { bandText } from "@/src/components/EinkGrid";
import { GlassButton } from "@/src/components/GlassButton";
import { AfterTransition, Group, Row, SubPage } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme, fs, radii } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";

const ADD = "add" as const;

export default function ClockSettings() {
  const m = useMetro();
  const s = useStyles();
  const router = useRouter();
  const { colors } = useTheme();
  const { width: screenW } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const o: ClockOptions = { ...DEFAULT_CLOCK_OPTIONS, ...(m.device?.clock_options ?? {}) };
  const set = (patch: Partial<ClockOptions>) => {
    const next = { ...o, ...patch };
    m.patchDevice({ clock_options: next }, { clock_options: next });
  };
  // un réglage du cadran regardé seulement (les autres cadrans gardent le leur)
  const current = m.clockStyle;
  // V12.5.5 : la liste de départ est enregistrée dès la première visite. Avant, tant qu'elle ne l'était pas, elle
  // dépendait du cadran de l'écran : « Mettre sur l'écran » la changeait, et les cartes sautaient d'une place.
  const [firstMine] = useState(() => mineOrDefault(o.mine, current));
  const mine = o.mine?.length ? mineOrDefault(o.mine, current) : firstMine;
  const saved = useRef(false);
  useEffect(() => {
    if (saved.current || o.mine?.length || !m.device) return;
    saved.current = true;
    set({ mine: firstMine });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.device]);
  const cards: (ClockStyle | typeof ADD)[] = [...mine, ADD];
  const cardW = Math.round(Math.min(screenW - 72, 360));
  const GAP = 12;
  const step = cardW + GAP;
  const side = (screenW - cardW) / 2;
  const startIndex = Math.max(0, mine.indexOf(current));
  const [focus, setFocus] = useState(startIndex);
  const scroller = useRef<any>(null);
  const touched = useRef(false);
  // la galerie s'ouvre sur le cadran de l'écran (elle naît après l'animation d'entrée de la page : AfterTransition)
  const place = (animated = false) => scroller.current?.scrollTo({ x: startIndex * step, animated });
  useEffect(() => {
    if (touched.current) return;
    setFocus(startIndex);
    place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startIndex, step]);
  const goTo = (i: number, animated = true) => {
    touched.current = true;
    scroller.current?.scrollTo({ x: i * step, animated });
    setFocus(i);
  };
  // V14 (point 4) : en revenant de « Ajouter un cadran », le nouveau cadran au centre du carrousel
  useFocusEffect(
    React.useCallback(() => {
      const st = focusNext.style;
      if (!st) return;
      const k = mine.indexOf(st);
      if (k < 0) return; // pas encore arrivé dans la liste : on réessaie au prochain rendu
      focusNext.style = null;
      setTimeout(() => goTo(k), 120);
    }, [mine.join("|")]), // eslint-disable-line react-hooks/exhaustive-deps
  );
  // la liste a changé (cadran retiré) : le cadran regardé reste dans les bornes
  const at = Math.min(focus, cards.length - 1);
  const card = cards[at];
  const style: ClockStyle | null = card === ADD ? null : card;
  const face = style ? clockFace(style) : null;
  const fo = style ? faceOptions(o, style) : null;
  const onScreen = !!style && style === current && m.mode === "clock";

  const remove = (st: ClockStyle) => {
    if (mine.length <= 1) return;
    haptic("light");
    const next = mine.filter((x) => x !== st);
    set({ mine: next });
    goTo(Math.min(at, next.length - 1), false);
  };

  const sticky =
    style && !onScreen ? (
      <View style={[s.sticky, { paddingBottom: 12 + Math.max(insets.bottom, 8), backgroundColor: colors.surfaceSecondary + "F0", borderTopColor: colors.divider }]}>
        <PressableScale
          testID="clock-apply"
          onPress={() => {
            haptic("success");
            m.setScreen("clock", style);
          }}
          scaleTo={0.97}
          style={[s.apply, { backgroundColor: colors.brandPrimary }]}
        >
          <Text style={[s.applyText, { color: colors.onBrandPrimary }]}>{t("Mettre sur l’écran")}</Text>
        </PressableScale>
      </View>
    ) : null;

  return (
    <SubPage
      title="Horloge"
      testID="settings-clock"
      bleed
      footer={sticky}
      // V14 (maquette B1) : « Modifier » dans une pilule de verre en haut à droite, de la couleur de l'appli
      right={<GlassButton testID="clock-mine-edit" text={t("Modifier")} label={t("Modifier mes cadrans")} tint={colors.brandPrimary} onPress={() => router.push("/reglages/mes-cadrans")} />}
    >
      <View style={s.head}>
        <Text style={s.count} testID="clock-mine-count">{`${t("Mes cadrans")} · ${mine.length}`}</Text>
      </View>

      <AfterTransition height={cardW * 0.6 + 40}>
        <ScrollView
          ref={scroller}
          contentOffset={{ x: startIndex * step, y: 0 }}
          onLayout={() => {
            if (!touched.current) place();
          }}
          onScrollBeginDrag={() => {
            touched.current = true;
          }}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          disableIntervalMomentum
          decelerationRate={pagerDecel()}
          contentContainerStyle={{ paddingHorizontal: side, gap: GAP, paddingTop: 16, paddingBottom: 14 }}
          // V12.5.5 : le nom, les points et les réglages suivent le doigt (avant : seulement une fois la carte arrêtée)
          scrollEventThrottle={32}
          onScroll={(e: any) => {
            if (!touched.current) return;
            const i = Math.max(0, Math.min(cards.length - 1, Math.round(e.nativeEvent.contentOffset.x / step)));
            if (i !== at) (haptic("select"), setFocus(i));
          }}
          testID="clock-gallery"
        >
          {cards.map((c, i) =>
            c === ADD ? (
              // V14 (20/12, Malo : « ça se voit, pas besoin d'ajouter plus ») : le « + » seul, sans texte (il était coupé)
              <Pressable key="add" testID="clock-add-card" accessibilityRole="button" accessibilityLabel={t("Ajouter un cadran")} onPress={() => (i === at ? (haptic("select"), router.push("/reglages/ajouter-cadran")) : goTo(i))} style={[s.addCard, { width: cardW, borderColor: colors.border }]}>
                <View style={[s.addPlus, { backgroundColor: colors.surfaceTertiary }]}>
                  <Lucide name="plus" size={22} color={colors.brandPrimary} />
                </View>
              </Pressable>
            ) : (
              <Pressable key={c} testID={`clock-style-${c}`} onPress={() => goTo(i)} style={{ width: cardW }}>
                <FaceThumb style={c} width={cardW} message={i === at ? bandText(m.v) : null} />
              </Pressable>
            ),
          )}
        </ScrollView>
      </AfterTransition>

      <View style={s.legend}>
        {face ? <Text style={s.name}>{t(face.label)}</Text> : <Text style={s.name}> </Text>}
        {onScreen ? (
          <View style={s.onScreen} testID="clock-on-screen">
            <Lucide name="check" size={14} color={colors.success} />
            <Text style={[s.onScreenText, { color: colors.success }]}>{t("Sur l’écran")}</Text>
          </View>
        ) : null}
      </View>
      <View style={s.dots}>
        {cards.map((c, i) => (
          <View key={String(c)} style={[s.dot, { backgroundColor: i === at ? colors.onSurface : colors.muted, opacity: i === at ? 1 : 0.35 }]} />
        ))}
      </View>

      {style && face && fo ? (
        <View style={{ paddingHorizontal: 16, marginTop: 10 }}>
          {/* V14 (point 3, maquette validée le 13/12) : un seul bloc — les réglages de CE cadran, ceux de sa famille (le nom
              suit le cadran regardé), et « Retirer de mes cadrans » dessous, comme avant. La page garde la même longueur
              pour tous les cadrans ; chaque réglage a sa couleur, la même partout (src/clockSettings.ts). */}
          <Group>
            <Row icon="bold" tint={SET_TINT.face} label="Réglages de ce cadran" onPress={() => router.push({ pathname: "/reglages/cadran", params: { style } } as any)} testID="clock-face-settings" />
            <Row icon="layout-grid" tint={SET_TINT.family} label={`${t("Réglages de la famille")} ${t(CLOCK_FAMILIES.find((f) => f.key === face.family)?.label ?? "")}`} onPress={() => router.push({ pathname: "/reglages/famille", params: { family: face.family, style } } as any)} testID="clock-family-settings" />
            {mine.length > 1 ? <Row label="Retirer de mes cadrans" danger chevron={false} onPress={() => remove(style)} testID="clock-remove" /> : null}
          </Group>
          {/* la place du bouton du bas */}
          {!onScreen ? <View style={{ height: 76 }} /> : null}
        </View>
      ) : null}

    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  head: { flexDirection: "row", alignItems: "center", marginTop: 2, marginHorizontal: 20 },
  count: { flex: 1, fontFamily: fonts.regular, fontSize: fs.text, color: c.muted },
  edit: { fontFamily: fonts.semibold, fontSize: fs.text },
  addCard: { aspectRatio: 345 / 207, borderWidth: 2.5, borderStyle: "dashed", borderRadius: radii.tile, alignItems: "center", justifyContent: "center", gap: 6 },
  addPlus: { width: 44, height: 44, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  addText: { fontFamily: fonts.semibold, fontSize: fs.body },
  legend: { alignItems: "center", marginTop: 4, gap: 10, height: 74 },
  name: { fontFamily: fonts.bold, fontSize: fs.heading, color: c.onSurface, textAlign: "center" },
  onScreen: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 14, borderRadius: radii.round, backgroundColor: c.success + "1F" },
  onScreenText: { fontFamily: fonts.semibold, fontSize: fs.text },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 7, marginTop: 10 },
  dot: { width: 7, height: 7, borderRadius: radii.round },
  addHint: { textAlign: "center", fontFamily: fonts.regular, fontSize: fs.text, color: c.muted, marginTop: 18, marginHorizontal: 40 },
  sticky: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
  apply: { height: 50, borderRadius: radii.round, alignItems: "center", justifyContent: "center" },
  applyText: { fontFamily: fonts.semibold, fontSize: fs.body },
}));
