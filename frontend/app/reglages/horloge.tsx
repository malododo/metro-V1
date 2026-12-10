// Réglages › Horloge (V13, « Mes cadrans ») : on ne fait défiler que SES cadrans, dans le cadre en noyer, puis la carte
// « Ajouter un cadran ». Sous le cadran regardé : son nom, « Sur l'écran » s'il y est, ses réglages et « Retirer de mes
// cadrans » ; en bas, « Mettre sur l'écran ». « Modifier » range et enlève (page mes-cadrans) ; « Ajouter un cadran »
// ouvre la galerie, famille par famille (AddFaceSheet). L'appui long sur le bouton de l'objet fait le tour de Mes cadrans.
import { pagerDecel } from "@/src/motion";
import Lucide from "@react-native-vector-icons/lucide";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { clockFace, ClockOptions, ClockStyle, DEFAULT_CLOCK_OPTIONS, FACE_SEP, FACE_WEIGHTS, FaceBg, FaceBulbs, FaceOptions, faceOptions, FaceSep, FaceWeight, mineOrDefault } from "@/src/api";
import { AddFaceSheet, FaceThumb } from "@/src/components/ClockFaces";
import { bandText } from "@/src/components/EinkGrid";
import { AfterTransition, Group, MenuRow, Row, SubPage, TINT, ToggleRow } from "@/src/components/IosList";
import { Text } from "@/src/components/TText";
import { PressableScale } from "@/src/components/ui";
import { t } from "@/src/i18n";
import { fonts, makeStyles, useTheme } from "@/src/theme";
import { useMetro } from "@/src/useMetro";
import { haptic } from "@/src/a11y";

const HAS = (styles: ClockStyle[]) => (st: ClockStyle) => styles.includes(st);
const withDate = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "alarm", "nouveau", "cartouche", "muguet", "plaque", "indicateur"]);
const withWeather = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "epure", "sun", "words", "poster", "calendar"]);
const withAlarm = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "poster", "calendar"]);
// 10.0 : réglages propres à chaque cadran (épaisseur, séparateur, date, blanc sur noir), dessinés par l'objet
const WEIGHT_LABEL: Record<FaceWeight, { label: string; sub: string }> = {
  fin: { label: "Fine", sub: "Un trait léger" },
  normal: { label: "Normale", sub: "Le dessin d’origine" },
  gras: { label: "Grasse", sub: "Lisible de loin" },
};
const SEP_OPTIONS: { value: FaceSep; label: string; sub: string }[] = [
  { value: "colon", label: "Deux points", sub: "8:05" },
  { value: "dot", label: "Un point", sub: "8·05" },
  { value: "none", label: "Aucun", sub: "8 05" },
];
// V13 (10/12, Malo : « sur la maquette de la plaque il devait y avoir des personnalisations ») : les réglages des 1900
const BG_OPTIONS: { value: FaceBg; label: string; sub: string }[] = [
  { value: "tiles", label: "Carrelage", sub: "Le carrelage blanc du quai" },
  { value: "plain", label: "Uni", sub: "La plaque seule, sur un mur uni" },
];
const BULB_OPTIONS: { value: FaceBulbs; label: string; sub: string }[] = [
  { value: "fill", label: "Elles se remplissent", sub: "Une de plus toutes les 5 minutes" },
  { value: "one", label: "Une seule", sub: "Seulement celle des 5 minutes en cours" },
];
const withSun = HAS(["digital", "classic", "stack", "dots", "flip", "analog", "station", "words", "calendar", "alarm"]);
const withZero = HAS(["digital", "classic", "dots", "alarm"]);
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
  const setFace = (st: ClockStyle, patch: FaceOptions) => set({ faces: { ...(o.faces ?? {}), [st]: { ...(o.faces?.[st] ?? {}), ...patch } } });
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
  const [adding, setAdding] = useState(false);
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
  // la liste a changé (cadran retiré) : le cadran regardé reste dans les bornes
  const at = Math.min(focus, cards.length - 1);
  const card = cards[at];
  const style: ClockStyle | null = card === ADD ? null : card;
  const face = style ? clockFace(style) : null;
  const fo = style ? faceOptions(o, style) : null;
  const onScreen = !!style && style === current && m.mode === "clock";

  const add = (st: ClockStyle) => {
    const next = mine.includes(st) ? mine : [...mine, st];
    set({ mine: next });
    // le cadran ajouté vient au milieu
    setTimeout(() => goTo(next.indexOf(st)), 80);
  };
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
    <SubPage title="Horloge" testID="settings-clock" bleed footer={sticky}>
      <View style={s.head}>
        <Text style={s.count} testID="clock-mine-count">{`${t("Mes cadrans")} · ${mine.length}`}</Text>
        <Pressable hitSlop={10} onPress={() => (haptic("select"), router.push("/reglages/mes-cadrans"))} testID="clock-mine-edit">
          <Text style={[s.edit, { color: colors.brandPrimary }]}>{t("Modifier")}</Text>
        </Pressable>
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
              <Pressable key="add" testID="clock-add-card" onPress={() => (i === at ? (haptic("select"), setAdding(true)) : goTo(i))} style={[s.addCard, { width: cardW, borderColor: colors.border }]}>
                <View style={[s.addPlus, { backgroundColor: colors.surfaceTertiary }]}>
                  <Lucide name="plus" size={22} color={colors.brandPrimary} />
                </View>
                <Text style={[s.addText, { color: colors.brandPrimary }]}>{t("Ajouter un cadran")}</Text>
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
          {/* ce que ce cadran règle pour lui seul */}
          <Group title="Ce cadran" footer={style === "grid" ? "La grille reste seule à l’écran, pour être lisible de loin : pas de message ni de bandeau." : face.family === "1900" ? "Le message du téléphone prend la place de la date." : undefined}>
            {FACE_WEIGHTS[style] ? (
              <MenuRow
                icon="pen-line"
                tint={TINT.gray}
                testID="clock-face-weight"
                label="Épaisseur"
                value={fo.weight}
                options={FACE_WEIGHTS[style]!.map((w) => ({ value: w, ...WEIGHT_LABEL[w] }))}
                onChange={(v) => setFace(style, { weight: v })}
              />
            ) : null}
            {FACE_SEP.includes(style) ? <MenuRow icon="ellipsis-vertical" tint={TINT.gray} testID="clock-face-sep" label="Séparateur" value={fo.sep} options={SEP_OPTIONS} onChange={(v) => setFace(style, { sep: v })} /> : null}
            {style === "plaque" ? <MenuRow icon="layout-grid" tint="#2F5A4C" testID="clock-face-bg" label="Fond" value={fo.bg} options={BG_OPTIONS} onChange={(v) => setFace(style, { bg: v })} /> : null}
            {style === "indicateur" ? <MenuRow icon="lightbulb" tint={TINT.orange} testID="clock-face-bulbs" label="Ampoules" value={fo.bulbs} options={BULB_OPTIONS} onChange={(v) => setFace(style, { bulbs: v })} /> : null}
            {withDate(style) ? <ToggleRow icon="calendar" tint={TINT.red} label="Date" value={fo.show_date} onChange={(x) => setFace(style, { show_date: x })} testID="clock-opt-date" /> : null}
            <ToggleRow icon="moon" tint={TINT.indigo} label="Blanc sur noir" value={fo.dark} onChange={(x) => setFace(style, { dark: x })} testID="clock-opt-dark" />
            {style === "calendar" ? <ToggleRow icon="moon-star" tint={TINT.indigo} label="Phase de la lune" value={o.show_moon !== false} onChange={(x) => set({ show_moon: x })} testID="clock-opt-moon" /> : null}
            {style === "analog" ? (
              <MenuRow
                icon="clock-3"
                tint={TINT.gray}
                testID="clock-opt-numerals"
                label="Chiffres du cadran"
                value={o.numerals}
                options={[
                  { value: "none", label: "Aucun" },
                  { value: "quarters", label: "12, 3, 6 et 9" },
                  { value: "all", label: "Tous" },
                ]}
                onChange={(v) => set({ numerals: v })}
              />
            ) : null}
            {style === "analog" ? (
              <MenuRow
                icon="ruler"
                tint={TINT.gray}
                testID="clock-opt-ticks"
                label="Graduations"
                value={o.ticks}
                options={[
                  { value: "all", label: "Toutes" },
                  { value: "hours", label: "Heures seulement" },
                  { value: "none", label: "Aucune" },
                ]}
                onChange={(v) => set({ ticks: v })}
              />
            ) : null}
            {mine.length > 1 ? <Row label="Retirer de mes cadrans" danger chevron={false} onPress={() => remove(style)} testID="clock-remove" /> : null}
          </Group>
          {withWeather(style) || withAlarm(style) || withSun(style) || withZero(style) ? (
            <Group title="Tous les cadrans" footer="Ces réglages valent pour tous les cadrans qui les montrent.">
              {withWeather(style) ? <ToggleRow icon="cloud-sun" tint={TINT.blue} label="Météo" value={o.show_weather} onChange={(x) => set({ show_weather: x })} testID="clock-opt-weather" /> : null}
              {withAlarm(style) ? <ToggleRow icon="alarm-clock" tint={TINT.red} label="Prochain réveil" value={o.show_alarm} onChange={(x) => set({ show_alarm: x })} testID="clock-opt-alarm" /> : null}
              {withSun(style) ? (
                <ToggleRow icon="sunrise" tint={TINT.yellow} label="Lever et coucher du soleil" sub={m.v?.sun ? `Soleil ${m.v.sun.rise} · ${m.v.sun.set}` : undefined} value={!!o.show_sun} onChange={(x) => set({ show_sun: x })} testID="clock-opt-sun" />
              ) : null}
              {withZero(style) ? <ToggleRow icon="hash" tint={TINT.gray} label="Zéro devant l’heure" sub={o.leading_zero ? "07:05" : "7:05"} value={o.leading_zero} onChange={(x) => set({ leading_zero: x })} testID="clock-opt-zero" /> : null}
            </Group>
          ) : null}
          {/* la place du bouton du bas */}
          {!onScreen ? <View style={{ height: 76 }} /> : null}
        </View>
      ) : (
        <Text style={s.addHint}>{t("Touchez la carte pour choisir un cadran, famille par famille.")}</Text>
      )}

      <AddFaceSheet visible={adding} onClose={() => setAdding(false)} mine={mine} onAdd={add} />
    </SubPage>
  );
}

const useStyles = makeStyles((c) => ({
  head: { flexDirection: "row", alignItems: "center", marginTop: 2, marginHorizontal: 20 },
  count: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: c.muted },
  edit: { fontFamily: fonts.semibold, fontSize: 15 },
  addCard: { aspectRatio: 345 / 207, borderWidth: 2.5, borderStyle: "dashed", borderRadius: 16, alignItems: "center", justifyContent: "center", gap: 6 },
  addPlus: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  addText: { fontFamily: fonts.semibold, fontSize: 16 },
  legend: { alignItems: "center", marginTop: 4, gap: 10, height: 74 },
  name: { fontFamily: fonts.bold, fontSize: 20, color: c.onSurface, textAlign: "center" },
  onScreen: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, paddingHorizontal: 14, borderRadius: 15, backgroundColor: c.success + "1F" },
  onScreenText: { fontFamily: fonts.semibold, fontSize: 14 },
  dots: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 7, marginTop: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  addHint: { textAlign: "center", fontFamily: fonts.regular, fontSize: 15, color: c.muted, marginTop: 18, marginHorizontal: 40 },
  sticky: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
  apply: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  applyText: { fontFamily: fonts.semibold, fontSize: 17 },
}));
